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

## Timed DMs in 0.34.0

Apply `npm run db:chat` before starting this version. Use `npm start` for the production timer. It wakes on server startup, when a message is scheduled and at the next known deadline. A one-minute check picks up work submitted on another instance. Set GROOVE_CHAT_WORKER=0 only on instances where a different instance runs the worker.

The clock button by the message composer opens the send-time and lifetime controls. Use a standalone text draft for timed sends. Both regular and private text work. Date and time use the device's local time zone and are sent as UTC epoch milliseconds. Each sender may queue 50 texts per conversation, up to a year ahead. Removing a conversation cancels the sender's pending messages there.

A message queued during normal operation can be delivered after a server restart, even if the sender is offline. Its lifetime begins on insertion into the conversation. Postgres filters expired messages at read time and the timer removes them in batches. The message body is omitted from inbox summaries, reply quotes and push data. Older clients receive an update notice. Timed messages cannot be saved, pinned, edited or forwarded through the API. Disappearing messages cannot prevent screenshots or copying, and database backups can retain historical data.

Run the chat integration test with a disposable TLS PostgreSQL database. On two phones, test a one-minute expiry, cancellation, a private scheduled message with the sender offline, and delayed delivery across a server restart. Verify the recipient cannot see scheduled text before its due time and an older version never receives disappearing text.

## Android groups in 0.35.0

Run `npm run db:chat` and `npm run db:mobile` before deploying this server and distributing the APK. The groups endpoint uses new invitation and vote tables, role flags, announcement flags and poll options. Check that /terms, /privacy and /disclaimer are reachable without a session. Confirm that the operator contact accepts privacy and copyright requests.

Use three accounts to test Chat → Groups & invitations. Create a private group, invite a username and verify that the recipient can decline or join. Confirm that an invitation alone does not reveal messages. Members can see the most recent 100 messages, including history from before joining. They can mention others, create polls and change a vote. Administrators can invite, announce and remove ordinary members. Owners can also change roles or transfer ownership. The last owner can delete the group when alone. Check that a removed member immediately loses API access.

Group text is stored on the server. This version uses live refresh while viewing groups and polling on disconnect. Direct message encryption, attachments, notifications and timed delivery do not extend to group posts.

## Automatic usernames

Run `npm run db:handles` after `npm run db:chat`. This installs the signup trigger and creates missing chat profiles without replacing existing usernames. Accounts become discoverable by display name and generated username. Listeners can change the handle in their profile. Run `npm run test:handles` to exercise the migration in an isolated schema that rolls back.
