"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarDays, MapPin, Users } from "lucide-react";
import { TripCover } from "@/components/trips/trip-card";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, LoadingState } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { formatDateRange } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { InvitationPreview, Trip } from "@/lib/types";

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const toast = useToast();
  const invite = useApi<InvitationPreview>(`/invitations/${token}`);
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);

  async function respond(action: "accept" | "decline") {
    setBusy(action);
    try {
      if (action === "accept") {
        const trip = await api<Trip>(`/invitations/${token}`, { body: { action } });
        toast(`Welcome to ${trip.name}!`);
        router.replace(`/trips/${trip.id}`);
      } else {
        await api(`/invitations/${token}`, { body: { action } });
        toast("Invitation declined");
        router.replace("/overview");
      }
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Something went wrong", "error");
      setBusy(null);
    }
  }

  if (invite.loading) return <LoadingState label="Loading invitation…" />;
  if (invite.error || !invite.data) {
    return (
      <EmptyState
        title={invite.error?.status === 403 ? "This invitation isn't for you" : "Invitation not found"}
        description={invite.error?.status === 403 ? "It was sent to a different email address. Sign in with the invited account to accept it." : "The link may be incorrect or the invitation was removed."}
        action={<ButtonLink href="/overview" variant="secondary">Go to Overview</ButtonLink>}
      />
    );
  }

  const inv = invite.data;
  const usable = inv.status === "PENDING" && !inv.is_expired;

  return (
    <div className="mx-auto max-w-lg">
      <Card className="overflow-hidden">
        <div className="h-40">
          <TripCover trip={{ id: inv.trip.id, cover_image: inv.trip.cover_image, destination: inv.trip.destination }} />
        </div>
        <div className="p-6 sm:p-8">
          <div className="text-xs font-semibold uppercase tracking-[0.14em] text-peach-600">You&apos;re invited</div>
          <h1 className="mt-1 font-display text-3xl font-semibold text-navy-900">{inv.trip.name}</h1>
          <p className="mt-1 text-sm text-muted">{inv.created_by?.name ?? "A trip admin"} invited you to plan this trip together.</p>
          <div className="mt-5 flex flex-col gap-2 text-sm text-navy-800">
            <span className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-beige-500" /> {inv.trip.destination}
            </span>
            <span className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-beige-500" /> {formatDateRange(inv.trip.start_date, inv.trip.end_date)}
            </span>
            <span className="flex items-center gap-2">
              <Users className="h-4 w-4 text-beige-500" /> {inv.trip.member_count} {inv.trip.member_count === 1 ? "member" : "members"}
            </span>
          </div>
          <div className="mt-8">
            {inv.already_member ? (
              <ButtonLink href={`/trips/${inv.trip.id}`} className="w-full">
                You&apos;re already a member — open trip
              </ButtonLink>
            ) : usable ? (
              <div className="flex gap-3">
                <Button variant="secondary" className="flex-1" loading={busy === "decline"} disabled={!!busy} onClick={() => respond("decline")}>
                  Decline
                </Button>
                <Button className="flex-1" loading={busy === "accept"} disabled={!!busy} onClick={() => respond("accept")}>
                  Accept & join
                </Button>
              </div>
            ) : (
              <p className="rounded-xl bg-cream-200 px-4 py-3 text-sm text-muted">
                {inv.is_expired && inv.status === "PENDING" ? "This invitation has expired. Ask the trip admin for a new one." : `This invitation is ${inv.status.toLowerCase()}.`}
              </p>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
