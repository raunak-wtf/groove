# Groove music service

Android and the web service compile the same Kotlin files in [shared](./shared).
The service uses the JVM artifact of [InnerTubeX v0.14.0](https://github.com/MetrolistGroup/innertubex/tree/v0.14.0).
The Android project uses its Android artifact. Keep both dependencies aligned when upgrading.

## Running with Next.js

Install JDK 21 and set JAVA_HOME. The wrapper uses Gradle 9.9.4. From the repository root, run `npm run music:build` once per build.
Run `npm run music:start` as a separate long-running process alongside `npm start` or `npm run dev`.
The distribution is self-contained under `music-engine/build/install/groove-engine` except for Java.
Deploy both processes on the same host and network namespace. A serverless Next.js runtime alone cannot host this configuration.

The service binds only to 127.0.0.1 on port 43821. Keep it private. The static request header prevents accidental browser access and is not authentication.
Only expose Next.js. Its /api/music route checks the Groove session, accepts a bounded query or video ID, and forwards single byte ranges without user cookies. No signed media URLs are stored in playlists. Use a trusted single-tenant host.

Search tries anonymous YouTube Music song results, then public search. Tracks without direct audio use the visible video player if embedding is allowed. The fallback does not participate in Media3 or web audio queue automation. Android offline storage only works for supported direct streams. Groove playlists and Jam rooms use local catalogue IDs.

Review [the GPLv3 dependency license](https://github.com/MetrolistGroup/innertubex/blob/v0.14.0/LICENSE) before distributing builds.
