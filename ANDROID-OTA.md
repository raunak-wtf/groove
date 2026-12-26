# Groove Android UI updates

Android 0.39.0 (build 50) includes the verifier and the supported components. Older clients ignore the extra field in the existing app manifest. Install an OTA-capable APK once. This mechanism delivers data only. New native code, permissions, playback implementations, fonts and new components still require an APK.

## Shipping a layout

1. Edit `config/android-ui.json` in the web repository. Increment `revision` for every change, including rollout changes and reversions. Keep the build range limited to tested APKs. Start with a small `rollout` percentage. Each installation keeps its random bucket locally.
2. Run `npm run ota:sign` on the signing machine. Run `npm run ota:check` and review the configuration diff. The production build also checks the signature and matches the signed payload against the editable JSON.
3. Commit the updated `android-ui.json` and `android-ota.json`, push the web repository and redeploy Groove in Coolify. No APK release or database changes are required for these updates.
4. In Groove open Settings → About → Check for updates. Confirm the interface revision in Live interface updates. Automatic checks run on resume (one minute cooldown) and through the existing periodic worker, subject to Android scheduling. The app keeps the last valid signed layout offline.
5. To undo an update, publish a higher revision with `rollout` set to 0 to restore built-in defaults for everyone in that build range, or re-sign the previous layout with a higher revision. Devices outside a staged rollout use built-in defaults. Users can disable Live interface updates immediately.

## Supported changes

- Reorder all five dock tabs, adjust width, height, icon and indicator sizes, and set slide duration. Zero disables sliding.
- Choose groove, mint or peach accents. Adjust mini-player cover size, vertical spacing and the width where Previous appears.
- Toggle Home spotlight, set carousel timing and quick pick count, reorder or omit the listed music shelves. Trending stays available.
- Adjust the two search delays. All bounds are enforced by both the signer and the app.

## Signing

The P-256 signing key lives at `~/.config/groove-ota/signing.pem` on the signing machine. Keep an encrypted backup with restricted access. Never include it in Git, the APK, or Coolify. The web service only serves signed data. The Android app pins the public key in UiUpdates.kt. A lost or compromised signing key requires a new APK with a replacement pin. The init command is for initial provisioning only. Existing signed configurations can be served without the private key.

## Quick Create on build 51

Build 51 (v0.39.1) adds the floating create menu. Its built-in order is Blend, Jam, Playlist. Set `ui.quickCreate` to an ordered subset of `["blend", "jam", "playlist"]` or use `[]` to hide it. It appears on the five main tabs while online. Opening an item still requires confirmation before creation.

Build 50 lacks this component and requests the manifest without a build parameter. Keep its signed snapshot in `config/android-ota-50.json`. Build 51 requests `/api/app/latest?build=51` and verifies the current signed payload. Both receive the same APK metadata.

## Games on build 52

Build 52 (v0.40.0) adds the games drawer. Include `games` in `ui.quickCreate` to show the shortcut. Build 51 still receives `config/android-ota-51.json` and build 50 receives its original snapshot. The Games entry in chat is independent of the quick-create menu.

## Playback shortcut on build 53

Build 53 (v0.40.1) also shows Quick Create in the Now Playing, Lyrics and Queue headers while online. Revision 4 supports builds 52 and 53 with the same four actions. The player header requires the native update.

## Games on build 57

Revision 5 supports builds 52 through 57. Chrome Custom Tabs and the refreshed embedded games require the v0.40.5 APK. The signed layout keeps the same four Quick Create actions.

## Profile and Taste Maker on build 59

Revision 6 keeps the current layout for builds 52 through 59. The profile editor and Taste Maker require the v0.42.0 APK and updated backend. Run `npm run db:taste` before deploying.

## Chat usernames on build 60

Revision 7 extends the current layout to build 60. Four-character username editing requires v0.42.1 and the updated backend. Automatic usernames work on older clients once the database migration is applied.

## Playback stability on build 61

Revision 8 keeps the existing layout for builds 52 through 61. The playback priority and recovery changes require the v0.42.2 APK.
