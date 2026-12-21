"use client";

import { useCoverLookup } from "@/components/place-photo";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { clsx } from "clsx";
import { CalendarDays, MapPin, Sparkles } from "lucide-react";
import { useRegisterShellTrip } from "@/components/app-shell";
import { CurrencyToggle } from "@/components/currency-toggle";
import { STATUS_BADGE, TripCover } from "@/components/trips/trip-card";
import { ButtonLink } from "@/components/ui/button";
import { AvatarStack, Badge } from "@/components/ui/data";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { formatDateRange } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { TripProvider } from "@/lib/trip-context";
import { activeSection, subActive } from "@/lib/trip-nav";
import type { Trip } from "@/lib/types";
import { revealInStrip } from "@/lib/reveal";

function TripHeader({ trip }: { trip: Trip }) {
  const status = STATUS_BADGE[trip.status];
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3 sm:mb-5">
      <div className="hidden h-12 w-12 shrink-0 overflow-hidden rounded-xl sm:block">
        <TripCover trip={trip} />
      </div>
      <div className="min-w-0 flex-[1_1_14rem]">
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
      <div className="flex shrink-0 items-center gap-3">
        <div className="hidden xl:block">
          <AvatarStack people={trip.members.map((m) => m.user)} size={28} />
        </div>
        <CurrencyToggle local={trip.destination_currency} size="sm" />
        <ButtonLink href={`/trips/${trip.id}/assistant`} size="sm" variant="secondary" icon={<Sparkles className="h-4 w-4 text-navy-500" aria-hidden />}>
          {/* The visible words are the accessible name, so speech users can say what they see. */}
          {/* One child: the button's flex gap must not land between "Ask" and the rest. */}
          <span>
            Ask <span className="sm:hidden">AI</span>
            <span className="hidden sm:inline">TripWise</span>
          </span>
        </ButtonLink>
      </div>
    </div>
  );
}

function TripTabs({ trip, pathname }: { trip: Trip; pathname: string }) {
  const base = `/trips/${trip.id}`;
  const section = activeSection(pathname, base);
  return (
    <div className="mb-6">
      {section?.subs && (
        <nav aria-label={`${section.label} pages`} className="-mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 scrollbar-none sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
          {section.subs.map((sub) => {
            const active = subActive(pathname, base, sub);
            return (
              <Link
                key={sub.seg}
                ref={active ? revealInStrip : undefined}
                href={`${base}/${sub.seg}`}
                aria-current={active ? "page" : undefined}
                className={clsx("-mb-px shrink-0 border-b-2 px-3 py-2.5 text-[13px] font-semibold transition-colors", active ? "border-navy-700 text-navy-900" : "border-transparent text-muted hover:text-navy-800")}
              >
                {sub.label}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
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
  useCoverLookup(res.data ? [res.data] : undefined, res.reload);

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
