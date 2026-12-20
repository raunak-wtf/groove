import type { NextRequest } from "next/server";
import { handle, ok, fail } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { db } from "@/db";
import { playlists, playlistSongs } from "@/db/schema";
import {
  fetchSpotifyPlaylist,
  matchSpotifyTracks,
  parseSpotifyPlaylistId,
  spotifyConfigured,
} from "@/lib/spotify-import";

export function GET(req: NextRequest) {
  return handle(async () => {
    await requireUser(req);
    return ok({ configured: spotifyConfigured() });
  });
}

export function POST(req: NextRequest) {
  return handle(async () => {
    const session = await requireUser(req);
    if (!spotifyConfigured()) return fail("Spotify import isn’t configured on this server", 400);
    const body = (await req.json().catch(() => ({}))) as { url?: unknown; name?: unknown };
    const url = typeof body.url === "string" ? body.url : "";
    const id = parseSpotifyPlaylistId(url);
    if (!id) return fail("Paste a public Spotify playlist link", 400);
    let playlist;
    try {
      playlist = await fetchSpotifyPlaylist(id);
    } catch (error) {
      return fail((error as Error).message || "Couldn’t read that Spotify playlist", 400);
    }
    const { matched, unmatched } = await matchSpotifyTracks(playlist.tracks);
    const name =
      (typeof body.name === "string" && body.name.trim().slice(0, 100)) || playlist.name || "Imported playlist";
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(playlists)
        .values({ userId: session.user.id, name, description: "Imported from Spotify" })
        .returning();
      if (matched.length)
        await tx.insert(playlistSongs).values(
          matched.map((songId, position) => ({ playlistId: row.id, songId, position })),
        );
      return row;
    });
    return ok(
      {
        playlist: { id: created.id, name: created.name },
        total: playlist.tracks.length,
        matched: matched.length,
        unmatched,
      },
      201,
    );
  });
}
