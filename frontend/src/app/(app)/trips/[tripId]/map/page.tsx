"use client";

import { clsx } from "clsx";
import { CheckCircle2, Crosshair, ExternalLink, MapPinOff, Plus, Route, Trash2, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { PLACE_META, type MapLine } from "@/components/map/trip-map";
import { Button } from "@/components/ui/button";
import { Card, CardBody, PageHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/data";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { EmptyState, ErrorState, LoadingState, Notice, Skeleton } from "@/components/ui/feedback";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { Itinerary, LocationCategory, SavedLocation } from "@/lib/types";

const TripMap = dynamic(() => import("@/components/map/trip-map").then((m) => m.TripMap), { ssr: false, loading: () => <Skeleton className="h-full w-full" /> });

const CATS = Object.keys(PLACE_META) as LocationCategory[];

function PlaceFormModal({ tripId, place, coords, onClose, onSaved }: { tripId: number; place?: SavedLocation; coords?: { lat: number; lng: number }; onClose: () => void; onSaved: (p: SavedLocation) => void }) {
  const [form, setForm] = useState({
    name: place?.name ?? "",
    category: (place?.category ?? "ATTRACTION") as LocationCategory,
    address: place?.address ?? "",
    latitude: place?.latitude ?? (coords ? coords.lat.toFixed(6) : ""),
    longitude: place?.longitude ?? (coords ? coords.lng.toFixed(6) : ""),
    description: place?.description ?? "",
    estimated_duration_minutes: place?.estimated_duration_minutes ? String(place.estimated_duration_minutes) : "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "Name is required.";
    const hasLat = String(form.latitude).trim() !== "";
    const hasLng = String(form.longitude).trim() !== "";
    if (hasLat !== hasLng) errs.latitude = "Provide both latitude and longitude, or neither.";
    if (hasLat && !(Math.abs(Number(form.latitude)) <= 90)) errs.latitude = "Latitude must be between -90 and 90.";
    if (hasLng && !(Math.abs(Number(form.longitude)) <= 180)) errs.longitude = "Longitude must be between -180 and 180.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    const body = {
      ...form,
      name: form.name.trim(),
      latitude: hasLat ? Number(form.latitude).toFixed(6) : null,
      longitude: hasLng ? Number(form.longitude).toFixed(6) : null,
      estimated_duration_minutes: form.estimated_duration_minutes ? Number(form.estimated_duration_minutes) : null,
    };
    try {
      const saved = place ? await api<SavedLocation>(`/trips/${tripId}/locations/${place.id}`, { method: "PATCH", body }) : await api<SavedLocation>(`/trips/${tripId}/locations`, { body });
      onSaved(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.message);
      } else setError("Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={place ? `Edit ${place.name}` : "Save a place"}
      description="Coordinates come from where you clicked or what you paste in. No address lookup service is used."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="place-form" loading={busy}>
            Save place
          </Button>
        </>
      }
    >
      <form id="place-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div className="empty:hidden sm:col-span-2">
          <FormError message={error} />
        </div>
        <Field label="Name" htmlFor="p-name" error={errors.name} required className="sm:col-span-2">
          <Input id="p-name" value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={160} autoFocus />
        </Field>
        <Field label="Category" htmlFor="p-cat">
          <Select id="p-cat" value={form.category} onChange={(e) => set("category", e.target.value as LocationCategory)}>
            {CATS.map((c) => (
              <option key={c} value={c}>
                {PLACE_META[c].label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Time to allow (min)" htmlFor="p-dur">
          <Input id="p-dur" inputMode="numeric" value={form.estimated_duration_minutes} onChange={(e) => set("estimated_duration_minutes", e.target.value.replace(/\D/g, ""))} placeholder="90" />
        </Field>
        <Field label="Address" htmlFor="p-addr" className="sm:col-span-2">
          <Input id="p-addr" value={form.address} onChange={(e) => set("address", e.target.value)} maxLength={300} />
        </Field>
        <Field label="Latitude" htmlFor="p-lat" error={errors.latitude}>
          <Input id="p-lat" inputMode="decimal" value={form.latitude ?? ""} onChange={(e) => set("latitude", e.target.value)} />
        </Field>
        <Field label="Longitude" htmlFor="p-lng" error={errors.longitude}>
          <Input id="p-lng" inputMode="decimal" value={form.longitude ?? ""} onChange={(e) => set("longitude", e.target.value)} />
        </Field>
        <Field label="Description" htmlFor="p-desc" className="sm:col-span-2">
          <Textarea id="p-desc" value={form.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} className="min-h-[64px]" />
        </Field>
      </form>
    </Modal>
  );
}

function MapView() {
  const { trip, isManager } = useTrip();
  const { user } = useAuth();
  const toast = useToast();
  const params = useSearchParams();
  const res = useApi<SavedLocation[]>(`/trips/${trip.id}/locations`);
  const [hidden, setHidden] = useState<Set<LocationCategory>>(new Set());
  const [selectedId, setSelectedId] = useState<number | null>(() => (params.get("focus") ? Number(params.get("focus")) : null));
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState<{ lat: number; lng: number } | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<SavedLocation | null>(null);
  const [deleting, setDeleting] = useState<SavedLocation | null>(null);
  const [routeDay, setRouteDay] = useState("");
  const itinerary = useApi<Itinerary>(`/trips/${trip.id}/itinerary`);

  const places = useMemo(() => res.data ?? [], [res.data]);
  const visible = places.filter((p) => !hidden.has(p.category));
  const mapped = visible.filter((p) => p.latitude != null);
  const unmapped = visible.filter((p) => p.latitude == null);
  const selected = places.find((p) => p.id === selectedId) ?? null;
  const counts = useMemo(() => {
    const c = new Map<LocationCategory, number>();
    for (const p of places) c.set(p.category, (c.get(p.category) ?? 0) + 1);
    return c;
  }, [places]);

  const lines: MapLine[] = useMemo(() => {
    const day = itinerary.data?.days.find((d) => String(d.id) === routeDay);
    if (!day) return [];
    const pts = day.stops.filter((s) => s.location?.latitude != null).map((s) => [Number(s.location!.latitude), Number(s.location!.longitude)] as [number, number]);
    return [{ id: String(day.id), label: `Day ${day.index}`, points: pts }];
  }, [itinerary.data, routeDay]);

  async function toggleVisited(p: SavedLocation) {
    try {
      const saved = await api<SavedLocation>(`/trips/${trip.id}/locations/${p.id}`, { method: "PATCH", body: { visited: !p.visited } });
      res.setData((prev) => (prev ?? []).map((x) => (x.id === p.id ? saved : x)));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not update", "error");
    }
  }

  const canEdit = (p: SavedLocation) => isManager || p.added_by?.id === user?.id;

  return (
    <div>
      <PageHeader
        title="Map"
        subtitle={`${places.length} saved place${places.length === 1 ? "" : "s"}`}
        actions={
          <>
            <Button variant={picking ? "peach" : "secondary"} icon={picking ? <X className="h-4 w-4" /> : <Crosshair className="h-4 w-4" />} onClick={() => setPicking((v) => !v)}>
              {picking ? "Cancel picking" : "Pick on map"}
            </Button>
            <Button icon={<Plus className="h-4 w-4" />} onClick={() => setCreating(true)}>
              Add place
            </Button>
          </>
        }
      />
      {picking && (
        <Notice tone="info" className="mb-4">
          Click anywhere on the map to drop a new place there.
        </Notice>
      )}
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter by category">
        {CATS.filter((c) => counts.get(c)).map((c) => {
          const on = !hidden.has(c);
          const meta = PLACE_META[c];
          return (
            <button
              key={c}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setHidden((h) => {
                  const n = new Set(h);
                  if (n.has(c)) n.delete(c);
                  else n.add(c);
                  return n;
                })
              }
              className={clsx("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors", on ? "border-line bg-white text-ink" : "border-dashed border-line bg-transparent text-muted line-through")}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: meta.color }} />
              {meta.label} <span className="text-muted">{counts.get(c)}</span>
            </button>
          );
        })}
        <div className="ml-auto flex items-center gap-2">
          <Route className="h-4 w-4 text-muted" />
          <Select aria-label="Show itinerary stop order" value={routeDay} onChange={(e) => setRouteDay(e.target.value)} className="h-9 py-1 text-xs">
            <option value="">No itinerary overlay</option>
            {(itinerary.data?.days ?? []).filter((d) => d.stops.some((st) => st.location?.latitude != null)).map((d) => (
              <option key={d.id} value={d.id}>
                Day {d.index} · {formatDate(d.date, { day: "numeric", month: "short" })}
              </option>
            ))}
          </Select>
        </div>
      </div>
      {routeDay && (
        <p className="-mt-2 mb-3 text-xs text-muted">Dashed lines connect stops in itinerary order. They are straight lines, not routes or travel directions.</p>
      )}

      {res.loading ? (
        <LoadingState />
      ) : res.error ? (
        <ErrorState message={res.error.message} onRetry={res.reload} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <div className="relative h-[60vh] min-h-[420px] overflow-hidden rounded-[var(--radius-card)] border border-line">
            <TripMap
              className="h-full w-full"
              places={mapped}
              selectedId={selectedId}
              onSelect={setSelectedId}
              picking={picking}
              lines={lines}
              onMapClick={(lat, lng) => {
                setPicking(false);
                setDraft({ lat, lng });
              }}
            />
            {places.length === 0 && (
              <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center">
                <div className="pointer-events-auto rounded-2xl bg-white/95 px-4 py-3 text-sm shadow-[var(--shadow-pop)]">No places yet. Use “Pick on map” or “Add place”.</div>
              </div>
            )}
          </div>
          <div className="flex max-h-[60vh] min-h-[420px] flex-col gap-3 overflow-y-auto">
            {selected && (
              <Card className="border-navy-200">
                <CardBody>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-navy-900">{selected.name}</div>
                      <div className="text-xs text-muted">{PLACE_META[selected.category]?.label}</div>
                    </div>
                    <button type="button" aria-label="Close details" onClick={() => setSelectedId(null)} className="rounded-lg p-1 text-muted hover:bg-cream-200">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  {selected.address && <p className="mt-2 text-sm">{selected.address}</p>}
                  {selected.description && <p className="mt-1 text-sm text-muted">{selected.description}</p>}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Badge tone={selected.data_source === "EXTERNAL" ? "navy" : "neutral"}>{selected.data_source === "EXTERNAL" ? "From provider" : "Member-entered"}</Badge>
                    {selected.visited && <Badge tone="success">Visited</Badge>}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => toggleVisited(selected)}>
                      {selected.visited ? "Not visited" : "Mark visited"}
                    </Button>
                    {selected.restaurant_id && (
                      <Link href={`/trips/${trip.id}/food/${selected.restaurant_id}`} className="inline-flex items-center text-sm font-medium text-navy-700 hover:underline">
                        Food details
                      </Link>
                    )}
                    {canEdit(selected) && !selected.is_restaurant && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setEditing(selected)}>
                          Edit
                        </Button>
                        <Button size="sm" variant="ghost" aria-label={`Delete ${selected.name}`} icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(selected)} />
                      </>
                    )}
                    {selected.latitude && (
                      <a href={`https://www.openstreetmap.org/?mlat=${selected.latitude}&mlon=${selected.longitude}#map=18/${selected.latitude}/${selected.longitude}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-navy-700 hover:underline">
                        Open in OSM <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                </CardBody>
              </Card>
            )}
            {visible.length === 0 ? (
              <EmptyState title={places.length ? "All categories hidden" : "No places yet"} description={places.length ? "Turn a category back on above." : "Places saved here also appear in the itinerary and Food Discovery."} className="py-8" />
            ) : (
              <ul className="flex flex-col gap-1.5">
                {mapped.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => setSelectedId(p.id)} className={clsx("flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors", p.id === selectedId ? "bg-navy-50" : "hover:bg-white")}>
                      <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: PLACE_META[p.category]?.color }} />
                      <span className={clsx("flex-1 truncate", p.visited && "text-muted line-through")}>{p.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {unmapped.length > 0 && (
              <div className="rounded-2xl border border-dashed border-line p-3">
                <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <MapPinOff className="h-3.5 w-3.5" /> Not on the map (no coordinates)
                </div>
                <ul className="text-sm">
                  {unmapped.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 py-1">
                      <span className="truncate">{p.name}</span>
                      {canEdit(p) && !p.is_restaurant && (
                        <button type="button" className="text-xs font-medium text-navy-700 hover:underline" onClick={() => setEditing(p)}>
                          Add coordinates
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {(creating || draft || editing) && (
        <PlaceFormModal
          tripId={trip.id}
          place={editing ?? undefined}
          coords={draft ?? undefined}
          onClose={() => {
            setCreating(false);
            setDraft(null);
            setEditing(null);
          }}
          onSaved={(p) => {
            toast(editing ? "Place updated" : `${p.name} saved`);
            res.reload();
            setSelectedId(p.id);
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? ""}?`}
        message="It disappears from the map for everyone. Itinerary stops keep their name but lose the link."
        confirmLabel="Delete place"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await api(`/trips/${trip.id}/locations/${deleting.id}`, { method: "DELETE" });
          toast("Place deleted");
          setSelectedId(null);
          await res.reload();
        }}
      />
    </div>
  );
}

export default function MapPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <MapView />
    </Suspense>
  );
}
