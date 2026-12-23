// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 38,
  versionName: "0.32.1",
  apk: "/api/app/latest/apk",
  sha256: "a519acce7ff8398c1ba5ec3fe7c81a9c73945cd41edd2ddd112471bb654061e8",
  sizeBytes: 32677033,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
