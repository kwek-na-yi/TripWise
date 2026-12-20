"use client";

import { useCoverLookup } from "@/components/place-photo";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Compass, Plus, Ticket } from "lucide-react";
import { TripCard } from "@/components/trips/trip-card";
import { JoinTripModal, TripFormModal } from "@/components/trips/trip-form";
import { Button } from "@/components/ui/button";
import { CurrencyToggle } from "@/components/currency-toggle";
import { PageHeader } from "@/components/ui/card";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { SegmentedControl } from "@/components/ui/form";
import { useApi } from "@/lib/hooks";
import type { Overview, Trip, TripStatus } from "@/lib/types";

type Filter = "ALL" | TripStatus;

export default function MyTripsPage() {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("ALL");
  const trips = useApi<Trip[]>("/trips", filter === "ALL" ? undefined : { status: filter });
  const finance = useApi<Overview>("/overview");
  useCoverLookup(trips.data, trips.reload);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const financeById = new Map((finance.data?.trips ?? []).map((r) => [r.trip.id, r.finance]));

  return (
    <div>
      <PageHeader
        title="My Trips"
        subtitle="Every trip you're planning, travelling on, or settling up."
        actions={
          <>
            <CurrencyToggle local={finance.data?.next_trip?.trip.destination_currency} className="mr-1" />
            <Button variant="secondary" icon={<Ticket className="h-4 w-4" />} onClick={() => setJoining(true)}>
              Join trip
            </Button>
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
              Create trip
            </Button>
          </>
        }
      />
      <SegmentedControl<Filter>
        className="mb-6"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "ALL", label: "All" },
          { value: "UPCOMING", label: "Upcoming" },
          { value: "ONGOING", label: "Ongoing" },
          { value: "COMPLETED", label: "Completed" },
        ]}
      />
      {trips.loading ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-72" />
          ))}
        </div>
      ) : trips.error ? (
        <ErrorState message={trips.error.message} onRetry={trips.reload} />
      ) : !trips.data?.length ? (
        <EmptyState
          icon={<Compass className="h-6 w-6" />}
          title={filter === "ALL" ? "No trips yet" : "No trips here"}
          description={filter === "ALL" ? "Create your first trip or join one with an invitation code." : "Try a different filter."}
          action={
            filter === "ALL" && (
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
                Create trip
              </Button>
            )
          }
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {trips.data.map((t) => (
            <TripCard key={t.id} trip={t} finance={financeById.get(t.id)} />
          ))}
        </div>
      )}
      {creating && <TripFormModal open onClose={() => setCreating(false)} onSaved={(t) => router.push(`/trips/${t.id}`)} />}
      <JoinTripModal open={joining} onClose={() => setJoining(false)} onJoined={(t) => router.push(`/trips/${t.id}`)} />
    </div>
  );
}
