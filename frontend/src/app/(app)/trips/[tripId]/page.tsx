"use client";

import Link from "next/link";
import { CalendarDays, MapPin, UserPlus } from "lucide-react";
import { TripCover } from "@/components/trips/trip-card";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Avatar } from "@/components/ui/data";
import { EmptyState, LoadingState } from "@/components/ui/feedback";
import { formatDateRange, money, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { Paginated } from "@/lib/api";
import type { ActivityEntry } from "@/lib/types";

export default function TripOverviewPage() {
  const { trip, isManager } = useTrip();
  const activity = useApi<Paginated<ActivityEntry>>(`/trips/${trip.id}/activity`, { page_size: 8 });

  return (
    <div className="flex flex-col gap-6">
      <div className="relative overflow-hidden rounded-[var(--radius-card)] border border-line">
        <div className="h-44 sm:h-56">
          <TripCover trip={trip} />
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-navy-950/80 via-navy-950/20 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-5 text-cream-50 sm:p-7">
          <h1 className="font-display text-3xl font-semibold sm:text-4xl">{trip.name}</h1>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-cream-100/90">
            <span className="flex items-center gap-1.5">
              <MapPin className="h-4 w-4" /> {trip.destination}
            </span>
            <span className="flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4" /> {formatDateRange(trip.start_date, trip.end_date)} · {trip.duration_days} days
            </span>
          </div>
        </div>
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
