// Served release manifest for the in-app updater. The APK binary lives in the
// GitHub release (see src/app/api/app/latest/apk/route.ts for the redirect),
// so the web deploy never carries a 34 MB file. Bump all five fields together
// on each release: tag the release v<versionName>, upload the APK there, then
// update both this manifest and the redirect target.
const LATEST = {
  versionCode: 25,
  versionName: "0.25.0",
  apk: "/api/app/latest/apk",
  sha256: "14515d03f06b6a91322e1f15b501763609af99fb4efff05d75955648ebe2276b",
  sizeBytes: 35313675,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
