"use client";
import { listening,tasteParams } from "@/lib/listening";
import { playbackUrl } from "@/lib/music-source";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { JamStateDTO, SongDTO } from "@/lib/types";
import { createPlaybackClock, playableDuration } from "@/lib/playback-clock";
import { AudioDesk, defaults, type Sound } from "@/lib/audio-desk";
import { mediaUrl } from "@/lib/utils";
import { warmStart } from "@/lib/media-cache";
import { getLyrics } from "@/lib/lyrics-cache";
import { applyArtworkTheme, resetArtworkTheme } from "@/lib/art-theme";

export function Providers({ children }: { children: ReactNode }) {
  return <ToastProvider>{children}</ToastProvider>;
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */

type Toast = { id: number; message: string; type: "info" | "error" | "success" };

const ToastContext = createContext<{ toast: (message: string, type?: Toast["type"]) => void }>({
  toast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idRef = useRef(0);

  const toast = useCallback((message: string, type: Toast["type"] = "info") => {
    const id = ++idRef.current;
    setToasts((t) => [...t.slice(-3), { id, message, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="pointer-events-none fixed right-4 bottom-24 z-100 flex w-80 flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-2xl border px-4 py-3 text-sm shadow-lg ${
              t.type === "error"
                ? "border-red-400/30 bg-panel text-red-200"
                : t.type === "success"
                  ? "border-cream/30 bg-panel text-cream"
                  : "border-softwhite/15 bg-panel text-softwhite"
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ------------------------------------------------------------------ */
/* Player — global <audio>, queue, and Jam sync engine                 */
/* ------------------------------------------------------------------ */

export interface PlaybackStats {
  readyState: number;
  networkState: number;
  duration: number;
  position: number;
  bufferedAhead: number;
  playbackRate: number;
  engine: "Web Audio" | "HTML audio";
  equalizer: boolean;
  leveling: boolean;
  skipSilence: boolean;
  automix: boolean;
  stalls: number;
  startupMs: number | null;
  connection: {
    effectiveType?: string;
    downlink?: number;
    rtt?: number;
    saveData?: boolean;
  } | null;
}

export interface PlayerApi {
  sound: Sound;
  tune: (patch: Partial<Sound>) => void;
  sleepUntil: number;
  sleep: (minutes: number) => void;
  sleepAfterTrack: boolean;
  toggleSleepAfterTrack: () => void;
  getStats: () => PlaybackStats;
  resumeQueue: (songs: SongDTO[], id: string, seconds: number) => void;
  current: SongDTO | null;
  queue: SongDTO[];
  isPlaying: boolean;
  enqueue: (song: SongDTO, next?: boolean) => void;
  buffering: boolean;
  videoFallback: string | null;
  setUpcoming: (songs: SongDTO[]) => void;
  shuffleUpcoming: () => void;
  repeatOne: boolean;
  toggleRepeat: () => void;
  duration: number;
  volume: number;
  muted: boolean;
  jam: { jamId: string; name: string; isHost: boolean } | null;
  autoplay: boolean;
  toggleAutoplay: () => void;
  playSong: (song: SongDTO, queue?: SongDTO[]) => void;
  toggle: () => void;
  next: () => void;
  prev: () => void;
  seek: (sec: number) => void;
  setVolume: (v: number) => void;
  toggleMute: () => void;
  enterJam: (jamId: string, name: string, isHost: boolean) => void;
  exitJam: () => void;
  /** Participants call this with polled jam state; the player drift-corrects. */
  syncJamState: (state: JamStateDTO) => void;
}

const ClockContext = createContext<ReturnType<typeof createPlaybackClock> | null>(null);
export function usePosition(select: (seconds: number) => number = (seconds) => seconds) {
  const clock = useContext(ClockContext);
  if (!clock) throw Error("Playback clock unavailable");
  return useSyncExternalStore(
    clock.subscribe,
    () => select(clock.get()),
    () => select(0),
  );
}

const PlayerContext = createContext<PlayerApi | null>(null);

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error("usePlayer must be used inside PlayerProvider");
  return ctx;
}

/** Data saver, 2G or a very slow link pauses speculative audio loading. */
function lowBandwidth() {
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string; downlink?: number };
    }
  ).connection;
  return (
    !!connection &&
    (!!connection.saveData ||
      /(^|-)2g$/.test(connection.effectiveType ?? "") ||
      (connection.downlink != null && connection.downlink < 0.7))
  );
}

export function PlayerProvider({ children, userId }: { children: ReactNode; userId: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [desk] = useState(() => new AudioDesk());
  const [sound, setSound] = useState(defaults);
  const soundRef = useRef(defaults);
  const volumeRef = useRef(0.9);
  const [sleepUntil, setSleepUntil] = useState(0);
  const [sleepAfterTrack, setSleepAfterTrack] = useState(false);
  const sleepAfterTrackRef = useRef(false);
  useEffect(() => {
    sleepAfterTrackRef.current = sleepAfterTrack;
  }, [sleepAfterTrack]);
  const sleep = useCallback((minutes: number) => {
    if (minutes > 0) {
      sleepAfterTrackRef.current = false;
      setSleepAfterTrack(false);
    }
    setSleepUntil(minutes > 0 ? Date.now() + minutes * 60000 : 0);
  }, []);
  const toggleSleepAfterTrack = useCallback(() => {
    setSleepAfterTrack((old) => {
      const next = !old;
      sleepAfterTrackRef.current = next;
      if (next) setSleepUntil(0);
      return next;
    });
  }, []);
  const [current, setCurrent] = useState<SongDTO | null>(null);
  const [queue, setQueue] = useState<SongDTO[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const { toast } = useToast();
  const [repeatOne, setRepeatOne] = useState(false);
  const toggleRepeat = useCallback(() => setRepeatOne((old) => !old), []);
  const [videoFallback,setVideoFallback] = useState<string|null>(null);
  const [buffering, setBuffering] = useState(false);
  const [clock] = useState(createPlaybackClock);
  const setPosition = clock.set;
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [jam, setJam] = useState<PlayerApi["jam"]>(null);
  const [autoplay, setAutoplay] = useState(true);

  const jamRef = useRef<PlayerApi["jam"]>(null);
  const [tasteSession] = useState(listening);
  const lastCountedRef = useRef<string | null>(null);
  const queueRef = useRef<SongDTO[]>([]);
  const stallCountRef = useRef(0);
  const startupMsRef = useRef<number | null>(null);
  const startupRef = useRef<{ id: string; at: number } | null>(null);

  useEffect(() => {
    jamRef.current = jam;
  }, [jam]);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  // persisted autoplay preference ("radio" continuation like Spotify)
  useEffect(() => {
    try {
      const v = localStorage.getItem("groove-autoplay");
      if (v != null) setAutoplay(v === "1");
    } catch {
      /* private mode */
    }
  }, []);

  const toggleAutoplay = useCallback(() => {
    setAutoplay((a) => {
      try {
        localStorage.setItem("groove-autoplay", a ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !a;
    });
  }, []);

  // Warm the next intro with a safe buffer. Only fetch a complete song
  // once playback has buffered to the end.
  useEffect(() => {
    const audio = audioRef.current;
    if (
      !audio ||
      jam ||
      repeatOne ||
      !current ||
      !isPlaying ||
      sound.saver ||
      !sound.gapless ||
      lowBandwidth()
    )
      return;
    const index = queue.findIndex((song) => song.id === current.id);
    const nextSong = index >= 0 ? queue[index + 1] : undefined;
    if (!nextSong || nextSong.audioFileId === current.audioFileId) return;
    let warmed = false;
    const warmNext = () => {
      const ranges = audio.buffered;
      if (audio.paused || audio.currentTime < 3 || !Number.isFinite(audio.duration)) return;
      for (let i = 0; i < ranges.length; i++) {
        if (ranges.start(i) > audio.currentTime) continue;
        if (ranges.end(i) >= audio.duration - 0.25) {
          audio.removeEventListener("timeupdate", warmNext);
          desk.prepare(playbackUrl(nextSong));
          break;
        }
        if (!warmed && ranges.end(i) - audio.currentTime > 15) {
          warmed = true;
          if (!nextSong.id.startsWith("yt:")) void warmStart(nextSong.audioFileId);
        }
      }
    };
    audio.addEventListener("timeupdate", warmNext);
    return () => audio.removeEventListener("timeupdate", warmNext);
  }, [current, queue, jam, isPlaying, repeatOne, sound, desk]);

  /* Lyrics ride along with the song — current + 2 ahead, so opening the
     panel can use a cached result or join an existing request. */
  useEffect(() => {
    if (!current) return;
    if (!current.id.startsWith("yt:")) void getLyrics(current.id);
    if (jam || sound.saver) return;
    const idx = queue.findIndex((s) => s.id === current.id);
    for (const s of queue.slice(idx + 1, idx + 3)) if (!s.id.startsWith("yt:")) void getLyrics(s.id);
  }, [current, queue, jam, sound.saver]);

  const ensureAudio = useCallback(() => {
    if (!audioRef.current) {
      const a = new Audio();
      a.preload = "auto";
      a.volume = 0.9;
      audioRef.current = a;
    }
    return audioRef.current;
  }, []);

  const tune = useCallback(
    (patch: Partial<Sound>) => {
      const settings = { ...soundRef.current, ...patch };
      soundRef.current = settings;
      setSound(settings);
      if (settings.saver || !settings.gapless) desk.discard();
      document.documentElement.dataset.theme = settings.theme;
      try {
        localStorage.setItem("groove-sound", JSON.stringify(settings));
      } catch {}
      try {
        const active = audioRef.current;
        if (active) {
          active.defaultPlaybackRate = settings.speed;
          active.playbackRate = settings.speed;
          active.preservesPitch = true;
        }
        if (desk.prepared) {
          desk.prepared.defaultPlaybackRate = settings.speed;
          desk.prepared.playbackRate = settings.speed;
        }
        desk.configure(ensureAudio(), settings);
      } catch {
        toast("Audio effects unavailable on this browser.", "error");
      }
    },
    [desk, ensureAudio, toast],
  );
  // Skip sustained silence in the decoded signal (intro gaps, long pauses).
  useEffect(() => {
    if (!sound.skipSilence || !isPlaying || !current || jam) return;
    const audio = ensureAudio();
    let quietSince = 0;
    let skipped = 0;
    const timer = window.setInterval(() => {
      if (audio !== audioRef.current || audio.paused || audio.seeking || audio.readyState < 3) {
        quietSince = 0;
        return;
      }
      const rms = desk.silenceRms();
      if (rms == null) return;
      const end = playableDuration(audio.duration, current.durationSec);
      if (!end || audio.currentTime > end - 2) {
        quietSince = 0;
        return;
      }
      if (rms < 0.006) {
        if (!quietSince) quietSince = performance.now();
        else if (performance.now() - quietSince > 900 && skipped < 8) {
          skipped++;
          audio.currentTime = Math.min(end - 1, audio.currentTime + 0.45);
          quietSince = performance.now();
        }
      } else {
        quietSince = 0;
        skipped = 0;
      }
    }, 120);
    return () => clearInterval(timer);
  }, [sound.skipSilence, isPlaying, current, jam, desk, ensureAudio]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("groove-sound") ?? "{}");
      soundRef.current = { ...defaults, ...saved };
      setSound(soundRef.current);
      document.documentElement.dataset.theme = soundRef.current.theme;
    } catch {}
    return () => {
      desk.dispose();
      resetArtworkTheme();
    };
  }, [desk]);
  useEffect(() => {
    applyArtworkTheme(mediaUrl(current?.coverFileId) ?? null);
  }, [current?.coverFileId]);
  useEffect(() => {
    if (!sleepUntil) return;
    const timer = setTimeout(
      () => {
        if (!jamRef.current) ensureAudio().pause();
        sleepAfterTrackRef.current = false;
        setSleepAfterTrack(false);
        setSleepUntil(0);
      },
      Math.max(0, sleepUntil - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [sleepUntil, ensureAudio]);
  const storeKey = `groove-player-v1:${userId}`;
  const activeId = useRef<string | null>(null);
  useEffect(() => {
    const audio = ensureAudio();
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey) ?? "null");
      const list: SongDTO[] = saved?.queue;
      if (
        Array.isArray(list) &&
        list.every(
          (s) =>
            typeof s?.id === "string" &&
            typeof s?.audioFileId === "string" &&
            s.primaryArtist &&
            Array.isArray(s.artists),
        )
      ) {
        const track = list.find((s) => s.id === saved.current);
        if (track) {
          const resume = Number(localStorage.getItem(storeKey + ":seconds"));
          const time =
            Number.isFinite(resume) &&
            resume > 0 &&
            (!track.durationSec || resume < track.durationSec - 1)
              ? resume
              : 0;
          audio.preload = "none";
          audio.src = playbackUrl(track);
          audio.currentTime = time;
          activeId.current = track.id;
          setQueue(list);
          setCurrent(track);
          setPosition(time);
        }
      }
    } catch {
      /* Private browsing or an obsolete snapshot. */
    }
    return () => {
      const active = audioRef.current ?? audio;
      active.pause();
      active.removeAttribute("src");
      active.load();
    };
  }, [ensureAudio, storeKey]);

  useEffect(() => {
    if (!current || jam) return;
    const audio = ensureAudio();
    try {
      localStorage.setItem(storeKey, JSON.stringify({ current: current.id, queue }));
    } catch {
      return;
    }
    const save = () => {
      if (activeId.current !== current.id) return;
      try {
        localStorage.setItem(storeKey + ":seconds", String(audio.currentTime));
      } catch {}
    };
    save();
    const tick = window.setInterval(() => {
      if (!audio.paused) save();
    }, 5000);
    audio.addEventListener("pause", save);
    audio.addEventListener("seeked", save);
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", save);
    return () => {
      clearInterval(tick);
      audio.removeEventListener("pause", save);
      audio.removeEventListener("seeked", save);
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", save);
    };
  }, [current, queue, jam, ensureAudio, storeKey]);

  const postControl = useCallback(async (body: Record<string, unknown>) => {
    const j = jamRef.current;
    if (!j?.isHost) return;
    try {
      await fetch(`/api/jams/${j.jamId}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      /* host controls are best-effort; next poll corrects */
    }
  }, []);

  const loadSong = useCallback(
    (song: SongDTO, autoplay: boolean, startAt = 0) => {
      const old = ensureAudio();
      const remaining = old.duration - old.currentTime;
      const settings = soundRef.current;
      const fadeSeconds = settings.automix && settings.fade === 0 ? 4 : settings.fade;
      const a = desk.advance(
        old,
        playbackUrl(song),
        !jamRef.current && remaining > 0 && remaining <= fadeSeconds + 0.1 && fadeSeconds > 0
          ? remaining
          : 0,
        volumeRef.current,
        settings.automix,
      );
      audioRef.current = a;
      try {
        a.defaultPlaybackRate = settings.speed;
        a.playbackRate = settings.speed;
        a.preservesPitch = true;
      } catch {}
      if (old !== a) setDuration(playableDuration(a.duration, song.durationSec));
      if (autoplay)
        try {
          desk.configure(a, settings);
        } catch {
          toast("Audio effects unavailable", "error");
        }
      setVideoFallback(null);
      activeId.current = song.id;
      a.preload = "auto";
      const src = playbackUrl(song);
      if (a.getAttribute("src") !== src || a.error) {
        setDuration(playableDuration(song.durationSec));
        a.src = src;
      }
      // Before metadata loads this sets the default playback start position.
      if (old === a || startAt > 0) a.currentTime = startAt;
      setCurrent(song);
      setPosition(startAt);
      if (autoplay) {
        startupRef.current = { id: song.id, at: performance.now() };
        a.play().catch(() => {
          if (a === audioRef.current && (a.paused || a.error)) setIsPlaying(false);
        });
        setIsPlaying(true);
      } else {
        a.pause();
        setIsPlaying(false);
      }
    },
    [ensureAudio, desk, toast],
  );

  const playSong = useCallback(
    (song: SongDTO, list?: SongDTO[]) => {
      const tracks = list?.some((item) => item.id === song.id) ? list : [song];
      setQueue(tracks);
      loadSong(song, true, 0);
      if (jamRef.current?.isHost) {
        void postControl({ songId: song.id, isPlaying: true, positionSec: 0 });
      }
    },
    [loadSong, postControl],
  );

  const resumeQueue = useCallback(
    (songs: SongDTO[], id: string, seconds: number) => {
      const track = songs.find((s) => s.id === id);
      if (!track || jamRef.current) return;
      setQueue(songs);
      loadSong(track, true, seconds);
    },
    [loadSong],
  );
  const enqueue = useCallback(
    (song: SongDTO, next = false) => {
      if (!current) return playSong(song, [song]);
      if (current.id === song.id) return;
      setQueue((old) => {
        const list = old.filter((item) => item.id !== song.id);
        const index = list.findIndex((item) => item.id === current.id);
        if (index < 0) list.unshift(current);
        list.splice(next ? Math.max(1, index + 1) : list.length, 0, song);
        return list;
      });
    },
    [current, playSong],
  );

  const setUpcoming = useCallback(
    (songs: SongDTO[]) => {
      if (!current || jam) return;
      setQueue((old) => {
        const i = old.findIndex((item) => item.id === current.id);
        return i < 0 ? old : [...old.slice(0, i + 1), ...songs];
      });
    },
    [current, jam],
  );

  const shuffleUpcoming = useCallback(() => {
    if (!current || jam) return;
    setQueue((old) => {
      const list = old.slice();
      const start = list.findIndex((item) => item.id === current.id) + 1;
      for (let i = list.length - 1; i > start; i--) {
        const j = start + Math.floor(Math.random() * (i - start + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    });
    toast("Shuffled upcoming songs");
  }, [current, jam, toast]);

  const toggle = useCallback(() => {
    const a = ensureAudio();
    const j = jamRef.current;
    if (!current && queue.length > 0) {
      loadSong(queue[0], true, 0);
      return;
    }
    if (!current) return;
    if (a.error) return loadSong(current, true, a.currentTime || clock.get());
    if (a.paused) {
      try {
        desk.configure(a, soundRef.current);
      } catch {
        toast("Audio effects unavailable", "error");
      }
      a.play().catch(() => {
        if (a === audioRef.current && (a.paused || a.error)) setIsPlaying(false);
      });
      setIsPlaying(true);
      if (j?.isHost) void postControl({ isPlaying: true, positionSec: a.currentTime });
    } else {
      a.pause();
      setIsPlaying(false);
      if (j?.isHost) void postControl({ isPlaying: false, positionSec: a.currentTime });
    }
  }, [current, ensureAudio, loadSong, postControl, queue, desk, toast]);

  const seek = useCallback(
    (sec: number) => {
      if (!Number.isFinite(sec) || !current || (jamRef.current && !jamRef.current.isHost)) return;
      const a = ensureAudio();
      const end = playableDuration(a.duration, current.durationSec);
      sec = Math.max(0, Math.min(sec, end || Infinity));
      desk.stopFade();
      a.volume = volumeRef.current;
      a.currentTime = sec;
      setPosition(a.currentTime);
      if (jamRef.current?.isHost) {
        void postControl({ isPlaying: !a.paused, positionSec: sec });
      }
    },
    [ensureAudio, postControl, current, desk, setPosition],
  );

  // Prepare radio before the final track ends. The request belongs to this
  // exact queue, so late results cannot overwrite a manual edit or a new play.
  const radio = useRef<{ list: SongDTO[]; result: Promise<SongDTO[]> } | null>(null);
  const requestRadio = useCallback((list: SongDTO[]) => {
    if (radio.current?.list === list) return radio.current.result;
    const ids = list.filter(s=>!s.id.startsWith("yt:")).slice(-100).map((s) => s.id);
    const params = new URLSearchParams({ limit: "10", exclude: ids.join(","), seed: ids.at(-1) ?? "" });
    const result = fetch("/api/recommendations?" + params + "&" + tasteParams())
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data = await res.json();
        return Array.isArray(data.songs) ? (data.songs as SongDTO[]) : [];
      })
      .catch(() => {
        if (radio.current?.list === list) radio.current = null;
        return [];
      });
    radio.current = { list, result };
    return result;
  }, []);

  useEffect(() => {
    if (
      !current ||
      !autoplay ||
      !isPlaying ||
      jam ||
      repeatOne ||
      sound.repeatAll ||
      sound.saver ||
      queue.at(-1)?.id !== current.id
    )
      return;
    let stopped = false;
    const timer = setTimeout(() => {
      void requestRadio(queue).then((songs) => {
        if (!stopped && songs[0] && !lowBandwidth()) void warmStart(songs[0].audioFileId);
      });
    }, 3500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [autoplay, current, isPlaying, jam, repeatOne, queue, requestRadio, sound.repeatAll, sound.saver]);

  const extendRadio = useCallback(async () => {
    const old = queueRef.current;
    const picks = await requestRadio(old);
    if (queueRef.current !== old || jamRef.current || old.at(-1)?.id !== activeId.current) return;
    if (!picks.length) return toast("No more recommendations right now.");
    const ids = new Set(picks.map((s) => s.id));
    const list = [...old.filter((s) => !ids.has(s.id)), ...picks];
    queueRef.current = list;
    playSong(picks[0], list);
  }, [playSong, requestRadio, toast]);

  const advance = useCallback(
    (automatic: boolean) => {
      const a = audioRef.current;
      if (
        !automatic &&
        current && !current.id.startsWith("yt:") &&
        a &&
        !jamRef.current &&
        a.currentTime > 0 &&
        a.currentTime < 10 &&
        !a.ended
      )
        void fetch("/api/signals", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: current.id, action: "skip" }),
        }).catch(() => {});
      if (!current || queue.length === 0) return;
      if (!jamRef.current && (automatic || queue.length > 1 || autoplay)) tasteSession.finish(!automatic);
      const idx = queue.findIndex((s) => s.id === current.id);
      if (idx >= 0 && idx < queue.length - 1) {
        playSong(queue[idx + 1], queue);
      } else if (idx === queue.length - 1 && soundRef.current.repeatAll && !jamRef.current) {
        playSong(queue[0], queue);
      } else if (idx === queue.length - 1 && autoplay && !jamRef.current) {
        void extendRadio();
      }
    },
    [current, playSong, queue, autoplay, extendRadio],
  );

  const next = useCallback(() => advance(false), [advance]);
  const prev = useCallback(() => {
    if (!current || queue.length === 0) return;
    if ((audioRef.current?.currentTime ?? 0) > 3) {
      seek(0);
      return;
    }
    const idx = queue.findIndex((s) => s.id === current.id);
    if (idx > 0) playSong(queue[idx - 1], queue);
  }, [current, playSong, queue, seek]);

  const syncJamState = useCallback(
    (state: JamStateDTO) => {
      const a = ensureAudio();
      const j = jamRef.current;

      // host: mirror additions to the shared jam playlist into the local
      // queue so auto-advance flows through them
      if (j?.isHost) {
        const existing = new Set(queueRef.current.map((q) => q.id));
        const missing = state.queue.map((q) => q.song).filter((s) => !existing.has(s.id));
        if (missing.length) {
          const nq = [...queueRef.current, ...missing];
          queueRef.current = nq;
          setQueue(nq);
        }
        return;
      }

      const song = state.currentSong;
      if (!song) {
        if (!a.paused) a.pause();
        setIsPlaying(false);
        return;
      }
      if (current?.id !== song.id) {
        // different track in the jam — load it at the jam's position
        setCurrent(song);
        loadSong(song, state.isPlaying, state.positionNow);
        return;
      }
      // same track — drift correction (> 2s)
      if (Math.abs(a.currentTime - state.positionNow) > 2) {
        a.currentTime = state.positionNow;
        setPosition(state.positionNow);
      }
      if (state.isPlaying && a.paused) {
        a.play().catch(() => {
          if (a === audioRef.current && (a.paused || a.error)) setIsPlaying(false);
        });
        setIsPlaying(true);
      } else if (!state.isPlaying && !a.paused) {
        a.pause();
        setIsPlaying(false);
      }
    },
    [current, ensureAudio, loadSong],
  );

  const enterJam = useCallback((jamId: string, name: string, isHost: boolean) => {
    setJam({ jamId, name, isHost });
  }, []);

  const exitJam = useCallback(() => {
    setJam(null);
  }, []);

  const setVolume = useCallback(
    (v: number) => {
      const a = ensureAudio();
      desk.stopFade();
      volumeRef.current = v;
      a.volume = v;
      setVolumeState(v);
      if (v > 0 && muted) setMuted(false);
    },
    [ensureAudio, muted],
  );

  const toggleMute = useCallback(() => {
    const a = ensureAudio();
    desk.stopFade();
    a.volume = volumeRef.current;
    a.muted = !muted;
    setMuted(!muted);
  }, [ensureAudio, muted]);

  useEffect(() => {
    ensureAudio().loop = repeatOne && !jam;
  }, [repeatOne, jam, ensureAudio, current]);

  useEffect(() => {
    if (!current || jam) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        (e.target as HTMLElement)?.closest("input,textarea,select,button,a,[contenteditable]")
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) toggle();
      }
      if (e.shiftKey && e.key === "ArrowRight") next();
      if (e.shiftKey && e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, jam, toggle, next, prev]);

  useEffect(() => {
    if (!current || !("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
    const media = navigator.mediaSession;
    const src = mediaUrl(current.coverFileId);
    media.metadata = new MediaMetadata({
      title: current.title,
      artist: current.primaryArtist.name,
      artwork: src ? [{ src }] : [],
    });
    media.playbackState = isPlaying ? "playing" : "paused";
    const actions: MediaSessionAction[] = ["play", "pause", "nexttrack", "previoustrack", "seekto"];
    for (const action of actions)
      try {
        media.setActionHandler(action, (event) => {
          if (jam && !jam.isHost) return;
          if (action === "play" && ensureAudio().paused) toggle();
          if (action === "pause" && !ensureAudio().paused) toggle();
          if (action === "nexttrack" && !jam) next();
          if (action === "previoustrack" && !jam) prev();
          if (action === "seekto" && event.seekTime != null) seek(event.seekTime);
        });
      } catch {}
    return () => {
      for (const action of actions)
        try {
          media.setActionHandler(action, null);
        } catch {}
      media.metadata = null;
    };
  }, [current, isPlaying, jam, ensureAudio, toggle, prev, next, seek]);
  useEffect(() => {
    if (!current || !("mediaSession" in navigator)) return;
    const push = () => {
      const audio = audioRef.current;
      if (!audio) return;
      const total = playableDuration(audio.duration, current.durationSec);
      if (!Number.isFinite(total) || total <= 0) return;
      try {
        navigator.mediaSession.setPositionState({
          duration: total,
          playbackRate: audio.playbackRate || 1,
          position: Math.max(0, Math.min(audio.currentTime, total)),
        });
      } catch {}
    };
    push();
    if (!isPlaying) return;
    const timer = window.setInterval(push, 1000);
    return () => clearInterval(timer);
  }, [current, isPlaying, duration, sound.speed]);
  useEffect(() => {
    if (!current || current.id.startsWith("yt:") || jam || !queue.length) return;
    let disposed = false,
      busy = false;
    const audio = ensureAudio();
    const send = async () => {
      if (disposed || busy || (!isPlaying && document.hidden)) return;
      busy = true;
      try {
        const index = queue.findIndex((s) => s.id === current.id);
        const list = queue.slice(Math.max(0, index - 50)).slice(0, 500);
        const r = await fetch("/api/devices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: current.id,
            position: audio.currentTime,
            queue: list.filter(s=>!s.id.startsWith("yt:")).map((s) => s.id),
            name: navigator.platform || "Web browser",
            playing: !audio.paused,
          }),
        });
        if (!r.ok) return;
        const { command } = await r.json();
        if (disposed || audio !== audioRef.current) return;
        if (command === "next") next();
        if ((command === "play" && audio.paused) || (command === "pause" && !audio.paused)) toggle();
      } catch {
      } finally {
        busy = false;
      }
    };
    const first = setTimeout(send, 900);
    const timer = setInterval(send, isPlaying ? 8000 : 20000);
    return () => {
      disposed = true;
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [current, queue, jam, isPlaying, ensureAudio, next, toggle]);

  // The prepared element may have loaded metadata before it became active.
  // Re-sample when a stream gains a finite duration or a background tab resumes.
  useEffect(() => {
    if (!current) return;
    const audio = ensureAudio();
    const sync = () => {
      if (audio !== audioRef.current) return;
      setDuration(playableDuration(audio.duration, current.durationSec));
      setPosition(audio.currentTime);
    };
    const events = [
      "loadedmetadata",
      "durationchange",
      "seeking",
      "seeked",
      "playing",
      "pause",
      "ended",
    ];
    sync();
    for (const event of events) audio.addEventListener(event, sync);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      for (const event of events) audio.removeEventListener(event, sync);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [current, ensureAudio, setPosition]);

  useEffect(() => {
    if (!isPlaying || !current || buffering) return;
    const audio = ensureAudio();
    let timer: number | undefined;
    const update = () => {
      clearInterval(timer);
      if (!document.hidden)
        timer = window.setInterval(() => {
          if (audio === audioRef.current && !audio.paused) setPosition(audio.currentTime);
        }, 60);
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [isPlaying, current, buffering, ensureAudio, setPosition]);

  // audio element event wiring
  useEffect(() => {
    const a = ensureAudio();
    const onTime = () => {
      if (a !== audioRef.current) return;
      tasteSession.tick(a);
      setPosition(a.currentTime);
      const left = a.duration - a.currentTime;
      const incoming = desk.prepared;
      const fadeSeconds =
        soundRef.current.automix && soundRef.current.fade === 0 ? 4 : soundRef.current.fade;
      if (
        incoming &&
        incoming.readyState >= 3 &&
        !a.paused &&
        !a.loop &&
        !a.seeking &&
        !jamRef.current &&
        !sleepAfterTrackRef.current &&
        left > 0 &&
        left <= Math.min(fadeSeconds, a.duration / 2) &&
        incoming.getAttribute("src") ===
          playbackUrl(queue[queue.findIndex((s) => s.id === activeId.current) + 1])
      ) {
        if (activeId.current && !activeId.current.startsWith("yt:"))
          void fetch("/api/signals", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: activeId.current, action: "finish" }),
          }).catch(() => {});
        advance(true);
      }
    };

    const onEnd = () => {
      if (a !== audioRef.current) return;
      tasteSession.finish(false);
      lastCountedRef.current=null;
      if (activeId.current && !activeId.current.startsWith("yt:"))
        void fetch("/api/signals", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: activeId.current, action: "finish" }),
        }).catch(() => {});
      if (!jamRef.current) {
        if (sleepAfterTrackRef.current) {
          sleepAfterTrackRef.current = false;
          setSleepAfterTrack(false);
          a.pause();
          setIsPlaying(false);
          return;
        }
        // normal queue mode → auto-next
        next();
      } else if (jamRef.current.isHost) {
        // host: the local queue mirrors the shared jam playlist — keep it
        // flowing so participants ride along
        next();
      } else {
        setIsPlaying(false); // participant: wait for the host's next pick
      }
    };
    const onPlay = () => {
      if (a === audioRef.current) setIsPlaying(true);
    };
    const ready = () => {
      if (a !== audioRef.current) return;
      setBuffering(false);
      setVideoFallback(null);
      const id = activeId.current;
      if (id && !jamRef.current) tasteSession.start(id,a);
      if (id && startupRef.current?.id === id) {
        startupMsRef.current = Math.round(performance.now() - startupRef.current.at);
        startupRef.current = null;
      }
      if (!id || id === lastCountedRef.current) return;
      if (id.startsWith("yt:")) {
        // Only count actual audio playback, never a preload or a failed start.
        if (current?.id !== id) return;
        const track = {
          id,
          title: current.title.trim().slice(0, 300),
          artist: current.primaryArtist.name.slice(0, 300),
          duration: Math.min(86400, Math.max(0, Math.round(current.durationSec || 0))),
        };
        void fetch("/api/mobile", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "play", track }),
        }).catch(() => {});
      } else {
        void fetch(`/api/songs/${id}/play`, { method: "POST" }).catch(() => {});
      }
      lastCountedRef.current = id;
    };
    const waiting = () => {
      if (a !== audioRef.current) return;
      if (!a.paused) stallCountRef.current++;
      setBuffering(!a.paused);
    };
    const onPause = () => {
      if (a !== audioRef.current) return;
      desk.stopFade();
      a.volume = volumeRef.current;
      setBuffering(false);
      setIsPlaying(false);
    };
    let retries = 0;
    let timer: number | undefined;
    const retry = () => {
      if (a !== audioRef.current || !a.error || jamRef.current) return;
      const t = a.currentTime;
      a.load();
      a.currentTime = t;
      void a.play().catch(() => setIsPlaying(false));
    };
    const onError = () => {
      if (a !== audioRef.current) return;
      if (a.error?.code === 2 && retries++ < 2 && !jamRef.current) {
        timer = window.setTimeout(retry, 1200 * retries);
        return;
      }
      onPause();
      if (activeId.current?.startsWith("yt:")) {
        if (startupRef.current?.id === activeId.current) setVideoFallback(activeId.current);
        else toast("Audio unavailable. Open YouTube from the player or skip this track.", "error");
      } else toast("Couldn’t load this track. Press play to retry.", "error");
    };
    window.addEventListener("online", retry);
    if (!a.paused && a.readyState >= 3) ready();
    a.addEventListener("waiting", waiting);
    a.addEventListener("playing", ready);
    a.addEventListener("error", onError);
    a.addEventListener("timeupdate", onTime);

    a.addEventListener("ended", onEnd);
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", retry);
      a.removeEventListener("waiting", waiting);
      a.removeEventListener("playing", ready);
      a.removeEventListener("error", onError);
      a.removeEventListener("timeupdate", onTime);

      a.removeEventListener("ended", onEnd);
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onPause);
    };
  }, [ensureAudio, next, toast, desk, queue, current]);

  const getStats = useCallback((): PlaybackStats => {
    const audio = audioRef.current;
    const connection =
      (
        navigator as Navigator & {
          connection?: {
            effectiveType?: string;
            downlink?: number;
            rtt?: number;
            saveData?: boolean;
          };
        }
      ).connection ?? null;
    let bufferedAhead = 0;
    if (audio) {
      for (let i = 0; i < audio.buffered.length; i++) {
        if (audio.buffered.start(i) <= audio.currentTime && audio.buffered.end(i) >= audio.currentTime)
          bufferedAhead = Math.max(0, audio.buffered.end(i) - audio.currentTime);
      }
    }
    return {
      readyState: audio?.readyState ?? 0,
      networkState: audio?.networkState ?? 0,
      duration: playableDuration(audio?.duration ?? NaN, current?.durationSec),
      position: audio?.currentTime ?? 0,
      bufferedAhead,
      playbackRate: audio?.playbackRate ?? soundRef.current.speed,
      engine: desk.hasContext() ? "Web Audio" : "HTML audio",
      equalizer: !!(soundRef.current.bass || soundRef.current.mid || soundRef.current.treble),
      leveling: soundRef.current.level,
      skipSilence: soundRef.current.skipSilence,
      automix: soundRef.current.automix,
      stalls: stallCountRef.current,
      startupMs: startupMsRef.current,
      connection: connection
        ? {
            effectiveType: connection.effectiveType,
            downlink: connection.downlink,
            rtt: connection.rtt,
            saveData: connection.saveData,
          }
        : null,
    };
  }, [current, desk]);

  const value = useMemo<PlayerApi>(
    () => ({
      sound,
      tune,
      sleepUntil,
      sleep,
      sleepAfterTrack,
      toggleSleepAfterTrack,
      getStats,
      resumeQueue,
      current,
      queue,
      isPlaying,
      setUpcoming,
      shuffleUpcoming,
      repeatOne,
      toggleRepeat,
      buffering,
      videoFallback,
      enqueue,
      duration,
      volume,
      muted,
      jam,
      autoplay,
      toggleAutoplay,
      playSong,
      toggle,
      next,
      prev,
      seek,
      setVolume,
      toggleMute,
      enterJam,
      exitJam,
      syncJamState,
    }),
    [
      sound,
      tune,
      sleepUntil,
      sleep,
      resumeQueue,
      current,
      queue,
      isPlaying,
      setUpcoming,
      shuffleUpcoming,
      repeatOne,
      toggleRepeat,
      buffering,
      videoFallback,
      enqueue,
      duration,
      volume,
      muted,
      jam,
      autoplay,
      toggleAutoplay,
      playSong,
      toggle,
      next,
      prev,
      seek,
      setVolume,
      toggleMute,
      enterJam,
      exitJam,
      syncJamState,
    ],
  );

  return (
    <PlayerContext.Provider value={value}>
      <ClockContext.Provider value={clock}>{children}</ClockContext.Provider>
    </PlayerContext.Provider>
  );
}
