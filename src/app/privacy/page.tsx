import { LegalPage } from "@/components/legal-page";
export default function Privacy() {
  return (
    <LegalPage
      title="Privacy policy"
      sections={[
        [
          "Accounts and devices",
          "We process email, password hashes, names, usernames, profile images, account roles, session identifiers, IP addresses, browser or device information and approximate country or locale to sign you in, protect accounts and deliver the service. Groove creates a searchable chat profile and assigns a username automatically. Other users can find your display name, username and photo and send you messages. You can edit your profile in Settings.",
        ],
        [
          "Listening and discovery",
          "Plays, timestamps, likes, follows, playlists, queue, playback position, search activity, preferences and device sync data support recommendations, history and playback across devices. Groove saves search terms, result clicks, skips, repeat plays, completion and time-of-day patterns to personalize music. Recent searches and downloads can also stay on your device. Public profiles, shared playlists, Jams and Blends expose activity to their audiences.",
        ],
        [
          "Search and outside services",
          "Search terms, track IDs and playback requests can reach YouTube and Google. Direct requests for audio or images can reveal your IP and device details. Groove can match result IDs against approved recordings to expand the shared catalogue. Lyrics providers such as LRCLIB and Kugou receive track details. Spotify imports and optional ListenBrainz submissions involve playlist or listening data and may require saved access tokens.",
        ],
        [
          "Messages and groups",
          "Groove stores chat profiles, membership, invitations, votes, messages, reactions, file metadata, scheduled sends and read or activity times. Participants can see shared content, mentions and typing activity. Group members see vote totals. The server stores who voted. Standard chats and groups are readable by the server. Optional private text encryption in supported direct chats does not protect attachments or routing metadata.",
        ],
        [
          "Storage and delivery",
          "Groove runs on a hosted server. PostgreSQL on Neon stores account and application records. Dropin or local server storage holds music, artwork, avatars and uploaded files including voice notes. Caches and backups may hold copies. Email services such as Resend may process your address for account mail. Hosting, storage and delivery providers may process data outside your country.",
        ],
        [
          "Android and notifications",
          "Camera, microphone and media selection are used for features you choose. Android stores app settings, cached chats, images and offline music locally. Firebase Cloud Messaging uses device tokens and message metadata including sender name, recipient and conversation identifiers, time and unread counts for alerts. A lock screen can reveal the sender. You can change notification and device permissions in Android Settings.",
        ],
        [
          "Retention and deletion",
          "Account and library records generally remain while the account is active. Chat content may remain until removed or expired. Deleting for yourself hides a message. Removal for everyone or expiry may leave database records pending cleanup. Recipients’ copies, forwarded messages, backups, logs and independently licensed catalogue files can remain. Clearing app data removes local downloads and can lose private keys.",
        ],
        [
          "Your choices",
          "Web Settings lets you review sessions, export selected account data and delete your account. Contact us for access, correction, deletion, objections or questions about data sharing. We may need to verify your identity. Revoking an external permission does not automatically erase data already shared.",
        ],
      ]}
    />
  );
}
