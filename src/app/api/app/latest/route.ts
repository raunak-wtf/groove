// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 33,
  versionName: "0.30.0",
  apk: "/api/app/latest/apk",
  sha256: "6f1099f07b512594733b55ef844fc9e91f2a4b185420d35472519f8484ed5918",
  sizeBytes: 32015971,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
