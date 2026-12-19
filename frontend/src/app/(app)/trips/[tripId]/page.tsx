"use client";

import Link from "next/link";
import { ArrowRight, CalendarDays, HandCoins, MapPin, UserPlus, Wallet } from "lucide-react";
import { BudgetMeter, HealthBadge, HealthFlags } from "@/components/finance";
import { TripCover } from "@/components/trips/trip-card";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Avatar, Badge, Stat } from "@/components/ui/data";
import { EmptyState, LoadingState, Skeleton } from "@/components/ui/feedback";
import { formatDateRange, money, timeAgo, toNumber } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { Paginated } from "@/lib/api";
import type { ActivityEntry, TripAnalytics } from "@/lib/types";
import { Money } from "@/components/money";

export default function TripOverviewPage() {
  const { trip, isManager } = useTrip();
  const activity = useApi<Paginated<ActivityEntry>>(`/trips/${trip.id}/activity`, { page_size: 8 });
  const analytics = useApi<TripAnalytics>(`/trips/${trip.id}/analytics`);
  const a = analytics.data;
  const cur = trip.base_currency;
  const tl = a?.timeline;

  return (
    <div className="flex flex-col gap-6">
      <div className="relative overflow-hidden rounded-[var(--radius-card)] border border-line">
        <div className="h-44 sm:h-56">
          <TripCover trip={trip} />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-navy-950/80 via-navy-950/20 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-7">
          <h1 className="font-display text-3xl font-semibold sm:text-4xl">{trip.name}</h1>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-navy-100/90">
            <span className="flex items-center gap-1.5">
              <MapPin className="h-4 w-4" /> {trip.destination}
            </span>
            <span className="flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4" /> {formatDateRange(trip.start_date, trip.end_date)} · {trip.duration_days} days
            </span>
            {tl && (
              <Badge tone="navy">
                {tl.elapsed_days === 0 ? `Starts in ${tl.days_until_start} day${tl.days_until_start === 1 ? "" : "s"}` : tl.remaining_days === 0 ? "Trip complete" : `Day ${tl.elapsed_days} of ${tl.total_days}`}
              </Badge>
            )}
          </div>
        </div>
      </div>
      {analytics.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : a ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Actual spent" value={<Money amount={a.actual} currency={cur} />} icon={<Wallet className="h-4 w-4" />} hint={a.budget_utilisation ? `${a.budget_utilisation}% of budget` : "Paid to vendors"} />
            <Stat label="Expected" value={<Money amount={a.expected} currency={cur} />} hint={`Forecast ${money(a.forecast, cur)}`} />
            <Stat label="You owe" value={<Money amount={a.me.owe} currency={cur} />} tone={toNumber(a.me.owe) > 0 ? "negative" : "default"} icon={<HandCoins className="h-4 w-4" />} hint={toNumber(a.me.owed) > 0 ? `You're owed ${money(a.me.owed, cur)}` : "Settle up in Settlements"} />
            <Stat label="Daily allowance" value={a.recommended_daily_allowance != null ? <Money amount={a.recommended_daily_allowance} currency={cur} /> : "—"} hint="Group budget per remaining day" />
          </div>
          <Card>
            <CardHeader title="Trip finances" action={<HealthBadge health={a.health} />} />
            <CardBody className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
              <BudgetMeter a={a} />
              <div>
                <HealthFlags flags={a.health.flags} />
                <Link href={`/trips/${trip.id}/expenses`} className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
                  Open expenses <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </CardBody>
          </Card>
        </>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader title="Recent activity" />
          <CardBody>
            {activity.loading ? (
              <LoadingState className="py-6" />
            ) : !activity.data?.results.length ? (
              <EmptyState title="Nothing yet" description="Activity from your group shows up here." className="py-6" />
            ) : (
              <ul className="flex flex-col gap-4">
                {activity.data.results.map((a) => (
                  <li key={a.id} className="flex gap-3">
                    <Avatar id={a.actor?.id ?? 0} name={a.actor?.name ?? "System"} src={a.actor?.avatar} size={32} />
                    <div className="text-sm">
                      <span className="font-semibold text-navy-900">{a.actor?.name ?? "Someone"}</span> <span className="text-ink">{a.summary}</span>
                      <div className="text-xs text-muted">{timeAgo(a.created_at)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Group" subtitle={`Budget ${money(trip.budget, trip.base_currency)}`} action={isManager && <ButtonLink href={`/trips/${trip.id}/manage`} size="sm" variant="secondary" icon={<UserPlus className="h-4 w-4" />}>Invite</ButtonLink>} />
          <CardBody>
            <ul className="flex flex-col gap-3">
              {trip.members.map((m) => (
                <li key={m.id} className="flex items-center gap-3">
                  <Avatar id={m.user.id} name={m.user.name} src={m.user.avatar} size={32} />
                  <span className="text-sm font-medium text-navy-900">{m.user.name}</span>
                </li>
              ))}
            </ul>
            <Link href={`/trips/${trip.id}/manage`} className="mt-4 inline-block text-sm font-medium text-navy-600 hover:text-navy-900">
              Manage members →
            </Link>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
