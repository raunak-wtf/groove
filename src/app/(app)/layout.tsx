"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useSession } from "@/lib/auth-client";
import { Sidebar } from "@/components/sidebar";
import { PlayerProvider } from "@/components/providers";
import { PlayerBar } from "@/components/player-bar";
import { Spinner } from "@/components/skeletons";

/** Authenticated app shell: sidebar + content + global player bar. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { data: session, isPending } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!isPending && !session)
      router.replace(
        pathname === "/jam" || pathname.startsWith("/collection/")
          ? "/login?next=" + encodeURIComponent(pathname + location.search)
          : "/login",
      );
  }, [isPending, session, router, pathname]);

  if (isPending || !session) {
    return (
      <main className="flex min-h-screen items-center justify-center">
        <Spinner className="h-8 w-8" />
      </main>
    );
  }

  return (
    <PlayerProvider key={session.user.id} userId={session.user.id}>
      <div className="flex h-dvh overflow-hidden">
        <Sidebar />
        <main className="min-w-0 flex-1 overflow-y-auto pb-48 md:pb-32" key={pathname}>
          <div className="mx-auto max-w-screen-2xl px-4 py-6 sm:px-8">{children}</div>
        </main>
        <PlayerBar />
      </div>
    </PlayerProvider>
  );
}
