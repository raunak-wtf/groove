import createUi from "../../../../../config/android-ota-51.json";
import legacyUi from "../../../../../config/android-ota-50.json";
import uiUpdate from "../../../../../config/android-ota.json";

// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 59,
  versionName: "0.42.0",
  apk: "/api/app/latest/apk",
  sha256: "8eaebb371cead032c48febee32f9c643586408c826097a3c12e110ec4e7e5443",
  sizeBytes: 25480878,
};

export async function GET(request: Request) {
  // v0.39.0 has a strict decoder and never sends a build number.
  const build = Number(new URL(request.url).searchParams.get("build"));
  return Response.json({ ...LATEST, uiUpdate: build >= 52 ? uiUpdate : build === 51 ? createUi : legacyUi }, { headers: { "Cache-Control": "no-store" } });
}
