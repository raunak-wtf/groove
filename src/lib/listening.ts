"use client";
let session = "";
export function tasteParams() {
  if (!session && typeof globalThis.crypto?.randomUUID === "function")
    session = crypto.randomUUID();
  return new URLSearchParams({
    session,
    hour: String(new Date().getHours()),
  }).toString();
}
function send(fields: Record<string, unknown>) {
  if (!globalThis.crypto?.randomUUID) return;
  session ||= crypto.randomUUID();
  void fetch("/api/taste/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    keepalive: true,
    body: JSON.stringify({
      events: [{ id: crypto.randomUUID(), session, at: Date.now(), ...fields }],
    }),
  }).catch(() => {});
}
export function searched(query: string, song?: string, artist?: string) {
  if (query.trim() && !query.includes("://")) send({ query, song, artist });
}
export function listening() {
  let previous: string | undefined;
  let current: string | undefined;
  let duration = 0,
    seconds = 0,
    position = 0,
    hour = 0,
    starter = false;
  function finish(skip: boolean) {
    if (!current) return;
    send({ song: current, previous, duration, seconds, skip, hour, starter });
    previous = current;
    current = undefined;
  }
  return {
    finish,
    start(id: string, a: HTMLAudioElement) {
      if (id === current) return;
      finish(true);
      starter = !previous && a.currentTime < 1;
      current = id;
      seconds = 0;
      hour = new Date().getHours();
      position = a.currentTime;
      duration = Number.isFinite(a.duration) ? a.duration : 0;
    },
    tick(a: HTMLAudioElement) {
      if (!current) return;
      if (Number.isFinite(a.duration)) duration = a.duration;
      if (a.loop && position > duration - 1 && a.currentTime < 1) {
        const id = current;
        finish(false);
        current = id;
        starter = false;
        seconds = 0;
        hour = new Date().getHours();
      }
      const delta = a.currentTime - position;
      if (!a.seeking && delta > 0 && delta < 2.5) seconds += delta;
      position = a.currentTime;
    },
  };
}
