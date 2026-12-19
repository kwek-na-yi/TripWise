import Link from "next/link";
import { clsx } from "clsx";
import { CalendarDays, MapPin } from "lucide-react";
import { AvatarStack, Badge, ProgressBar } from "@/components/ui/data";
import { formatDateRange, toNumber } from "@/lib/format";
import type { Trip, TripStatus } from "@/lib/types";
import { Money } from "@/components/money";

export const STATUS_BADGE: Record<TripStatus, { label: string; tone: "navy" | "success" | "neutral" }> = {
  UPCOMING: { label: "Upcoming", tone: "navy" },
  ONGOING: { label: "Ongoing", tone: "success" },
  COMPLETED: { label: "Completed", tone: "neutral" },
};

export interface TripFinance {
  actual: string;
  outstanding: string;
}

const COVER_GRADIENTS = [
  "from-navy-900 via-navy-700 to-navy-400",
  "from-navy-900 via-navy-600 to-line-strong",
  "from-navy-800 via-navy-600 to-navy-300",
  "from-navy-700 via-navy-500 to-navy-200",
];

export function TripCover({ trip, className }: { trip: Pick<Trip, "id" | "cover_image" | "destination">; className?: string }) {
  if (trip.cover_image) {
    // eslint-disable-next-line @next/next/no-img-element -- user-uploaded cover served from the API
    return <img src={trip.cover_image} alt="" className={clsx("h-full w-full object-cover", className)} />;
  }
  return (
    <div className={clsx("relative h-full w-full bg-gradient-to-br", COVER_GRADIENTS[trip.id % COVER_GRADIENTS.length], className)}>
      <svg className="absolute inset-0 h-full w-full opacity-25" aria-hidden="true">
        <defs>
          <pattern id={`dots-${trip.id}`} width="18" height="18" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.2" fill="#fff" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#dots-${trip.id})`} />
      </svg>
    </div>
  );
}

export function TripCard({ trip, finance }: { trip: Trip; finance?: TripFinance }) {
  const status = STATUS_BADGE[trip.status];
  const budget = toNumber(trip.budget);
  const actual = toNumber(finance?.actual);
  return (
    <article className="group relative overflow-hidden rounded-[var(--radius-card)] border border-line bg-white shadow-[var(--shadow-card)] transition hover:-translate-y-0.5 hover:border-navy-200 hover:shadow-[var(--shadow-raised)] animate-fade-up">
      <div className="relative h-32 overflow-hidden">
        <TripCover trip={trip} className="transition duration-500 group-hover:scale-105" />
        <div className="absolute left-3 top-3">
          <Badge tone={status.tone} className="bg-white/90 backdrop-blur">
            {status.label}
          </Badge>
        </div>
      </div>
      <div className="p-5">
        <h3 className="truncate text-[17px] font-semibold text-navy-900">
          {/* Stretched link: the whole card opens the trip; amounts remain separately focusable. */}
          <Link href={`/trips/${trip.id}`} className="outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-navy-400">
            {trip.name}
          </Link>
        </h3>
        <div className="mt-1.5 flex flex-col gap-1 text-sm text-muted">
          <span className="flex items-center gap-1.5 truncate">
            <MapPin className="h-3.5 w-3.5 shrink-0" /> {trip.destination}
          </span>
          <span className="flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5 shrink-0" /> {formatDateRange(trip.start_date, trip.end_date)}
          </span>
        </div>
        <div className="mt-4 flex items-center justify-between">
          <AvatarStack people={trip.members.map((m) => m.user)} />
          <span className="text-xs text-muted">{trip.members.length} {trip.members.length === 1 ? "member" : "members"}</span>
        </div>
        {finance && (
          <div className="relative z-10 mt-4 border-t border-line pt-4">
            <div className="flex items-baseline justify-between text-sm">
              <span className="text-muted">Spent</span>
              <span className="font-semibold tabular text-navy-900">
                <Money amount={actual} currency={trip.base_currency} compact />
                {budget > 0 && <span className="font-normal text-muted"> / <Money amount={budget} currency={trip.base_currency} compact /></span>}
              </span>
            </div>
            {budget > 0 && <ProgressBar value={actual} max={budget} className="mt-2" label="Spent against the budget" />}
            <div className="mt-2 flex items-baseline justify-between text-xs">
              <span className="text-muted">Outstanding payments</span>
              <span className={clsx("font-semibold tabular", toNumber(finance.outstanding) > 0 ? "text-warning" : "text-success")}><Money amount={finance.outstanding} currency={trip.base_currency} compact /></span>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
