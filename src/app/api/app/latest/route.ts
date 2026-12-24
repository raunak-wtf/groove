// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 46,
  versionName: "0.37.2",
  apk: "/api/app/latest/apk",
  sha256: "14b50e3dfbf414744aa4cf243ce6f3cf9211a67ecf5c784503ce5e17bf44b160",
  sizeBytes: 35413934,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
