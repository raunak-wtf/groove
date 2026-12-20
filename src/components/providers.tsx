"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { JamStateDTO, SongDTO } from "@/lib/types";
import { AudioDesk, defaults, type Sound } from "@/lib/audio-desk";
import { mediaUrl } from "@/lib/utils";
import { warmStart } from "@/lib/media-cache";
import { getLyrics } from "@/lib/lyrics-cache";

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

export interface PlayerApi {
  sound:Sound;
  tune:(patch:Partial<Sound>)=>void;
  sleepUntil:number;
  sleep:(minutes:number)=>void;
  resumeQueue:(songs:SongDTO[],id:string,seconds:number)=>void;
  current: SongDTO | null;
  queue: SongDTO[];
  isPlaying: boolean;
  enqueue: (song: SongDTO, next?: boolean) => void;
  buffering: boolean;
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

const ClockContext = createContext(0);
export function usePosition() {
  return useContext(ClockContext);
}

const PlayerContext = createContext<PlayerApi | null>(null);

export function usePlayer() {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error("usePlayer must be used inside PlayerProvider");
  return ctx;
}

export function PlayerProvider({ children, userId }: { children: ReactNode; userId: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [desk]=useState(()=>new AudioDesk());
  const [sound,setSound]=useState(defaults);
  const soundRef=useRef(defaults);
  const volumeRef=useRef(.9);
  const [sleepUntil,setSleepUntil]=useState(0);
  const sleep=useCallback((minutes:number)=>setSleepUntil(minutes>0?Date.now()+minutes*60000:0),[]);
  const [current, setCurrent] = useState<SongDTO | null>(null);
  const [queue, setQueue] = useState<SongDTO[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const { toast } = useToast();
  const [repeatOne, setRepeatOne] = useState(false);
  const toggleRepeat = useCallback(() => setRepeatOne((old) => !old), []);
  const [buffering, setBuffering] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.9);
  const [muted, setMuted] = useState(false);
  const [jam, setJam] = useState<PlayerApi["jam"]>(null);
  const [autoplay, setAutoplay] = useState(true);

  const jamRef = useRef<PlayerApi["jam"]>(null);
  const lastCountedRef = useRef<string | null>(null);
  const queueRef = useRef<SongDTO[]>([]);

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
    if (!audio || jam || repeatOne || !current || !isPlaying || sound.saver || !sound.gapless ||
        (navigator as Navigator & {connection?:{saveData:boolean}}).connection?.saveData) return;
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
          desk.prepare(`/api/cdn/files/${nextSong.audioFileId}`);
          break;
        }
        if (!warmed && ranges.end(i) - audio.currentTime > 15) {
          warmed = true;
          void warmStart(nextSong.audioFileId);
        }
      }
    };
    audio.addEventListener("timeupdate", warmNext);
    return () => audio.removeEventListener("timeupdate", warmNext);
  }, [current, queue, jam, isPlaying, repeatOne,sound,desk]);

  /* Lyrics ride along with the song — current + 2 ahead, so opening the
     lyrics panel is always instant (cache-first, one fetch per song ever). */
  useEffect(() => {
    if (!current) return;
    void getLyrics(current.id);
    if (jam) return;
    const idx = queue.findIndex((s) => s.id === current.id);
    for (const s of queue.slice(idx + 1, idx + 3)) void getLyrics(s.id);
  }, [current, queue, jam]);

  const ensureAudio = useCallback(() => {
    if (!audioRef.current) {
      const a = new Audio();
      a.preload = "auto";
      a.volume = 0.9;
      audioRef.current = a;
    }
    return audioRef.current;
  }, []);

  const tune=useCallback((patch:Partial<Sound>)=>{
    const settings={...soundRef.current,...patch};
    soundRef.current=settings;
    setSound(settings);
    if(settings.saver||!settings.gapless)desk.discard();
    document.documentElement.dataset.theme=settings.theme;
    try{localStorage.setItem("groove-sound",JSON.stringify(settings));}catch{}
    try{desk.configure(ensureAudio(),settings)}catch{toast("Audio effects unavailable on this browser.","error")}
  },[desk,ensureAudio,toast]);
  useEffect(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem("groove-sound")??"{}");
      soundRef.current={...defaults,...saved};
      setSound(soundRef.current);
      document.documentElement.dataset.theme=soundRef.current.theme;
    }catch{}
    return ()=>desk.dispose();
  },[desk]);
  useEffect(()=>{
    if(!sleepUntil)return;
    const timer=setTimeout(()=>{
      if(!jamRef.current)ensureAudio().pause();
      setSleepUntil(0);
    },Math.max(0,sleepUntil-Date.now()));
    return ()=>clearTimeout(timer);
  },[sleepUntil,ensureAudio]);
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
          audio.src = `/api/cdn/files/${track.audioFileId}`;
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
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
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
      const remaining=old.duration-old.currentTime;
      const settings=soundRef.current;
      const a=desk.advance(old,`/api/cdn/files/${song.audioFileId}`,
        !jamRef.current&&remaining>0&&remaining<=settings.fade+.1&&settings.fade>0?remaining:0,volumeRef.current);
      audioRef.current=a;
      if(old!==a)setDuration(a.duration||song.durationSec);
      if(autoplay)desk.configure(a,settings);
      activeId.current = song.id;
      a.preload = "auto";
      const src = `/api/cdn/files/${song.audioFileId}`;
      if (a.getAttribute("src") !== src || a.error) {
        setDuration(0);
        a.src = src;
      }
      // Before metadata loads this sets the default playback start position.
      a.currentTime = startAt;
      setCurrent(song);
      setPosition(startAt);
      if (autoplay) {
        a.play().catch(() => {
          if (a.paused || a.error) setIsPlaying(false);
        });
        setIsPlaying(true);
      } else {
        a.pause();
        setIsPlaying(false);
      }
    },
    [ensureAudio,desk],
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

  const resumeQueue=useCallback((songs:SongDTO[],id:string,seconds:number)=>{
    const track=songs.find(s=>s.id===id);
    if(!track||jamRef.current)return;
    setQueue(songs);loadSong(track,true,seconds);
  },[loadSong]);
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
    if (a.error) return loadSong(current, true);
    if (a.paused) {
      desk.configure(a,soundRef.current);
      a.play().catch(() => {
        if (a.paused || a.error) setIsPlaying(false);
      });
      setIsPlaying(true);
      if (j?.isHost) void postControl({ isPlaying: true, positionSec: a.currentTime });
    } else {
      a.pause();
      setIsPlaying(false);
      if (j?.isHost) void postControl({ isPlaying: false, positionSec: a.currentTime });
    }
  }, [current, ensureAudio, loadSong, postControl, queue]);

  const seek = useCallback(
    (sec: number) => {
      const a = ensureAudio();
      a.currentTime = sec;
      setPosition(sec);
      if (jamRef.current?.isHost) {
        void postControl({ isPlaying: !a.paused, positionSec: sec });
      }
    },
    [ensureAudio, postControl],
  );

  // Prepare radio before the final track ends. The request belongs to this
  // exact queue, so late results cannot overwrite a manual edit or a new play.
  const radio = useRef<{ list: SongDTO[]; result: Promise<SongDTO[]> } | null>(null);
  const requestRadio = useCallback((list: SongDTO[]) => {
    if (radio.current?.list === list) return radio.current.result;
    const ids = list.slice(-100).map((s) => s.id);
    const params = new URLSearchParams({ limit: "10", exclude: ids.join(","), seed: ids.at(-1) ?? "" });
    const result = fetch("/api/recommendations?" + params)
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
    if (!current || !autoplay || !isPlaying || jam || repeatOne || queue.at(-1)?.id !== current.id)
      return;
    let stopped = false;
    const timer = setTimeout(() => {
      void requestRadio(queue).then((songs) => {
        if (!stopped && songs[0]) void warmStart(songs[0].audioFileId);
      });
    }, 3500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [autoplay, current, isPlaying, jam, repeatOne, queue, requestRadio]);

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

  const next = useCallback(() => {
    const a=audioRef.current;
    if(current && a && !jamRef.current && a.currentTime>0 && a.currentTime<10 && !a.ended)
      void fetch("/api/signals",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:current.id,action:"skip"})}).catch(()=>{});
    if (!current || queue.length === 0) return;
    const idx = queue.findIndex((s) => s.id === current.id);
    if (idx >= 0 && idx < queue.length - 1) {
      playSong(queue[idx + 1], queue);
    } else if(idx===queue.length-1&&soundRef.current.repeatAll&&!jamRef.current){
      playSong(queue[0],queue);
    } else if (idx === queue.length - 1 && autoplay && !jamRef.current) {
      void extendRadio();
    }
  }, [current, playSong, queue, autoplay, extendRadio]);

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
          if (a.paused || a.error) setIsPlaying(false);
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
      desk.stopFade();volumeRef.current=v;
      a.volume = v;
      setVolumeState(v);
      if (v > 0 && muted) setMuted(false);
    },
    [ensureAudio, muted],
  );

  const toggleMute = useCallback(() => {
    const a = ensureAudio();
    desk.stopFade();a.volume=volumeRef.current;
    a.muted = !muted;
    setMuted(!muted);
  }, [ensureAudio, muted]);

  useEffect(() => {
    ensureAudio().loop = repeatOne && !jam;
  }, [repeatOne, jam, ensureAudio,current]);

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

  useEffect(()=>{
    if(!current||!("mediaSession" in navigator))return;
    const media=navigator.mediaSession;
    const src=mediaUrl(current.coverFileId);
    media.metadata=new MediaMetadata({title:current.title,artist:current.primaryArtist.name,artwork:src?[{src}]:[]});
    media.playbackState=isPlaying?"playing":"paused";
    const actions:MediaSessionAction[]=["play","pause","nexttrack","previoustrack","seekto"];
    for(const action of actions)try{
      media.setActionHandler(action,event=>{
        if(jam&&!jam.isHost)return;
        if(action==="play"&&ensureAudio().paused)toggle();
        if(action==="pause"&&!ensureAudio().paused)toggle();
        if(action==="nexttrack"&&!jam)next();
        if(action==="previoustrack"&&!jam)prev();
        if(action==="seekto"&&event.seekTime!=null)seek(event.seekTime);
      });
    }catch{}
    return ()=>{for(const action of actions)try{media.setActionHandler(action,null)}catch{};media.metadata=null;};
  },[current,isPlaying,jam,ensureAudio,toggle,prev,next,seek]);
  useEffect(()=>{
    if(!current||jam||!queue.length)return;
    let disposed=false, busy=false;
    const audio=ensureAudio();
    const send=async()=>{
      if(disposed||busy||(!isPlaying&&document.hidden))return;
      busy=true;
      try{
        const index=queue.findIndex(s=>s.id===current.id);
        const list=queue.slice(Math.max(0,index-50)).slice(0,500);
        const r=await fetch("/api/devices",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
          id:current.id,position:audio.currentTime,queue:list.map(s=>s.id),name:navigator.platform||"Web browser",playing:!audio.paused
        })});
        if(!r.ok)return;
        const {command}=await r.json();
        if(disposed||audio!==audioRef.current)return;
        if(command==="next")next();
        if((command==="play"&&audio.paused)||(command==="pause"&&!audio.paused))toggle();
      }catch{}finally{busy=false}
    };
    const first=setTimeout(send,900);
    const timer=setInterval(send,isPlaying?8000:20000);
    return()=>{disposed=true;clearInterval(timer);clearTimeout(first)};
  },[current,queue,jam,isPlaying,ensureAudio,next,toggle]);

  // audio element event wiring
  useEffect(() => {
    const a = ensureAudio();
    const onTime = () => {
      if(a!==audioRef.current)return;
      setPosition(a.currentTime);
      const left=a.duration-a.currentTime;
      const incoming=desk.prepared;
      if(incoming && incoming.readyState>=3 && !a.paused && !a.loop && !a.seeking && !jamRef.current &&
        left>0 && left<=Math.min(soundRef.current.fade,a.duration/2) &&
        incoming.getAttribute("src")===`/api/cdn/files/${queue[queue.findIndex(s=>s.id===activeId.current)+1]?.audioFileId}`) next();
    };
    const onMeta = () => setDuration(a.duration || 0);
    const onEnd = () => {
      if(a!==audioRef.current)return;
      if(activeId.current)void fetch("/api/signals",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:activeId.current,action:"finish"})}).catch(()=>{});
      if (!jamRef.current) {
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
    const onPlay = () => setIsPlaying(true);
    const ready = () => {
      setBuffering(false);
      const id = activeId.current;
      if (id && id !== lastCountedRef.current) {
        lastCountedRef.current = id;
        fetch(`/api/songs/${id}/play`, { method: "POST" }).catch(() => {});
      }
    };
    const waiting = () => setBuffering(!a.paused);
    const onPause = () => {
      if(a!==audioRef.current)return;
      setBuffering(false);
      setIsPlaying(false);
    };
    let retries=0;
    let timer:number|undefined;
    const retry=()=>{
      if(a!==audioRef.current||!a.error||jamRef.current)return;
      const t=a.currentTime;
      a.load();a.currentTime=t;
      void a.play().catch(()=>setIsPlaying(false));
    };
    const onError = () => {
      if(a.error?.code===2&&retries++<2&&!jamRef.current){
        timer=window.setTimeout(retry,1200*retries);return;
      }
      onPause();
      toast("Couldn’t load this track. Press play to retry.", "error");
    };
    window.addEventListener("online",retry);
    if(!a.paused && a.readyState>=3)ready();
    a.addEventListener("waiting", waiting);
    a.addEventListener("playing", ready);
    a.addEventListener("error", onError);
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("ended", onEnd);
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online",retry);
      a.removeEventListener("waiting", waiting);
      a.removeEventListener("playing", ready);
      a.removeEventListener("error", onError);
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("loadedmetadata", onMeta);
      a.removeEventListener("ended", onEnd);
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onPause);
    };
  }, [ensureAudio, next, toast,desk,queue,current]);

  const value = useMemo<PlayerApi>(
    () => ({
      sound,tune,sleepUntil,sleep,resumeQueue,
      current,
      queue,
      isPlaying,
      setUpcoming,
      shuffleUpcoming,
      repeatOne,
      toggleRepeat,
      buffering,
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
      sound,tune,sleepUntil,sleep,resumeQueue,
      current,
      queue,
      isPlaying,
      setUpcoming,
      shuffleUpcoming,
      repeatOne,
      toggleRepeat,
      buffering,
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
      <ClockContext.Provider value={position}>{children}</ClockContext.Provider>
    </PlayerContext.Provider>
  );
}
