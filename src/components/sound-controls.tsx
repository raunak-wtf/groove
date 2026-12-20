"use client";
import { usePlayer, useToast, type PlaybackStats } from "./providers";
import { useEffect, useState } from "react";
import { SlidersHorizontal, Activity } from "lucide-react";

const READY_STATES = ["idle", "metadata", "current data", "future data", "enough data"];
const NETWORK_STATES = ["empty", "idle", "loading", "no source"];

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
  return (bytes / (1024 * 1024)).toFixed(2) + " MB";
}

function StatsForNerds() {
  const { current, getStats } = usePlayer();
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState<PlaybackStats | null>(null);
  const [media, setMedia] = useState<{ type?: string; total?: number; cache?: string } | null>(null);
  useEffect(() => {
    if (!open) return;
    const update = () => setStats(getStats());
    update();
    const timer = window.setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [open, getStats]);
  useEffect(() => {
    if (!open || !current) {
      setMedia(null);
      return;
    }
    const controller = new AbortController();
    setMedia(null);
    fetch(`/api/cdn/files/${current.audioFileId}`, {
      headers: { Range: "bytes=0-0" },
      signal: controller.signal,
    })
      .then((res) => {
        const total = Number(res.headers.get("content-range")?.split("/")[1]);
        setMedia({
          type: res.headers.get("content-type") ?? undefined,
          total: Number.isFinite(total) ? total : undefined,
          cache: res.headers.get("x-groove-cache") ?? undefined,
        });
        void res.body?.cancel();
      })
      .catch(() => {});
    return () => controller.abort();
  }, [open, current?.audioFileId]);
  const bitrate =
    media?.total && stats?.duration
      ? Math.round((media.total * 8) / stats.duration / 1000) + " kbps"
      : "—";
  const rows: [string, string][] = stats
    ? [
        ["Engine", stats.engine],
        ["Source", current ? "/api/cdn/files/" + current.audioFileId.slice(0, 8) + "…" : "—"],
        ["Content type", media?.type ?? "…"],
        ["Size", formatBytes(media?.total ?? 0)],
        ["Average bitrate", bitrate],
        ["Cache", media?.cache ?? "…"],
        ["Ready state", READY_STATES[stats.readyState] ?? String(stats.readyState)],
        ["Network state", NETWORK_STATES[stats.networkState] ?? String(stats.networkState)],
        ["Buffered ahead", stats.bufferedAhead.toFixed(1) + " s"],
        ["Playback rate", stats.playbackRate.toFixed(2) + "×"],
        ["Startup", stats.startupMs != null ? stats.startupMs + " ms" : "—"],
        ["Stalls", String(stats.stalls)],
        ["Equalizer", stats.equalizer ? "On" : "Off"],
        ["Volume leveling", stats.leveling ? "On" : "Off"],
        ["Skip silence", stats.skipSilence ? "On" : "Off"],
        ["Automix", stats.automix ? "On" : "Off"],
        [
          "Connection",
          stats.connection
            ? [
                stats.connection.effectiveType,
                stats.connection.downlink != null ? stats.connection.downlink + " Mbps" : null,
                stats.connection.rtt != null ? stats.connection.rtt + " ms RTT" : null,
                stats.connection.saveData ? "data saver" : null,
              ]
                .filter(Boolean)
                .join(" · ") || "Unknown"
            : "Not reported",
        ],
      ]
    : [];
  return (
    <details
      className="rounded-3xl bg-brand-deep/60 px-4 py-3"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="flex cursor-pointer items-center gap-2 font-bold">
        <Activity size={18} /> Stats for nerds
      </summary>
      {rows.length > 0 && (
        <dl className="mt-3 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-3 border-b border-white/10 py-1">
              <dt className="text-midgrey">{label}</dt>
              <dd className="text-right font-semibold tabular-nums break-all">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </details>
  );
}

export function SoundControls() {
  const { sound: s, tune, sleep, sleepUntil, sleepAfterTrack, toggleSleepAfterTrack, jam } = usePlayer();
  const { toast } = useToast();
  const [cap, setCap] = useState(512);
  useEffect(() => {
    try {
      setCap(Number(localStorage.getItem("groove-cap")) || 512);
    } catch {}
  }, []);
  return (
    <section className="surface space-y-5">
      <h2 className="flex items-center gap-2 text-xl font-bold">
        <SlidersHorizontal /> Playback
      </h2>
      <div className="flex flex-wrap gap-2">
        {(["gapless", "level", "repeatAll", "saver", "haptics", "skipSilence", "automix"] as const).map(
          (key, i) => (
            <button
              key={key}
              className="chip"
              aria-pressed={s[key]}
              onClick={() => tune({ [key]: !s[key] })}
            >
              {
                [
                  "Preload next",
                  "Volume leveling",
                  "Repeat queue",
                  "Data saver",
                  "Haptics",
                  "Skip silence",
                  "Automix",
                ][i]
              }
            </button>
          ),
        )}
      </div>
      <label className="block">
        Playback speed · {s.speed.toFixed(2)}×
        <input
          className="block my-3 w-full"
          type="range"
          value={s.speed}
          min={0.5}
          max={2}
          step={0.05}
          onChange={(e) => tune({ speed: +e.target.value })}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {[0.75, 1, 1.25, 1.5, 2].map((speed) => (
          <button
            key={speed}
            className="chip"
            aria-pressed={Math.abs(s.speed - speed) < 0.001}
            onClick={() => tune({ speed })}
          >
            {speed}×
          </button>
        ))}
      </div>
      <label className="block">
        Crossfade · {s.fade ? s.fade + " s" : s.automix ? "4 s (Automix)" : "Off"}
        <input
          className="block my-3 w-full"
          type="range"
          value={s.fade}
          min={0}
          max={12}
          onChange={(e) => tune({ fade: +e.target.value, gapless: true })}
        />
      </label>
      <p className="text-sm text-midgrey">
        {s.saver
          ? "Data saver pauses previews and preloading."
          : s.automix
            ? "Automix uses an equal-power blend and a 4 second transition when crossfade is off."
            : "Transitions use the next buffered track. Jams keep their own timing."}
      </p>
      <div className="flex flex-wrap gap-2">
        {Object.entries({
          Flat: [0, 0, 0],
          Bass: [6, 0, -1],
          Vocals: [-2, 4, 2],
          Bright: [0, 1, 5],
        }).map(([name, [bass, mid, treble]]) => (
          <button
            key={name}
            className="chip"
            aria-pressed={s.bass === bass && s.mid === mid && s.treble === treble}
            onClick={() => tune({ bass, mid, treble })}
          >
            {name}
          </button>
        ))}
      </div>
      {(["bass", "mid", "treble"] as const).map((key) => (
        <label key={key} className="flex items-center gap-4 capitalize">
          <span className="w-14">{key}</span>
          <input
            className="min-w-0 flex-1"
            type="range"
            min={-10}
            max={10}
            value={s[key]}
            onChange={(e) => tune({ [key]: +e.target.value })}
          />
          <small className="w-12">{s[key]} dB</small>
        </label>
      ))}
      <h3 className="font-bold">
        Sleep timer{" "}
        {sleepUntil > 0 &&
          "· " + new Date(sleepUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
      </h3>
      <div className="flex flex-wrap gap-2">
        {[0, 15, 30, 45, 60].map((n) => (
          <button disabled={!!jam && !!n} className="chip" key={n} onClick={() => sleep(n)}>
            {n ? n + " min" : "Off"}
          </button>
        ))}
        <button
          className="chip"
          aria-pressed={sleepAfterTrack}
          disabled={!!jam}
          onClick={toggleSleepAfterTrack}
        >
          End of track
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        {["indigo", "light", "midnight", "oled"].map((theme) => (
          <button
            className="chip capitalize"
            aria-pressed={s.theme === theme}
            onClick={() => tune({ theme })}
            key={theme}
          >
            {theme}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label>
          Streaming cache{" "}
          <select
            className="chip"
            value={cap}
            onChange={(e) => {
              const mb = Number(e.target.value);
              setCap(mb);
              localStorage.setItem("groove-cap", String(mb));
              navigator.serviceWorker?.controller?.postMessage({ cap: mb });
            }}
          >
            {[128, 256, 512, 1024, 1536].map((n) => (
              <option key={n} value={n}>
                {n} MB
              </option>
            ))}
          </select>
        </label>
        <button
          className="chip"
          onClick={async () => {
            try {
              await caches.delete("groove-media-v2");
              toast("Streaming cache cleared");
            } catch {
              toast("Cache unavailable", "error");
            }
          }}
        >
          Clear cache
        </button>
      </div>
      <StatsForNerds />
    </section>
  );
}
