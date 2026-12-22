// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 28,
  versionName: "0.27.0",
  apk: "/api/app/latest/apk",
  sha256: "0f1ef4e72de280d2293b7297db8a75c47e588bd7b4229bd8aba253b5cf0e087f",
  sizeBytes: 35559435,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
