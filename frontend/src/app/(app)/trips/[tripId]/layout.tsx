"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { clsx } from "clsx";
import { ArrowLeft, BarChart3, Bot, CalendarRange, HandCoins, LayoutDashboard, MessagesSquare, Settings2, UtensilsCrossed, Wallet, Map as MapIcon } from "lucide-react";
import { STATUS_BADGE, TripCover } from "@/components/trips/trip-card";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/data";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { formatDateRange } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { TripProvider } from "@/lib/trip-context";
import type { Trip } from "@/lib/types";

const NAV = [
  { seg: "", label: "Trip Overview", icon: LayoutDashboard },
  { seg: "expenses", label: "Expenses", icon: Wallet },
  { seg: "settlements", label: "Settlements", icon: HandCoins },
  { seg: "itinerary", label: "Smart Itinerary", icon: CalendarRange },
  { seg: "food", label: "Food Discovery", icon: UtensilsCrossed },
  { seg: "map", label: "Map", icon: MapIcon },
  { seg: "chat", label: "Group Chat", icon: MessagesSquare },
  { seg: "analytics", label: "Analytics", icon: BarChart3 },
  { seg: "assistant", label: "AI Assistant", icon: Bot },
];

export default function TripLayout({ children }: LayoutProps<"/trips/[tripId]">) {
  const { tripId } = useParams<{ tripId: string }>();
  const pathname = usePathname();
  const res = useApi<Trip>(`/trips/${tripId}`);
  const base = `/trips/${tripId}`;

  if (res.loading) return <LoadingState label="Opening trip…" />;
  if (res.error) {
    if (res.error.status === 404)
      return (
        <EmptyState
          title="Trip not found"
          description="This trip doesn't exist, or you're not a member of it."
          action={
            <ButtonLink href="/trips" variant="secondary">
              Back to My Trips
            </ButtonLink>
          }
        />
      );
    return <ErrorState message={res.error.message} onRetry={res.reload} />;
  }
  const trip = res.data!;
  const isActive = (seg: string) => (seg === "" ? pathname === base : pathname === `${base}/${seg}` || pathname.startsWith(`${base}/${seg}/`));
  const status = STATUS_BADGE[trip.status];

  return (
    <TripProvider value={{ trip, reload: res.reload, setTrip: res.setData, isManager: trip.my_role === "ADMIN" || trip.my_role === "CO_ADMIN", isAdmin: trip.my_role === "ADMIN" }}>
      <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)] xl:gap-8">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <Link href="/trips" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-navy-800">
            <ArrowLeft className="h-4 w-4" /> My Trips
          </Link>
          <div className="mb-4 hidden overflow-hidden rounded-2xl border border-line bg-white lg:block">
            <div className="h-20">
              <TripCover trip={trip} />
            </div>
            <div className="p-4">
              <div className="truncate font-display text-lg font-semibold text-navy-900" title={trip.name}>
                {trip.name}
              </div>
              <div className="mt-0.5 truncate text-xs text-muted">{formatDateRange(trip.start_date, trip.end_date)}</div>
              <Badge tone={status.tone} className="mt-2">
                {status.label}
              </Badge>
            </div>
          </div>
          <div className="mb-2 lg:hidden">
            <div className="font-display text-2xl font-semibold text-navy-900">{trip.name}</div>
          </div>
          <nav aria-label="Trip" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 scrollbar-none lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
            {NAV.map((item) => (
              <Link
                key={item.seg}
                href={item.seg ? `${base}/${item.seg}` : base}
                className={clsx(
                  "flex shrink-0 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition",
                  isActive(item.seg) ? "bg-navy-800 text-cream-50 shadow-sm" : "text-navy-700 hover:bg-cream-200",
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            ))}
            <div className="my-2 hidden border-t border-line lg:block" />
            <Link
              href={`${base}/manage`}
              className={clsx("flex shrink-0 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition", isActive("manage") ? "bg-navy-800 text-cream-50" : "text-muted hover:bg-cream-200 hover:text-navy-800")}
            >
              <Settings2 className="h-4 w-4 shrink-0" />
              Members & settings
            </Link>
          </nav>
        </aside>
        <section className="min-w-0">{children}</section>
      </div>
    </TripProvider>
  );
}
