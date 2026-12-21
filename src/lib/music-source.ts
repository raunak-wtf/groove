import type { SongDTO } from "./types";

export type MusicResult = { id: string; artist: string; duration: number; title: string };
export function musicTrack(t: MusicResult): SongDTO {
  const id = "yt:" + t.id;
  return {
    id,
    audioFileId: id,
    title: t.title,
    genre: "YouTube",
    description: "",
    coverFileId: "https://i.ytimg.com/vi/" + t.id + "/mqdefault.jpg",
    primaryArtist: { id, name: t.artist, avatarFileId: null, country: null },
    artists: [{ id, name: t.artist, role: "primary" }],
    liked: false,
    plays: 0,
    durationSec: t.duration,
    hasLyrics: false,
    createdAt: "",
  };
}

export function playbackUrl(song?: SongDTO) {
  if (!song) return "";
  return /^yt:[\w-]{11}$/.test(song.id)
    ? "/api/music?id=" + song.id.slice(3)
    : "/api/cdn/files/" + song.audioFileId;
}

export function mergeTracks(local: SongDTO[], remote: SongDTO[]) {
  const key = (s: SongDTO) => JSON.stringify([s.title.trim(), s.primaryArtist.name.trim()]).toLowerCase();
  const seen = new Set(local.map(key));
  const extra = remote.filter((s) => {
    if (seen.has(key(s))) return false;
    seen.add(key(s));
    return true;
  });
  const list = local.slice(0, 3);
  for (let i = 0; i < Math.max(local.length - 3, extra.length); i++) {
    if (extra[i]) list.push(extra[i]);
    if (local[i + 3]) list.push(local[i + 3]);
  }
  return list;
}
