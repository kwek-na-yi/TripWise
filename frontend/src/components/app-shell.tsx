"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { clsx } from "clsx";
import {
  ArrowLeft,
  Bell,
  ChevronsUpDown,
  Coins,
  Home,
  LogOut,
  Menu,
  Plane,
  Settings,
  Sparkles,
  User,
  X,
  type LucideIcon,
} from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { NameOnboarding } from "@/components/auth/name-onboarding";
import { Logo } from "@/components/brand";
import { Avatar } from "@/components/ui/data";
import { useFocusTrap } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { formatDateRange } from "@/lib/format";
import { useChatUnread, useUnreadCount } from "@/lib/notifications";
import { TRIP_SECTIONS, activeSection } from "@/lib/trip-nav";
import type { Trip } from "@/lib/types";
import { useMenuKeyboard } from "@/components/ui/menu";

/* ------------------------------------------------------------------ */
/* Navigation model                                                     */
/* ------------------------------------------------------------------ */

const GLOBAL_NAV: { href: string; label: string; short: string; icon: LucideIcon }[] = [
  { href: "/overview", label: "Home", short: "Home", icon: Home },
  { href: "/trips", label: "My Trips", short: "Trips", icon: Plane },
  { href: "/currency", label: "Currency Converter", short: "Currency", icon: Coins },
  { href: "/notifications", label: "Notifications", short: "Alerts", icon: Bell },
  { href: "/settings", label: "Settings", short: "Settings", icon: Settings },
];

/* ------------------------------------------------------------------ */
/* Current-trip context: the trip layout tells the shell which trip is open */
/* ------------------------------------------------------------------ */

const ShellTripContext = createContext<(trip: Trip | null) => void>(() => {});

export function useRegisterShellTrip(trip: Trip | null) {
  const set = useContext(ShellTripContext);
  useEffect(() => {
    set(trip);
  }, [trip, set]);
  useEffect(() => () => set(null), [set]);
}

/* ------------------------------------------------------------------ */

function NavItem({ href, label, icon: Icon, active, parent, badge, compact, onNavigate }: { href: string; label: string; icon: LucideIcon; active: boolean; parent?: boolean; badge?: number; compact?: boolean; onNavigate?: () => void }) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "group relative flex items-center gap-3 rounded-lg px-3 font-medium transition-colors",
        compact ? "py-1.5 text-[13px]" : "py-2 text-sm",
        active ? "bg-navy-700 text-white shadow-[inset_0_0_0_1px_rgb(108_145_199/0.35)]" : parent ? "text-white hover:bg-white/[0.06]" : "text-navy-200 hover:bg-white/[0.06] hover:text-white",
      )}
    >
      {active && <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-navy-400" aria-hidden="true" />}
      <Icon className={clsx("h-[18px] w-[18px] shrink-0", active ? "text-navy-300" : "text-navy-300/80 group-hover:text-navy-200")} />
      <span className="truncate">{label}</span>
      {!!badge && badge > 0 && (
        <span className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-peach-300 px-1.5 text-[11px] font-bold leading-5 text-navy-950" aria-label={`${badge} unread`}>
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </Link>
  );
}

function UserMenu({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setOpen(false), []);
  useMenuKeyboard(menuRef, buttonRef, open, closeMenu);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  if (!user) return null;
  const close = () => {
    setOpen(false);
    onNavigate?.();
  };
  return (
    <div className="relative" ref={ref}>
      <button ref={buttonRef} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-white/[0.06]" aria-haspopup="menu" aria-expanded={open}>
        <Avatar id={user.id} name={user.name} src={user.profile.avatar} size={34} className="ring-navy-800" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-white">{user.name}</span>
          <span className="block truncate text-xs text-navy-300">{user.email}</span>
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-navy-300" />
      </button>
      {open && (
        <div ref={menuRef} role="menu" aria-label="Account" className="absolute bottom-full left-0 right-0 z-40 mb-2 overflow-hidden rounded-xl border border-line bg-white py-1.5 shadow-[var(--shadow-pop)] animate-fade-in">
          <Link role="menuitem" href="/profile" onClick={close} className="flex items-center gap-2.5 px-4 py-2 text-sm text-ink hover:bg-navy-50">
            <User className="h-4 w-4 text-muted" /> Profile
          </Link>
          <Link role="menuitem" href="/settings" onClick={close} className="flex items-center gap-2.5 px-4 py-2 text-sm text-ink hover:bg-navy-50">
            <Settings className="h-4 w-4 text-muted" /> Settings
          </Link>
          <div className="my-1 border-t border-line" />
          <button
            role="menuitem"
            onClick={async () => {
              close();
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

function SidebarContent({ trip, pathname, unread, chatUnread = 0, onNavigate }: { trip: Trip | null; pathname: string; unread: number; chatUnread?: number; onNavigate?: () => void }) {
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const tripBase = trip ? `/trips/${trip.id}` : "";
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center px-5">
        <Link href="/overview" aria-label="TripWise AI home" onClick={onNavigate}>
          <Logo light />
        </Link>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 pb-4 scrollbar-none" aria-label="Main">
        <div className="flex flex-col gap-0.5">
          {GLOBAL_NAV.map((item) => (
            <NavItem key={item.href} href={item.href} label={item.label} icon={item.icon} active={!trip && isActive(item.href)} parent={!!trip && item.href === "/trips"} badge={item.href === "/notifications" ? unread : undefined} onNavigate={onNavigate} />
          ))}
        </div>
        {trip && (
          <div className="mt-6" aria-label="Current trip">
            <div className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-navy-300">Current trip</div>
            <Link href={tripBase} onClick={onNavigate} className="mb-2 block rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5 hover:bg-white/[0.07]">
              <div className="truncate text-sm font-semibold text-white" title={trip.name}>
                {trip.name}
              </div>
              <div className="mt-0.5 truncate text-xs text-navy-300">{formatDateRange(trip.start_date, trip.end_date)}</div>
            </Link>
            <div className="flex flex-col gap-0.5">
              {TRIP_SECTIONS.map((item) => (
                <NavItem key={item.key} href={item.seg ? `${tripBase}/${item.seg}` : tripBase} label={item.label} icon={item.icon} active={activeSection(pathname, tripBase)?.key === item.key} badge={item.key === "group" ? chatUnread : undefined} onNavigate={onNavigate} />
              ))}
              <NavItem href={`${tripBase}/assistant`} label="Ask TripWise AI" icon={Sparkles} active={pathname.startsWith(`${tripBase}/assistant`)} onNavigate={onNavigate} />
            </div>
            <Link href="/trips" onClick={onNavigate} className="mt-3 flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-medium text-navy-300 hover:bg-white/[0.06] hover:text-white">
              <ArrowLeft className="h-4 w-4" /> All trips
            </Link>
          </div>
        )}
      </nav>
      <div className="shrink-0 border-t border-white/10 p-3">
        <UserMenu onNavigate={onNavigate} />
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const unread = useUnreadCount();
  const [trip, setTripState] = useState<Trip | null>(null);
  const [drawer, setDrawer] = useState(false);
  const setTrip = useCallback((t: Trip | null) => setTripState(t), []);
  const shownTrip = trip && pathname.startsWith(`/trips/${trip.id}`) ? trip : null;
  const chatUnread = useChatUnread(shownTrip?.id ?? null, !!shownTrip && pathname.startsWith(`/trips/${shownTrip.id}/chat`));

  // The mobile drawer behaves like any dialog: focus moves in, Tab stays inside, Escape closes,
  // and focus returns to the menu button.
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeDrawer = useCallback(() => setDrawer(false), []);
  useFocusTrap(drawerRef, drawer, closeDrawer);

  const mobileActive = useMemo(() => (href: string) => pathname === href || pathname.startsWith(`${href}/`), [pathname]);

  return (
    <ShellTripContext.Provider value={setTrip}>
      <div className="min-h-screen bg-canvas">
        <a href="#main" className="sr-only z-50 rounded-lg bg-white px-4 py-2 font-semibold text-navy-900 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
          Skip to content
        </a>
        {/* Desktop sidebar */}
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-[260px] bg-navy-900 lg:block">
          <SidebarContent trip={shownTrip} pathname={pathname} unread={unread} chatUnread={chatUnread} />
        </aside>

        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-navy-900 px-4 lg:hidden">
          <button type="button" onClick={() => setDrawer(true)} className="-ml-2 rounded-lg p-2 text-navy-100 hover:bg-white/10" aria-label="Open navigation" aria-expanded={drawer}>
            <Menu className="h-5 w-5" />
          </button>
          <Link href="/overview" aria-label="TripWise AI home">
            <Logo light className="[&_svg]:h-7 [&_svg]:w-7" />
          </Link>
          <Link href="/notifications" className="relative -mr-2 rounded-lg p-2 text-navy-100 hover:bg-white/10" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}>
            <Bell className="h-5 w-5" />
            {unread > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-peach-300" />}
          </Link>
        </header>

        {/* Mobile drawer */}
        {drawer && (
          <div ref={drawerRef} tabIndex={-1} className="fixed inset-0 z-50 outline-none lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
            <div className="absolute inset-0 bg-navy-950/60 animate-fade-in" onClick={() => setDrawer(false)} />
            <div className="absolute inset-y-0 left-0 w-[min(300px,85vw)] bg-navy-900 shadow-[var(--shadow-pop)] animate-fade-in">
              <button type="button" onClick={() => setDrawer(false)} className="absolute right-3 top-3.5 rounded-lg p-2 text-navy-200 hover:bg-white/10" aria-label="Close navigation">
                <X className="h-5 w-5" />
              </button>
              <SidebarContent trip={shownTrip} pathname={pathname} unread={unread} chatUnread={chatUnread} onNavigate={() => setDrawer(false)} />
            </div>
          </div>
        )}

        <div className="lg:pl-[260px]">
          <NameOnboarding />
          <main id="main" className="mx-auto max-w-[1320px] px-4 pb-28 pt-5 sm:px-6 sm:pt-7 lg:px-8 lg:pb-12 lg:pt-8">
            {children}
          </main>
        </div>

        {/* Mobile bottom navigation: inside a trip it switches to the trip's own sections;
            the global pages stay one tap away in the menu. */}
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label={shownTrip ? "Trip sections" : "Main mobile"}>
          {shownTrip
            ? TRIP_SECTIONS.map((item) => {
                const base = `/trips/${shownTrip.id}`;
                const active = activeSection(pathname, base)?.key === item.key;
                return (
                  <Link key={item.key} href={item.seg ? `${base}/${item.seg}` : base} aria-current={active ? "page" : undefined} className={clsx("relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold", active ? "text-navy-900" : "text-slate-500")}>
                    {active && <span className="absolute inset-x-5 top-0 h-0.5 rounded-b-full bg-navy-700" />}
                    <item.icon className="h-5 w-5" />
                    {item.label}
                    {item.key === "group" && chatUnread > 0 && (
                      <span className="absolute right-[30%] top-2 h-2 w-2 rounded-full bg-peach-400">
                        <span className="sr-only">, {chatUnread} unread messages</span>
                      </span>
                    )}
                  </Link>
                );
              })
            : GLOBAL_NAV.map((item) => {
                const active = mobileActive(item.href);
                return (
                  <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined} className={clsx("relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold", active ? "text-navy-900" : "text-slate-500")}>
                    {active && <span className="absolute inset-x-5 top-0 h-0.5 rounded-b-full bg-navy-700" />}
                    <item.icon className="h-5 w-5" />
                    {item.short}
                    {item.href === "/notifications" && unread > 0 && <span className="absolute right-[30%] top-2 h-2 w-2 rounded-full bg-peach-400" />}
                  </Link>
                );
              })}
        </nav>
      </div>
    </ShellTripContext.Provider>
  );
}
