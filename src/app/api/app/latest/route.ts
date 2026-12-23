// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 39,
  versionName: "0.33.0",
  apk: "/api/app/latest/apk",
  sha256: "279fbb6ef66d634d34844015f1d77cc7aa863ee0a62aeb8500f2006b91076b28",
  sizeBytes: 33622623,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
