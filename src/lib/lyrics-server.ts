import { parseLyrics } from "./lrc";

export type LyricsSource = "lrclib" | "lyricsplus" | "lrcred" | "unison" | "betterlyrics" | "kugou";
export type Recording = { title: string; artist: string; duration: number; artists?: string[] };
export type FetchedLyrics = {
  lyrics: string;
  synced: boolean;
  source: LyricsSource;
  words: boolean;
};
type PlusLine = {
  time: number;
  duration?: number;
  text: string;
  syllabus?: { time: number; text: string; duration?: number }[];
};
type PlusResponse = {
  metadata?: { title?: string; artist?: string; totalDuration?: string };
  lyrics?: PlusLine[];
};
type LrcResult = {
  albumName?: string;
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string;
  plainLyrics?: string;
};
type Candidate = {
  lyrics: string;
  source: LyricsSource;
  duration?: number;
  title?: string;
  artist?: string;
  album?: string;
  plain?: boolean;
};
type BiniHit = {
  track_name?: string;
  artist_name?: string;
  album_name?: string;
  duration?: number;
  isrc?: string;
  lyricsUrl?: string;
};
type PlusLike = {
  metadata?: { title?: string; artist?: string; totalDuration?: string };
  lyrics?: PlusLine[];
};
type UnisonResponse = {
  success?: boolean;
  data?: {
    song?: string;
    artist?: string;
    album?: string;
    lyrics?: string;
    format?: string;
    syncType?: string;
  };
};

export function cleanTitle(title: string) {
  return title
    .replace(/\s+(?:\||from\s|[-–]\s*lyric video\b).*$/i, "")
    .replace(/\s*[(\[]\s*(?:from\b|feat\b|ft\b|official\b|lyric|video|audio).*?[)\]]/gi, " ")
    .replace(/\s+(?:feat|ft)\.?\s+.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}
function norm(s: string) {
  return s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}\p{M}]/gu, "");
}
function match(
  song: Recording,
  title: string,
  artist: string,
  duration: number,
  album?: string,
  tolerance = 3,
) {
  if (
    !title ||
    !artist ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    !Number.isFinite(song.duration) ||
    song.duration <= 0
  )
    return false;
  const delta = Math.abs(duration - song.duration);
  if (delta > tolerance) return false;
  const simple = cleanTitle(title);
  if (
    norm(simple) !== norm(cleanTitle(song.title)) &&
    !(
      delta < 0.5 &&
      /\(encore\)$/i.test(simple) &&
      norm(simple.replace(/\(encore\)$/i, "")) === norm(cleanTitle(song.title))
    )
  )
    return false;
  // Some releases credit the series as the artist and list performers in the feed.
  const series = song.artist.replace(/\s*\(Global\)$/i, "");
  if (
    delta < 0.5 &&
    series !== song.artist &&
    series.length >= 6 &&
    typeof album === "string" &&
    norm(album).startsWith(norm(series))
  )
    return true;
  const parts = artist.split(/[,;&\/、]|\s+(?:and|feat\.?|ft\.?)\s+/i).map(norm);
  return [song.artist, ...(song.artists ?? [])].some(
    (name) => !!name && [...parts, norm(artist)].includes(norm(name.replace(/(?:music)?vevo$/i, ""))),
  );
}
function stamp(ms: number) {
  return (
    String(Math.floor(ms / 60000)).padStart(2, "0") +
    ":" +
    ((ms % 60000) / 1000).toFixed(3).padStart(6, "0")
  );
}

/* ------------------------------------------------------------------ */
/* TTML (Apple Music word-timed lyrics) → enhanced LRC                 */
/* ------------------------------------------------------------------ */

function xmlText(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&amp;/g, "&");
}
function ttmlSeconds(value: string | undefined | null) {
  if (!value) return null;
  const parts = value.trim().replace(",", ".").split(":").map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return null;
  let total = 0;
  for (const part of parts) total = total * 60 + part;
  return total;
}
function attr(attrs: string, name: string) {
  const found = new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(attrs);
  return found?.[1];
}
/** Convert Apple Music TTML syllables into LRC lines with inline word stamps. */
export function ttmlToLrc(ttml: string): string | null {
  if (!ttml || !/<p\b/i.test(ttml)) return null;
  const clean = ttml
    .replace(
      /<span\b[^>]*\bttm:role\s*=\s*["'](?:x-translation|x-roman|x-bg)["'][^>]*>[\s\S]*?<\/span>/gi,
      " ",
    )
    .replace(
      /<p\b[^>]*\bttm:role\s*=\s*["'](?:x-translation|x-roman)["'][^>]*>[\s\S]*?<\/p>/gi,
      " ",
    );
  const output: string[] = [];
  for (const paragraph of clean.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)) {
    const pAttrs = paragraph[1];
    const inner = paragraph[2];
    const pBegin = ttmlSeconds(attr(pAttrs, "begin"));
    const spans = [...inner.matchAll(/<span\b([^>]*)>([\s\S]*?)<\/span>/gi)];
    const words: { time: number; text: string }[] = [];
    let boundary = false;
    let cursor = 0;
    const whitespace = (text: string) => {
      if (/\s/.test(xmlText(text.replace(/<[^>]+>/g, " ")))) boundary = true;
    };
    for (const span of spans) {
      const start = span.index ?? 0;
      whitespace(inner.slice(cursor, start));
      cursor = start + span[0].length;
      const sAttrs = span[1];
      const role = attr(sAttrs, "ttm:role");
      if (role === "x-translation" || role === "x-roman" || role === "x-bg") continue;
      const text = xmlText(span[2].replace(/<[^>]+>/g, ""));
      if (!text) continue;
      const begin = ttmlSeconds(attr(sAttrs, "begin")) ?? pBegin ?? 0;
      if (!words.length || boundary) words.push({ time: begin, text });
      else words[words.length - 1].text += text;
      boundary = /\s$/.test(span[2]);
    }
    whitespace(inner.slice(cursor));

    const pieces = words
      .map((word) => ({ time: word.time, text: word.text.replace(/\s+/g, " ").trim() }))
      .filter((word) => word.text);
    if (pieces.length) {
      const lineTime = Math.min(pBegin ?? pieces[0].time, pieces[0].time);
      const text = pieces.map((word) => word.text).join(" ");
      const timed =
        pieces.length > 1
          ? pieces
              .map(
                (word, i) =>
                  "<" + stamp(Math.max(0, word.time * 1000)) + ">" + word.text + (i < pieces.length - 1 ? " " : ""),
              )
              .join("")
          : text;
      output.push("[" + stamp(Math.max(0, lineTime * 1000)) + "]" + timed);
      continue;
    }
    const plain = xmlText(inner.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
    if (plain && pBegin != null) output.push("[" + stamp(Math.max(0, pBegin * 1000)) + "]" + plain);
  }
  return output.length ? output.join("\n") : null;
}

function plusLrc(lines: PlusLine[], duration: number) {
  const output: string[] = [];
  for (const line of lines) {
    if (
      !Number.isSafeInteger(line?.time) ||
      line.time < 0 ||
      line.time > duration * 1000 + 1000 ||
      typeof line.text !== "string"
    )
      continue;
    const text = line.text.replace(/[\r\n]+/g, " ").trim();
    if (!text) continue;
    let timed = text;
    const pieces = line.syllabus;
    if (
      Array.isArray(pieces) &&
      pieces.length > 1 &&
      pieces.length <= 200 &&
      pieces.every(
        (w, i) =>
          typeof w?.text === "string" &&
          !/[\r\n]/.test(w.text) &&
          Number.isSafeInteger(w.time) &&
          w.time >= (i ? pieces[i - 1].time : line.time) &&
          w.time <= duration * 1000 &&
          w.time - line.time < 60000,
      ) &&
      pieces
        .map((w) => w.text)
        .join("")
        .trim() === text
    ) {
      timed = pieces.map((w) => "<" + stamp(w.time) + ">" + w.text).join("");
    }
    output.push("[" + stamp(line.time) + "]" + timed);
  }
  return output.join("\n");
}
function pickTimed(
  song: Recording,
  lyrics: string,
  source: LyricsSource,
  duration: number,
  timed: boolean,
) {
  if (!lyrics || lyrics.length > 100000) return null;
  const lines = parseLyrics(lyrics).filter((l) => l.time !== null && l.text);
  if (
    timed &&
    (lines.length < Math.min(4, Math.ceil(song.duration / 30)) ||
      lines.at(-1)!.time! > song.duration + 1 ||
      lines.at(-1)!.time! < song.duration * 0.35)
  )
    return null;
  const words = timed && lines.filter((l) => l.words?.length).length >= lines.length * 0.4;
  const score =
    (words ? 20 : timed ? 10 : 0) -
    Math.abs(duration - song.duration) +
    Math.min(1, lines.length / 80);
  return { score, value: { lyrics, synced: timed, source, words } satisfies FetchedLyrics };
}
export function selectLyrics(
  song: Recording,
  results: LrcResult[],
  plus?: PlusResponse | null,
): FetchedLyrics | null {
  const picks: { value: FetchedLyrics; score: number }[] = [];
  const add = (lyrics: string, source: LyricsSource, duration: number, timed: boolean) => {
    const pick = pickTimed(song, lyrics, source, duration, timed);
    if (pick) picks.push(pick);
  };
  for (const row of results) {
    if (
      !row ||
      typeof row.trackName !== "string" ||
      typeof row.artistName !== "string" ||
      !match(song, row.trackName, row.artistName, Number(row.duration), row.albumName)
    )
      continue;
    if (typeof row.syncedLyrics === "string")
      add(row.syncedLyrics.trim(), "lrclib", Number(row.duration), true);
    if (typeof row.plainLyrics === "string")
      add(row.plainLyrics.trim(), "lrclib", Number(row.duration), false);
  }
  const meta = plus?.metadata;
  if (
    meta &&
    typeof meta.totalDuration === "string" &&
    typeof meta.title === "string" &&
    typeof meta.artist === "string" &&
    Array.isArray(plus?.lyrics) &&
    plus.lyrics.length < 2000
  ) {
    const duration = meta.totalDuration.split(":").reduce((v, part) => v * 60 + Number(part), 0);
    if (match(song, meta.title, meta.artist, duration))
      add(plusLrc(plus.lyrics, song.duration), "lyricsplus", duration, true);
  }
  return picks.sort((a, b) => b.score - a.score)[0]?.value ?? null;
}
/** Validate provider candidates and keep the best verified timed result. */
export function selectCandidates(song: Recording, candidates: Candidate[]): FetchedLyrics | null {
  const picks: { value: FetchedLyrics; score: number }[] = [];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate.lyrics !== "string") continue;
    const duration = candidate.duration ?? song.duration;
    if (
      candidate.title &&
      candidate.artist &&
      !match(song, candidate.title, candidate.artist, duration, candidate.album, 5)
    )
      continue;
    const pick = pickTimed(song, candidate.lyrics.trim(), candidate.source, duration, !candidate.plain);
    if (pick) picks.push(pick);
  }
  return picks.sort((a, b) => b.score - a.score)[0]?.value ?? null;
}

async function lookup(url: string, signal: AbortSignal, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Groove/1.2.0",
      Accept: "application/json",
      ...headers,
    },
    cache: "no-store",
    signal,
    redirect: "follow",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw Error("Lyrics provider unavailable");
  return res.json();
}
async function lookupText(
  url: string,
  signal: AbortSignal,
  headers: Record<string, string> = {},
  accept = "*/*",
) {
  const res = await fetch(url, {
    headers: { "User-Agent": "Groove/1.2.0", Accept: accept, ...headers },
    cache: "no-store",
    signal,
    redirect: "follow",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw Error("Lyrics provider unavailable");
  return res.text();
}

function artistNames(song: Recording) {
  return Array.from(
    new Set([song.artist, ...(song.artists ?? [])].map((name) => name?.trim()).filter(Boolean)),
  ).slice(0, 3);
}

function providerContent(raw: string) {
  let value = raw.replace(/^\uFEFF/, "").trim();
  if (!value) return null;
  if (value.startsWith("```")) {
    const lines = value.split("\n").slice(1);
    if (lines.at(-1)?.trim() === "```") lines.pop();
    value = lines.join("\n").trim();
  }
  if (value.startsWith("{")) {
    try {
      const json = JSON.parse(value) as Record<string, unknown>;
      for (const key of ["ttml", "ttmlContent", "lyrics", "lrc", "content", "text", "syncedLyrics", "plainLyrics"]) {
        const found = json[key];
        if (typeof found === "string" && found.trim()) return found.trim();
      }
      return null;
    } catch {
      return value;
    }
  }
  return value;
}

/** BiniLyrics searches lrc.red's Apple Music catalogue and reports ISRCs. */
async function fetchBini(song: Recording, signal: AbortSignal): Promise<Candidate[]> {
  const title = cleanTitle(song.title);
  const searches = await Promise.all(
    artistNames(song).map((artist) =>
      lookup(
        "https://lyrics-api.binimum.org/?" +
          new URLSearchParams({ track: title, artist, duration: String(Math.round(song.duration)) }),
        signal,
      ).catch(() => null),
    ),
  );
  const seen = new Set<string>();
  const hits: BiniHit[] = [];
  for (const search of searches) {
    const results = (search as { results?: BiniHit[] } | null)?.results;
    if (!Array.isArray(results)) continue;
    for (const hit of results) {
      if (
        !hit ||
        typeof hit.track_name !== "string" ||
        typeof hit.artist_name !== "string" ||
        typeof hit.lyricsUrl !== "string"
      )
        continue;
      const duration = Number(hit.duration);
      if (!match(song, hit.track_name, hit.artist_name, duration, hit.album_name, 5)) continue;
      if (seen.has(hit.lyricsUrl)) continue;
      seen.add(hit.lyricsUrl);
      hits.push(hit);
    }
  }
  hits.sort(
    (a, b) => Math.abs(Number(a.duration) - song.duration) - Math.abs(Number(b.duration) - song.duration),
  );
  const candidates: Candidate[] = [];
  for (const hit of hits.slice(0, 3)) {
    try {
      const url = new URL(hit.lyricsUrl!);
      if (url.protocol !== "https:" || !/(^|\.)lrc\.red$/i.test(url.hostname)) continue;
      const document = await lookupText(url.toString(), signal, {}, "application/ttml+xml,text/xml,*/*");
      if (!document || document.length > 300000) continue;
      const lrc = /<tt[\s>]/i.test(document) ? ttmlToLrc(document) : document;
      if (!lrc) continue;
      candidates.push({
        lyrics: lrc,
        source: "lrcred",
        duration: Number(hit.duration),
        title: hit.track_name,
        artist: hit.artist_name,
        album: hit.album_name,
      });
    } catch {
      /* one document failing must not hide the other hits */
    }
  }
  return candidates;
}

async function fetchUnison(song: Recording, signal: AbortSignal): Promise<Candidate[]> {
  const title = cleanTitle(song.title);
  const searches = await Promise.all(
    artistNames(song)
      .slice(0, 2)
      .map((artist) =>
        lookup(
          "https://unison.boidu.dev/lyrics?" +
            new URLSearchParams({ song: title, artist, duration: String(Math.round(song.duration)) }),
          signal,
        ).catch(() => null),
      ),
  );
  const candidates: Candidate[] = [];
  for (const search of searches) {
    const response = search as UnisonResponse | null;
    const entry = response?.data;
    if (!response?.success || !entry || typeof entry.lyrics !== "string" || !entry.lyrics.trim()) continue;
    if (
      typeof entry.song === "string" &&
      typeof entry.artist === "string" &&
      !match(song, entry.song, entry.artist, song.duration, entry.album, 5)
    )
      continue;
    const format = String(entry.format ?? "").toLowerCase();
    const sync = String(entry.syncType ?? "").toLowerCase();
    let lyrics = entry.lyrics.trim();
    if (format === "ttml" || /<tt[\s>]/i.test(lyrics)) lyrics = ttmlToLrc(lyrics) ?? "";
    if (!lyrics) continue;
    candidates.push({
      lyrics,
      source: "unison",
      duration: song.duration,
      title: entry.song,
      artist: entry.artist,
      album: entry.album,
      plain: format === "plain" || sync === "plain",
    });
  }
  return candidates;
}

async function fetchBetterLyrics(song: Recording, signal: AbortSignal): Promise<Candidate[]> {
  const key = process.env.BETTER_LYRICS_API_KEY;
  if (!key) return [];
  const title = cleanTitle(song.title);
  const candidates: Candidate[] = [];
  for (const artist of artistNames(song).slice(0, 2)) {
    try {
      const raw = await lookupText(
        "https://lyrics-api.boidu.dev/getLyrics?" +
          new URLSearchParams({ s: title, a: artist, d: String(Math.round(song.duration)) }),
        signal,
        { "X-API-Key": key },
      );
      if (!raw) continue;
      const content = providerContent(raw);
      if (!content) continue;
      const lyrics = /<tt[\s>]/i.test(content) ? ttmlToLrc(content) : content;
      if (lyrics)
        candidates.push({ lyrics, source: "betterlyrics", duration: song.duration, title: title, artist });
    } catch {
      /* optional provider */
    }
  }
  return candidates;
}

async function fetchKugou(song: Recording, signal: AbortSignal): Promise<Candidate[]> {
  const title = cleanTitle(song.title);
  for (const artist of artistNames(song).slice(0, 2)) {
    try {
      const keyword = `${title} - ${artist}`;
      const found = (await lookup(
        "https://lyrics.kugou.com/search?" +
          new URLSearchParams({
            ver: "1",
            man: "yes",
            client: "pc",
            keyword,
            duration: String(Math.round(song.duration * 1000)),
          }),
        signal,
      )) as { candidates?: { id?: string | number; accesskey?: string; duration?: number }[] } | null;
      const pick = found?.candidates?.find(
        (item) =>
          item &&
          (typeof item.id === "string" || typeof item.id === "number") &&
          typeof item.accesskey === "string" &&
          (item.duration == null || Math.abs(Number(item.duration) - song.duration) <= 8),
      );
      if (!pick) continue;
      const downloaded = (await lookup(
        "https://lyrics.kugou.com/download?" +
          new URLSearchParams({
            fmt: "lrc",
            charset: "utf8",
            client: "pc",
            ver: "1",
            id: String(pick.id),
            accesskey: pick.accesskey!,
          }),
        signal,
      )) as { content?: string } | null;
      if (typeof downloaded?.content !== "string") continue;
      const lrc = Buffer.from(downloaded.content, "base64").toString("utf8").trim();
      if (!lrc) continue;
      return [{ lyrics: lrc, source: "kugou", duration: song.duration, title: title, artist }];
    } catch {
      /* optional provider */
    }
  }
  return [];
}

export async function resolveLyrics(song: Recording, withPlus = true) {
  const title = cleanTitle(song.title);
  if (!title || !song.artist || song.duration <= 0) return null;
  const duration = String(Math.round(song.duration));
  const signal = AbortSignal.timeout(8000);
  const urls = [
    "https://lrclib.net/api/search?" + new URLSearchParams({ track_name: title }),
    "https://lrclib.net/api/get?" +
      new URLSearchParams({ track_name: song.title, artist_name: song.artist, duration }),
  ];
  if (withPlus)
    urls.push(
      "https://lyricsplus.binimum.org/v2/lyrics/get?" +
        new URLSearchParams({ title, artist: song.artist, duration }),
    );
  const extras = withPlus
    ? Promise.allSettled([
        fetchBini(song, signal),
        fetchUnison(song, signal),
        fetchBetterLyrics(song, signal),
        fetchKugou(song, signal),
      ])
    : Promise.resolve([]);
  const responses = await Promise.allSettled(urls.map((url) => lookup(url, signal)));
  const [list, exact, plus] = responses.map((r) => (r.status === "fulfilled" ? r.value : null));
  let result = selectLyrics(song, [...(Array.isArray(list) ? list : []), exact], plus);
  const settled = await extras;
  const extraCandidates = settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  const extra = selectCandidates(song, extraCandidates);
  const quality = (value: FetchedLyrics | null) => (!value ? -1 : value.words ? 2 : value.synced ? 1 : 0);
  if (extra && quality(extra) > quality(result)) result = extra;
  if (!result?.synced && withPlus && !signal.aborted) {
    const artists = Array.from(new Set([song.artist, ...(song.artists ?? [])])).slice(0, 3);
    for (const artist_name of artists) {
      const search = await lookup(
        "https://lrclib.net/api/search?" + new URLSearchParams({ track_name: title, artist_name }),
        signal,
      ).catch(() => undefined);
      if (search === undefined) {
        if (!result) throw Error("Lyrics search unavailable");
        break;
      }
      const pick = selectLyrics(song, Array.isArray(search) ? search : []);
      if (pick?.synced) return pick;
      result ??= pick;
    }
  }
  if (!result && responses.some((r) => r.status === "rejected")) throw Error("Lyrics lookup incomplete");
  return result;
}
export function fetchLyricsFromLrclib(title: string, artist: string, duration: number) {
  return resolveLyrics({ title, artist, duration }, false);
}
