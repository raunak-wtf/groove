import createUi from "../../../../../config/android-ota-51.json";
import legacyUi from "../../../../../config/android-ota-50.json";
import uiUpdate from "../../../../../config/android-ota.json";

import LATEST from "../../../../../config/android-release.json";

export async function GET(request: Request) {
  // v0.39.0 has a strict decoder and never sends a build number.
  const build = Number(new URL(request.url).searchParams.get("build"));
  return Response.json({ ...LATEST, uiUpdate: build >= 52 ? uiUpdate : build === 51 ? createUi : legacyUi }, { headers: { "Cache-Control": "no-store" } });
}
