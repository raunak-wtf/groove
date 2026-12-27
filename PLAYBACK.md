# Groove playback

## Client contract

Send a GET to `/api/cdn/files/{audioFileId}` on the Groove origin. Dropin credentials stay on the server. Each new upload must have a fresh immutable ID. By default anyone with an ID can fetch that file. For signed-in playback set `GROOVE_PRIVATE_MEDIA=true` before building and keep it set when starting the server. This mode disables the Groove service worker and sets private media responses to no-store. Previously public files may still exist in upstream or browser caches. Use new identifiers before treating a previously public file as restricted.

- Use a single byte range such as `bytes=0-` for progressive playback. Validate HTTP 206 and Content-Range. A full GET returns HTTP 200.
- For a likely next selection, request `bytes=0-524287` at low priority. Skip speculative requests while data saving is enabled or the network is slow. Avoid overlapping preloads.
- The web player warms featured and hovered tracks. It waits for three seconds of playback and 15 seconds of buffered audio before warming the next intro. With Preload next enabled, a second audio element prepares the next song after the current song buffers to the end. Data saver disables speculative audio loading.
- The production worker stores complete responses on the device and slices them for seeks. Its adjustable target defaults to 512 MiB and is subject to browser storage limits and eviction. Development mode unregisters the worker. A new tunnel hostname has separate device storage.
- Android can use the same route, immutable IDs and range requests. Store playback state separately from queue metadata so clock updates do not redraw the library.

## Server behavior

The server uses Node fetch connection pooling. The in-process cache holds up to 128 MiB of media payloads, with a 32 MiB per-object limit and 512 entries. Active responses, runtime overhead and network buffers require additional memory. A restart clears memory. After a successful full audio fill, the server asynchronously saves the first 512 KiB of eligible recordings under `data/intros-v1`. The writer queues up to four starts and maintains a working set of 256 files per process. Use a writable persistent volume for this directory to keep starts across container replacements. Use a separate directory per replica. Read-only deployments continue streaming without disk writes. Replicas have independent caches. Larger recordings stream directly. The cache admits at most 12 simultaneous fills before falling back to direct requests.

Inspect the X-Groove-Cache response header for `miss`, `prefix`, `shared`, or `hit`. Direct passthrough may omit it. A `prefix` response serves the cached intro immediately while requesting the remaining bytes from storage. A slow continuation can still cause buffering. A fully cold request depends on Dropin.

### Interrupted playback

Android streams use `?grooveOffset=<byte>` with identity encoding. A 200 response with an exact `X-Groove-Range` is expected for this path. The web benchmark checks standard 206 ranges separately. Test both against deployed proxies, including a cold track. For an interrupted full audio cache fill of at least 64 KiB, the web server makes one shared range retry after a partial transfer drops or stops progressing for 5.5 seconds. It rejects incorrect byte spans, content types, lengths or changed ETags and discards failed fills. Uncached passthroughs remain the player's responsibility.

For Android playback tests, switch between Wi-Fi and mobile data during a stream, start a large download and send chat attachments. Check that playback resumes at the same position, that a manual offline switch is immediate, and that paused playback restores transfer speed. A transient loss of network validation gets a 15-second grace period during playback. The app slows background transfers below eight seconds of playable audio and restores the normal playing rate at sixteen seconds.

## Verification

- `npm run test:media` uses mock storage to test concurrent readers, cancellation, malformed requests, truncated responses and range correctness.
- `npm run bench:media` reads ten library IDs from the configured database. It times the first byte and first 128 KiB at two offsets, first at the storage layer and then through NEXT_PUBLIC_APP_URL. It does not record plays or measure audio decoding.
- For playback timings, run the production build, use a fresh browser profile for each track, and measure from calling play to the resolution of its promise. Record the response cache header. Repeat in a second fresh profile for server hits. For device replay, confirm Cache Storage contains the completed file and play again in the same profile. Count waiting events after playback starts. Report the sample count and observation window with each run.

## Listening state and queue

Groove stores the last personal queue and position under an account-specific key in localStorage. Restore is paused. The clock is checkpointed every five seconds during playback and on pause, seek, page hide and visibility changes. Each browser keeps its own state. Settings lets listeners continue on another browser connected to the same account. While a personal player is open it reports the current song, queue and position roughly every eight seconds during playback and every twenty seconds when paused and visible. Remote control depends on polling and browser autoplay policy. Jam playback stays separate. A play is recorded when the audio element reports playback, never just for restoring the queue.

Drag the handle beside an upcoming track, or focus it and use Space, the arrow keys and Space again. Escape cancels a keyboard drag. Clearing upcoming songs leaves autoplay enabled if it was already on. Repeat, shuffle and autoplay controls are inside Now Playing. Jam playback uses the shared session's controls.

## Recommendation signals

Run `npm run index:sound` after importing new songs or setting up another host. The command reads up to 768 KiB per unindexed file using the configured storage provider. FFmpeg processes up to 20 seconds of each intro. It writes aggregate energy, waveform change, dynamics and pulse features to the local ignored file `data/sound-v1.json`. No audio samples or user identifiers are stored in that file. New uploads use metadata until the next indexing run.

Home and radio share a scorer using audio similarity, words from available lyrics, artists, genre, listening history, likes, follows and regional and popularity signals. Recent plays are weighted down and consecutive artists are penalized. These are heuristics. Run `npm run test:taste` for deterministic ranking checks. The optional `seed` parameter on `/api/recommendations` identifies the current song. Use `exclude` for up to 100 comma-separated track IDs.


## Preparing a deployment

1. Run `npm run db:web` once on an existing Groove schema. This migration preserves playlists and defaults social sharing to private. The deployment readiness probe at `/api/health` checks database connectivity and access to listener settings.
2. Set the canonical public origin in `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL`. Set `APP_ORIGINS` to any additional trusted origins, comma-separated. Build again if the host changes.
3. Configure `RESEND_API_KEY` on the server with sending access to the verified domain `groove.raunak.wtf`. Groove sends from `Notify@groove.raunak.wtf`. Deploy the OTP-capable clients with the server. Older Android builds cannot complete new email logins. In Coolify, set the server runtime variables `GOOGLE_CLIENT_ID` (web client) and `GOOGLE_CLIENT_SECRET` (web secret). Set `BETTER_AUTH_URL` and `NEXT_PUBLIC_APP_URL` to the production origin. Register `https://groove.raunak.wtf/api/auth/callback/google` as the exact web redirect URI. For Android, register `com.groove.music` with the installed APK’s signing certificate SHA-1 in the same Google project and set `GOOGLE_ANDROID_CLIENT_ID` on the server. Redeploy and check `/api/auth-options` for `google: true` and a populated `googleServerClientId`. Android uses this public web client ID as the token audience. Keep the secret exclusively on the server.
4. Run `npm run index:sound` and `npm run cache:intros` after catalog imports. The latter reads the first 512 KiB of up to 256 popular tracks and keeps at most 128 MiB of audio plus headers in `data/intros-v1`. It skips small files, recordings over 32 MiB, and invalid range responses. The disk index is per deployment. Keep it outside public directories and refresh it after removing songs. A failed continuation discards that intro so a retry can request the full stream.
5. Run `npm run typecheck`, `npm run test:taste`, `npm run test:media` and `npm run build` before starting the server. Verify sign-in, authenticated endpoints, media ranges, and revocation on the deployed host.

## Backup and recovery

`npm run db:backup` uses PostgreSQL client tools and writes a restricted custom-format archive to `BACKUP_DIR` or `data/backups`. Use a direct database connection in `DB_BACKUP_URL` if the pooled `DB_URL` does not support dumping. The script checks the archive table of contents with pg_restore. It does not schedule uploads, back up Dropin objects or validate a complete restore. Protect archives as sensitive account data. Store encrypted copies off-host and test restoring to an empty isolated database before relying on them.

## Lyrics and expressive UI

Timed lyrics are resolved from LRCLIB, LyricsPlus, lrc.red through BiniLyrics, Unison, KuGou and an optional BetterLyrics key (`BETTER_LYRICS_API_KEY`). Apple Music TTML syllables are converted to enhanced LRC with inline word timestamps before validation. Results are checked against the recording's title, credited artists and length; word-timed matches outrank line-only and plain text. The active lyric line fills word by word on the playback clock, and per-song timing adjustments stay on the device. Manual `admin` edits are never overwritten.

The current track's artwork is sampled on a small canvas to set `--art-a` and `--art-b` for the dock, expanded player, lyrics and ambient glow. Palette extraction falls back to the brand colours when an image cannot be read. Frosted layers use `backdrop-filter` on the dock's pseudo-element so fixed lyrics and queue panels keep the viewport as their containing block. Reduced-motion settings disable ambient drift and transitions.

## Player controls and diagnostics

Playback speed (0.5×–2×) uses `defaultPlaybackRate` and `playbackRate`. Skip silence routes the stream through a Web Audio analyser and advances only after sustained quiet; it falls back to normal playback when Web Audio is unavailable. Automix uses an equal-power crossfade and a 4 second default when the crossfade slider is off. The sleep timer can stop after the current track. Settings includes a Stats for nerds panel that reads the audio element, Network Information API and a one-byte range request for content type, estimated bitrate and `X-Groove-Cache`. Media Session receives position state updates. Data saver, 2G or links under 0.7 Mbps pause speculative preloading.

## Scrobbling and playlist import

Run `npm run db:web` after updating to add the scrobbling columns. ListenBrainz tokens are validated server-side and never returned to the browser. Last.fm appears when `LASTFM_API_KEY` and `LASTFM_API_SECRET` are set; the OAuth callback returns to `/api/scrobble/lastfm/callback`. Spotify playlist import appears when `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` are set and matches public playlist tracks to the Groove catalog by normalized title, credited artist and nearest duration. A started play sends now-playing and a natural finish signal sends a completed listen. Failures are best-effort and do not block playback.

## Listening behavior

The mix scorer varies the daily mix at UTC midnight and weekly discovery on Monday. Catalog changes, listening history, song feedback, and saves can still affect each mix within its period. A recap counts recorded play starts and distinct UTC listening days. It does not infer time listened from a track's full duration.

The equalizer and volume compressor use Web Audio. Preloading and crossfade depend on browser buffering and audio permissions. For sample-accurate album transitions, verify the encoded files and decoder behavior separately. The web app has no user-managed offline downloads.
