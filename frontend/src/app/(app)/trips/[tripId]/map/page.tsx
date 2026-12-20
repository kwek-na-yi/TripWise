"use client";

import { PlacePhoto, photoOf, usePhotoLookup } from "@/components/place-photo";
import { clsx } from "clsx";
import {
  AlertTriangle,
  CalendarPlus,
  Check,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  Footprints,
  Car,
  List,
  Map as MapIcon,
  MapPin,
  MapPinOff,
  Pencil,
  Search,
  Trash2,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { GEOAPIFY_CREDIT_HTML, GeoapifyCredit } from "@/components/map/geoapify-credit";
import { KIND_FOR } from "@/components/map/place-meta";
import { CATEGORY_GROUP, MARKER_GROUPS, PLACE_META, type MapPoint, type MapRoute, type MarkerGroup } from "@/components/map/trip-map";
import { Button } from "@/components/ui/button";
import { Card, CardBody, PageHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/data";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { ErrorState, LoadingState, Notice, Skeleton } from "@/components/ui/feedback";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError, duplicateOf } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, minutesToLabel } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { formatTime12 } from "@/lib/time-input";
import { useTrip } from "@/lib/trip-context";
import type { DayRoute, Itinerary, ItineraryDay, LocationCategory, MapStatus, PlaceSearchResult, SavedLocation } from "@/lib/types";
import { revealInStrip } from "@/lib/reveal";
import { rovingKeyDown, rovingTabIndex } from "@/lib/roving";

const TripMap = dynamic(() => import("@/components/map/trip-map").then((m) => m.TripMap), { ssr: false, loading: () => <Skeleton className="h-full w-full rounded-none" /> });

const CATS = Object.keys(PLACE_META) as LocationCategory[];
const GROUPS = Object.keys(MARKER_GROUPS) as MarkerGroup[];

const SOURCE_LABEL: Record<SavedLocation["coordinate_source"], string> = {
  SEARCH: "Location from place search",
  PIN: "Pinned on the map",
  MANUAL: "Coordinates typed in",
  "": "No location yet",
};

/** A location being confirmed before it is saved: from search, a dropped pin, or "find on map" for a stop. */
interface Draft {
  lat: number;
  lng: number;
  name: string;
  address: string;
  category: LocationCategory;
  source: "SEARCH" | "PIN";
  externalId: string;
  approximateNote: string;
  moved: boolean;
  /** When set, the saved place is attached to this existing itinerary stop instead of adding a new one. */
  stopId?: number;
}

function km(m: number) {
  return m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`;
}

function osmLink(lat: string | number, lng: string | number) {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`;
}

function dayLabel(d: Pick<ItineraryDay, "index" | "date">) {
  return `Day ${d.index} · ${formatDate(d.date, { weekday: "short", day: "numeric", month: "short" })}`;
}

function PlaceFormModal({ tripId, place, onClose, onSaved }: { tripId: number; place?: SavedLocation; onClose: () => void; onSaved: (p: SavedLocation) => void }) {
  const [form, setForm] = useState({
    name: place?.name ?? "",
    category: (place?.category ?? "ATTRACTION") as LocationCategory,
    address: place?.address ?? "",
    latitude: place?.latitude ?? "",
    longitude: place?.longitude ?? "",
    description: place?.description ?? "",
    notes: place?.notes ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const coordsChanged = String(form.latitude) !== String(place?.latitude ?? "") || String(form.longitude) !== String(place?.longitude ?? "");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "Give the place a name.";
    const hasLat = String(form.latitude).trim() !== "";
    const hasLng = String(form.longitude).trim() !== "";
    if (hasLat !== hasLng) errs.latitude = "Enter both latitude and longitude, or neither.";
    if (hasLat && !(Math.abs(Number(form.latitude)) <= 90)) errs.latitude = "Latitude must be between -90 and 90.";
    if (hasLng && !(Math.abs(Number(form.longitude)) <= 180)) errs.longitude = "Longitude must be between -180 and 180.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = { name: form.name.trim(), category: form.category, address: form.address, description: form.description, notes: form.notes };
    if (!place || coordsChanged) {
      body.latitude = hasLat ? Number(form.latitude).toFixed(6) : null;
      body.longitude = hasLng ? Number(form.longitude).toFixed(6) : null;
      body.coordinate_source = "MANUAL";
      body.approximate = false;
    }
    try {
      const saved = place ? await api<SavedLocation>(`/trips/${tripId}/locations/${place.id}`, { method: "PATCH", body }) : await api<SavedLocation>(`/trips/${tripId}/locations`, { body });
      onSaved(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.message);
      } else setError("Couldn't save the place.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={place ? `Edit ${place.name}` : "Add a place by coordinates"}
      description={place ? "To move it precisely, use “Move pin” on the map instead." : "Use this when you already know the exact latitude and longitude."}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="place-form" loading={busy}>
            Save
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
        <Field label="Address" htmlFor="p-addr">
          <Input id="p-addr" value={form.address} onChange={(e) => set("address", e.target.value)} maxLength={300} />
        </Field>
        <Field label="Latitude" htmlFor="p-lat" error={errors.latitude} hint="e.g. 25.033976">
          <Input id="p-lat" inputMode="decimal" value={form.latitude ?? ""} onChange={(e) => set("latitude", e.target.value)} />
        </Field>
        <Field label="Longitude" htmlFor="p-lng" error={errors.longitude} hint="e.g. 121.564472">
          <Input id="p-lng" inputMode="decimal" value={form.longitude ?? ""} onChange={(e) => set("longitude", e.target.value)} />
        </Field>
        <Field label="Description" htmlFor="p-desc" hint="What it is, e.g. “Observation deck on the 89th floor”" className="sm:col-span-2">
          <Textarea id="p-desc" value={form.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} className="min-h-[64px]" />
        </Field>
        <Field label="Notes" htmlFor="p-notes" hint="Tips for the group, e.g. “Book tickets online”" className="sm:col-span-2">
          <Textarea id="p-notes" value={form.notes} onChange={(e) => set("notes", e.target.value)} maxLength={2000} className="min-h-[64px]" />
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
  const status = useApi<MapStatus>(`/trips/${trip.id}/map/status`);
  const res = useApi<SavedLocation[]>(`/trips/${trip.id}/locations`);
  const itinerary = useApi<Itinerary>(`/trips/${trip.id}/itinerary`);

  const [view, setView] = useState<"map" | "list">("map");
  const [dayId, setDayId] = useState<number | null>(() => (params.get("day") ? Number(params.get("day")) : null));
  const [hidden, setHidden] = useState<Set<MarkerGroup>>(new Set());
  const [selectedId, setSelectedId] = useState<number | null>(() => (params.get("focus") ? Number(params.get("focus")) : null));

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<PlaceSearchResult[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [picking, setPicking] = useState<null | { stopId?: number; moveId?: number }>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftDay, setDraftDay] = useState("");
  const [saving, setSaving] = useState(false);
  // "Find on map" for an activity: the search result chosen next is attached to this stop.
  const [pendingStop, setPendingStop] = useState<number | null>(null);

  const [route, setRoute] = useState<DayRoute | null>(null);
  const [routeBusy, setRouteBusy] = useState<"walk" | "drive" | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);

  const [editing, setEditing] = useState<SavedLocation | null>(null);
  const [coordsOpen, setCoordsOpen] = useState(false);
  const [deleting, setDeleting] = useState<SavedLocation | null>(null);
  const [addDay, setAddDay] = useState("");

  const places = useMemo(() => res.data ?? [], [res.data]);
  usePhotoLookup(trip.id, places.some((p) => p.latitude != null && !p.approximate && !p.photo_checked_at), res.reload);
  const days = useMemo(() => (itinerary.data?.days ?? []).filter((d) => d.in_trip), [itinerary.data]);
  const day = days.find((d) => d.id === dayId) ?? null;
  const selected = places.find((p) => p.id === selectedId) ?? null;
  const search = status.data?.search ?? false;
  const routing = status.data?.routing ?? false;

  // What the map shows: a day's stops in order (numbered), or all saved places (filtered by group).
  const dayStops = useMemo(() => (day ? day.stops : []), [day]);
  const points: MapPoint[] = useMemo(() => {
    if (day) {
      const out: MapPoint[] = [];
      dayStops.forEach((s, i) => {
        const loc = s.location && places.find((p) => p.id === s.location!.id);
        if (loc && loc.latitude != null && loc.longitude != null) out.push({ id: loc.id, name: s.title, lat: Number(loc.latitude), lng: Number(loc.longitude), category: loc.category, number: i + 1, visited: s.visited, approximate: loc.approximate });
      });
      return out;
    }
    return places
      .filter((p) => p.latitude != null && p.longitude != null && !hidden.has(CATEGORY_GROUP[p.category]))
      .map((p) => ({ id: p.id, name: p.name, lat: Number(p.latitude), lng: Number(p.longitude), category: p.category, visited: p.visited, approximate: p.approximate }));
  }, [day, dayStops, places, hidden]);

  const groupCounts = useMemo(() => {
    const c = new Map<MarkerGroup, number>();
    for (const p of places) c.set(CATEGORY_GROUP[p.category], (c.get(CATEGORY_GROUP[p.category]) ?? 0) + 1);
    return c;
  }, [places]);

  const mapRoute: MapRoute | null = useMemo(() => {
    if (!day) return null;
    if (route?.available && route.day === day.id && route.geometry) return { kind: "provider", lines: route.geometry.coordinates };
    if (points.length >= 2) return { kind: "order", lines: [points.map((p) => [p.lng, p.lat] as [number, number])] };
    return null;
  }, [day, route, points]);

  const unplacedStops = dayStops.filter((s) => !s.location || s.location.latitude == null);
  const unmapped = places.filter((p) => p.latitude == null);
  const canEdit = (p: SavedLocation) => isManager || p.added_by?.id === user?.id;
  const fitKey = `${dayId ?? "all"}|${[...hidden].join(",")}|${res.data ? "loaded" : ""}`;

  function reloadAll() {
    res.reload();
    itinerary.reload();
  }

  async function runSearch(e?: React.FormEvent, text?: string) {
    e?.preventDefault();
    const q = (text ?? query).trim();
    if (q.length < 2 || searching) return;
    setSearching(true);
    setSearchError(null);
    setResults(null);
    try {
      const data = await api<{ enabled: boolean; results: PlaceSearchResult[]; message?: string }>(`/trips/${trip.id}/places/search`, { query: { q } });
      if (!data.enabled) setSearchError(data.message ?? "Place search isn't set up.");
      else setResults(data.results);
    } catch (err) {
      setSearchError(err instanceof ApiError ? err.message : "Search failed. You can still drop a pin.");
    } finally {
      setSearching(false);
    }
  }

  function chooseResult(r: PlaceSearchResult) {
    setSelectedId(null);
    setView("map");
    setDraft((d) => ({
      lat: r.latitude,
      lng: r.longitude,
      name: r.name,
      address: r.address,
      category: r.category,
      source: "SEARCH",
      externalId: r.external_id,
      approximateNote: r.precise ? "" : r.area_note,
      moved: false,
      stopId: d?.stopId,
    }));
  }

  async function saveDraft() {
    if (!draft || saving) return;
    if (!draft.name.trim()) {
      toast("Give the place a name first", "error");
      return;
    }
    setSaving(true);
    try {
      const fromSearch = draft.source === "SEARCH" && !draft.moved;
      const body = {
        name: draft.name.trim(),
        address: draft.address,
        category: draft.category,
        latitude: draft.lat.toFixed(6),
        longitude: draft.lng.toFixed(6),
        coordinate_source: fromSearch ? "SEARCH" : "PIN",
        external_place_id: fromSearch ? draft.externalId : "",
          approximate: fromSearch && !!draft.approximateNote,
      };
      // A place the group already saved is reused rather than duplicated.
      const loc = await api<SavedLocation>(`/trips/${trip.id}/locations`, { body }).catch(async (err) => {
        const existing = duplicateOf(err);
        if (!existing) throw err;
        toast(`Using “${existing.name}”, which is already saved`);
        return api<SavedLocation>(`/trips/${trip.id}/locations/${existing.id}`);
      });
      if (draft.stopId) {
        await api(`/trips/${trip.id}/itinerary/stops/${draft.stopId}`, { method: "PATCH", body: { location: loc.id } });
        toast(`${loc.name} is now on the map for that activity`);
      } else if (draftDay) {
        await api(`/trips/${trip.id}/itinerary/stops`, { body: { day: Number(draftDay), title: loc.name, kind: KIND_FOR[loc.category] ?? "ACTIVITY", location: loc.id } });
        const d = days.find((x) => String(x.id) === draftDay);
        toast(`${loc.name} saved and added to ${d ? `Day ${d.index}` : "the itinerary"}`);
      } else toast(`${loc.name} saved to the trip`);
      setDraft(null);
      setDraftDay("");
      setResults(null);
      setQuery("");
      setRoute(null);
      reloadAll();
      setSelectedId(loc.id);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Couldn't save the place", "error");
    } finally {
      setSaving(false);
    }
  }

  async function movePin(p: SavedLocation, lat: number, lng: number) {
    try {
      await api(`/trips/${trip.id}/locations/${p.id}`, { method: "PATCH", body: { latitude: lat.toFixed(6), longitude: lng.toFixed(6), coordinate_source: "PIN", approximate: false } });
      toast(`${p.name} moved`);
      setRoute(null);
      reloadAll();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Couldn't move the pin", "error");
    }
  }

  async function addToDay(p: SavedLocation) {
    if (!addDay) return;
    try {
      await api(`/trips/${trip.id}/itinerary/stops`, { body: { day: Number(addDay), title: p.name, kind: KIND_FOR[p.category] ?? "ACTIVITY", location: p.id } });
      const d = days.find((x) => String(x.id) === addDay);
      toast(`Added to ${d ? `Day ${d.index}` : "the itinerary"}`);
      setAddDay("");
      setRoute(null);
      reloadAll();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Couldn't add it to the itinerary", "error");
    }
  }

  async function loadRoute(mode: "walk" | "drive") {
    if (!day || routeBusy) return;
    setRouteBusy(mode);
    setRouteError(null);
    try {
      const r = await api<DayRoute>(`/trips/${trip.id}/map/days/${day.id}/route`, { body: { mode } });
      setRoute(r);
      if (!r.available) setRouteError(r.message ?? "No route available.");
    } catch (err) {
      setRoute(null);
      setRouteError(err instanceof ApiError ? err.message : "Couldn't get a route.");
    } finally {
      setRouteBusy(null);
    }
  }

  async function toggleVisited(p: SavedLocation) {
    try {
      const saved = await api<SavedLocation>(`/trips/${trip.id}/locations/${p.id}`, { method: "PATCH", body: { visited: !p.visited } });
      res.setData((prev) => (prev ?? []).map((x) => (x.id === p.id ? saved : x)));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Couldn't update", "error");
    }
  }

  const pickHint = picking?.moveId ? "Click the map where this place really is." : picking?.stopId ? "Click the map where this activity happens." : "Click the map to drop a pin for a new place.";

  /* ----------------------------------- Panels ----------------------------------- */

  const draftPanel = draft && (
    <Card className="border-navy-300 shadow-[var(--shadow-raised)]" data-testid="confirm-place">
      <CardBody className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xs font-semibold uppercase tracking-[0.06em] text-navy-600">{draft.stopId ? "Set this activity's location" : "Is this the right place?"}</div>
            <p className="mt-0.5 text-[13px] text-slate-600">Check the red pin. Drag it if it&apos;s not quite right.</p>
          </div>
          <button type="button" aria-label="Cancel" onClick={() => setDraft(null)} className="rounded-lg p-1.5 text-muted hover:bg-navy-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        {draft.approximateNote && !draft.moved && (
          <Notice tone="warning" title="Approximate location">
            {draft.approximateNote}
          </Notice>
        )}
        <Field label="Name" htmlFor="d-name">
          <Input id="d-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={160} placeholder="e.g. Din Tai Fung, Xinyi" autoFocus={draft.source === "PIN"} />
        </Field>
        {draft.address && <p className="-mt-1 text-[13px] text-slate-700">{draft.address}</p>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category" htmlFor="d-cat">
            <Select id="d-cat" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as LocationCategory })}>
              {CATS.map((c) => (
                <option key={c} value={c}>
                  {PLACE_META[c].label}
                </option>
              ))}
            </Select>
          </Field>
          {!draft.stopId && (
            <Field label="Add to itinerary" htmlFor="d-day">
              <Select id="d-day" value={draftDay} onChange={(e) => setDraftDay(e.target.value)}>
                <option value="">Just save it</option>
                {days.map((d) => (
                  <option key={d.id} value={d.id}>
                    {dayLabel(d)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <p className="text-xs text-muted tabular">
          {draft.lat.toFixed(6)}, {draft.lng.toFixed(6)} · {draft.source === "SEARCH" && !draft.moved ? "from place search" : "pinned on the map"}
        </p>
        <Button icon={<Check className="h-4 w-4" />} loading={saving} onClick={saveDraft}>
          {draft.stopId ? "Use this location" : draftDay ? "Save and add to day" : "Save place"}
        </Button>
      </CardBody>
    </Card>
  );

  const selectedPhoto = selected ? photoOf(selected) : null;
  const selectedPanel = selected && (
    <Card className="overflow-hidden border-navy-200" data-testid="place-details">
      {selectedPhoto && <PlacePhoto photo={selectedPhoto} name={selected.name} />}
      <CardBody className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-tight text-navy-900">{selected.name}</h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold text-white" style={{ background: MARKER_GROUPS[CATEGORY_GROUP[selected.category]].color }}>
                {PLACE_META[selected.category]?.label}
              </span>
              {selected.days.map((d) => (
                <Badge key={d.id} tone="navy">
                  Day {d.index}
                </Badge>
              ))}
              {selected.visited && <Badge tone="success">Visited</Badge>}
            </div>
          </div>
          <button type="button" aria-label="Close details" onClick={() => setSelectedId(null)} className="rounded-lg p-1.5 text-muted hover:bg-navy-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        {selected.address && (
          <p className="flex items-start gap-1.5 text-sm text-slate-700">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted" /> {selected.address}
          </p>
        )}
        {selected.description && <p className="whitespace-pre-line text-sm text-slate-700">{selected.description}</p>}
        {selected.notes && (
          <p className="whitespace-pre-line rounded-lg bg-navy-50 px-3 py-2 text-sm text-slate-700">
            <span className="font-semibold text-navy-900">Notes: </span>
            {selected.notes}
          </p>
        )}
        <p className={clsx("flex items-center gap-1.5 text-xs", selected.approximate ? "text-warning" : "text-muted")}>
          {selected.approximate ? <AlertTriangle className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
          {selected.approximate ? "Approximate: the centre of an area. Move the pin to the exact spot." : SOURCE_LABEL[selected.coordinate_source]}
          {selected.latitude && (
            <span className="tabular">
              · {Number(selected.latitude).toFixed(5)}, {Number(selected.longitude).toFixed(5)}
            </span>
          )}
        </p>
        <div className="flex gap-2">
          <Select aria-label={`Add ${selected.name} to a day`} value={addDay} onChange={(e) => setAddDay(e.target.value)} className="flex-1">
            <option value="">Add to itinerary…</option>
            {days.map((d) => (
              <option key={d.id} value={d.id}>
                {dayLabel(d)}
              </option>
            ))}
          </Select>
          <Button variant="secondary" icon={<CalendarPlus className="h-4 w-4" />} disabled={!addDay} onClick={() => addToDay(selected)}>
            Add
          </Button>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <Button size="sm" variant="ghost" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => toggleVisited(selected)}>
            {selected.visited ? "Not visited" : "Visited"}
          </Button>
          {canEdit(selected) && (
            <>
              <Button size="sm" variant="ghost" icon={<Crosshair className="h-4 w-4" />} onClick={() => setPicking({ moveId: selected.id })}>
                Move pin
              </Button>
              {!selected.is_restaurant && (
                <Button size="sm" variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(selected)}>
                  Edit
                </Button>
              )}
            </>
          )}
          {selected.restaurant_id ? (
            <Link href={`/trips/${trip.id}/food/${selected.restaurant_id}`} className="inline-flex items-center px-2 text-sm font-semibold text-navy-700 hover:underline">
              Food details
            </Link>
          ) : null}
          {selected.latitude && (
            <a href={osmLink(selected.latitude, selected.longitude!)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2 text-sm font-semibold text-navy-700 hover:underline">
              View on OpenStreetMap <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          {selected.reference_url && (
            <a href={selected.reference_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-2 text-sm font-semibold text-navy-700 hover:underline">
              Wikipedia <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          {canEdit(selected) && !selected.is_restaurant && (
            <Button size="sm" variant="ghost" className="ml-auto text-danger" aria-label={`Delete ${selected.name}`} icon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(selected)} />
          )}
        </div>
      </CardBody>
    </Card>
  );

  const dayPanel = day && (
    <Card>
      <CardBody className="flex flex-col gap-3">
        <div>
          <h2 className="font-semibold text-navy-900">{dayLabel(day)}</h2>
          <p className="text-[13px] text-muted">{dayStops.length ? `${dayStops.length} ${dayStops.length === 1 ? "activity" : "activities"} in order` : "Nothing planned for this day yet."}</p>
        </div>
        {dayStops.length > 0 && (
          <ol className="flex flex-col gap-1">
            {dayStops.map((s, i) => {
              const placed = s.location && s.location.latitude != null;
              const leg = route?.available ? route.legs?.find((l) => l.to_stop === s.id) : undefined;
              return (
                <li key={s.id}>
                  {leg && (
                    <div className="ml-4 border-l-2 border-navy-200 py-1 pl-4 text-xs font-medium text-navy-700">
                      {route?.mode === "drive" ? "Drive" : "Walk"} {minutesToLabel(Math.round(leg.duration_s / 60))} · {km(leg.distance_m)}
                    </div>
                  )}
                  <div className={clsx("flex items-center gap-3 rounded-lg px-2 py-2", placed && "cursor-pointer hover:bg-navy-50", placed && s.location!.id === selectedId && "bg-navy-50")} onClick={() => placed && setSelectedId(s.location!.id)}>
                    <span className={clsx("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold", placed ? "bg-navy-800 text-white" : "border border-dashed border-line-strong text-muted")}>{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-navy-900">{s.title}</span>
                      <span className="block truncate text-xs text-muted">
                        {s.start_time ? `${formatTime12(s.start_time.slice(0, 5))} · ` : ""}
                        {placed ? s.location!.name : "No location"}
                      </span>
                    </span>
                    {!placed && (
                      <button
                        type="button"
                        className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-navy-700 hover:bg-navy-100"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (search) {
                            setQuery(s.title);
                            setDraft(null);
                            setPicking(null);
                            setPendingStop(s.id);
                            void runSearch(undefined, s.title);
                          } else setPicking({ stopId: s.id });
                        }}
                      >
                        Find on map
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        {points.length >= 2 && (
          <div className="rounded-xl bg-navy-50 p-3">
            {routing ? (
              <>
                <div className="mb-2 text-[13px] font-semibold text-navy-900">Route between stops</div>
                <div className="flex gap-2">
                  <Button size="sm" variant={route?.available && route.mode === "walk" ? "primary" : "secondary"} icon={<Footprints className="h-4 w-4" />} loading={routeBusy === "walk"} disabled={!!routeBusy} onClick={() => loadRoute("walk")}>
                    Walking
                  </Button>
                  <Button size="sm" variant={route?.available && route.mode === "drive" ? "primary" : "secondary"} icon={<Car className="h-4 w-4" />} loading={routeBusy === "drive"} disabled={!!routeBusy} onClick={() => loadRoute("drive")}>
                    Driving
                  </Button>
                </div>
                {route?.available && route.day === day.id && (
                  <p className="mt-2 text-[13px] text-navy-800">
                    <span className="font-semibold">
                      {minutesToLabel(Math.round((route.duration_s ?? 0) / 60))} · {km(route.distance_m ?? 0)}
                    </span>{" "}
                    {route.mode === "drive" ? "driving" : "walking"}, calculated by Geoapify. Excludes time spent at each stop.
                  </p>
                )}
                {route?.available && route.day === day.id && <GeoapifyCredit className="mt-1" />}
                {routeError && <p className="mt-2 text-[13px] text-warning">{routeError}</p>}
                <p className="mt-2 text-xs text-muted">Public transport times aren&apos;t available. Check a local transit app.</p>
              </>
            ) : (
              <p className="text-[13px] text-slate-700">The dashed line shows the order only. It isn&apos;t a route, and no travel times are estimated. {status.data?.setup_hint}</p>
            )}
          </div>
        )}
        {unplacedStops.length > 0 && (
          <p className="text-xs text-muted">
            {unplacedStops.length} {unplacedStops.length === 1 ? "activity has" : "activities have"} no location, so {unplacedStops.length === 1 ? "it isn't" : "they aren't"} on the map.
          </p>
        )}
      </CardBody>
    </Card>
  );

  const resultsPanel = results && (
    <Card>
      <CardBody className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-navy-900">{results.length ? `Results for “${query}”` : `No results for “${query}”`}</h2>
          <button type="button" aria-label="Close results" onClick={() => setResults(null)} className="rounded-lg p-1 text-muted hover:bg-navy-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        {results.length === 0 ? (
          <p className="text-sm text-slate-600">Try the place&apos;s full name or add the city, or drop a pin on the map instead.</p>
        ) : (
          <ul className="flex flex-col gap-1" data-testid="search-results">
            {results.map((r) => (
              <li key={`${r.external_id}-${r.latitude}`}>
                <button
                  type="button"
                  onClick={() => {
                    chooseResult(r);
                    if (pendingStop) setDraft((d) => (d ? { ...d, stopId: pendingStop } : d));
                    setPendingStop(null);
                  }}
                  className="flex w-full items-start gap-3 rounded-xl border border-transparent px-3 py-2.5 text-left hover:border-navy-200 hover:bg-navy-50"
                >
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white" style={{ background: MARKER_GROUPS[CATEGORY_GROUP[r.category]].color }}>
                    <MapPin className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-navy-900">{r.name}</span>
                    <span className="block text-xs text-slate-600">{r.address}</span>
                    {!r.precise && <span className="mt-0.5 block text-xs font-medium text-warning">Approximate area, not an exact spot</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {search && <GeoapifyCredit />}
      </CardBody>
    </Card>
  );

  const listPanel = (
    <Card>
      <CardBody className="flex flex-col gap-1 p-2">
        {points.length === 0 && unmapped.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <MapPin className="mx-auto h-6 w-6 text-navy-300" />
            <p className="mt-2 font-semibold text-navy-900">{places.length ? "Nothing matches these filters" : "No places yet"}</p>
            <p className="mt-1 text-sm text-slate-600">{places.length ? "Turn a category back on above." : search ? "Search for a place above, or drop a pin on the map." : "Drop a pin on the map to add your first place."}</p>
          </div>
        ) : (
          <ul className="flex flex-col">
            {places
              .filter((p) => p.latitude != null && !hidden.has(CATEGORY_GROUP[p.category]))
              .map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(p.id);
                      setView("map");
                    }}
                    className={clsx("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors", p.id === selectedId ? "bg-navy-50" : "hover:bg-navy-50/60")}
                  >
                    {p.photo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- Wikimedia Commons thumbnail
                      <img src={p.photo_url} alt="" title={`Photo: ${p.photo_credit || "Unknown author"}, ${p.photo_license}, Wikimedia Commons`} loading="lazy" referrerPolicy="no-referrer" className="h-10 w-10 shrink-0 rounded-lg object-cover" style={{ boxShadow: `0 0 0 2px ${MARKER_GROUPS[CATEGORY_GROUP[p.category]].color}` }} />
                    ) : (
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center">
                        <span className="h-3 w-3 rounded-full" style={{ background: MARKER_GROUPS[CATEGORY_GROUP[p.category]].color }} />
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className={clsx("block truncate text-sm font-medium text-navy-900", p.visited && "text-muted line-through")}>{p.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {PLACE_META[p.category].label}
                        {p.days.length > 0 && ` · ${p.days.map((d) => `Day ${d.index}`).join(", ")}`}
                        {p.address && ` · ${p.address}`}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        )}
        {unmapped.length > 0 && (
          <div className="mt-2 rounded-xl border border-dashed border-line p-3">
            <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-muted">
              <MapPinOff className="h-3.5 w-3.5" /> Saved without a location
            </div>
            <ul className="text-sm">
              {unmapped.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 py-1">
                  <span className="truncate">{p.name}</span>
                  {canEdit(p) && (
                    <button type="button" className="shrink-0 text-xs font-semibold text-navy-700 hover:underline" onClick={() => {
                      setView("map");
                      setPicking({ moveId: p.id });
                    }}>
                      Pin it
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardBody>
    </Card>
  );

  /* ----------------------------------- Layout ----------------------------------- */

  return (
    <div>
      <PageHeader title="Map" subtitle={`${places.length} saved ${places.length === 1 ? "place" : "places"}${days.length ? ` · ${days.length} days` : ""}`} />

      {/* Search */}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <form onSubmit={runSearch} className="flex flex-1 gap-2" role="search">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={search ? "Search for a place, e.g. Taipei 101" : "Place search isn't set up"}
              aria-label="Search for a place"
              disabled={!search}
              className="h-12 pl-10 text-[15px]"
              maxLength={200}
            />
          </div>
          <Button type="submit" size="lg" loading={searching} disabled={!search || query.trim().length < 2} className="h-12">
            Search
          </Button>
        </form>
        <Button
          variant={picking ? "primary" : "secondary"}
          size="lg"
          className="h-12"
          icon={picking ? <X className="h-4 w-4" /> : <Crosshair className="h-4 w-4" />}
          onClick={() => {
            setPicking((p) => (p ? null : {}));
            setView("map");
          }}
        >
          {picking ? "Cancel" : "Drop a pin"}
        </Button>
      </div>
      {status.data && !search && (
        <Notice tone="info" className="mb-4" title="Place search and routes are off">
          Add places by dropping a pin or <button type="button" className="font-semibold underline" onClick={() => setCoordsOpen(true)}>entering coordinates</button>. <span className="hidden sm:inline">{status.data.setup_hint}</span>
        </Notice>
      )}
      {searchError && (
        <Notice tone="warning" className="mb-4">
          {searchError}
        </Notice>
      )}
      {picking && (
        <Notice tone="info" className="mb-4">
          {pickHint}
        </Notice>
      )}

      {/* Filters */}
      <div className="mb-4 flex flex-col gap-3">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:flex-wrap sm:px-0" role="tablist" aria-label="Show places for" onKeyDown={rovingKeyDown}>
          {[{ id: null as number | null, label: "All places" }, ...days.map((d) => ({ id: d.id as number | null, label: `Day ${d.index}` }))].map((t) => (
            <button
              key={t.id ?? "all"}
              ref={dayId === t.id ? revealInStrip : undefined}
              type="button"
              role="tab"
              aria-selected={dayId === t.id}
              tabIndex={rovingTabIndex(dayId === t.id)}
              onClick={() => {
                setDayId(t.id);
                setRoute(null);
                setRouteError(null);
                setSelectedId(null);
              }}
              className={clsx("shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition-colors", dayId === t.id ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-white text-slate-700 hover:border-navy-300")}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!day &&
            GROUPS.filter((g) => groupCounts.get(g)).map((g) => {
              const on = !hidden.has(g);
              const meta = MARKER_GROUPS[g];
              return (
                <button
                  key={g}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setHidden((h) => {
                      const n = new Set(h);
                      if (n.has(g)) n.delete(g);
                      else n.add(g);
                      return n;
                    })
                  }
                  className={clsx("inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors", on ? "border-line bg-white text-ink hover:border-navy-300" : "border-dashed border-line bg-transparent text-muted")}
                >
                  <span className={clsx("h-3 w-3 rounded-full", !on && "opacity-40")} style={{ background: meta.color }} />
                  {meta.label} <span className="text-muted">{groupCounts.get(g)}</span>
                </button>
              );
            })}
          <div className="ml-auto inline-flex rounded-full border border-line bg-white p-1 lg:hidden" role="radiogroup" aria-label="View" onKeyDown={rovingKeyDown}>
            {(
              [
                { v: "map", label: "Map", icon: MapIcon },
                { v: "list", label: "List", icon: List },
              ] as const
            ).map((o) => (
              <button key={o.v} type="button" role="radio" aria-checked={view === o.v} tabIndex={rovingTabIndex(view === o.v)} onClick={() => setView(o.v)} className={clsx("inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold", view === o.v ? "bg-navy-900 text-white" : "text-slate-600")}>
                <o.icon className="h-4 w-4" /> {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {res.loading || status.loading ? (
        <LoadingState label="Loading map…" />
      ) : res.error ? (
        <ErrorState message={res.error.message} onRetry={res.reload} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <div className={clsx("relative h-[62vh] min-h-[380px] overflow-hidden rounded-[var(--radius-card)] border border-line lg:h-[70vh]", view === "list" && "hidden lg:block")}>
            <TripMap
              className="h-full w-full"
              points={points}
              selectedId={selectedId}
              onSelect={(id) => {
                setSelectedId(id);
                if (id) setDraft(null);
              }}
              route={mapRoute}
              draft={draft}
              onDraftMove={(lat, lng) => setDraft((d) => (d ? { ...d, lat, lng, moved: true } : d))}
              picking={!!picking}
              onPick={(lat, lng) => {
                const p = picking;
                setPicking(null);
                if (p?.moveId) {
                  const place = places.find((x) => x.id === p.moveId);
                  if (place) void movePin(place, lat, lng);
                  return;
                }
                setSelectedId(null);
                setDraft({ lat, lng, name: p?.stopId ? (dayStops.find((s) => s.id === p.stopId)?.title ?? "") : "", address: "", category: "ATTRACTION", source: "PIN", externalId: "", approximateNote: "", moved: true, stopId: p?.stopId });
              }}
              fitKey={fitKey}
              extraAttribution={search ? GEOAPIFY_CREDIT_HTML : undefined}
              initialView={status.data?.center ? { lat: status.data.center.latitude, lng: status.data.center.longitude, zoom: status.data.center.zoom } : null}
            />
            {points.length === 0 && !draft && !picking && (
              <div className="pointer-events-none absolute inset-x-0 top-4 flex justify-center px-4">
                <div className="pointer-events-auto max-w-sm rounded-2xl bg-white/95 px-4 py-3 text-center text-sm shadow-[var(--shadow-pop)]">
                  {day ? "None of this day's activities has a location yet." : places.length ? "Nothing matches these filters." : search ? "Search for a place above to get started." : "Use “Drop a pin” to add your first place."}
                </div>
              </div>
            )}
          </div>
          <div className={clsx("flex flex-col gap-3 lg:max-h-[70vh] lg:overflow-y-auto", view === "map" && "max-lg:order-first")}>
            {draftPanel}
            {!draft && resultsPanel}
            {!draft && selectedPanel}
            {!draft && dayPanel}
            {!draft && !day && (view === "list" || !selected) && <div className={clsx(view === "map" && "hidden lg:block")}>{listPanel}</div>}
          </div>
        </div>
      )}

      {(editing || coordsOpen) && (
        <PlaceFormModal
          tripId={trip.id}
          place={editing ?? undefined}
          onClose={() => {
            setEditing(null);
            setCoordsOpen(false);
          }}
          onSaved={(p) => {
            toast(editing ? "Place updated" : `${p.name} saved`);
            reloadAll();
            setSelectedId(p.id);
          }}
        />
      )}
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? ""}?`}
        message="It disappears from the map for everyone. Itinerary activities keep their name but lose the location."
        confirmLabel="Delete place"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await api(`/trips/${trip.id}/locations/${deleting.id}`, { method: "DELETE" });
          toast("Place deleted");
          setSelectedId(null);
          reloadAll();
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
