export const songId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const videoId = /^yt:[\w-]{11}$/;
export type TrackRef = {
  id: string;
  title?: string;
  artist?: string;
  duration?: number;
};
export function parseTrack(value: unknown): TrackRef | null {
  if (!value || typeof value !== "object") return null;
  const { id, title, artist, duration } = value as TrackRef;
  if (typeof id !== "string") return null;
  if (songId.test(id)) return { id: id.toLowerCase() };
  if (
    !videoId.test(id) ||
    typeof title !== "string" ||
    typeof artist !== "string" ||
    !title.trim() ||
    title.length > 300 ||
    artist.length > 300 ||
    typeof duration !== "number" ||
    !Number.isInteger(duration) ||
    duration < 0 ||
    duration > 86400
  )
    return null;
  return { id, title: title.trim(), artist: artist.trim(), duration };
}
export function parseQueue(body: Record<string, unknown>) {
  const { tracks, index, position, active } = body;
  if (
    !Array.isArray(tracks) ||
    !tracks.length ||
    tracks.length > 100 ||
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= tracks.length ||
    typeof position !== "number" ||
    !Number.isInteger(position) ||
    position < 0 ||
    position > 86400000 ||
    typeof active !== "boolean"
  )
    return null;
  const queue = tracks.map(parseTrack);
  if (queue.some((t) => !t)) return null;
  return { queue: queue as TrackRef[], index, position, active };
}
export function hydrate<T extends { id: string }>(
  refs: TrackRef[],
  songs: T[],
  liked: Set<string>,
  index = 0,
) {
  const known = new Map(songs.map((t) => [t.id, t]));
  const rows = [];
  let current = -1;
  for (const [i, t] of refs.entries()) {
    const yt = t.id.slice(3);
    const song = videoId.test(t.id)
      ? {
          id: t.id,
          title: t.title,
          audioFileId: yt,
          durationSec: t.duration,
          coverFileId: "https://i.ytimg.com/vi/" + yt + "/hqdefault.jpg",
          primaryArtist: { id: "yt:" + yt, name: t.artist || "Unknown artist" },
          liked: liked.has(t.id),
        }
      : known.get(t.id);
    if (!song) continue;
    if (i === index) current = rows.length;
    rows.push(song);
  }
  return { songs: rows, index: current };
}

export function approvedRecording(data: unknown) {
  if (!data || typeof data !== "object") return null;
  const body = data as Record<string, unknown>;
  const track = parseTrack(body);
  const media = (s: unknown): s is string =>
    typeof s === "string" && /^[\w-]{1,256}$/.test(s);
  if (
    body.authorized !== true ||
    !track ||
    !videoId.test(track.id) ||
    !track.artist ||
    !track.title ||
    !track.duration ||
    !media(body.audioFileId) ||
    (body.coverFileId != null && !media(body.coverFileId)) ||
    (body.avatarFileId != null && !media(body.avatarFileId)) ||
    (body.album != null &&
      (typeof body.album !== "string" || body.album.length > 140))
  )
    return null;
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    duration: track.duration,
    audio: body.audioFileId,
    cover: body.coverFileId ?? null,
    avatar: body.avatarFileId ?? null,
    album: body.album?.trim() || null,
  };
}
