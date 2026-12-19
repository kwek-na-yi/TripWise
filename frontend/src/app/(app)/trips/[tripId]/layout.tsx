"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { clsx } from "clsx";
import { CalendarDays, MapPin } from "lucide-react";
import { TRIP_NAV, tripSegActive, useRegisterShellTrip } from "@/components/app-shell";
import { STATUS_BADGE, TripCover } from "@/components/trips/trip-card";
import { ButtonLink } from "@/components/ui/button";
import { AvatarStack, Badge } from "@/components/ui/data";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { formatDateRange } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { TripProvider } from "@/lib/trip-context";
import type { Trip } from "@/lib/types";

function TripHeader({ trip }: { trip: Trip }) {
  const status = STATUS_BADGE[trip.status];
  return (
    <div className="mb-5 flex items-center gap-4">
      <div className="hidden h-12 w-12 shrink-0 overflow-hidden rounded-xl sm:block">
        <TripCover trip={trip} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link href={`/trips/${trip.id}`} className="truncate text-[15px] font-semibold text-navy-900 hover:underline">
            {trip.name}
          </Link>
          <Badge tone={status.tone} dot>
            {status.label}
          </Badge>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[13px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5" /> {trip.destination}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5" /> {formatDateRange(trip.start_date, trip.end_date)}
          </span>
        </div>
      </div>
      <div className="hidden shrink-0 sm:block">
        <AvatarStack people={trip.members.map((m) => m.user)} size={30} />
      </div>
    </div>
  );
}

function TripTabs({ trip, pathname }: { trip: Trip; pathname: string }) {
  const base = `/trips/${trip.id}`;
  return (
    <nav aria-label="Trip sections" className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b border-line px-4 scrollbar-none sm:-mx-6 sm:px-6 lg:hidden">
      {TRIP_NAV.map((item) => {
        const active = tripSegActive(pathname, base, item.seg);
        return (
          <Link
            key={item.seg}
            href={item.seg ? `${base}/${item.seg}` : base}
            aria-current={active ? "page" : undefined}
            className={clsx("-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-[13px] font-semibold transition-colors", active ? "border-navy-700 text-navy-900" : "border-transparent text-muted hover:text-navy-800")}
          >
            <item.icon className="h-4 w-4" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function TripSkeleton() {
  return (
    <div aria-busy="true" aria-label="Opening trip">
      <div className="mb-6 flex items-center gap-4">
        <Skeleton className="h-12 w-12 rounded-xl" />
        <div className="flex-1">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="mt-2 h-3 w-72" />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-[var(--radius-card)]" />
        ))}
      </div>
      <Skeleton className="mt-4 h-72 rounded-[var(--radius-card)]" />
    </div>
  );
}

export default function TripLayout({ children }: LayoutProps<"/trips/[tripId]">) {
  const { tripId } = useParams<{ tripId: string }>();
  const pathname = usePathname();
  const res = useApi<Trip>(`/trips/${tripId}`);
  useRegisterShellTrip(res.data ?? null);

  if (res.loading && !res.data) return <TripSkeleton />;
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

  return (
    <TripProvider value={{ trip, reload: res.reload, setTrip: res.setData, isManager: trip.my_role === "ADMIN" || trip.my_role === "CO_ADMIN", isAdmin: trip.my_role === "ADMIN" }}>
      <TripHeader trip={trip} />
      <TripTabs trip={trip} pathname={pathname} />
      <section className="min-w-0">{children}</section>
    </TripProvider>
  );
}
