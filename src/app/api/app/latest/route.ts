// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 45,
  versionName: "0.37.1",
  apk: "/api/app/latest/apk",
  sha256: "90495d6d76411c9d9c371711d88770b37f12799f42e9ae26f1902f2363b48e5f",
  sizeBytes: 34360648,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
