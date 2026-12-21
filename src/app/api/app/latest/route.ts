// Served release manifest for the in-app updater. The APK itself lives under
// public/apk and is served as a static file. Bump all five fields together on
// each release and remove the previous APK from the folder to keep deploys lean.
const LATEST = {
  versionCode: 25,
  versionName: "0.25.0",
  apk: "/apk/Groove-0.25.0.apk",
  sha256: "14515d03f06b6a91322e1f15b501763609af99fb4efff05d75955648ebe2276b",
  sizeBytes: 35313675,
};

export async function GET() {
  return Response.json(LATEST, { headers: { "Cache-Control": "no-store" } });
}
