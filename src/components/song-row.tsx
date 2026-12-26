"use client";

import { ListPlus, ExternalLink, Heart, Pause, Play } from "lucide-react";
import Link from "next/link";
import { usePlayer, useToast } from "@/components/providers";
import { Artwork } from "@/components/artwork";
import { SongContextMenu } from "@/components/song-context-menu";
import { cn, formatCount, formatDuration } from "@/lib/utils";
import type { SongDTO } from "@/lib/types";
import { api } from "@/lib/client";
import { armWarmup, cancelWarmup } from "@/lib/media-cache";
import { prefetchSong } from "@/lib/song-cache";
import { useState } from "react";

/** One track row in a list — click to play, heart to like. */
export function SongRow({
  song,
  queue,
  index,
  showPlays = true,
  onPlay,
  onLike,
  compact = false,
  playlistId,
  onSongRemoved,
}: {
  song: SongDTO;
  queue?: SongDTO[];
  index?: number;
  showPlays?: boolean;
  onPlay?: () => void;
  onLike?: (song: SongDTO) => void;
  compact?: boolean;
  playlistId?: string;
  onSongRemoved?: () => void;
}) {
  const player = usePlayer();
  const { toast } = useToast();
  const [liking, setLiking] = useState(false);
  const isCurrent = player.current?.id === song.id;
  const isPlayingThis = isCurrent && player.isPlaying;

  if (song.id.startsWith("yt:"))
    return (
      <div
        className={cn(
          "flex items-center gap-3 rounded-2xl p-2 hover:bg-softwhite/5",
          isCurrent && "bg-softwhite/8",
        )}
      >
        <button
          className="flex flex-1 min-w-0 items-center gap-3 text-left"
          aria-label={(isPlayingThis ? "Pause " : "Play ") + song.title}
          disabled={!!player.jam}
          onClick={() => { if (isCurrent) player.toggle(); else { onPlay?.(); player.playSong(song,queue); } }}
        >
          <Artwork fileId={song.coverFileId} alt="" rounded="rounded-xl" className="size-13 shrink-0" />
          <span className="min-w-0">
            <span className={cn("block truncate font-semibold", isCurrent && "text-cream")}>
              {song.title}
            </span>
            <span className="block truncate text-sm text-midgrey">{song.primaryArtist.name} · YouTube</span>
          </span>
        </button>
        <span className="hidden sm:block text-sm text-midgrey">
          {song.durationSec > 0 && formatDuration(song.durationSec)}
        </span>
        <button
          disabled={!!player.jam}
          className="p-2"
          aria-label="Add to queue"
          onClick={() => player.enqueue(song)}
        >
          <ListPlus size={19} />
        </button>
        <a
          className="p-2"
          aria-label="Open on YouTube"
          href={"https://www.youtube.com/watch?v=" + song.id.slice(3)}
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink size={17} />
        </a>
      </div>
    );

  const like = async () => {
    if (liking) return;
    setLiking(true);
    try {
      if (song.liked) {
        await api(`/api/songs/${song.id}/like`, { method: "DELETE" });
        song.liked = false;
      } else {
        await api(`/api/songs/${song.id}/like`, { method: "PUT" });
        song.liked = true;
      }
      onLike?.(song);
    } catch {
      toast("Couldn’t update liked songs.", "error");
    } finally {
      setLiking(false);
    }
  };

  return (
    <div
      className={cn(
        "group flex items-center gap-3 rounded-2xl px-2 py-2 transition-colors hover:bg-softwhite/5",
        isCurrent && "bg-softwhite/8",
      )}
      onMouseLeave={cancelWarmup}
      onMouseEnter={() => {
        armWarmup(song.audioFileId);
        prefetchSong(song.id);
      }}
    >
      <button
        type="button"
        onClick={() =>
          isPlayingThis
            ? player.toggle()
            : player.playSong(
                song,
                player.jam ? queue?.filter((s) => !s.id.startsWith("yt:")) : (queue ?? [song]),
              )
        }
        className="relative shrink-0 cursor-pointer"
        aria-label={isPlayingThis ? `Pause ${song.title}` : `Play ${song.title}`}
      >
        <Artwork
          fileId={song.coverFileId}
          alt={song.title}
          className={compact ? "h-11 w-11" : "h-13 w-13"}
          rounded="rounded-xl"
        />
        <span
          className={cn(
            "absolute inset-0 flex items-center justify-center rounded-xl bg-ink/45 opacity-0 transition-opacity group-hover:opacity-100",
            isPlayingThis && "opacity-100",
          )}
        >
          {isPlayingThis ? (
            <Pause className="h-5 w-5 text-cream" fill="currentColor" />
          ) : (
            <Play className="h-5 w-5 text-cream" fill="currentColor" />
          )}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <Link
          href={`/track/${song.id}`}
          className={cn("block truncate font-semibold hover:underline", isCurrent && "text-cream")}
        >
          {song.title}
        </Link>
        <div className="truncate text-sm text-midgrey">
          {song.artists
            .map((a) => (
              <Link key={a.id} href={`/artists/${a.id}`} className="hover:text-cream hover:underline">
                {a.name}
              </Link>
            ))
            .reduce<React.ReactNode[]>((acc, el, i) => (i === 0 ? [el] : [...acc, ", ", el]), [])}
        </div>
      </div>

      {showPlays && !compact && (
        <span className="hidden w-20 text-right text-sm text-midgrey sm:block">
          {formatCount(song.plays)} plays
        </span>
      )}
      <span className="hidden sm:block w-12 text-right text-sm text-midgrey tabular-nums">
        {formatDuration(song.durationSec)}
      </span>
      <button
        type="button"
        onClick={like}
        disabled={liking}
        aria-label={song.liked ? "Unlike" : "Like"}
        className={cn(
          "shrink-0 rounded-full p-2 transition-colors",
          song.liked ? "text-cream" : "text-midgrey hover:text-cream",
        )}
      >
        <Heart className="h-4 w-4" fill={song.liked ? "currentColor" : "none"} />
      </button>
      <div className="shrink-0">
        <SongContextMenu song={song} playlistId={playlistId} onSongRemoved={onSongRemoved} />
      </div>
    </div>
  );
}
