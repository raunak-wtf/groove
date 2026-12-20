# Groove playback

## Client contract

Send a GET to `/api/cdn/files/{audioFileId}` on the Groove origin. Dropin credentials stay on the server. Each new upload must have a fresh immutable ID. The media endpoint is public to anyone with the ID. It does not enforce subscription or membership access.

- Use a single byte range such as `bytes=0-` for progressive playback. Validate HTTP 206 and Content-Range. A full GET returns HTTP 200.
- For a likely next selection, request `bytes=0-524287` at low priority. Skip speculative requests while data saving is enabled or the network is slow. Avoid overlapping preloads.
- The web player warms featured and hovered tracks. It waits for three seconds of playback and 15 seconds of buffered audio before warming the next intro. A complete speculative download requires the current song to have buffered to the end and an active media worker.
- The production worker stores complete responses on the device and slices them for seeks. Its 1.5 GiB target is subject to browser storage limits and eviction. Development mode unregisters the worker. A new tunnel hostname has separate device storage.
- Android can use the same route, immutable IDs and range requests. Store playback state separately from queue metadata so clock updates do not redraw the library.

## Server behavior

The server uses Node fetch connection pooling. The in-process cache holds up to 128 MiB of media payloads, with a 32 MiB per-object limit and 512 entries. Active responses, runtime overhead and network buffers require additional memory. A restart clears the cache. Replicas have independent caches. Larger recordings stream directly. The cache admits at most 12 simultaneous fills before falling back to direct requests.

Inspect the X-Groove-Cache response header for `miss`, `prefix`, `shared`, or `hit`. Direct passthrough may omit it. A `prefix` response serves the cached intro immediately while requesting the remaining bytes from storage. A slow continuation can still cause buffering. A fully cold request depends on Dropin.

## Verification

- `npm run test:media` uses mock storage to test concurrent readers, cancellation, malformed requests, truncated responses and range correctness.
- `npm run bench:media` reads ten library IDs from the configured database. It times the first byte and first 128 KiB at two offsets, first at the storage layer and then through NEXT_PUBLIC_APP_URL. It does not record plays or measure audio decoding.
- For playback timings, run the production build, use a fresh browser profile for each track, and measure from calling play to the resolution of its promise. Record the response cache header. Repeat in a second fresh profile for server hits. For device replay, confirm Cache Storage contains the completed file and play again in the same profile. Count waiting events after playback starts. Report the sample count and observation window with each run.

## Listening state and queue

Groove stores the last personal queue and position under an account-specific key in localStorage. Restore is paused. The clock is checkpointed every five seconds during playback and on pause, seek, page hide and visibility changes. A different browser, device or tunnel hostname has its own state. A play is recorded when the audio element reports playback, never just for restoring the queue.

Drag the handle beside an upcoming track, or focus it and use Space, the arrow keys and Space again. Escape cancels a keyboard drag. Clearing upcoming songs leaves autoplay enabled if it was already on. Repeat, shuffle and autoplay controls are inside Now Playing. Jam playback uses the shared session's controls.

## Recommendation signals

Run `npm run index:sound` after importing new songs or setting up another host. The command reads up to 768 KiB per unindexed file using the configured storage provider. FFmpeg processes up to 20 seconds of each intro. It writes aggregate energy, waveform change, dynamics and pulse features to the local ignored file `data/sound-v1.json`. No audio samples or user identifiers are stored in that file. New uploads use metadata until the next indexing run.

Home and radio share a scorer using audio similarity, words from available lyrics, artists, genre, listening history, likes, follows and regional and popularity signals. Recent plays are weighted down and consecutive artists are penalized. These are heuristics. Run `npm run test:taste` for deterministic ranking checks. The optional `seed` parameter on `/api/recommendations` identifies the current song. Use `exclude` for up to 100 comma-separated track IDs.
