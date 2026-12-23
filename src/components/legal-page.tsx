import Link from "next/link";
import { LegalLinks } from "./legal-links";

export function LegalPage({
  title,
  sections,
}: {
  title: string;
  sections: [string, string][];
}) {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12">
      <Link href="/" className="text-2xl font-bold text-cream">
        Groove
      </Link>
      <h1 className="mt-10 text-4xl font-bold">{title}</h1>
      <p className="mt-3">Groove by Cognixai.in · 23 December 2026</p>
      {sections.map(([heading, body]) => (
        <section key={heading} className="mt-8">
          <h2 className="mb-2 text-xl font-bold text-cream">{heading}</h2>
          <p className="leading-7">{body}</p>
        </section>
      ))}
      <h2 className="mb-2 mt-8 text-xl font-bold text-cream">
        YouTube and Google
      </h2>
      <p className="leading-7">
        Groove uses YouTube services. By using YouTube features you agree to the{" "}
        <a className="underline" href="https://www.youtube.com/t/terms">
          YouTube Terms of Service
        </a>
        . See the{" "}
        <a className="underline" href="https://policies.google.com/privacy">
          Google Privacy Policy
        </a>{" "}
        and{" "}
        <a
          className="underline"
          href="https://myaccount.google.com/permissions"
        >
          manage Google account permissions
        </a>
        .
      </p>
      <h2 className="mb-2 mt-8 text-xl font-bold text-cream">Contact</h2>
      <p className="leading-7">
        Cognixai.in operates Groove. Raunak Singh is the owner and developer.
        Contact us through{" "}
        <a className="underline" href="https://raunak.co">
          raunak.co
        </a>{" "}
        for support, privacy requests, safety concerns or rights claims. Include
        the affected username or content link. Never send passwords, chat keys
        or payment details.
      </p>
      <LegalLinks />
    </main>
  );
}
