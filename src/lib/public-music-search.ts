import type { MusicResult } from "./music-source";

type Label = { simpleText?: string; runs?: { text: string }[] };
type Video = {
  videoId: string;
  title?: Label;
  ownerText?: Label;
  shortBylineText?: Label;
  lengthText?: Label;
};
type Section = {
  itemSectionRenderer?: {
    contents?: {
      videoRenderer?: Video;
      compactVideoRenderer?: Video;
      videoWithContextRenderer?: Video;
    }[];
  };
};

function label(value?: Label) {
  return (
    value?.simpleText ??
    value?.runs?.map((r) => r.text).join("") ??
    ""
  ).trim();
}

// Match Android's public results fallback. Parse data only, never execute scripts.
export function parsePublicMusic(html: string): MusicResult[] {
  const marker = "var ytInitialData = ";
  const start = html.indexOf(marker);
  const end = html.indexOf("</script>", start);
  if (start < 0 || end < 0) throw Error("Missing search data");
  const data = JSON.parse(
    html
      .slice(start + marker.length, end)
      .trim()
      .replace(/;$/, ""),
  );
  const root = data?.contents;
  const main =
    root?.twoColumnSearchResultsRenderer?.primaryContents ??
    root?.singleColumnSearchResultsRenderer?.primaryContents ??
    root;
  const sections: Section[] = main?.sectionListRenderer?.contents;
  if (!Array.isArray(sections)) throw Error("Missing search sections");
  const results = new Map<string, MusicResult>();
  for (const section of sections) {
    for (const item of section.itemSectionRenderer?.contents ?? []) {
      const v =
        item.videoRenderer ??
        item.compactVideoRenderer ??
        item.videoWithContextRenderer;
      if (
        !v ||
        typeof v.videoId !== "string" ||
        !/^[\w-]{11}$/.test(v.videoId) ||
        results.has(v.videoId)
      )
        continue;
      const title = label(v.title);
      if (!title) continue;
      const duration = label(v.lengthText);
      results.set(v.videoId, {
        id: v.videoId,
        title,
        artist: label(v.ownerText) || label(v.shortBylineText) || "YouTube",
        duration: /^\d{1,3}(:\d{2}){1,2}$/.test(duration)
          ? duration.split(":").reduce((n, s) => n * 60 + Number(s), 0)
          : 0,
      });
      if (results.size === 20) return [...results.values()];
    }
  }
  return [...results.values()];
}

export async function publicMusicSearch(query: string, signal: AbortSignal) {
  const url = new URL("https://www.youtube.com/results");
  url.searchParams.set("search_query", query + " music");
  url.searchParams.set("hl", "en");
  const response = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]),
  });
  if (!response.ok || !response.body) throw Error("Search unavailable");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0,
    html = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 4 * 1024 * 1024) throw Error("Search response too large");
      html += decoder.decode(value, { stream: true });
    }
    return parsePublicMusic(html + decoder.decode());
  } finally {
    await reader.cancel().catch(() => {});
  }
}
