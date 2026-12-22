// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 35,
  versionName: "0.30.2",
  apk: "/api/app/latest/apk",
  sha256: "013f8a7ca860a52e108b0c454dcb403c9150ea9179e8c50ab136c65e461646ef",
  sizeBytes: 31674257,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
