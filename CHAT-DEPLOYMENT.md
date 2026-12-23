# Groove Chat deployment

Use one persistent Node process with `npm run build` and `npm start`. Pass the port through PORT or `-p`. Forward HTTPS and WebSocket upgrades at `/api/chat/live` to that process, preserving X-Groove-Ticket. Exclude that header and Authorization from logs. Allow idle intervals longer than the 25-second heartbeat. A typical reverse proxy needs HTTP/1.1 and Upgrade and Connection headers.

Tickets are single-use and expire after 15 seconds. Each socket lasts up to roughly ten minutes before a fresh authenticated handshake. Only invalidations are sent. Android fetches content through membership-checked routes and switches to polling when disconnected. Running `next start` directly or using `npm run dev` leaves polling enabled. Use that fallback for multiple replicas until the tickets and event bus are shared across processes.

## Optional Android push

1. Apply `npm run db:chat` against the intended database. The chat_devices table holds one FCM token per session and cascades on session deletion.
2. Enable Firebase Cloud Messaging for the Android package com.groove.music. Put the matching google-services.json in the Android app module before building. Keep it out of Git.
3. Set GROOVE_FCM_PROJECT to the project ID on the server. Configure Application Default Credentials with permission to send FCM messages, using a workload identity or GOOGLE_APPLICATION_CREDENTIALS pointing at a protected file outside the repository. Keep server credentials out of Android.
4. With two accounts, confirm incoming messages, reactions, typing expiry and read receipts. Disconnect the socket, send a message and verify reconciliation. Background the recipient and verify each sender has a single alert that opens their conversation. Verify Mark as read leaves newer messages unread. Check notification denial, sign-out, account switching and manual offline mode. Repeat while playing music.

Without Firebase configuration the chat APIs and foreground sockets still operate. Push is best effort. The data payload contains sender display name, unread count capped at four, recipient, thread and message IDs, event kind and timestamp. It excludes message contents, replies and attachments.
