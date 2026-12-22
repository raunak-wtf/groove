// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 34,
  versionName: "0.30.1",
  apk: "/api/app/latest/apk",
  sha256: "44921bc7657e1eaeac587789f9f7940893e9311ba2c49cfc017f95ad66ed2fd2",
  sizeBytes: 32017339,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
