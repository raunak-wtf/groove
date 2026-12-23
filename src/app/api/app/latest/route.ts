// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 41,
  versionName: "0.35.0",
  apk: "/api/app/latest/apk",
  sha256: "2f0a00b54a2203af73f30dd1cf0a07bfd20f1ac5d3d5320c8d819dd5fecd8fba",
  sizeBytes: 33820864,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
