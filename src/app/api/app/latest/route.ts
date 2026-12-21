// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 26,
  versionName: "0.25.1",
  apk: "/api/app/latest/apk",
  sha256: "2a848c0eeb9b96a243547a8c08efdaac8b0e1ab7b823d6137aea57396d3a0106",
  sizeBytes: 35330059,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
