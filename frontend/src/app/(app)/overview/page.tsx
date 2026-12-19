"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, CalendarClock, CalendarDays, Compass, Mail, MapPin, Plus, Ticket } from "lucide-react";
import { JoinTripModal, TripFormModal } from "@/components/trips/trip-form";
import { STATUS_BADGE, TripCard, TripCover } from "@/components/trips/trip-card";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader, PageHeader } from "@/components/ui/card";
import { Avatar, Badge, ProgressBar, Stat } from "@/components/ui/data";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { useAuth } from "@/lib/auth";
import { formatDate, formatDateRange, timeAgo, toNumber } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Overview, OverviewTripRow } from "@/lib/types";
import { Money } from "@/components/money";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function NextTripHero({ row }: { row: OverviewTripRow }) {
  const { trip, finance } = row;
  const days = Math.ceil((new Date(trip.start_date + "T00:00:00").getTime() - new Date(new Date().toDateString()).getTime()) / 86400000);
  const status = STATUS_BADGE[trip.status];
  const budget = toNumber(finance.budget);
  return (
    <Link href={`/trips/${trip.id}`} className="group relative block overflow-hidden rounded-[var(--radius-card)] border border-line shadow-[var(--shadow-card)]">
      <div className="h-56 sm:h-64">
        <TripCover trip={trip} className="transition-transform duration-700 group-hover:scale-[1.03]" />
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-navy-950/85 via-navy-950/30 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-4 p-5 text-white sm:p-7">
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
          <div className="w-full max-w-[240px] rounded-2xl bg-white/10 p-3 backdrop-blur">
            <div className="flex justify-between text-xs text-navy-100/90">
              <span>Expected</span>
              <span className="tabular">
                <Money amount={finance.expected} currency={finance.currency} compact /> / <Money amount={budget} currency={finance.currency} compact />
              </span>
            </div>
            <ProgressBar value={toNumber(finance.expected)} max={budget} tone="accent" className="mt-2 bg-white/20" />
          </div>
        )}
      </div>
    </Link>
  );
}

export default function OverviewPage() {
  const { user } = useAuth();
  const router = useRouter();
  const res = useApi<Overview>("/overview");
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const o = res.data;
  const firstName = user?.display_name?.split(" ")[0] || "";

  return (
    <div>
      <PageHeader
        eyebrow={greeting()}
        title={firstName ? `Welcome back, ${firstName}` : "Welcome back"}
        subtitle="Everything across your trips, at a glance."
        actions={
          <>
            <Button variant="secondary" icon={<Ticket className="h-4 w-4" />} onClick={() => setJoining(true)}>
              Join with code
            </Button>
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

          {o.next_trip && <NextTripHero row={o.next_trip} />}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="You owe" value={<Money amount={o.personal.owe} currency={o.personal.currency} />} tone={toNumber(o.personal.owe) > 0 ? "negative" : "default"} hint="Across all trips" />
            <Stat label="You're owed" value={<Money amount={o.personal.owed} currency={o.personal.currency} />} tone={toNumber(o.personal.owed) > 0 ? "positive" : "default"} hint="Across all trips" />
            <Stat label="Your total share" value={<Money amount={o.personal.total_share} currency={o.personal.currency} />} hint="What you've consumed on paid expenses" />
            <Stat label="Trips" value={o.counts.total} hint={`${o.counts.ongoing} ongoing · ${o.counts.upcoming} upcoming · ${o.counts.completed} completed`} />
          </div>
          <p className="-mt-3 text-xs text-muted">
            {o.personal.rate_note}
            {o.personal.unconverted_currencies.length > 0 && ` Not included (no rate): ${o.personal.unconverted_currencies.join(", ")}.`}
          </p>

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
            </div>
            <div className="flex flex-col gap-6">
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
                              <Badge tone={d.overdue ? "danger" : d.days_left <= 3 ? "warning" : "neutral"}>{d.overdue ? "Overdue" : d.days_left === 0 ? "Due today" : `${d.days_left}d left`}</Badge>
                            </span>
                          </li>
                      ))}
                    </ul>
                  )}
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Recent activity" />
                <CardBody>
                  {o.activity.length === 0 ? (
                    <p className="text-sm text-muted">No activity yet.</p>
                  ) : (
                    <ul className="flex flex-col gap-3">
                      {o.activity.map((a) => (
                        <li key={a.id} className="flex gap-3 text-sm">
                          <Avatar id={a.actor?.id} name={a.actor?.name ?? "?"} src={a.actor?.avatar} size={28} />
                          <div className="min-w-0">
                            <div>
                              <span className="font-medium text-navy-900">{a.actor?.name ?? "Someone"}</span> {a.summary}
                            </div>
                            <div className="text-xs text-muted">
                              <Link href={`/trips/${a.trip.id}`} className="hover:underline">
                                {a.trip.name}
                              </Link>{" "}
                              · {timeAgo(a.created_at)}
                            </div>
                          </div>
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
