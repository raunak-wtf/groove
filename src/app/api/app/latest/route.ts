import createUi from "../../../../../config/android-ota-51.json";
import legacyUi from "../../../../../config/android-ota-50.json";
import uiUpdate from "../../../../../config/android-ota.json";

// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 60,
  versionName: "0.42.1",
  apk: "/api/app/latest/apk",
  sha256: "b2a5ba16f694f552e1dcb6acdaf3ef98f6077924bc6d44abc5213bd67ee6ce43",
  sizeBytes: 25480878,
};

export async function GET(request: Request) {
  // v0.39.0 has a strict decoder and never sends a build number.
  const build = Number(new URL(request.url).searchParams.get("build"));
  return Response.json({ ...LATEST, uiUpdate: build >= 52 ? uiUpdate : build === 51 ? createUi : legacyUi }, { headers: { "Cache-Control": "no-store" } });
}
