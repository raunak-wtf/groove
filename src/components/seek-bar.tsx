"use client";

import { useState, type CSSProperties } from "react";
import { usePlayer, usePosition } from "./providers";
import { formatDuration } from "@/lib/utils";

export function SeekBar() {
  const { current, duration, seek, isPlaying } = usePlayer();
  const position = usePosition();
  const [drag, setDrag] = useState<number | null>(null);
  const max = duration || current?.durationSec || 0;
  const value = Math.min(max, drag ?? position);
  return (
    <div className="seek">
      <span>{formatDuration(value)}</span>
      <div
        className="wave"
        style={{ "--progress": (max ? (100 * value) / max : 0) + "%" } as CSSProperties}
      >
        <i className={isPlaying && drag === null ? "moving" : ""} />
        <input
          type="range"
          aria-label="Seek"
          min="0"
          max={max || 1}
          disabled={!max}
          step="0.1"
          value={value}
          aria-valuetext={formatDuration(value)}
          onChange={(e) => setDrag(e.currentTarget.valueAsNumber)}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerUp={(e) => {
            seek(e.currentTarget.valueAsNumber);
            setDrag(null);
          }}
          onPointerCancel={() => setDrag(null)}
          onKeyUp={(e) => {
            seek(e.currentTarget.valueAsNumber);
            setDrag(null);
          }}
          onBlur={() => setDrag(null)}
        />
      </div>
      <span>{formatDuration(max)}</span>
    </div>
  );
}
