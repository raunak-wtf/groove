// Only the production worker persists media. Never download a whole
// track speculatively if the worker is absent or data saving is enabled.
const inflight = new Set<string>();

// Warm one likely start at a time. A dwell threshold avoids downloads as the
// pointer crosses a rail, and the cap limits speculation on long sessions.
const warmed = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
export function cancelWarmup() {
  clearTimeout(timer);
}
export function armWarmup(id: string) {
  cancelWarmup();
  timer = setTimeout(() => void warmStart(id), 350);
}
export async function warmStart(id: string) {
  try {if(JSON.parse(localStorage.getItem("groove-sound")??"{}").saver)return;}catch{}
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  if (
    document.hidden ||
    connection?.saveData ||
    /2g|3g/.test(connection?.effectiveType ?? "") ||
    warmed.has(id) ||
    inflight.size ||
    warmed.size >= 12
  )
    return;
  inflight.add(id);
  try {
    const url = `/api/cdn/files/${id}`;
    if (typeof caches !== "undefined" && (await caches.match(url, { cacheName: "groove-media-v2" })))
      return;
    const res = await fetch(url, {
      headers: { Range: "bytes=0-524287" },
      priority: "low",
      signal: AbortSignal.timeout(12000),
    });
    if (res.status !== 206) return await res.body?.cancel();
    await res.body?.pipeTo(new WritableStream());
    warmed.add(id);
  } catch {
    // Speculation is optional.
  } finally {
    inflight.delete(id);
  }
}
