"use client";

import { useRef, useState, type CSSProperties } from "react";
import { usePlayer, usePosition } from "./providers";
import { formatDuration } from "@/lib/utils";
import { playableDuration } from "@/lib/playback-clock";

export function SeekBar() {
  const { current, duration, seek, isPlaying, buffering, jam } = usePlayer();
  const position = usePosition();
  const [drag, setDrag] = useState<number | null>(null);
  const pointer = useRef<number | null>(null);
  const cancel = () => {
    pointer.current = null;
    setDrag(null);
  };
  const max = playableDuration(duration, current?.durationSec);
  const value = Math.min(max || Infinity, drag ?? position);
  const unavailable = !max || !!(jam && !jam.isHost);
  return (
    <div className="seek" data-scrubbing={drag !== null}>
      <span>{formatDuration(value)}</span>
      <div
        className="wave"
        style={{ "--progress": (max ? (100 * value) / max : 0) + "%" } as CSSProperties}
      >
        <i className={isPlaying && !buffering && drag === null ? "moving" : ""} />
        <input
          type="range"
          aria-label="Seek"
          min="0"
          max={max || 1}
          disabled={unavailable}
          step="0.01"
          value={max ? value : 0}
          aria-valuetext={formatDuration(value)}
          onChange={(e) => {
            const seconds = e.currentTarget.valueAsNumber;
            if (pointer.current === null) seek(seconds);
            else setDrag(seconds);
          }}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return;
            pointer.current = e.pointerId;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerUp={(e) => {
            if (pointer.current !== e.pointerId) return;
            const seconds = e.currentTarget.valueAsNumber;
            cancel();
            seek(seconds);
          }}
          onLostPointerCapture={cancel}
          onPointerCancel={cancel}
          onKeyDown={(e) => {
            if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
            e.preventDefault();
            seek(value + (e.key === "ArrowRight" || e.key === "ArrowUp" ? 5 : -5));
          }}
          onBlur={cancel}
        />
      </div>
      <span>{max ? formatDuration(max) : "–:––"}</span>
    </div>
  );
}
