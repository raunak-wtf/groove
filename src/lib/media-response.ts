import { streamFile } from "./stream-cache";

// Some CDN edges discard Range when the original response was chunked.
// A separate URL and explicit byte span let native clients validate resumes.
export async function mediaResponse(
  id: string,
  range: string | null,
  offset: string | null,
  signal: AbortSignal,
  privateMedia: boolean,
) {
  if (offset !== null && !/^(0|[1-9]\d{0,11})$/.test(offset))
    return new Response(null, { status: 416, headers: { "Cache-Control": "no-store" } });

  const res = await streamFile(id, offset === null ? range : `bytes=${offset}-`, signal);
  const headers = new Headers(res.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  if (privateMedia || !res.ok || offset !== null) headers.set("Cache-Control", "no-store");
  if (offset !== null || range || headers.get("Content-Type")?.startsWith("audio/")) {
    headers.set("CDN-Cache-Control", "no-store");
    headers.set("Cloudflare-CDN-Cache-Control", "no-store");
  }

  if (offset !== null && res.ok) {
    const span = headers.get("Content-Range");
    // A complete response is also valid when starting at byte zero.
    if (offset === "0" && res.status === 200 && span === null)
      return new Response(res.body, { headers });
    const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(span ?? "");
    if (res.status !== 206 || !match || match[1] !== offset || Number(match[2]) + 1 !== Number(match[3]) ||
        Number(match[3]) <= Number(offset) || !Number.isSafeInteger(Number(match[3]))) {
      await res.body?.cancel();
      return new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
    headers.set("X-Groove-Range", match[0]);
    headers.set("Content-Length", String(Number(match[3]) - Number(offset)));
    headers.delete("Content-Range");
    headers.delete("Accept-Ranges");
    return new Response(res.body, { headers });
  }
  return new Response(res.body, { status: res.status, headers });
}
