// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 36,
  versionName: "0.31.0",
  apk: "/api/app/latest/apk",
  sha256: "6a6ce5ac36bb6dc3b7c274e2a587e7ebc4dfed1f4a07559b0acfb7003c78657c",
  sizeBytes: 32609809,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
