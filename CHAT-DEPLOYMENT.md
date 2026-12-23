# Groove Chat deployment

Use one persistent Node process with `npm run build` and `npm start`. Pass the port through PORT or `-p`. Forward HTTPS and WebSocket upgrades at `/api/chat/live` to that process, preserving X-Groove-Ticket. Exclude that header and Authorization from logs. Allow idle intervals longer than the 25-second heartbeat. A typical reverse proxy needs HTTP/1.1 and Upgrade and Connection headers.

Tickets are single-use and expire after 15 seconds. Each socket lasts up to roughly ten minutes before a fresh authenticated handshake. Only invalidations are sent. Android fetches content through membership-checked routes and switches to polling when disconnected. Running `next start` directly or using `npm run dev` leaves polling enabled. Use that fallback for multiple replicas until the tickets and event bus are shared across processes.

## Optional Android push

1. Apply `npm run db:chat` against the intended database. The chat_devices table holds one FCM token per session and cascades on session deletion.
2. Enable Firebase Cloud Messaging for the Android package com.groove.music. Put the matching google-services.json in the Android app module before building. Keep it out of Git.
3. Set GROOVE_FCM_PROJECT to the project ID on the server. Configure Application Default Credentials with permission to send FCM messages, using a workload identity or GOOGLE_APPLICATION_CREDENTIALS pointing at a protected file outside the repository. Keep server credentials out of Android.
4. With two accounts, confirm incoming messages, reactions, typing expiry and read receipts. Disconnect the socket, send a message and verify reconciliation. Background the recipient and verify each sender has a single alert that opens their conversation. Verify Mark as read leaves newer messages unread. Check notification denial, sign-out, account switching and manual offline mode. Repeat while playing music.

Without Firebase configuration the chat APIs and foreground sockets still operate. Push is best effort. The data payload contains sender display name, unread count capped at four, recipient, thread and message IDs, event kind and timestamp. It excludes message contents, replies and attachments.

## Direct message actions in 0.33.0

Run `npm run db:chat` before deploying the new server. The migration adds message timestamps, forwarding flags, last-seen timestamps and per-account visibility and bookmark tables. Older clients can keep using the existing routes. Test the schema and actions with `node scripts/chat-actions.integration.cjs` and a disposable PostgreSQL connection supplied through CHAT_TEST_DB_URL. Run `npm run test:chat` for the protocol and validation tests.

Presence uses authenticated foreground chat sockets. Each person must have sent at least one remaining message, and both must have an active membership. A five-second grace period covers navigation and short reconnections. Last seen records the final disconnect and can lag during a network outage.

Long-press a message to open its actions. The bookmark icon in Chats lists private saves. The pin icon inside a conversation lists pins shared with the other participant. Both collections refer to the original messages and respect deletions. Forwarding creates independent copies in the destination chat. Private encrypted messages cannot be edited or forwarded.

Before rollout, check two devices with different accounts, then sign in to a second device on the same account. Check the following cases.

- Typing takes precedence over online status. Closing one device while another is chatting keeps the account online.
- Select multiple messages and forward them to a third conversation. Confirm order and attachment access there.
- Edit a quoted message, then hide it. The other person keeps the original, while the quote preview disappears for the person who hid it.
- Save and pin a message. Only the person who saved it should see it in Saved messages. Both people should see the pin. Delete the original for everyone and reopen both lists.
