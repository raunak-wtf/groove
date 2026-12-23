// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 42,
  versionName: "0.35.1",
  apk: "/api/app/latest/apk",
  sha256: "432dee0053c66f94ae446f2c4d1fddc3cc51fa85489650e3953a58dd2a0bfd75",
  sizeBytes: 32840873,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
