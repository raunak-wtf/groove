import uiUpdate from "../../../../../config/android-ota.json";

// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 48,
  versionName: "0.38.0",
  apk: "/api/app/latest/apk",
  sha256: "bd2d1689ac50e4a2f64e526d3603c613bec106e768db02fd4d001b069cc6217c",
  sizeBytes: 34804324,
};

export async function GET() {
  return Response.json({ ...LATEST, uiUpdate }, { headers: { "Cache-Control": "no-store" } });
}
