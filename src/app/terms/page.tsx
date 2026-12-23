import { LegalPage } from "@/components/legal-page";
export default function Terms() {
  return (
    <LegalPage
      title="Terms of service"
      sections={[
        [
          "Your account",
          "These terms cover Groove on Android and the web. Use Groove only if you are legally able to accept these terms and meet the age requirements of the services you use. Obtain parental permission where required. Keep your sign-in details private and report unauthorized access promptly.",
        ],
        [
          "Music and downloads",
          "Use music for personal listening within the permissions granted by the rights holder. Offline access is device specific. A download does not transfer ownership or grant redistribution rights. Do not extract files, bypass access controls, or upload recordings, artwork or lyrics without permission.",
        ],
        [
          "Chat and groups",
          "Respect others’ privacy. Do not impersonate people, harass, exploit, spam, distribute malicious files or share unlawful content. Group managers can invite or remove members and change roles. New members can read earlier group messages. Choose recipients carefully.",
        ],
        [
          "Your contributions",
          "You retain your rights. You allow Groove and its service providers to store, process, display and deliver what you share to the audiences you choose, as needed to operate the service. Catalogue submissions must include permission to host and stream them. We may remove content or restrict accounts to address misuse, legal obligations and safety risks.",
        ],
        [
          "Changes and leaving",
          "Features, availability and these terms can change. Check the date above for revisions. You can stop using Groove and request account deletion in web Settings. Mandatory consumer rights remain in effect.",
        ],
      ]}
    />
  );
}
