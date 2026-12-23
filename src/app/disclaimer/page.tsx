import { LegalPage } from "@/components/legal-page";
export default function Disclaimer() {
  return (
    <LegalPage
      title="Music and service disclaimer"
      sections={[
        [
          "Independent service",
          "Groove is operated by Cognixai.in. Google, YouTube, Spotify, Dropin and other providers own their respective brands. References to their products do not imply endorsement, partnership or sponsorship.",
        ],
        [
          "Rights and sources",
          "Artists and rights holders retain rights to recordings, artwork, lyrics and other works. Search listings and playback availability are not a grant of copying rights. Groove uses Dropin for hosted files. Third-party streams, permissions and availability can change by region or account.",
        ],
        [
          "Service limits",
          "Playback quality, lyric timing, notifications, file availability and synchronization depend on devices, networks and providers. Keep your own copies of original uploads. Inspect files from other users before opening them. Nothing here limits rights or liability that cannot legally be excluded.",
        ],
        [
          "Report a problem",
          "For copyright complaints, identify the work, the exact Groove link or track, your relationship to the rights holder and how to reach you. For abuse reports include the relevant username, group and time. Share only information needed to investigate.",
        ],
      ]}
    />
  );
}
