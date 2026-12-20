"use client";

import { PlacePhoto } from "@/components/place-photo";
import { ArrowLeft, CalendarPlus, CheckCircle2, ExternalLink, MapPin, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { FOOD_CATEGORIES, MemberNote, priceLabel, R_STATUS, RestaurantFormModal, VoteButtons, WishButton } from "@/components/food/food";
import { StopFormModal } from "@/components/itinerary/stop-form";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Avatar, Badge } from "@/components/ui/data";
import { ConfirmDialog } from "@/components/ui/dialog";
import { ErrorState, LoadingState, Notice } from "@/components/ui/feedback";
import { Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { formatDate, timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { Itinerary, Restaurant, RestaurantStatus, SavedLocation } from "@/lib/types";

function Detail({ label, value, member = true }: { label: string; value: React.ReactNode; member?: boolean }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-xs text-muted">
        {label} {member && <MemberNote />}
      </dt>
      <dd className="mt-0.5 text-sm text-ink">{value}</dd>
    </div>
  );
}

export default function RestaurantDetailPage() {
  const { trip } = useTrip();
  const { restaurantId } = useParams<{ restaurantId: string }>();
  const router = useRouter();
  const toast = useToast();
  const res = useApi<Restaurant>(`/trips/${trip.id}/restaurants/${restaurantId}`);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [notes, setNotes] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const itinerary = useApi<Itinerary>(planning ? `/trips/${trip.id}/itinerary` : null);
  const locations = useApi<SavedLocation[]>(planning ? `/trips/${trip.id}/locations` : null);
  const r = res.data;

  async function patch(body: Partial<Restaurant>, ok: string) {
    if (!r) return;
    setSaving(true);
    try {
      res.setData(await api<Restaurant>(`/trips/${trip.id}/restaurants/${r.id}`, { method: "PATCH", body }));
      toast(ok);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not save", "error");
    } finally {
      setSaving(false);
    }
  }

  if (res.loading) return <LoadingState />;
  if (res.error || !r)
    return (
      <div>
        <Link href={`/trips/${trip.id}/food`} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-navy-800">
          <ArrowLeft className="h-4 w-4" /> Food Discovery
        </Link>
        <ErrorState message={res.error?.status === 404 ? "This place was removed or doesn't belong to this trip." : res.error?.message} onRetry={res.reload} />
      </div>
    );

  const cat = FOOD_CATEGORIES.find((c) => c.value === r.category);
  const mapsLink = r.latitude && r.longitude ? `https://www.openstreetmap.org/?mlat=${r.latitude}&mlon=${r.longitude}#map=18/${r.latitude}/${r.longitude}` : null;

  return (
    <div>
      <Link href={`/trips/${trip.id}/food`} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-navy-800">
        <ArrowLeft className="h-4 w-4" /> Food Discovery
      </Link>
      {r.photo && <PlacePhoto photo={r.photo} name={r.name} ratio="aspect-[16/9] sm:aspect-[3/1]" className="mb-6 rounded-[var(--radius-card)]" />}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={R_STATUS[r.status].tone}>{R_STATUS[r.status].label}</Badge>
            {r.visited && <Badge tone="success">Visited</Badge>}
            {r.reservation_needed && <Badge tone="warning">Reserve ahead</Badge>}
          </div>
          <h1 className="mt-2 font-display text-3xl font-semibold text-navy-900">{r.name}</h1>
          <p className="mt-1 text-sm text-muted">{[cat?.label, r.cuisine, priceLabel(r.price_level)].filter(Boolean).join(" · ")}</p>
          {r.photo?.reference_url && (
            <a href={r.photo.reference_url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm font-semibold text-navy-700 hover:underline">
              About this place on Wikipedia ↗<span className="sr-only"> (opens in a new tab)</span>
            </a>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <WishButton r={r} tripId={trip.id} onChange={res.setData} />
          <VoteButtons r={r} tripId={trip.id} onChange={res.setData} />
          <Button variant="secondary" icon={<CalendarPlus className="h-4 w-4" />} onClick={() => setPlanning(true)}>
            Add to itinerary
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader
              title="Details"
              subtitle="Entered by your group, not verified by an external service"
              action={
                r.can_edit && (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(true)} aria-label="Delete place" />
                  </div>
                )
              }
            />
            <CardBody>
              <dl className="grid gap-4 sm:grid-cols-2">
                <Detail label="Must try" value={r.must_try} />
                <Detail label="Price" value={[priceLabel(r.price_level), r.price_note].filter(Boolean).join(" · ")} />
                <Detail label="Opening hours" value={r.hours_note && <>{r.hours_note} <span className="text-xs text-muted">(check before going)</span></>} />
                <Detail label="Dietary" value={r.dietary} />
                <Detail label="Time to allow" value={r.estimated_duration_minutes ? `${r.estimated_duration_minutes} min` : null} />
                <Detail
                  label="Source"
                  value={
                    r.source_url && (
                      <a href={r.source_url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-navy-700 underline">
                        {(() => {
                          try {
                            return new URL(r.source_url).hostname;
                          } catch {
                            return "Link";
                          }
                        })()}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )
                  }
                />
              </dl>
              {!r.must_try && !r.price_level && !r.hours_note && !r.dietary && <p className="text-sm text-muted">No details yet.{r.can_edit && " Use Edit to add what you know."}</p>}
              <div className="mt-5 rounded-2xl bg-navy-50 p-3 text-xs text-muted">
                Verified rating: {r.verified_rating ? `${r.verified_rating} (${r.verified_source})` : "not available. No ratings provider is connected, and TripWise never makes ratings up."}
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Group notes" subtitle="Anyone in the trip can edit these" />
            <CardBody>
              <Textarea value={notes ?? r.notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} placeholder="Queue tips, what to order, who's in…" aria-label="Group notes" />
              <div className="mt-3 flex justify-end">
                <Button size="sm" disabled={notes === null || notes === r.notes} loading={saving} onClick={() => patch({ notes: notes ?? "" }, "Notes saved").then(() => setNotes(null))}>
                  Save notes
                </Button>
              </div>
            </CardBody>
          </Card>
        </div>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader title="Plan" />
            <CardBody className="flex flex-col gap-4 text-sm">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs text-muted">Status</span>
                <Select value={r.status} disabled={saving} onChange={(e) => patch({ status: e.target.value as RestaurantStatus }, "Status updated")}>
                  {(Object.keys(R_STATUS) as RestaurantStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {R_STATUS[s].label}
                    </option>
                  ))}
                </Select>
              </label>
              <Button variant={r.visited ? "secondary" : "primary"} icon={<CheckCircle2 className="h-4 w-4" />} loading={saving} onClick={() => patch({ visited: !r.visited }, r.visited ? "Marked not visited" : "Marked visited")}>
                {r.visited ? "Visited · undo" : "Mark as visited"}
              </Button>
              {r.planned_stops.length > 0 ? (
                <div>
                  <div className="text-xs text-muted">In the itinerary</div>
                  <ul className="mt-1">
                    {r.planned_stops.map((s) => (
                      <li key={s.id}>
                        <Link href={`/trips/${trip.id}/itinerary`} className="text-navy-700 hover:underline">
                          {formatDate(s.date, { weekday: "short", day: "numeric", month: "short" })}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-muted">Not in the itinerary yet.</p>
              )}
              <div className="text-xs text-muted">{r.wishlist.count} member{r.wishlist.count === 1 ? "" : "s"} wishlisted this</div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Location" />
            <CardBody className="text-sm">
              {r.address ? (
                <p className="flex items-start gap-2">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted" /> {r.address}
                </p>
              ) : (
                <p className="text-muted">No address saved.</p>
              )}
              <div className="mt-3 flex flex-wrap gap-3">
                {r.latitude && (
                  <Link href={`/trips/${trip.id}/map?focus=${r.location_id}`} className="text-navy-700 hover:underline">
                    Show on trip map
                  </Link>
                )}
                {mapsLink && (
                  <a href={mapsLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-navy-700 hover:underline">
                    OpenStreetMap <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </CardBody>
          </Card>
          {r.added_by && (
            <p className="flex items-center gap-2 text-xs text-muted">
              <Avatar id={r.added_by.id} name={r.added_by.name} src={r.added_by.avatar} size={20} /> Added by {r.added_by.name} {timeAgo(r.created_at)}
            </p>
          )}
        </div>
      </div>

      {editing && <RestaurantFormModal tripId={trip.id} restaurant={r} onClose={() => setEditing(false)} onSaved={(x) => { res.setData(x); toast("Saved"); }} />}
      {planning &&
        (itinerary.data && locations.data ? (
          <StopFormModal
            tripId={trip.id}
            days={itinerary.data.days}
            dayId={itinerary.data.days[0]?.id}
            locations={locations.data}
            initialLocation={r.location_id}
            onClose={() => setPlanning(false)}
            onSaved={() => {
              toast("Added to the itinerary");
              res.reload();
            }}
          />
        ) : itinerary.error || locations.error ? (
          <Notice tone="danger" className="mt-4">Couldn&apos;t load the itinerary. Try again.</Notice>
        ) : null)}
      <ConfirmDialog
        open={deleting}
        title={`Delete ${r.name}?`}
        message="This removes the place, its votes and wishlist entries for everyone. Itinerary stops keep their name but lose the link."
        confirmLabel="Delete place"
        onClose={() => setDeleting(false)}
        onConfirm={async () => {
          await api(`/trips/${trip.id}/restaurants/${r.id}`, { method: "DELETE" });
          toast(`${r.name} deleted`);
          router.push(`/trips/${trip.id}/food`);
        }}
      />
    </div>
  );
}
