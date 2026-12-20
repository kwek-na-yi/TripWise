"use client";

import Link from "next/link";
import { ArrowRight, CalendarDays, CalendarRange, Compass, MapPin, Receipt, Sparkles, UserPlus, Wallet } from "lucide-react";
import { ActivityFeed } from "@/components/activity-feed";
import { BudgetMeter, HealthBadge, HealthFlags } from "@/components/finance";
import { CoverCredit, TripCover } from "@/components/trips/trip-card";
import { GetStarted } from "@/components/trips/get-started";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Avatar, Badge, ProgressBar } from "@/components/ui/data";
import { Disclosure } from "@/components/ui/form";
import { EmptyState, LoadingState, Skeleton } from "@/components/ui/feedback";
import { formatDate, formatDateRange, toNumber, todayISO } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { formatTime12 } from "@/lib/time-input";
import { useTrip } from "@/lib/trip-context";
import type { Paginated } from "@/lib/api";
import type { ActivityEntry, Itinerary, SavedLocation, TripAnalytics } from "@/lib/types";
import { Money } from "@/components/money";

export default function TripOverviewPage() {
  const { trip, isManager } = useTrip();
  const activity = useApi<Paginated<ActivityEntry>>(`/trips/${trip.id}/activity`, { page_size: 30 });
  const analytics = useApi<TripAnalytics>(`/trips/${trip.id}/analytics`);
  const itinerary = useApi<Itinerary>(`/trips/${trip.id}/itinerary`);
  const places = useApi<SavedLocation[]>(`/trips/${trip.id}/locations`);
  const today = todayISO();
  const days = itinerary.data?.days ?? [];
  const nextDay = days.find((d) => d.date >= today && d.stops.some((s) => !s.visited)) ?? null;
  const planned = days.reduce((n, d) => n + d.stops.length, 0);
  const emptyDay = days.find((d) => d.in_trip && d.date >= today && d.stops.length === 0) ?? null;
  const base = `/trips/${trip.id}`;
  const a = analytics.data;
  const cur = trip.base_currency;
  const tl = a?.timeline;

  return (
    <div className="flex flex-col gap-6">
      <div className="relative overflow-hidden rounded-[var(--radius-card)] border border-line">
        <div className="h-44 sm:h-56">
          <TripCover trip={trip} />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-navy-950/90 via-navy-950/50 to-navy-950/10" />
        <CoverCredit trip={trip} link />
        <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-7">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{trip.name}</h1>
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
      {itinerary.data && places.data && (
        <GetStarted
          steps={[
            { key: "invite", title: "Invite your group", detail: "Share a code or send email invites so everyone can plan and split costs.", href: `${base}/manage`, done: trip.members.length > 1 },
            { key: "ideas", title: "Collect places", detail: "Suggest spots on the group board; everyone says what they're keen on.", href: `${base}/board`, done: places.data.length > 0 },
            { key: "plan", title: "Plan the days", detail: "Let TripWise draft the days from your board, then keep what you like.", href: `${base}/plan`, done: itinerary.data.days.some((d) => d.stops.length > 0) },
            { key: "budget", title: "Set a budget", detail: "Optional, but it lets TripWise warn you before you overspend.", href: isManager ? `${base}/manage?edit=1` : `${base}/expenses`, done: toNumber(trip.budget) > 0 },
          ]}
        />
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { href: `${base}/plan`, icon: Sparkles, label: "Plan the trip with AI" },
          { href: `${base}/itinerary`, icon: CalendarRange, label: "Open itinerary" },
          { href: `${base}/expenses/transactions?new=1`, icon: Receipt, label: "Add an expense" },
          { href: `${base}/discover`, icon: Compass, label: "Find things to do" },
        ].map((q) => (
          <Link key={q.label} href={q.href} className="flex items-center gap-3 rounded-xl border border-line bg-white p-3.5 transition-[border-color,box-shadow] hover:border-navy-200 hover:shadow-[var(--shadow-card)]">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy-100 text-navy-800">
              <q.icon className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold text-navy-900">{q.label}</span>
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader
            icon={<CalendarRange className="h-4 w-4" />}
            title={nextDay ? (nextDay.date === today ? "Today" : `Next up · Day ${nextDay.index}`) : "Itinerary"}
            subtitle={nextDay ? formatDate(nextDay.date, { weekday: "long", day: "numeric", month: "long" }) : undefined}
            action={
              <Link href={`${base}/itinerary`} className="flex items-center gap-1 text-[13px] font-semibold text-navy-700 hover:underline">
                All days <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          <CardBody className="pt-0">
            {itinerary.loading ? (
              <Skeleton className="h-32" />
            ) : nextDay ? (
              <ol className="flex flex-col divide-y divide-line">
                {nextDay.stops
                  .filter((s) => !s.visited)
                  .slice(0, 5)
                  .map((s) => (
                    <li key={s.id} className="flex items-center gap-3 py-2.5">
                      <span className="w-16 shrink-0 whitespace-nowrap text-xs font-semibold tabular text-navy-900">{s.start_time ? formatTime12(s.start_time.slice(0, 5)) : "—"}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-navy-900">{s.title}</span>
                        {s.location && <span className="block truncate text-xs text-muted">{s.location.name}</span>}
                      </span>
                    </li>
                  ))}
              </ol>
            ) : planned > 0 ? (
              // Plans exist, just none left from today on: say so, rather than "No plans yet".
              <EmptyState
                title={emptyDay?.date === today ? "Nothing planned for today" : "Nothing more planned"}
                description={`${planned} activit${planned === 1 ? "y is" : "ies are"} planned on earlier days.${emptyDay ? ` Day ${emptyDay.index} (${formatDate(emptyDay.date, { weekday: "short", day: "numeric", month: "short" })}) is still open.` : ""}`}
                action={
                  emptyDay ? (
                    <ButtonLink href={`${base}/itinerary?day=${emptyDay.id}&plan=`} icon={<Sparkles className="h-4 w-4" />}>
                      Plan Day {emptyDay.index} with AI
                    </ButtonLink>
                  ) : undefined
                }
                className="py-6"
              />
            ) : (
              <EmptyState title="No plans yet" description="Describe what you'd like to do and get a suggested timeline." action={<ButtonLink href={`${base}/itinerary?plan=`} icon={<Sparkles className="h-4 w-4" />}>Plan a day</ButtonLink>} className="py-6" />
            )}
            {emptyDay && nextDay && (
              <Link href={`${base}/itinerary?day=${emptyDay.id}&plan=`} className="mt-3 flex items-center gap-2 rounded-xl bg-navy-50 px-3.5 py-2.5 text-[13px] text-navy-800 hover:bg-navy-100">
                <Sparkles className="h-4 w-4 shrink-0" /> Day {emptyDay.index} ({formatDate(emptyDay.date, { weekday: "short", day: "numeric", month: "short" })}) is still empty. Plan it with AI
              </Link>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader icon={<Wallet className="h-4 w-4" />} title="Budget" action={a && <HealthBadge health={a.health} />} />
          <CardBody className="flex flex-col gap-4 pt-0">
            {analytics.loading || !a ? (
              <Skeleton className="h-28" />
            ) : (
              <>
                <div>
                  <div className="text-xs font-medium text-muted">Spent so far</div>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="text-2xl font-semibold tabular text-navy-900">
                      <Money amount={a.actual} currency={cur} />
                    </span>
                    {toNumber(a.budget) > 0 && (
                      <span className="text-sm text-muted">
                        of a <Money amount={a.budget} currency={cur} /> budget
                      </span>
                    )}
                  </div>
                  {toNumber(a.budget) > 0 && <ProgressBar value={toNumber(a.actual)} max={toNumber(a.budget)} className="mt-2" label="Spent against the budget" />}
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-xl bg-navy-50 p-3">
                    <div className="text-xs text-muted">You owe</div>
                    <div className={toNumber(a.me.owe) > 0 ? "font-semibold tabular text-danger" : "font-semibold tabular text-navy-900"}>
                      <Money amount={a.me.owe} currency={cur} />
                    </div>
                  </div>
                  {(() => {
                    const left = toNumber(a.remaining_after_expected);
                    const has = toNumber(a.budget) > 0;
                    return (
                      <div className="rounded-xl bg-navy-50 p-3">
                        <div className="text-xs text-muted">{has && left < 0 ? "Over budget by" : "Left after planned costs"}</div>
                        <div className={has && left < 0 ? "font-semibold tabular text-danger" : "font-semibold tabular text-navy-900"}>{has ? <Money amount={Math.abs(left)} currency={cur} /> : "No budget set"}</div>
                      </div>
                    );
                  })()}
                </div>
                <Disclosure label="Budget details">
                  <div className="flex flex-col gap-4">
                    <BudgetMeter a={a} />
                    <HealthFlags flags={a.health.flags} currency={a.currency} />
                  </div>
                </Disclosure>
                <Link href={`${base}/expenses`} className="inline-flex items-center gap-1 text-[13px] font-semibold text-navy-700 hover:underline">
                  Open expenses <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </>
            )}
          </CardBody>
        </Card>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <CardHeader title="Recent activity" />
          <CardBody>
            {activity.loading ? (
              <LoadingState className="py-6" />
            ) : !activity.data?.results.length ? (
              <EmptyState title="Nothing yet" description="Activity from your group shows up here." className="py-6" />
            ) : (
              <ActivityFeed entries={activity.data.results} />
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Group" subtitle={`${trip.members.length} ${trip.members.length === 1 ? "member" : "members"}`} action={isManager && <ButtonLink href={`/trips/${trip.id}/manage`} size="sm" variant="secondary" icon={<UserPlus className="h-4 w-4" />}>Invite</ButtonLink>} />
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
