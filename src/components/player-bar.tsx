"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ExternalLink,
  ListMusic,
  ChevronDown,
  Captions,
  Heart,
  Infinity as InfinityIcon,
  Radio,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  Pause,
  Play,
} from "lucide-react";
import { useEffect, useState, useRef } from "react";
import { Artwork } from "@/components/artwork";
import dynamic from "next/dynamic";
const LyricsPanel = dynamic(() => import("./lyrics-panel").then((m) => m.LyricsPanel));
const QueuePanel = dynamic(() => import("./queue-panel").then((m) => m.QueuePanel));
import { usePlayer, useToast } from "@/components/providers";
import { api } from "@/lib/client";
import { SoundControls } from "./sound-controls";
import { SlidersHorizontal } from "lucide-react";
import { SeekBar } from "./seek-bar";
import { Spinner } from "./skeletons";
import { Spotlight } from "./spotlight";
import { cn } from "@/lib/utils";

/** Global bottom player bar — works in normal and Jam mode. */
export function PlayerBar() {
  const player = usePlayer();
  const { toast } = useToast();
  const [panel, setPanel] = useState<"queue" | "playing" | "sound" | "video" | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (panel === "playing" || panel === "sound" || panel === "video") dialog.current?.showModal();
    else dialog.current?.close();
  }, [panel]);
  const [showLyrics, setShowLyrics] = useState(false);

  useEffect(() => {
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        setShowLyrics(false);
        setPanel(null);
      }
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, []);
  const path = usePathname();
  useEffect(() => {
    setShowLyrics(false);
    setPanel(null);
  }, [path]);
  const song = player.current;
  useEffect(() => {
    if (player.videoFallback && player.videoFallback === song?.id && !player.isPlaying) {
      setShowLyrics(false);
      setPanel("video");
    } else setPanel((previous) => (previous === "video" ? null : previous));
  }, [player.videoFallback, song?.id, player.isPlaying]);
  // like state for the current song
  const [liked, setLiked] = useState(false);
  useEffect(() => {
    setLiked(!!song?.liked);
  }, [song?.id, song?.liked]);

  const toggleLike = async () => {
    if (!song) return;
    try {
      if (liked) {
        await api(`/api/songs/${song.id}/like`, { method: "DELETE" });
        setLiked(false);
      } else {
        await api(`/api/songs/${song.id}/like`, { method: "PUT" });
        setLiked(true);
      }
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const touch = useRef<{ x: number; y: number } | null>(null);
  if (!song) return null;
  return (
    <div
      className="player-dock"
      onTouchStart={(e) => {
        const item = e.touches[0];
        touch.current =
          e.touches.length !== 1 ||
          (e.target as HTMLElement).closest("input,.queue-panel,.lyrics-screen,.sound-sheet")
            ? null
            : { x: item.clientX, y: item.clientY };
      }}
      onTouchCancel={() => {
        touch.current = null;
      }}
      onTouchEnd={(e) => {
        const start = touch.current;
        touch.current = null;
        if (!start) return;
        const x = e.changedTouches[0].clientX - start.x,
          y = e.changedTouches[0].clientY - start.y;
        if (Math.max(Math.abs(x), Math.abs(y)) < 65) return;
        if (Math.abs(y) > Math.abs(x)) {
          setShowLyrics(false);
          setPanel(y < 0 ? "playing" : null);
        } else if (!player.jam) {
          if (x < 0) player.next();
          else player.prev();
        }
        if (player.sound.haptics) navigator.vibrate?.(12);
      }}
    >
      <div className="mx-auto flex max-w-screen-2xl items-center gap-3 px-3 py-2.5 sm:gap-4 sm:px-4">
        {/* Track info */}
        <div className="flex min-w-0 flex-1 items-center gap-3 lg:w-64 lg:flex-none">
          <button
            aria-label="Open now playing"
            onClick={() => {
              setShowLyrics(false);
              setPanel("playing");
            }}
            className="shrink-0"
          >
            <Artwork fileId={song.coverFileId} alt={song.title} className="h-11 w-11" rounded="rounded-xl" />
          </button>
          <div className="min-w-0">
            <button
              onClick={() => {
                setShowLyrics(false);
                setPanel("playing");
              }}
              className="block max-w-full truncate text-sm font-semibold hover:underline"
            >
              {song.title}
            </button>
            <Link
              href={song.id.startsWith("yt:") ? "/search" : `/artists/${song.primaryArtist.id}`}
              className="block truncate text-xs text-midgrey"
            >
              {song.primaryArtist.name}
            </Link>
          </div>
          {song.id.startsWith("yt:") ? (
            <a
              href={"https://www.youtube.com/watch?v=" + song.id.slice(3)}
              target="_blank"
              rel="noreferrer"
              className="p-2"
              aria-label="Open on YouTube"
            >
              <ExternalLink size={18} />
            </a>
          ) : (
            <button
              type="button"
              onClick={toggleLike}
              aria-label={liked ? "Unlike" : "Like"}
              className={cn(
                "ml-1 shrink-0 rounded-full p-1.5",
                liked ? "text-cream" : "text-midgrey hover:text-softwhite",
              )}
            >
              <Heart className="h-4 w-4" fill={liked ? "currentColor" : "none"} />
            </button>
          )}
        </div>

        {/* Controls + progress */}
        <div className="flex flex-col items-center gap-1 md:flex-1">
          <div className="flex items-center gap-2 sm:gap-4">
            <button
              type="button"
              onClick={player.prev}
              aria-label="Previous"
              disabled={!song || !!player.jam}
              className="rounded-full p-1.5 text-midgrey transition-colors hover:text-softwhite disabled:opacity-30"
            >
              <SkipBack className="h-5 w-5" fill="currentColor" />
            </button>
            <button
              type="button"
              onClick={player.toggle}
              aria-label={player.isPlaying ? "Pause" : "Play"}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-cream text-ink transition-transform hover:scale-105"
            >
              {player.buffering ? (
                <Spinner />
              ) : player.isPlaying ? (
                <Pause className="h-5 w-5" fill="currentColor" />
              ) : (
                <Play className="ml-0.5 h-5 w-5" fill="currentColor" />
              )}
            </button>
            <button
              type="button"
              onClick={player.next}
              aria-label="Next"
              disabled={!song || !!player.jam}
              className="rounded-full p-1.5 text-midgrey transition-colors hover:text-softwhite disabled:opacity-30"
            >
              <SkipForward className="h-5 w-5" fill="currentColor" />
            </button>
          </div>
          <SeekBar key={song.id} />
        </div>

        {/* Right side: lyrics, autoplay, jam status + volume */}
        <div className="dock-tools flex items-center justify-end gap-2 lg:w-64">
          <button
            className="p-1.5"
            aria-label="Queue"
            aria-expanded={panel === "queue"}
            onClick={() => {
              setShowLyrics(false);
              setPanel(panel === "queue" ? null : "queue");
            }}
          >
            <ListMusic size={20} />
          </button>
          <button
            type="button"
            aria-expanded={showLyrics}
            onClick={() => {
              setPanel(null);
              setShowLyrics(!showLyrics);
            }}
            aria-label="Show lyrics"
            disabled={!song || song.id.startsWith("yt:")}
            className={cn(
              "rounded-full p-1.5 transition-colors hover:text-softwhite disabled:opacity-30",
              song?.hasLyrics ? "text-cream" : "text-midgrey",
            )}
          >
            <Captions className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={player.toggleAutoplay}
            aria-label={player.autoplay ? "Autoplay on" : "Autoplay off"}
            title={
              player.autoplay
                ? "Autoplay on — when the queue ends, Groove keeps playing songs like your taste"
                : "Autoplay off — playback stops at the end of the queue"
            }
            className={cn(
              "rounded-full p-1.5 transition-colors",
              player.autoplay ? "text-cream" : "text-midgrey hover:text-softwhite",
            )}
          >
            <InfinityIcon className="h-5 w-5" />
          </button>
          {player.jam && (
            <span
              className="flex items-center gap-1.5 rounded-full bg-brand px-2.5 py-1 text-xs font-bold text-softwhite"
              title={
                player.jam.isHost
                  ? "You're hosting this jam — playback controls everyone"
                  : "Listening in a jam — the host controls playback"
              }
            >
              {player.jam.isHost ? <Radio className="h-3.5 w-3.5" /> : <ListMusic className="h-3.5 w-3.5" />}
              <span className="hidden max-w-24 truncate sm:block">{player.jam.name}</span>
              <span className="h-1.5 w-1.5 rounded-full bg-cream groove-pulse" />
            </span>
          )}
          <button
            type="button"
            onClick={player.toggleMute}
            aria-label={player.muted ? "Unmute" : "Mute"}
            className="hidden rounded-full p-1.5 text-midgrey hover:text-softwhite sm:block"
          >
            {player.muted || player.volume === 0 ? (
              <VolumeX className="h-5 w-5" />
            ) : player.volume < 0.5 ? (
              <Volume1 className="h-5 w-5" />
            ) : (
              <Volume2 className="h-5 w-5" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={player.muted ? 0 : player.volume}
            aria-label="Volume"
            onChange={(e) => player.setVolume(Number(e.target.value))}
            className="hidden w-20 sm:block"
          />
        </div>
      </div>

      {showLyrics && !song.id.startsWith("yt:") && (
        <LyricsPanel key={song.id} onClose={() => setShowLyrics(false)} />
      )}

      {panel === "queue" && <QueuePanel close={() => setPanel(null)} />}
      <dialog
        ref={dialog}
        className="player-dialog"
        aria-label={panel === "sound" ? "Sound settings" : "Now playing"}
        onCancel={() => setPanel(null)}
      >
        <button
          className="absolute top-4 right-4 z-10 rounded-full bg-panel/30 p-2"
          aria-label="Close"
          onClick={() => setPanel(null)}
        >
          <ChevronDown />
        </button>
        {panel === "video" && song.id === player.videoFallback && (
          <div className="mx-auto max-w-2xl space-y-5 px-5 pt-16">
            <h2 className="text-2xl font-bold">{song.title}</h2>
            <p>YouTube player</p>
            <iframe
              className="aspect-video w-full rounded-3xl border-0"
              title={song.title}
              src={"https://www.youtube-nocookie.com/embed/" + song.id.slice(3) + "?autoplay=1&playsinline=1"}
              referrerPolicy="strict-origin-when-cross-origin"
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
            />
            <div className="flex gap-3">
              <a
                className="chip"
                href={"https://www.youtube.com/watch?v=" + song.id.slice(3)}
                target="_blank"
                rel="noreferrer"
              >
                Open YouTube
              </a>
              <button
                className="chip primary"
                onClick={() => {
                  setPanel(null);
                  player.next();
                }}
              >
                Skip track
              </button>
            </div>
          </div>
        )}
        {panel === "sound" && (
          <div className="sound-sheet pt-10">
            <SoundControls />
            <button className="chip m-4" onClick={() => setPanel("playing")}>
              Back to track
            </button>
          </div>
        )}
        {panel === "playing" && (
          <button
            className="absolute left-4 top-4 z-10 rounded-full bg-panel/40 p-2"
            aria-label="Sound settings"
            onClick={() => setPanel("sound")}
          >
            <SlidersHorizontal />
          </button>
        )}
        {panel === "playing" && (
          <Spotlight
            tracks={player.queue}
            openQueue={() => {
              setShowLyrics(false);
              setPanel("queue");
            }}
            lyrics={() => {
              setPanel(null);
              setShowLyrics(true);
            }}
          />
        )}
      </dialog>
    </div>
  );
}
