// The APK binary is hosted on the GitHub release so deploys stay lean.
// Clients resolve the manifest's relative apk path against the web origin,
// and this route forwards them to the release asset. OkHttp follows both
// redirects (this one and GitHub's signed CDN redirect) transparently.
const RELEASE_ASSET = "https://github.com/raunak-wtf/groove/releases/download/v0.25.0/Groove-0.25.0.apk";

export async function GET() {
  return new Response(null, {
    status: 302,
    headers: { Location: RELEASE_ASSET, "Cache-Control": "no-store" },
  });
}
