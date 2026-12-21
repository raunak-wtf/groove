// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 27,
  versionName: "0.26.0",
  apk: "/api/app/latest/apk",
  sha256: "fb8842c41298c7ec3ac5c6df54373ca45fc03bf347104dd33cad5a7c70162cb4",
  sizeBytes: 35986619,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
