import { publicMusicSearch } from "@/lib/public-music-search";
import { matchRecordings } from "@/lib/recording-import";
import { after, type NextRequest } from "next/server";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { musicTrack, type MusicResult } from "@/lib/music-source";

export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireUser(req);
    const params = req.nextUrl.searchParams;
    const id = params.get("id");
    const q = params.get("q")?.trim() ?? "";
    if (id !== null ? !/^[\w-]{11}$/.test(id) : q.length < 2 || q.length > 120)
      return fail("Invalid track or query", 400);
    const range = req.headers.get("range");
    if (range && !/^bytes=(?:\d{1,15}-\d{0,15}|-\d{1,15})$/.test(range))
      return fail("Invalid range", 416);
    const path = id ? "/audio/" + id : "/search?q=" + encodeURIComponent(q);
    const res = await fetch("http://127.0.0.1:43821" + path, {
      cache: "no-store",
      redirect: "error",
      headers: {
        "X-Groove-Engine": "1",
        ...(range && id ? { Range: range } : {}),
      },
      signal: id
        ? req.signal
        : AbortSignal.any([req.signal, AbortSignal.timeout(5000)]),
    }).catch(() => null);
    if (!id) {
      if (req.signal.aborted) return new Response(null, { status: 499 });
      const primary = res?.ok ? await res.json().catch(() => null) : null;
      const tracks: MusicResult[] | null = Array.isArray(primary)
        ? primary
        : await publicMusicSearch(q, req.signal).catch(() => null);
      if (!tracks) return fail("Music search unavailable", 503);
      const songs = tracks.map(musicTrack);
      after(() => matchRecordings(songs.map((s) => s.id)));
      return ok({ songs });
    }
    if (!res) return fail("Music service unavailable", 503);
    if (res.status === 416)
      return new Response(null, {
        status: 416,
        headers: {
          "Content-Range": res.headers.get("content-range") ?? "bytes */*",
        },
      });
    if (!res.ok) return fail("Track or search unavailable", 502);
    const headers = new Headers({
      "Cache-Control": "private, no-store",
      "CDN-Cache-Control": "no-store",
    });
    for (const name of [
      "Content-Type",
      "Content-Length",
      "Content-Range",
      "Accept-Ranges",
    ]) {
      const value = res.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(res.body, { status: res.status, headers });
  });
}
