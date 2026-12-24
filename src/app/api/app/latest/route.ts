import createUi from "../../../../../config/android-ota-51.json";
import legacyUi from "../../../../../config/android-ota-50.json";
import uiUpdate from "../../../../../config/android-ota.json";

// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 50,
  versionName: "0.39.0",
  apk: "/api/app/latest/apk",
  sha256: "20bb7ac0ee534bed5a33dfd79606f98acfb50447c025de3c804948df251ddd32",
  sizeBytes: 24532225,
};

export async function GET(request: Request) {
  // v0.39.0 has a strict decoder and never sends a build number.
  const build = Number(new URL(request.url).searchParams.get("build"));
  return Response.json({ ...LATEST, uiUpdate: build >= 52 ? uiUpdate : build === 51 ? createUi : legacyUi }, { headers: { "Cache-Control": "no-store" } });
}
