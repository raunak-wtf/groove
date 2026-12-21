"use client";

import { useEffect, useState, useRef } from "react";
import {
  SkipBack,
  SkipForward,
  Play,
  Pause,
  AudioLines,
  ListMusic,
  Captions,
  Shuffle,
  Repeat1,
  Infinity as Autoplay,
} from "lucide-react";
import type { SongDTO } from "@/lib/types";
import { usePlayer } from "./providers";
import { SeekBar } from "./seek-bar";
import { Artwork } from "./artwork";
import { Spinner } from "./skeletons";
import { mediaUrl } from "@/lib/utils";
import { warmStart } from "@/lib/media-cache";

export function Spotlight({
  tracks,
  openQueue,
  lyrics,
}: {
  tracks: SongDTO[];
  openQueue?: () => void;
  lyrics?: () => void;
}) {
  const player = usePlayer();
  const [index, setIndex] = useState(0);
  const expanded = !!openQueue;
  const song = expanded ? player.current : (tracks[index] ?? tracks[0]);
  const active = !!song && player.current?.id === song.id;
  const playing = active && player.isPlaying;
  useEffect(() => {
    if (expanded || player.current || !song) return;
    const timer = setTimeout(() => void warmStart(song.audioFileId), 600);
    return () => clearTimeout(timer);
  }, [song, expanded, player.current]);
  const banner = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = banner.current;
    if (!el) return;
    el.style.removeProperty("background-color");
    const img = el.querySelector("img");
    if (!img || !img.src.startsWith(location.origin + "/")) return;
    const repaint = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 6;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 6, 6);
        const pixels = ctx.getImageData(0, 0, 6, 6).data;
        const rgb = [0, 0, 0];
        for (let i = 0; i < pixels.length; i += 4) for (let c = 0; c < 3; c++) rgb[c] += pixels[i + c] / 36;
        el.style.backgroundColor =
          "color-mix(in srgb, var(--color-primary) 60%, rgb(" +
          rgb.map((n) => Math.round(n * 0.65)).join(" ") +
          "))";
      } catch {}
    };
    if (img.complete) repaint();
    img.addEventListener("load", repaint);
    return () => img.removeEventListener("load", repaint);
  }, [song?.coverFileId]);
  if (!song) return null;
  const advance = (step: number) => {
    if (expanded) return step > 0 ? player.next() : player.prev();
    setIndex((index + step + tracks.length) % tracks.length);
  };
  return (
    <section
      ref={banner}
      className={expanded ? "spotlight expanded" : "spotlight"}
      aria-label={expanded ? "Now playing" : "Featured tracks"}
    >
      {expanded && song.coverFileId && (
        <div
          aria-hidden
          className="art-wash"
          style={{ backgroundImage: "url(" + JSON.stringify(mediaUrl(song.coverFileId)) + ")" }}
        />
      )}
      <Artwork key={song.id} className="bloom" fileId={song.coverFileId} alt={song.title} />
      <div className="spot-copy">
        <div className="spot-label">
          {playing ? (
            <span className="meter">
              <i />
              <i />
              <i />
            </span>
          ) : (
            <AudioLines size={18} />
          )}
          {expanded ? "Now playing" : "On rotation"}
        </div>
        <h2 title={song.title}>{song.title}</h2>
        <p>{song.primaryArtist.name}</p>
        {expanded && <SeekBar key={song.id} />}
        <div className="spot-controls">
          <button
            className="main-play"
            aria-label={playing ? "Pause" : "Play"}
            onClick={() => (active ? player.toggle() : player.playSong(song, tracks))}
          >
            {active && player.buffering ? (
              <Spinner />
            ) : playing ? (
              <Pause fill="currentColor" />
            ) : (
              <Play fill="currentColor" />
            )}
            {!expanded && (playing ? "Pause" : "Play")}
          </button>
          {[-1, 1].map((step) => (
            <button
              key={step}
              aria-label={step < 0 ? "Previous track" : "Next track"}
              disabled={expanded ? !!player.jam : tracks.length < 2}
              onClick={() => advance(step)}
            >
              {step < 0 ? <SkipBack fill="currentColor" /> : <SkipForward fill="currentColor" />}
            </button>
          ))}
        </div>
        {expanded && (
          <>
            <div className="playback-options flex justify-between gap-1">
              {song.id.startsWith("yt:") ? (
                <a
                  className="chip"
                  target="_blank"
                  rel="noreferrer"
                  href={"https://www.youtube.com/watch?v=" + song.id.slice(3)}
                >
                  YouTube ↗
                </a>
              ) : (
                <button aria-label="Lyrics" onClick={lyrics}>
                  <Captions size={20} /> <span>Lyrics</span>
                </button>
              )}
              {!player.jam && (
                <>
                  <button
                    aria-label="Shuffle upcoming songs"
                    disabled={player.queue.findIndex((s) => s.id === song.id) >= player.queue.length - 2}
                    className="disabled:opacity-40"
                    onClick={player.shuffleUpcoming}
                  >
                    <Shuffle size={20} />
                  </button>
                  <button
                    aria-label="Repeat track"
                    aria-pressed={player.repeatOne}
                    className="aria-pressed:text-cream"
                    onClick={player.toggleRepeat}
                  >
                    <Repeat1 size={20} />
                  </button>
                  <button
                    aria-label="Autoplay"
                    aria-pressed={player.autoplay}
                    className="aria-pressed:text-cream"
                    onClick={player.toggleAutoplay}
                  >
                    <Autoplay size={20} />
                  </button>
                </>
              )}
              <button aria-label="Queue" onClick={openQueue}>
                <ListMusic size={20} /> <span>Queue</span>
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
