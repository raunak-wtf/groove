# Groove Android account sync

Native Groove and Groove on Vivi use separate Better Auth sessions. Sign in to each with the same Groove account. Neither client receives database or storage credentials.

## Server rollout

1. Apply `npm run db:mobile` against the Groove database already set up with the web feature tables. This additive migration installs the tables, indexes and publication function in one transaction. Drizzle schema push alone does not install the function.
2. Deploy the updated Next.js application with the existing Groove configuration. No changes to YouTube resolution or Dropin credentials are needed.
3. Confirm that an unauthenticated request to `/api/mobile?view=history` returns HTTP 401. Use two test sessions for one account and a third session for a different account to check account isolation.

## Using the apps

- In native Groove, open Library. In Groove on Vivi, sign in on Home and use the Groove history, favourites, playlists and queue controls there. Vivi's original local library remains separate.
- Opening a collection retrieves a fresh copy. Reopen it to see another device's latest changes. Recently opened lists have an encrypted offline cache bound to that login. Download audio separately on each device.
- Queue handoff is manual. Open Queue on the second device and choose Resume. Playback on the first device does not stop automatically. Active playback publishes a checkpoint about every 15 seconds and on transitions. The server ignores a late paused update from another session.
- The queue contains up to 100 entries, including up to 20 previous tracks where possible. The history and favourites views return the latest 100 distinct recordings. A second play moves an external recording to the top of history. The server never receives a YouTube playback URL.
- The Groove playlist picker supports owned playlists. External entries appear first in newest-added order. Groove catalogue tracks keep their web order. YouTube-only entries remain private to the account and are excluded from public web playlists.
- The cache is for reading. Changes made without connectivity are not queued for upload. Old local-only history and Vivi playlists are not automatically imported.

## Approved recordings

An editor can stage an uploaded recording by sending an authenticated POST to `/api/admin/approved-recordings`. Only stage assets cleared for public Groove distribution. Use Groove storage IDs for the audio, optional cover and optional artist avatar. The server validates that the media is readable and has the expected content type.

```json
{
  "id": "yt:abcdefghijk",
  "title": "Example track",
  "artist": "Example artist",
  "album": "Example album",
  "duration": 210,
  "audioFileId": "uploaded-audio-id",
  "coverFileId": "uploaded-cover-id",
  "avatarFileId": "uploaded-avatar-id",
  "authorized": true
}
```

Web music searches and native Android searches check up to ten distinct external IDs after the response. Android also checks on playback. The Android matching endpoint accepts IDs only. The server uses the editor's metadata, associates an existing artist by trimmed case-insensitive name, and avoids duplicate audio IDs or matching titles for that artist. It creates an album or appends the track when there is room. The publishing transaction marks the source as processed. Busy or failed transactions can retry on the next match. A DELETE with `?id=yt:abcdefghijk` withdraws a pending approval. Published songs use the ordinary Groove admin workflow.

An external play alone never copies YouTube audio to Dropin. Existing external favourites and playlist entries keep their source identity after publication.


With Dropin enabled, an approved local recording must be accessible on the web server’s persistent uploads volume. The importer reuses existing Dropin IDs and compares SHA-256 digests of staged local audio before transferring new bytes. It serializes large uploads and keeps the original local file. Already-hosted files are matched by ID or artist and title. The digest covers identical bytes and cannot identify re-encodes or distinguish recordings with identical catalogue metadata. If a remote upload succeeds but the database commit fails, check Dropin for an orphan before retrying. There is no cross-service transaction.
