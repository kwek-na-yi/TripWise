"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { clsx } from "clsx";
import { Bell, ChevronDown, Coins, Home, LogOut, Map as MapIcon, Settings, User } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/components/brand";
import { Avatar } from "@/components/ui/data";
import { useAuth } from "@/lib/auth";
import { useUnreadCount } from "@/lib/notifications";

const NAV = [
  { href: "/overview", label: "Overview", icon: Home },
  { href: "/trips", label: "My Trips", icon: MapIcon },
  { href: "/currency", label: "Currency Converter", short: "Currency", icon: Coins },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/settings", label: "Settings", icon: Settings },
];

function UserMenu() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  if (!user) return null;
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-full py-1 pl-1 pr-2 hover:bg-cream-200" aria-haspopup="menu" aria-expanded={open}>
        <Avatar id={user.id} name={user.name} src={user.profile.avatar} size={32} />
        <span className="hidden max-w-[120px] truncate text-sm font-medium text-navy-900 md:inline">{user.name}</span>
        <ChevronDown className="h-4 w-4 text-muted" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-2xl border border-line bg-white py-1.5 shadow-[var(--shadow-pop)] animate-fade-in">
          <div className="border-b border-line px-4 py-2.5">
            <div className="truncate text-sm font-semibold text-navy-900">{user.name}</div>
            <div className="truncate text-xs text-muted">{user.email}</div>
          </div>
          <Link role="menuitem" href="/profile" onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-2 text-sm text-ink hover:bg-cream-100">
            <User className="h-4 w-4 text-muted" /> Profile
          </Link>
          <Link role="menuitem" href="/settings" onClick={() => setOpen(false)} className="flex items-center gap-2.5 px-4 py-2 text-sm text-ink hover:bg-cream-100">
            <Settings className="h-4 w-4 text-muted" /> Settings
          </Link>
          <button
            role="menuitem"
            onClick={async () => {
              await logout();
              router.replace("/login");
            }}
            className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-danger hover:bg-danger-soft"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const unread = useUnreadCount();
  const isActive = (href: string) => pathname === href || (href !== "/overview" && pathname.startsWith(`${href}/`)) || (href === "/trips" && pathname.startsWith("/trips"));

  return (
    <div className="min-h-screen pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-line bg-cream-100/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-6 px-4 sm:px-6">
          <Link href="/overview" aria-label="TripWise home">
            <Logo />
          </Link>
          <nav className="hidden flex-1 items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={clsx(
                  "relative rounded-full px-3.5 py-2 text-sm font-medium transition",
                  isActive(item.href) ? "bg-navy-800 text-cream-50" : "text-navy-700 hover:bg-cream-200",
                )}
              >
                <span className="lg:hidden">{item.short ?? item.label}</span>
                <span className="hidden lg:inline">{item.label}</span>
                {item.href === "/notifications" && unread > 0 && (
                  <span className="ml-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-peach-400 px-1.5 text-[11px] font-bold text-navy-950">{unread > 99 ? "99+" : unread}</span>
                )}
              </Link>
            ))}
          </nav>
          <div className="ml-auto md:ml-0">
            <UserMenu />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-white/95 backdrop-blur md:hidden" aria-label="Main mobile">
        {NAV.map((item) => (
          <Link key={item.href} href={item.href} className={clsx("relative flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium", isActive(item.href) ? "text-navy-900" : "text-muted")}>
            <item.icon className="h-5 w-5" />
            {item.short ?? item.label.split(" ")[0]}
            {item.href === "/notifications" && unread > 0 && <span className="absolute right-[28%] top-1.5 h-2 w-2 rounded-full bg-peach-400" />}
          </Link>
        ))}
      </nav>
    </div>
  );
}
