// Browsers send an Origin without a path or trailing slash. Normalize only
// server configuration, keeping the incoming header an exact match.
export function configuredOrigins(
  authUrl = process.env.BETTER_AUTH_URL,
  appUrl = process.env.NEXT_PUBLIC_APP_URL,
  extras = process.env.APP_ORIGINS,
): string[] {
  const origins = new Set<string>();
  for (const entry of [authUrl, appUrl, ...(extras ?? "").split(",")]) {
    const value = entry?.trim();
    if (!value || value === "null") continue;
    try {
      const url = new URL(value);
      if (url.username || url.password) continue;
      if (url.protocol === "https:" || url.protocol === "http:") {
        origins.add(url.origin);
      } else if (url.origin === "null" && value.includes("://")) {
        // Native app schemes have opaque URL origins. Never trust literal "null".
        origins.add(value);
      }
    } catch {
      // Ignore malformed configuration.
    }
  }
  return [...origins];
}

export function acceptsWriteOrigin(
  headers: Headers,
  requestOrigin: string,
  trusted = configuredOrigins(),
): boolean {
  if (headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = headers.get("origin");
  return origin === null || (origin !== "null" && (origin === requestOrigin || trusted.includes(origin)));
}
