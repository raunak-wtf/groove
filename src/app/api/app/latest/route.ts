// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 43,
  versionName: "0.36.0",
  apk: "/api/app/latest/apk",
  sha256: "40c6ed47ec50e89a3d3a3344486a68527b4303a8b6d4087a02640b3335ebc6b2",
  sizeBytes: 32873641,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
