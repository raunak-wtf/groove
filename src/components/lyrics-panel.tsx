"use client";

import { X, Share2, Timer } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { usePlayer, usePosition, useToast } from "@/components/providers";
import { activeLineIndex, parseLyrics, type LyricLine } from "@/lib/lrc";
import { getLyrics, peekLyrics } from "@/lib/lyrics-cache";
import { useSession } from "@/lib/auth-client";
import { Artwork } from "./artwork";
import { cn, mediaUrl } from "@/lib/utils";

// Only the active line subscribes to the clock, so long songs stay cheap to
// scroll while every syllable fills with the karaoke sweep.
function KaraokeLine({
  line,
  nextTime,
  delay,
}: {
  line: LyricLine;
  nextTime: number | null;
  delay: number;
}) {
  const seconds = usePosition();
  const now = seconds - delay;
  if (line.words?.length) {
    return (
      <>
        {line.words.map((word, i) => {
          const end = line.words![i + 1]?.time ?? nextTime ?? word.time + 0.5;
          const progress = Math.max(
            0,
            Math.min(1, (now - word.time) / Math.max(0.12, end - word.time)),
          );
          return (
            <span
              key={i}
              data-sung={progress >= 1 ? "true" : undefined}
              className="lyric-word karaoke"
              style={{ "--fill": (progress * 100).toFixed(1) + "%" } as CSSProperties}
            >
              {word.text}
            </span>
          );
        })}
      </>
    );
  }
  const start = line.time ?? 0;
  const end = nextTime ?? start + 4;
  const progress =
    line.time == null ? 0 : Math.max(0, Math.min(1, (now - start) / Math.max(0.5, end - start)));
  return (
    <span className="karaoke" style={{ "--fill": (progress * 100).toFixed(1) + "%" } as CSSProperties}>
      {line.text || "♪"}
    </span>
  );
}

/** Subscribe to line changes so playback ticks do not re-render the lyric list. */
export function LyricsPanel({ onClose }: { onClose: () => void }) {
  const player = usePlayer();
  const { toast } = useToast();

  const song = player.current;
  const { data: session } = useSession();
  const key = "groove-lyric-delay:" + session?.user.id + ":" + song?.audioFileId;
  const [adjusting, setAdjusting] = useState(false);
  const [delay, setDelay] = useState(0);
  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(key));
      setDelay(Number.isFinite(saved) && Math.abs(saved) <= 30 ? saved : 0);
    } catch {
      setDelay(0);
    }
  }, [key]);
  function adjust(seconds: number) {
    const value = Math.min(30, Math.max(-30, seconds));
    setDelay(value);
    setFollowing(true);
    try {
      if (value) localStorage.setItem(key, String(value));
      else localStorage.removeItem(key);
    } catch {}
  }

  const [state, setState] = useState<"loading" | "ready" | "none" | "error">("loading");
  const [raw, setRaw] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);
  const [following, setFollowing] = useState(true);

  // lyrics are prefetched with the song — cached opens render instantly
  useEffect(() => {
    if (!song) return;
    let cancelled = false;

    const apply = (data: { lyrics: string | null } | null) => {
      if (cancelled) return;
      if (data?.lyrics) {
        setRaw(data.lyrics);

        setState("ready");
      } else {
        setRaw(null);
        setState(data ? "none" : "error");
      }
    };

    const cached = peekLyrics(song.id);
    if (cached) {
      apply(cached);
      return;
    }
    setState("loading");
    void getLyrics(song.id).then(apply);
    return () => {
      cancelled = true;
    };
  }, [song?.id]);

  const lines: LyricLine[] = useMemo(() => (raw ? parseLyrics(raw) : []), [raw]);
  const synced = lines.at(-1)?.time != null;

  const active = usePosition((seconds) =>
    synced && state === "ready" ? activeLineIndex(lines, seconds - delay) : -1,
  );
  const previous = useRef(-1);
  useEffect(() => {
    if (!following) {
      previous.current = -1;
      return;
    }
    const box = scrollRef.current;
    if (!box || !synced) return;
    const el = activeRef.current;
    const smooth =
      active >= 0 &&
      previous.current >= 0 &&
      Math.abs(active - previous.current) === 1 &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    previous.current = active;
    const center = (animate: boolean) => {
      const top = el ? el.offsetTop - (box.clientHeight - el.clientHeight) / 2 : 0;
      box.scrollTo({ top, behavior: animate ? "smooth" : "instant" });
    };
    center(smooth);
    if (typeof ResizeObserver === "undefined") return;
    let height = box.clientHeight;
    const observer = new ResizeObserver(() => {
      if (height !== box.clientHeight) {
        height = box.clientHeight;
        center(false);
      }
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [active, synced, following]);

  if (!song) return null;

  return (
    <div className="lyrics-screen fixed inset-x-0 top-0 z-[60] flex flex-col animate-[lyrics-in_.35s_ease] bg-panel/95 backdrop-blur">
      {song.coverFileId && (
        <div
          aria-hidden
          className="art-wash"
          style={{ backgroundImage: "url(" + JSON.stringify(mediaUrl(song.coverFileId)) + ")" }}
        />
      )}
      <div className="mx-auto flex w-full max-w-screen-2xl items-center gap-3 px-4 py-4">
        <Artwork fileId={song.coverFileId} alt="" className="size-11" rounded="rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-lg font-bold">{song.title}</span>
            {state === "ready" && (
              <span className="lyric-status flex shrink-0 items-center gap-1.5 rounded-full bg-cream/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-cream">
                <span className="h-1.5 w-1.5 animate-[groove-pulse_1.6s_ease-in-out_infinite] rounded-full bg-cream" />
                {synced ? "Synced" : "Plain text"}
              </span>
            )}
          </div>
          <div className="truncate text-sm text-midgrey">{song.primaryArtist.name}</div>
        </div>
        {synced && (
          <button
            className="rounded-full p-2 aria-pressed:bg-white/20"
            aria-label="Adjust lyrics timing"
            aria-pressed={adjusting}
            onClick={() => setAdjusting(!adjusting)}
          >
            <Timer size={20} />
          </button>
        )}
        {lines[active]?.text && (
          <button
            className="rounded-full p-2 hover:bg-white/10"
            aria-label="Share line"
            onClick={async () => {
              const text =
                "“" + lines[active].text + "” — " + song.title + " · " + song.primaryArtist.name;
              try {
                if (navigator.share) await navigator.share({ text });
                else {
                  await navigator.clipboard.writeText(text);
                  toast("Line copied");
                }
              } catch (e) {
                if ((e as Error).name !== "AbortError") toast("Couldn’t share this line", "error");
              }
            }}
          >
            <Share2 size={20} />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close lyrics"
          className="rounded-full bg-softwhite/5 p-2 text-midgrey transition-colors hover:text-softwhite"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {synced && adjusting && (
        <div className="lyric-adjust">
          <div className="flex items-center justify-center gap-2">
            <button disabled={delay <= -30} onClick={() => adjust(delay - 0.25)}>
              Earlier
            </button>
            <output aria-live="polite" className="tabular-nums w-20 text-center">
              {delay > 0 ? "+" : ""}
              {delay.toFixed(2)} s
            </output>
            <button disabled={delay >= 30} onClick={() => adjust(delay + 0.25)}>
              Later
            </button>
            <button onClick={() => adjust(0)}>Reset</button>
          </div>
          <p className="text-center text-xs text-mist mt-1">
            Adjust lyrics for this song on this device
          </p>
        </div>
      )}
      {synced && !following && state === "ready" && (
        <button
          className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full bg-cream px-5 py-3 font-bold text-ink"
          onClick={() => setFollowing(true)}
        >
          Follow lyrics
        </button>
      )}
      {/* body */}
      {state === "loading" && (
        <div className="flex flex-1 items-center justify-center text-sm text-midgrey">
          Loading lyrics…
        </div>
      )}

      {state === "error" && (
        <div
          role="status"
          className="flex flex-1 items-center justify-center px-6 text-center text-mist"
        >
          Lyrics couldn’t load. Reopen this panel to try again.
        </div>
      )}
      {state === "none" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
          <div className="text-lg font-semibold">No lyrics for this one yet</div>
          <div className="max-w-sm text-sm text-midgrey">
            No matching lyrics are available for this recording.
          </div>
        </div>
      )}

      {state === "ready" && (
        <div
          ref={scrollRef}
          onWheel={() => setFollowing(false)}
          onTouchMove={() => setFollowing(false)}
          className="lyric-scroll relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-6"
        >
          <div className={cn("mx-auto max-w-2xl", synced ? "timed-lines" : "plain-lines")}>
            {lines.map((line, i) => {
              const isActive = i === active;
              const isPast = synced && active >= 0 && i < active;
              return (
                <button
                  key={i}
                  ref={isActive ? activeRef : undefined}
                  type="button"
                  aria-current={isActive ? "true" : undefined}
                  disabled={!synced || line.time == null || !!(player.jam && !player.jam.isHost)}
                  onClick={() => {
                    if (line.time != null) {
                      player.seek(Math.max(0, line.time + delay));
                      setFollowing(true);
                    }
                  }}
                  className={cn(
                    "block w-full origin-left text-left",
                    "lyric-line",
                    synced ? "cursor-pointer py-1.5" : "cursor-default py-0.5",

                    isActive
                      ? "text-softwhite"
                      : isPast
                        ? "text-softwhite/50"
                        : synced
                          ? "text-softwhite/60"
                          : "text-softwhite",
                    synced && !isActive && "hover:text-softwhite/80",
                  )}
                >
                  {isActive && synced ? (
                    <KaraokeLine
                      line={line}
                      nextTime={lines[i + 1]?.time ?? null}
                      delay={delay}
                    />
                  ) : (
                    line.text || "♪"
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
