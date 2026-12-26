export const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function bucket(hour: number) {
  return hour >= 5 && hour < 12
    ? 0
    : hour >= 12 && hour < 17
      ? 1
      : hour >= 17 && hour < 22
        ? 2
        : 3;
}
export function parseEvent(input: unknown, now = Date.now()) {
  if (!input || typeof input !== "object") return null;
  const e = input as Record<string, unknown>;
  const id = (v: unknown) => (typeof v === "string" && uuid.test(v) ? v : null);
  const track = (v: unknown) =>
    typeof v === "string" && /^yt:[\w-]{11}$/.test(v) ? v : id(v);
  const event = id(e.id),
    session = id(e.session);
  if (
    !event ||
    !session ||
    typeof e.at !== "number" ||
    !Number.isFinite(e.at) ||
    e.at < now - 7 * 86400000 ||
    e.at > now + 300000
  )
    return null;
  const base = {
    event,
    session,
    at: new Date(Math.min(now, e.at)).toISOString(),
    song: track(e.song),
  };
  if (typeof e.query === "string") {
    const query = e.query.trim().slice(0, 160).toLowerCase();
    if (!query || query.includes("://")) return null;
    return { ...base, query, artist: id(e.artist) };
  }
  if (
    !base.song ||
    typeof e.seconds !== "number" ||
    !Number.isFinite(e.seconds) ||
    e.seconds < 0 ||
    typeof e.duration !== "number" ||
    !Number.isFinite(e.duration) ||
    e.duration < 0 ||
    !Number.isInteger(e.hour) ||
    Number(e.hour) < 0 ||
    Number(e.hour) > 23
  )
    return null;
  const completed = e.duration > 0 ? Math.min(1, e.seconds / e.duration) : 0;
  const skipped = e.skip === true && completed < 0.85;
  return {
    ...base,
    previous: track(e.previous),
    completed,
    skipped,
    early: skipped && e.seconds < 30,
    starter: e.starter === true,
    bucket: bucket(Number(e.hour)),
  };
}
