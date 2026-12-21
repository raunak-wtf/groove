"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Disc3,
  ChartNoAxesColumn,
  ContactRound,
  SlidersHorizontal,
  AudioLines,
  Menu,
  Heart,
  House,
  LibraryBig,
  LogOut,
  Music4,
  Search,
  Settings2,
  Users2,
} from "lucide-react";
import { authClient, useSession } from "@/lib/auth-client";
import { Avatar } from "@/components/avatar";
import { RoleBadge } from "@/components/role-badge";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/home", label: "Home", icon: House },
  { href: "/search", label: "Search", icon: Search },
  { href: "/artists", label: "Artists", icon: Users2 },
  { href: "/library", label: "Library", icon: LibraryBig },
  { href: "/albums", label: "Albums", icon: Disc3 },
  { href: "/jam", label: "Jam", icon: AudioLines },
  { href: "/blend", label: "Blend", icon: Heart },
  { href: "/friends", label: "Friends", icon: ContactRound },
  { href: "/recap", label: "Recap", icon: ChartNoAxesColumn },
  { href: "/settings", label: "Settings", icon: SlidersHorizontal },
];

export function Sidebar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  const { data: session } = useSession();
  const router = useRouter();
  const role = (session?.user as { role?: string } | undefined)?.role ?? "user";
  const isAdmin = ["moderator", "manager", "admin", "super_admin"].includes(role);

  return (
    <>
      <nav className="mobile-nav" aria-label="Main">
        {NAV.filter(({ href }) => ["/home", "/library", "/search", "/jam"].includes(href)).map(
          ({ href, icon: Icon, label }) => (
            <Link key={href} href={href} aria-current={pathname.startsWith(href) ? "page" : undefined}>
              <Icon size={22} strokeWidth={pathname.startsWith(href) ? 2.6 : 1.9} />
              <span>{label}</span>
            </Link>
          ),
        )}
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          <Menu size={21} />
          <span>More</span>
        </button>
      </nav>
      {open && (
        <button
          className="fixed inset-0 z-[70] bg-ink/60 md:hidden"
          aria-label="Dismiss menu"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        className={cn(
          "side-rail flex h-full w-56 shrink-0 flex-col gap-2 overflow-y-auto bg-panel p-3",
          open && "menu-open",
        )}
        onClick={(e) => {
          if ((e.target as Element).closest("a")) setOpen(false);
        }}
      >
        <Link href="/home" className="flex items-center gap-2 px-2 py-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-cream text-ink">
            <Music4 className="h-5 w-5" fill="currentColor" />
          </span>
          <span className="hidden text-xl font-extrabold tracking-tight md:block">Groove</span>
        </Link>

        <nav className="flex flex-col gap-1">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex items-center gap-3 rounded-full px-3 py-2.5 font-semibold transition-colors",
                  active ? "bg-cream text-ink" : "text-midgrey hover:bg-softwhite/5 hover:text-softwhite",
                )}
                title={label}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="block">{label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Role-based admin section */}
        {isAdmin && (
          <div className="mt-2 border-t border-softwhite/10 pt-2">
            <p className="hidden px-3 pb-1 text-xs font-semibold tracking-wide text-midgrey uppercase md:block">
              Manage
            </p>
            {[
              { href: "/admin", label: "Dashboard", icon: Settings2 },
              { href: "/admin/artists", label: "Artists", icon: Users2 },
              { href: "/admin/songs", label: "Songs", icon: Music4 },
            ].map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  className={cn(
                    "flex items-center gap-3 rounded-full px-3 py-2.5 font-semibold transition-colors",
                    active ? "bg-cream text-ink" : "text-midgrey hover:bg-softwhite/5 hover:text-softwhite",
                  )}
                  title={label}
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="block">{label}</span>
                </Link>
              );
            })}
            <Link
              href="/admin/users"
              className={cn(
                "mt-1 flex items-center gap-3 rounded-full px-3 py-2.5 text-sm font-semibold transition-colors",
                pathname === "/admin/users"
                  ? "bg-cream text-ink"
                  : "text-midgrey hover:bg-softwhite/5 hover:text-softwhite",
              )}
              title="Users"
            >
              <Users2 className="h-5 w-5 shrink-0" />
              <span className="block">Users</span>
              {role === "super_admin" && (
                <span className="block">
                  <RoleBadge role={role} />
                </span>
              )}
            </Link>
          </div>
        )}

        <div className="mt-auto">
          {session?.user && (
            <div className="flex items-center gap-2 rounded-full bg-brand-deep/60 p-2">
              <Avatar name={session.user.name} image={session.user.image} className="h-9 w-9" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">{session.user.name}</div>
                <RoleBadge role={role} />
              </div>
              <button
                type="button"
                aria-label="Sign out"
                title="Sign out"
                onClick={async () => {
                  await authClient.signOut();
                  router.replace("/login");
                }}
                className="rounded-full p-2 text-midgrey transition-colors hover:bg-softwhite/10 hover:text-softwhite"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
