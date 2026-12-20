import type { NextRequest } from "next/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { artists, songs } from "@/db/schema";
import { fail, handle, ok } from "@/lib/api";
import { requireContentEditor, requireUser } from "@/lib/session";
import { invalidate } from "@/lib/server-cache";
import { looksSynced } from "@/lib/lrc";
import { resolveLyrics, type FetchedLyrics } from "@/lib/lyrics-server";

// Coalesce queue prefetch and panel opens. Unsuccessful lookups expire so
// newly published timing information can be picked up without an editor.
const retryAt = new Map<string, number>();
const pending = new Map<string, Promise<FetchedLyrics | null>>();
/**
 * Lyrics for a song.
 *
 *  GET returns saved timing or checks for a matching timed recording.
 *  ?refresh=1 lets editors recheck provider results. Manual edits always win.
 *  PUT  (content editor)    — store/clear lyrics manually (LRC auto-detected).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const refresh = new URL(req.url).searchParams.get("refresh") === "1";

    if (refresh) await requireContentEditor(req);
    else await requireUser(req);
    const [row] = await db
      .select({
        title: songs.title,
        audioFileId: songs.audioFileId,
        durationSec: songs.durationSec,
        lyrics: songs.lyrics,
        artists: sql<
          string[]
        >`array(select a.name from song_artists sa join artists a on a.id=sa.artist_id where sa.song_id=${songs.id})`,
        lyricsSource: songs.lyricsSource,
        artistName: artists.name,
      })
      .from(songs)
      .leftJoin(artists, eq(artists.id, songs.primaryArtistId))
      .where(eq(songs.id, id))
      .limit(1);

    if (!row) return fail("Song not found", 404);

    const stored = () =>
      ok({ lyrics: row.lyrics, synced: looksSynced(row.lyrics ?? ""), source: row.lyricsSource });
    if (
      row.lyricsSource === "admin" ||
      (!refresh && ((row.lyrics && looksSynced(row.lyrics)) || (retryAt.get(id) ?? 0) > Date.now()))
    )
      return stored();
    let task = pending.get(id);
    if (!task) {
      task = resolveLyrics({
        title: row.title,
        artist: row.artistName || row.artists[0] || "",
        duration: row.durationSec,
        artists: row.artists,
      }).finally(() => pending.delete(id));
      pending.set(id, task);
    }
    const fetched = await task.catch(() => undefined);
    if (fetched === undefined)
      return row.lyrics ? stored() : fail("Lyrics temporarily unavailable", 503);
    if (!fetched?.synced) {
      if (retryAt.size >= 2000) retryAt.delete(retryAt.keys().next().value!);
      retryAt.set(id, Date.now() + 30 * 60 * 1000);
      if (!fetched || row.lyrics) return stored();
    }
    const [updated] = await db
      .update(songs)
      .set({ lyrics: fetched.lyrics, lyricsSynced: fetched.synced, lyricsSource: fetched.source })
      .where(
        and(
          eq(songs.id, id),
          eq(songs.audioFileId, row.audioFileId),
          sql`${songs.lyricsSource} is distinct from 'admin'`,
          row.lyrics ? eq(songs.lyrics, row.lyrics) : isNull(songs.lyrics),
        ),
      )
      .returning({ id: songs.id });
    if (!updated) {
      const [latest] = await db
        .select({ lyrics: songs.lyrics, source: songs.lyricsSource })
        .from(songs)
        .where(eq(songs.id, id));
      return ok({ ...latest, synced: looksSynced(latest?.lyrics ?? "") });
    }
    await invalidate("songs:");
    await invalidate("public-songs:");
    return ok({ lyrics: fetched.lyrics, synced: fetched.synced, source: fetched.source });
  });
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await requireContentEditor(req);
    const { id } = await params;
    retryAt.delete(id);
    const body = (await req.json()) as { lyrics?: string; synced?: boolean };
    const lyrics = (body.lyrics ?? "").trim();
    if (lyrics.length > 100_000) return fail("Lyrics too large (max 100 KB)", 400);

    if (!lyrics) {
      await db
        .update(songs)
        .set({ lyrics: null, lyricsSynced: false, lyricsSource: null })
        .where(eq(songs.id, id));
    } else {
      const synced = typeof body.synced === "boolean" ? body.synced : looksSynced(lyrics);
      await db
        .update(songs)
        .set({ lyrics, lyricsSynced: synced, lyricsSource: "admin" })
        .where(eq(songs.id, id));
    }
    await invalidate("songs:");
    await invalidate("public-songs:");
    return ok({ stored: true });
  });
}
