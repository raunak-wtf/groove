/**
 * Material-style palette extraction from album artwork. Colours are cached by
 * URL and applied as CSS variables so the player, lyrics and ambient glow can
 * follow the current track without re-rendering React components.
 */

type Palette = { a: string; b: string };

const cache = new Map<string, Palette | null>();
const pending = new Map<string, Promise<Palette | null>>();
const DEFAULTS: Palette = { a: "#7c6cff", b: "#f6ff8d" };

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

function hueDistance(a: number, b: number) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function paletteFromImage(img: HTMLImageElement): Palette | null {
  const size = 24;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;
  const buckets: { h: number; s: number; l: number; w: number }[] = [];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 180) continue;
    const { h, s, l } = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    if (s < 0.16 || l < 0.1 || l > 0.94) continue;
    const index = Math.floor(h / 15) % 24;
    const weight = s * (1 - Math.abs(l - 0.55));
    const bucket = (buckets[index] ??= { h: 0, s: 0, l: 0, w: 0 });
    bucket.h += h * weight;
    bucket.s += s * weight;
    bucket.l += l * weight;
    bucket.w += weight;
  }
  const ranked = buckets
    .map((bucket, index) =>
      bucket.w > 0
        ? { h: bucket.h / bucket.w, s: bucket.s / bucket.w, l: bucket.l / bucket.w, w: bucket.w, index }
        : null,
    )
    .filter((item): item is NonNullable<typeof item> => !!item)
    .sort((x, y) => y.w - x.w);
  if (!ranked.length) return null;
  const first = ranked[0];
  const second =
    ranked.slice(1).find((item) => hueDistance(item.h, first.h) >= 48) ?? {
      ...first,
      h: (first.h + 150) % 360,
    };
  const hsl = (h: number, s: number, l: number) =>
    `hsl(${Math.round((h + 360) % 360)} ${Math.round(Math.max(0.45, Math.min(0.92, s)) * 100)}% ${Math.round(
      Math.max(0.5, Math.min(0.72, l)) * 100,
    )}%)`;
  return { a: hsl(first.h, first.s * 1.15, Math.max(0.56, first.l)), b: hsl(second.h, second.s * 1.1, 0.66) };
}

function loadPalette(url: string): Promise<Palette | null> {
  const cached = cache.get(url);
  if (cached !== undefined) return Promise.resolve(cached);
  const existing = pending.get(url);
  if (existing) return existing;
  const request = new Promise<Palette | null>((resolve) => {
    const img = new Image();
    if (/^https?:\/\//i.test(url) && !url.startsWith(location.origin)) img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      try {
        resolve(paletteFromImage(img));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  }).then((palette) => {
    cache.set(url, palette);
    pending.delete(url);
    return palette;
  });
  pending.set(url, request);
  return request;
}

let currentUrl: string | null = null;
let token = 0;

export function applyArtworkTheme(url: string | null) {
  if (typeof document === "undefined") return;
  if (url === currentUrl) return;
  currentUrl = url;
  const root = document.documentElement;
  if (!url) {
    root.style.setProperty("--art-a", DEFAULTS.a);
    root.style.setProperty("--art-b", DEFAULTS.b);
    return;
  }
  const mine = ++token;
  void loadPalette(url).then((palette) => {
    if (mine !== token) return;
    const value = palette ?? DEFAULTS;
    root.style.setProperty("--art-a", value.a);
    root.style.setProperty("--art-b", value.b);
  });
}

export function resetArtworkTheme() {
  currentUrl = null;
  token++;
  if (typeof document === "undefined") return;
  document.documentElement.style.setProperty("--art-a", DEFAULTS.a);
  document.documentElement.style.setProperty("--art-b", DEFAULTS.b);
}
