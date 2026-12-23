import Link from "next/link";

export function LegalLinks({ notice = false }: { notice?: boolean }) {
  return (
    <div className="my-4 text-center text-sm leading-6">
      {notice && (
        <p>
          By continuing you agree to Groove’s terms and, when using YouTube, the{" "}
          <a className="underline" href="https://www.youtube.com/t/terms">
            YouTube Terms of Service
          </a>
          . Please read our privacy policy.
        </p>
      )}
      <nav
        aria-label="Legal"
        className="flex flex-wrap justify-center gap-4 text-cream"
      >
        <Link href="/terms">Terms</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/disclaimer">Disclaimer</Link>
      </nav>
    </div>
  );
}
