"use client";

import { useCoverLookup } from "@/components/place-photo";
import { ActivityFeed } from "@/components/activity-feed";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, CalendarClock, CalendarDays, CalendarRange, Compass, Mail, MapPin, Plus, Receipt, Sparkles, Ticket, Wallet } from "lucide-react";
import { CurrencyToggle } from "@/components/currency-toggle";
import { JoinTripModal, TripFormModal } from "@/components/trips/trip-form";
import { CoverCredit, STATUS_BADGE, TripCard, TripCover } from "@/components/trips/trip-card";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Badge, ProgressBar, Stat } from "@/components/ui/data";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Disclosure } from "@/components/ui/form";
import { useAuth } from "@/lib/auth";
import { currentHour, formatDate, formatDateRange, todayISO, toNumber } from "@/lib/format";
import { deadlineNote } from "@/lib/expenses";
import { useApi } from "@/lib/hooks";
import { formatTime12 } from "@/lib/time-input";
import type { Overview, OverviewTripRow } from "@/lib/types";
import { Money } from "@/components/money";

function greeting() {
  const h = currentHour();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function NextTripHero({ row }: { row: OverviewTripRow }) {
  const { trip, finance } = row;
  const days = Math.ceil((new Date(trip.start_date + "T00:00:00").getTime() - new Date(new Date().toDateString()).getTime()) / 86400000);
  const status = STATUS_BADGE[trip.status];
  const budget = toNumber(finance.budget);
  return (
    <Link href={`/trips/${trip.id}`} className="group relative block overflow-hidden rounded-[var(--radius-card)] border border-line shadow-[var(--shadow-card)]">
      {/* The photo fills the card; the card grows with its content, so long names never slide under the credit. */}
      <div className="absolute inset-0">
        <TripCover trip={trip} className="transition-transform duration-700 group-hover:scale-[1.03]" />
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-navy-950/90 via-navy-950/55 to-navy-950/10" />
      <CoverCredit trip={trip} />
      <div className="relative flex min-h-56 flex-wrap items-end justify-between gap-4 p-5 pt-14 text-white sm:min-h-64 sm:p-7 sm:pt-14">
        <div>
          <Badge tone={status.tone}>{trip.status === "ONGOING" ? "Happening now" : days === 1 ? "Tomorrow" : `In ${days} days`}</Badge>
          <h2 className="mt-2 font-display text-3xl font-semibold sm:text-4xl">{trip.name}</h2>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-navy-100/90">
            <span className="flex items-center gap-1.5">
              <MapPin className="h-4 w-4" /> {trip.destination}
            </span>
            <span className="flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4" /> {formatDateRange(trip.start_date, trip.end_date)}
            </span>
          </div>
        </div>
        {budget > 0 && (
          <div className="w-full max-w-[300px] rounded-2xl bg-white/10 p-3 backdrop-blur">
            <div className="text-xs text-navy-100/90">
              {toNumber(finance.expected) > budget ? (
                <>
                  On course to go <Money amount={toNumber(finance.expected) - budget} currency={finance.currency} compact className="font-semibold text-white" /> over the <Money amount={budget} currency={finance.currency} compact /> budget
                </>
              ) : (
                <>
                  <Money amount={budget - toNumber(finance.expected)} currency={finance.currency} compact className="font-semibold text-white" /> left of the <Money amount={budget} currency={finance.currency} compact /> budget
                </>
              )}
            </div>
            <ProgressBar value={toNumber(finance.expected)} max={budget} tone="accent" className="mt-2 bg-white/20" label="Expected spending against the budget" />
          </div>
        )}
      </div>
    </Link>
  );
}

function NextUp({ o }: { o: Overview }) {
  const row = o.next_trip!;
  const n = o.next_up;
  const sum = o.itinerary_summary;
  const base = `/trips/${row.trip.id}`;
  const open = sum?.open_day;
  const planLink = `${base}/itinerary?${open?.id ? `day=${open.id}&` : ""}plan=`;
  return (
    <Card>
      <CardHeader
        icon={<CalendarRange className="h-4 w-4" />}
        title={n ? (n.is_today ? "Today's plan" : `Next up · ${formatDate(n.date, { weekday: "long", day: "numeric", month: "short" })}`) : "Itinerary"}
        subtitle={row.trip.name}
        action={
          <Link href={`${base}/itinerary`} className="flex items-center gap-1 text-[13px] font-semibold text-navy-700 hover:underline">
            Open itinerary <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        }
      />
      <CardBody className="pt-0">
        {n && n.stops.length > 0 ? (
          <ol className="relative flex flex-col">
            {n.stops.map((s, i) => (
              <li key={s.id} className="relative flex gap-3 pb-3 last:pb-0">
                {i < n.stops.length - 1 && <span className="absolute left-[27px] top-7 h-[calc(100%-20px)] w-px bg-line" aria-hidden="true" />}
                <span className="w-16 shrink-0 whitespace-nowrap pt-0.5 text-right text-xs font-semibold tabular text-navy-900">{s.start_time ? formatTime12(s.start_time.slice(0, 5)) : "—"}</span>
                <span className="relative mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-navy-600 ring-4 ring-white" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-navy-900">{s.title}</span>
                  {s.place && <span className="block truncate text-xs text-muted">{s.place}</span>}
                </span>
              </li>
            ))}
            {n.remaining > n.stops.length && <li className="pl-[84px] pt-1 text-xs text-muted">+ {n.remaining - n.stops.length} more</li>}
          </ol>
        ) : (
          <div className="flex flex-col items-start gap-3 rounded-xl bg-navy-50 p-4">
            {sum && sum.planned > 0 ? (
              <p className="text-sm text-slate-700">
                <span className="font-semibold text-navy-900">{open?.is_today ? "Nothing planned for today." : "Nothing more planned."}</span> {sum.planned} activit{sum.planned === 1 ? "y is" : "ies are"} planned on earlier days.
                {open && ` Day ${open.index} (${formatDate(open.date, { weekday: "short", day: "numeric", month: "short" })}) is still open.`}
              </p>
            ) : (
              <p className="text-sm text-slate-700">Nothing planned yet. Describe your ideal day and TripWise suggests a timeline you can edit.</p>
            )}
            <ButtonLink size="sm" href={planLink} icon={<Sparkles className="h-4 w-4" />}>
              {open ? `Plan Day ${open.index}` : "Plan a day"}
            </ButtonLink>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function QuickActions({ tripId, onCreate, onJoin }: { tripId?: number; onCreate: () => void; onJoin: () => void }) {
  // Same row shape as the trip overview's quick actions: icon beside the label, no empty space below.
  const tile = "group flex items-center gap-3 rounded-xl border border-line bg-white p-3.5 text-left transition-[border-color,box-shadow] hover:border-navy-200 hover:shadow-[var(--shadow-card)]";
  const icon = "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy-100 text-navy-800";
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {tripId && (
        <>
          <Link href={`/trips/${tripId}/itinerary?plan=`} className={tile}>
            <span className={icon}>
              <Sparkles className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold text-navy-900">Plan a day with AI</span>
          </Link>
          <Link href={`/trips/${tripId}/expenses/transactions?new=1`} className={tile}>
            <span className={icon}>
              <Receipt className="h-4 w-4" />
            </span>
            <span className="text-sm font-semibold text-navy-900">Add an expense</span>
          </Link>
        </>
      )}
      <button type="button" onClick={onCreate} className={tile}>
        <span className={icon}>
          <Plus className="h-4 w-4" />
        </span>
        <span className="text-sm font-semibold text-navy-900">New trip</span>
      </button>
      <button type="button" onClick={onJoin} className={tile}>
        <span className={icon}>
          <Ticket className="h-4 w-4" />
        </span>
        <span className="text-sm font-semibold text-navy-900">Join with a code</span>
      </button>
    </div>
  );
}

export default function OverviewPage() {
  const { user } = useAuth();
  const router = useRouter();
  const res = useApi<Overview>("/overview");
  useCoverLookup(res.data?.trips.map((t) => t.trip), res.reload);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const o = res.data;
  // Totals converted from other trip currencies are estimates: mark them like every other converted amount.
  const approx = o?.personal.converted ? <span title="Converted at today's rate" aria-label="about">≈</span> : null;
  const firstName = user?.display_name?.split(" ")[0] || "";

  return (
    <div>
      <PageHeader
        eyebrow={greeting()}
        title={`${o && o.trips.length === 0 ? "Welcome" : "Welcome back"}${firstName ? `, ${firstName}` : ""}`}
        subtitle={o?.next_trip ? (o.next_trip.trip.status === "ONGOING" ? `You're in ${o.next_trip.trip.destination.split(",")[0]}. Here's what's next.` : "Here's what's coming up.") : "Plan, travel and split costs together."}
        actions={
          <>
            <CurrencyToggle local={o?.next_trip?.trip.destination_currency} className="mr-1" />
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
              New trip
            </Button>
          </>
        }
      />
      {res.loading ? (
        <div className="flex flex-col gap-6">
          <Skeleton className="h-60" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
        </div>
      ) : res.error || !o ? (
        <ErrorState message={res.error?.message} onRetry={res.reload} />
      ) : o.counts.total === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={<Compass className="h-7 w-7" />}
              title="Plan your first trip"
              description="Create a trip and invite friends, or join one with an 8-character code someone shared with you."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
                    Create a trip
                  </Button>
                  <Button variant="secondary" onClick={() => setJoining(true)}>
                    Join with code
                  </Button>
                </div>
              }
              className="py-14"
            />
          </CardBody>
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          {o.invitations.length > 0 && (
            <Card className="border-navy-200 bg-navy-50">
              <CardBody className="flex flex-col gap-3">
                {o.invitations.map((inv) => (
                  <div key={inv.token} className="flex flex-wrap items-center gap-3 text-sm">
                    <Mail className="h-4 w-4 text-navy-600" />
                    <span className="flex-1">
                      <span className="font-semibold">{inv.created_by?.name ?? "Someone"}</span> invited you to <span className="font-semibold">{inv.trip.name}</span> · {inv.trip.destination}
                    </span>
                    <ButtonLink href={`/invite/${inv.token}`} size="sm" variant="primary">
                      View invitation
                    </ButtonLink>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}

          {o.next_trip && (
            <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
              <NextTripHero row={o.next_trip} />
              <NextUp o={o} />
            </div>
          )}

          <QuickActions tripId={o.next_trip?.trip.id} onCreate={() => setCreating(true)} onJoin={() => setJoining(true)} />

          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <div className="flex flex-col gap-6">
              <div>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-lg font-semibold text-navy-900">Your trips</h2>
                  <Link href="/trips" className="flex items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
                    All trips <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  {o.trips
                    .filter((r) => r.trip.status !== "COMPLETED")
                    .concat(o.trips.filter((r) => r.trip.status === "COMPLETED"))
                    .slice(0, 4)
                    .map((r) => (
                      <TripCard key={r.trip.id} trip={r.trip} finance={r.finance} />
                    ))}
                </div>
              </div>
              <Card>
                <CardHeader title="Recent activity" />
                <CardBody className="pt-0">
                  {o.activity.length === 0 ? (
                    <p className="text-sm text-muted">No activity yet.</p>
                  ) : (
                    <ActivityFeed entries={o.activity} showTrip />
                  )}
                </CardBody>
              </Card>
            </div>
            <div className="flex flex-col gap-6">
              <Card>
                <CardHeader icon={<Wallet className="h-4 w-4" />} title="Your money" subtitle="Across all trips" />
                <CardBody className="flex flex-col gap-4 pt-0">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl bg-navy-50 p-3">
                      <div className="text-xs font-medium text-muted">You owe</div>
                      <div className={toNumber(o.personal.owe) > 0 ? "text-lg font-semibold tabular text-danger" : "text-lg font-semibold tabular text-navy-900"}>
                        {toNumber(o.personal.owe) !== 0 && approx}<Money amount={o.personal.owe} currency={o.personal.currency} />
                      </div>
                    </div>
                    <div className="rounded-xl bg-navy-50 p-3">
                      <div className="text-xs font-medium text-muted">You&apos;re owed</div>
                      <div className={toNumber(o.personal.owed) > 0 ? "text-lg font-semibold tabular text-success" : "text-lg font-semibold tabular text-navy-900"}>
                        {toNumber(o.personal.owed) !== 0 && approx}<Money amount={o.personal.owed} currency={o.personal.currency} />
                      </div>
                    </div>
                  </div>
                  <Disclosure label="More detail">
                    <div className="flex flex-col gap-3">
                      <Stat label="Your total share" value={<>{toNumber(o.personal.total_share) !== 0 && approx}<Money amount={o.personal.total_share} currency={o.personal.currency} /></>} hint="What you've consumed on paid expenses" />
                      <p className="text-xs text-muted">
                        {o.personal.rate_note}
                        {o.personal.unconverted_currencies.length > 0 && ` Not included (no rate): ${o.personal.unconverted_currencies.join(", ")}.`}
                      </p>
                    </div>
                  </Disclosure>
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Payment deadlines" subtitle="Vendor payments due in the next two weeks" />
                <CardBody>
                  {o.deadlines.length === 0 ? (
                    <p className="flex items-center gap-2 text-sm text-muted">
                      <CalendarClock className="h-4 w-4" /> Nothing due soon.
                    </p>
                  ) : (
                    <ul className="divide-y divide-line">
                      {o.deadlines.map((d) => (
                        <li key={d.id} className="relative flex items-center justify-between gap-3 py-2.5 text-sm">
                            <span className="min-w-0">
                              <Link href={`/trips/${d.trip.id}/expenses/transactions?expense=${d.id}`} className="block truncate font-medium hover:text-navy-700 outline-none after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-navy-400">
                                {d.description}
                              </Link>
                              <span className="text-xs text-muted">
                                {d.trip.name} · {formatDate(d.payment_deadline)}
                              </span>
                            </span>
                            <span className="relative z-10 flex shrink-0 flex-col items-end">
                              <span className="font-semibold tabular"><Money amount={d.amount} currency={d.currency} /></span>
                              <Badge tone={d.overdue ? "danger" : d.days_left <= 3 ? "warning" : "neutral"}>{(() => { const t = deadlineNote(d.payment_deadline, todayISO()).text; return t[0].toUpperCase() + t.slice(1); })()}</Badge>
                            </span>
                          </li>
                      ))}
                    </ul>
                  )}
                </CardBody>
              </Card>
            </div>
          </div>
        </div>
      )}
      <TripFormModal open={creating} onClose={() => setCreating(false)} onSaved={(t) => router.push(`/trips/${t.id}`)} />
      <JoinTripModal open={joining} onClose={() => setJoining(false)} onJoined={(t) => router.push(`/trips/${t.id}`)} />
    </div>
  );
}
