"use client";

import { clsx } from "clsx";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BedDouble,
  CalendarRange,
  CheckCircle2,
  Clock,
  Cloud,
  CloudRain,
  Sun,
  Coffee,
  Footprints,
  Info,
  Lock,
  MapPin,
  MoonStar,
  MoreHorizontal,
  OctagonAlert,
  Pencil,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Train,
  Trash2,
  Unlock,
  UtensilsCrossed,
  List as ListIcon,
  Map as MapIcon,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Fragment, Suspense, useMemo, useRef, useState, type CSSProperties, type DragEvent } from "react";
import { AIBadge } from "@/components/ai/ai-bits";
import { DayPlanner } from "@/components/ai/day-planner";
import { DayMap } from "@/components/itinerary/day-map";
import { TravelCompareModal } from "@/components/itinerary/travel-compare";
import { STOP_KINDS, StopFormModal } from "@/components/itinerary/stop-form";
import { Money } from "@/components/money";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, CardBody, PageHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/data";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { EmptyState, ErrorState, LoadingState, Notice } from "@/components/ui/feedback";
import { Field, Input, SegmentedControl, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { splitAiNote } from "@/lib/ai-note";
import { api, ApiError } from "@/lib/api";
import { formatDate, formatDateTime, minutesToLabel, todayISO } from "@/lib/format";
import { useApi, useStickyTop } from "@/lib/hooks";
import { formatTime12 } from "@/lib/time-input";
import { useTrip } from "@/lib/trip-context";
import { TimeField } from "@/components/ui/time-input";
import type { DaySpending, Itinerary, ItineraryDay, ItineraryIssue, ItineraryStop, SavedLocation, StopKind, TripWeather } from "@/lib/types";
import { revealInStrip, scrollBehavior } from "@/lib/reveal";
import { useMenuKeyboard } from "@/components/ui/menu";
import { rovingKeyDown, rovingTabIndex } from "@/lib/roving";

const KIND_ICON: Record<StopKind, typeof MapPin> = { ACTIVITY: MapPin, MEAL: UtensilsCrossed, TRANSPORT: Train, REST: Coffee, STAY: BedDouble };

const ISSUE_META: Record<ItineraryIssue["level"], { icon: typeof Info; cls: string; label: string }> = {
  critical: { icon: OctagonAlert, cls: "text-danger", label: "Conflict" },
  warning: { icon: AlertTriangle, cls: "text-warning", label: "Heads up" },
  info: { icon: Info, cls: "text-navy-600", label: "Note" },
};

/** "2026-12-22T02:00" -> "Tue 22 Dec" (the date part only, so no timezone shift). */
const shortDay = (iso: string) => formatDate(iso.slice(0, 10), { weekday: "short", day: "numeric", month: "short" });

function hhmm(t: string | null) {
  return t ? t.slice(0, 5) : null;
}

function DaySettingsModal({ tripId, day, onClose, onSaved }: { tripId: number; day: ItineraryDay; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(day.title);
  const [start, setStart] = useState(day.day_start.slice(0, 5));
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Day ${day.index} settings`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api(`/trips/${tripId}/itinerary/days/${day.id}`, { method: "PATCH", body: { title, day_start: start || "09:00" } });
                toast("Day updated");
                onSaved();
                onClose();
              } catch (err) {
                toast(err instanceof ApiError ? err.message : "Could not save", "error");
              } finally {
                setBusy(false);
              }
            }}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Theme or title" htmlFor="day-title">
          <Input id="day-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Old Taipei & temples" />
        </Field>
        <Field label="Day starts at" htmlFor="day-start" hint="Auto-schedule starts from this time.">
          <TimeField id="day-start" value={start} onChange={(v, ok) => ok && setStart(v)} placeholder="e.g. 9am" />
        </Field>
      </div>
    </Modal>
  );
}

function StopRow({
  stop,
  index,
  count,
  day,
  issues,
  lockedUp,
  lockedDown,
  busy,
  onMove,
  onToggle,
  onEdit,
  onDelete,
  onMoveDay,
  drag,
  highlighted = false,
  onShowOnMap,
  onCompare,
}: {
  onCompare?: () => void;
  highlighted?: boolean;
  onShowOnMap?: () => void;
  drag?: { draggable: boolean; onDragStart: (e: DragEvent) => void; onDragOver: (e: DragEvent) => void; onDrop: (e: DragEvent) => void; onDragEnd: () => void; over: boolean };
  stop: ItineraryStop;
  index: number;
  count: number;
  day: ItineraryDay;
  lockedUp: boolean;
  lockedDown: boolean;
  issues: ItineraryIssue[];
  busy: boolean;
  onMove: (dir: -1 | 1) => void;
  onToggle: (field: "visited" | "is_locked") => void;
  onEdit: () => void;
  onDelete: () => void;
  onMoveDay: () => void;
}) {
  const Icon = KIND_ICON[stop.kind];
  const info = day.analysis.stops[String(stop.id)];
  const critical = issues.some((i) => i.level === "critical");
  const start = hhmm(stop.start_time);
  const note = splitAiNote(stop.notes);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  useMenuKeyboard(menuRef, menuButtonRef, menu, () => setMenu(false));
  return (
    <li
      id={`stop-${stop.id}`}
      className={clsx("relative scroll-mt-24", drag?.over && "before:absolute before:-top-1 before:left-0 before:right-0 before:h-0.5 before:rounded before:bg-navy-500")}
      data-testid="itinerary-stop"
      draggable={drag?.draggable}
      onDragStart={drag?.onDragStart}
      onDragOver={drag?.onDragOver}
      onDrop={drag?.onDrop}
      onDragEnd={drag?.onDragEnd}
    >
      {index > 0 && (
        <div className="ml-[37px] flex items-center gap-2 border-l-2 border-dashed border-line py-2 pl-6 text-xs text-muted">
          {stop.travel_minutes != null ? (
            <span className="inline-flex items-center gap-1">
              <Footprints className="h-3 w-3" /> {minutesToLabel(stop.travel_minutes)} travel{stop.travel_mode && ` · ${stop.travel_mode}`}
            </span>
          ) : (
            <span className="italic">Travel time not set</span>
          )}
          {info?.straight_line_km != null && <span title="Straight-line distance, not a route">· {info.straight_line_km} km as the crow flies</span>}
          {onCompare && (
            <button type="button" onClick={onCompare} className="ml-1 rounded px-1.5 py-0.5 font-semibold text-navy-700 hover:bg-navy-100 hover:text-navy-900">
              {stop.travel_minutes != null ? "Compare" : "Compare ways to get here"}
            </button>
          )}
        </div>
      )}
      <div className={clsx("relative flex gap-2.5 rounded-xl border bg-white p-3 transition-[box-shadow,border-color] sm:gap-3 sm:p-3.5 hover:border-navy-200 hover:shadow-[var(--shadow-card)]", critical ? "border-danger/40" : "border-line", highlighted && "ring-2 ring-navy-400 ring-offset-1", stop.visited && "opacity-70", drag?.draggable && "cursor-grab active:cursor-grabbing")}>
        <div className="flex w-14 shrink-0 flex-col items-center gap-1 sm:w-16">
          {stop.location?.photo_url && !stop.visited ? (
            // eslint-disable-next-line @next/next/no-img-element -- Wikimedia Commons thumbnail
            <img
              src={stop.location.photo_url}
              alt=""
              title={`Photo: ${stop.location.photo_credit || "Unknown author"}, ${stop.location.photo_license}, Wikimedia Commons`}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="h-11 w-11 rounded-xl bg-navy-100 object-cover ring-1 ring-line sm:h-12 sm:w-12"
            />
          ) : (
            <span className={clsx("flex h-9 w-9 items-center justify-center rounded-xl sm:h-10 sm:w-10", stop.visited ? "bg-success-soft text-success" : "bg-navy-100 text-navy-700")}>
              {stop.visited ? <CheckCircle2 className="h-5 w-5" /> : <Icon className="h-5 w-5" />}
            </span>
          )}
          <span className="whitespace-nowrap text-xs font-semibold tabular text-navy-900">{start ? formatTime12(start) : "—"}</span>
        </div>
        <div className="min-w-0 flex-1">
          {/* On phones the controls float top-right, so only the title line leaves room for them. */}
          <div className="flex flex-wrap items-center gap-2 pr-24 sm:pr-0">
            <span className={clsx("font-semibold text-navy-900", stop.visited && "line-through decoration-1")}>{stop.title}</span>
            {stop.is_locked && (
              <Badge tone="navy">
                <Lock className="mr-1 h-3 w-3" /> Locked
              </Badge>
            )}
            {stop.visited && <Badge tone="success">Visited</Badge>}
          </div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {start && stop.end_time ? `${formatTime12(start)} – ${stop.ends_at && stop.starts_at && stop.ends_at.slice(0, 10) > stop.starts_at.slice(0, 10) ? `${shortDay(stop.ends_at)}, ` : ""}${formatTime12(stop.end_time)} · ${minutesToLabel(stop.duration_minutes)}` : minutesToLabel(stop.duration_minutes)}
            </span>
            <span>{STOP_KINDS.find((k) => k.value === stop.kind)?.label}</span>
            {stop.estimated_cost != null && (
              <span title="A member's estimate per person, not a recorded expense" data-testid="stop-estimate">
                est. <Money amount={stop.estimated_cost} currency={stop.estimated_cost_currency || "SGD"} /> pp
              </span>
            )}
            {stop.location &&
              (onShowOnMap && stop.location.latitude != null ? (
                <button type="button" onClick={onShowOnMap} className="inline-flex items-center gap-1 truncate hover:text-navy-900 hover:underline" title="Show on the map">
                  <MapPin className="h-3 w-3" /> {stop.location.address || stop.location.name}
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 truncate">
                  <MapPin className="h-3 w-3" /> {stop.location.address || stop.location.name}
                </span>
              ))}
          </div>
          {note.text && <p className="mt-1.5 whitespace-pre-line text-sm text-ink">{note.text}</p>}
          {note.ai && <AIBadge className="mt-1.5" />}
          {issues.map((i, k) => {
            const m = ISSUE_META[i.level];
            const IIcon = m.icon;
            return (
              <p key={k} className={clsx("mt-1.5 flex items-start gap-1.5 text-xs", m.cls)}>
                <IIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {i.message}
              </p>
            );
          })}
          <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted">
            <input type="checkbox" className="h-4 w-4 accent-[var(--color-success)]" checked={stop.visited} disabled={busy} onChange={() => onToggle("visited")} />
            Visited
          </label>
        </div>
        <div className="absolute right-1.5 top-1.5 sm:static sm:shrink-0">
          <div className="flex">
            <button type="button" aria-label={`Move ${stop.title} up`} disabled={busy || index === 0 || lockedUp} title={lockedUp ? "Locked stops stay in place" : undefined} onClick={() => onMove(-1)} className="rounded-lg p-1.5 text-muted hover:bg-navy-100 hover:text-navy-800 disabled:opacity-30">
              <ArrowUp className="h-4 w-4" />
            </button>
            <button type="button" aria-label={`Move ${stop.title} down`} disabled={busy || index === count - 1 || lockedDown} title={lockedDown ? "Locked stops stay in place" : undefined} onClick={() => onMove(1)} className="rounded-lg p-1.5 text-muted hover:bg-navy-100 hover:text-navy-800 disabled:opacity-30">
              <ArrowDown className="h-4 w-4" />
            </button>
            <div className="relative">
              <button ref={menuButtonRef} type="button" aria-label={`More actions for ${stop.title}`} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)} className="rounded-lg p-1.5 text-muted hover:bg-navy-100 hover:text-navy-800">
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {menu && (
                <>
                  <div aria-hidden="true" className="fixed inset-0 z-10 cursor-default" onClick={() => setMenu(false)} />
                  <div ref={menuRef} className="absolute right-0 z-20 mt-1 w-48 overflow-hidden rounded-xl border border-line bg-white py-1 text-sm shadow-[var(--shadow-pop)]" role="menu" aria-label={`Actions for ${stop.title}`}>
                    {[
                      { label: "Edit", icon: Pencil, fn: onEdit },
                      { label: stop.is_locked ? "Unlock" : "Lock time & position", icon: stop.is_locked ? Unlock : Lock, fn: () => onToggle("is_locked") },
                      { label: "Move to another day", icon: CalendarRange, fn: onMoveDay },
                      { label: "Delete", icon: Trash2, fn: onDelete, danger: true },
                    ].map((a) => (
                      <button
                        key={a.label}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenu(false);
                          a.fn();
                        }}
                        className={clsx("flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-navy-50", a.danger && "text-danger")}
                      >
                        <a.icon className="h-4 w-4" /> {a.label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

const located = (s: ItineraryStop) => s.location?.latitude != null && s.location?.longitude != null;

/** Straight-line km between two stops (for orientation only; real times come from the comparison). */
function crowKm(a: ItineraryStop, b: ItineraryStop) {
  const r = Math.PI / 180;
  const [la1, lo1, la2, lo2] = [Number(a.location!.latitude) * r, Number(a.location!.longitude) * r, Number(b.location!.latitude) * r, Number(b.location!.longitude) * r];
  const h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** From the stop picked on the map to the next stop that has a place: compare real options or open directions. */
function NextLeg({ stops, from, onCompare, onPick }: { stops: ItineraryStop[]; from: ItineraryStop; onCompare: (to: ItineraryStop) => void; onPick: (locationId: number) => void }) {
  if (!located(from)) return null;
  const next = stops.slice(stops.indexOf(from) + 1).find(located);
  if (!next) return <p className="mt-2 px-1 text-xs text-muted">“{from.title}” is the last stop with a place on this day.</p>;
  const km = crowKm(from, next);
  const dir = `https://www.google.com/maps/dir/?api=1&origin=${from.location!.latitude},${from.location!.longitude}&destination=${next.location!.latitude},${next.location!.longitude}&travelmode=${km <= 1.2 ? "walking" : "transit"}`;
  return (
    <div className="mt-3 rounded-[var(--radius-card)] border border-line bg-white p-3.5 text-sm" data-testid="next-leg">
      <div className="text-xs font-medium text-muted">Next stop</div>
      <button type="button" onClick={() => onPick(next.location!.id)} className="mt-0.5 block max-w-full truncate text-left font-semibold text-navy-900 hover:underline">
        {stops.indexOf(next) + 1}. {next.title}
      </button>
      <div className="text-xs text-muted">{km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`} in a straight line</div>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => onCompare(next)}>
          Compare ways to get there
        </Button>
        <a href={dir} target="_blank" rel="noopener noreferrer" className="inline-flex items-center rounded-lg px-2.5 text-[13px] font-semibold text-navy-700 hover:underline">
          Directions ↗
        </a>
      </div>
    </div>
  );
}

/** The day's money: members' own estimates next to what the group actually recorded for that date. */
function DaySpendingCard({ tripId, date, s }: { tripId: number; date: string; s: DaySpending }) {
  const est = s.estimated;
  const hasEstimate = est.with_estimate > 0;
  const hasRecorded = s.recorded.count > 0;
  return (
    <Card data-testid="day-spending">
      <CardBody>
        <h3 className="mb-3 font-semibold text-navy-900">Spending</h3>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt className="text-muted">Estimated</dt>
            <dd className="font-semibold">
              {hasEstimate ? (
                <>
                  <Money amount={est.per_person} currency={s.currency} />
                  <span className="font-normal text-muted"> pp</span>
                </>
              ) : (
                <span className="font-normal text-muted">No estimate</span>
              )}
            </dd>
            {hasEstimate && s.members > 1 && (
              <dd className="text-xs text-muted">
                <Money amount={est.group} currency={s.currency} /> for {s.members} people
              </dd>
            )}
          </div>
          <div>
            <dt className="text-muted">Recorded</dt>
            <dd className="font-semibold">{hasRecorded ? <Money amount={s.recorded.group} currency={s.currency} /> : <span className="font-normal text-muted">Nothing yet</span>}</dd>
            {hasRecorded && (
              <dd className="text-xs text-muted">
                {s.recorded.count} expense{s.recorded.count === 1 ? "" : "s"}, paid or pending
              </dd>
            )}
          </div>
        </dl>
        {est.categories.length > 0 && (
          <ul className="mt-3 flex flex-col gap-1 text-[13px]">
            {est.categories.map((c) => (
              <li key={c.category} className="flex justify-between gap-2">
                <span className="text-muted">{c.label}</span>
                <span>
                  <Money amount={c.per_person} currency={s.currency} /> pp
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs leading-5 text-muted">
          {hasEstimate ? "Estimates are what members entered on activities, per person; they are not expenses." : "Add an estimated cost per person when editing an activity to see the day's total here."}
          {est.without.length > 0 && hasEstimate && ` No estimate yet for ${est.without.slice(0, 3).join(", ")}${est.without.length > 3 ? ` and ${est.without.length - 3} more` : ""}.`}
          {est.converted_at_todays_rate && " Some estimates were converted at today's rate."}
        </p>
        <ButtonLink href={`/trips/${tripId}/expenses/transactions?date=${date}`} size="sm" variant="secondary" className="mt-3">
          {hasRecorded ? "See this day's expenses" : "Record an expense"}
        </ButtonLink>
      </CardBody>
    </Card>
  );
}

function WeatherChip({ w, active }: { w?: TripWeather["days"][number]; active: boolean }) {
  if (!w || w.temp_max == null) return null;
  const Icon = w.wet ? CloudRain : w.code != null && w.code <= 1 ? Sun : Cloud;
  return (
    <span className={clsx("mt-1 flex items-center gap-1 text-xs tabular", active ? "text-navy-100" : w.wet ? "text-navy-700" : "text-muted")} title={`${w.summary}, ${Math.round(w.temp_min ?? 0)}–${Math.round(w.temp_max)}°C${w.precip_probability != null ? `, ${w.precip_probability}% chance of rain` : ""} (Open-Meteo forecast)`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {Math.round(w.temp_max)}°C{w.wet && w.precip_probability != null ? ` · ${w.precip_probability}%` : ""}
      <span className="sr-only">{w.summary}</span>
    </span>
  );
}

export default function ItineraryPage() {
  return (
    <Suspense>
      <ItineraryInner />
    </Suspense>
  );
}

function ItineraryInner() {
  const { trip } = useTrip();
  const params = useSearchParams();
  const [planning, setPlanning] = useState(() => params.has("plan"));
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);
  const toast = useToast();
  const res = useApi<Itinerary>(`/trips/${trip.id}/itinerary`);
  const weather = useApi<TripWeather>(`/trips/${trip.id}/weather`);
  const forecast = useMemo(() => new Map((weather.data?.days ?? []).map((w) => [w.date, w])), [weather.data]);
  const locations = useApi<SavedLocation[]>(`/trips/${trip.id}/locations`);
  // ?day=<id> opens that day (links from the trip summary); otherwise today, then Day 1.
  const [selectedId, setSelectedId] = useState<number | null>(() => Number(params.get("day")) || null);
  const [mapLocation, setMapLocation] = useState<number | null>(null);
  const [view, setView] = useState<"list" | "map">("list");
  const [comparing, setComparing] = useState<{ from: ItineraryStop; to: ItineraryStop } | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ItineraryStop | null>(null);
  const [deleting, setDeleting] = useState<ItineraryStop | null>(null);
  const [moving, setMoving] = useState<ItineraryStop | null>(null);
  const [moveTarget, setMoveTarget] = useState("");
  const [daySettings, setDaySettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [scheduleIssues, setScheduleIssues] = useState<ItineraryIssue[] | null>(null);
  const { ref: sideRef, top: sideTop } = useStickyTop<HTMLDivElement>();

  const days = useMemo(() => res.data?.days ?? [], [res.data]);
  const today = todayISO();
  const day = days.find((d) => d.id === selectedId) ?? days.find((d) => d.date === today) ?? days[0];

  const issuesByStop = useMemo(() => {
    const map = new Map<number, ItineraryIssue[]>();
    for (const i of day?.analysis.issues ?? []) {
      // Day-wide notes, and "travel time not set", which the connector between stops already says
      // (repeating it on every card buried the plan); it's summed up once for the day instead.
      if (i.code === "packed" || i.code === "outside_trip" || i.code === "travel_unknown") continue;
      const target = i.code === "split_cluster" ? i.stop_ids[0] : i.stop_ids[i.stop_ids.length - 1];
      map.set(target, [...(map.get(target) ?? []), i]);
    }
    return map;
  }, [day]);
  const selectedStop = mapLocation != null ? day?.stops.find((s) => s.location?.id === mapLocation) : undefined;

  async function run(fn: () => Promise<Itinerary | unknown>, ok?: string) {
    setBusy(true);
    try {
      const data = await fn();
      if (data && typeof data === "object" && "days" in (data as Itinerary)) res.setData(data as Itinerary);
      else await res.reload();
      if (ok) toast(ok);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Something went wrong", "error");
    } finally {
      setBusy(false);
    }
  }

  function moveWithin(stop: ItineraryStop, dir: -1 | 1) {
    if (!day) return;
    const ids = day.stops.map((s) => s.id);
    const i = ids.indexOf(stop.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    run(() => api<Itinerary>(`/trips/${trip.id}/itinerary/days/${day.id}/reorder`, { body: { order: ids } }));
  }

  function dropOn(target: ItineraryStop) {
    if (!day || dragId == null || dragId === target.id) return;
    const ids = day.stops.map((s) => s.id).filter((id) => id !== dragId);
    ids.splice(ids.indexOf(target.id), 0, dragId);
    setDragId(null);
    setOverId(null);
    run(() => api<Itinerary>(`/trips/${trip.id}/itinerary/days/${day.id}/reorder`, { body: { order: ids } }), "Order updated");
  }

  if (res.loading) return <LoadingState label="Loading itinerary…" />;
  if (res.error || !day) return <ErrorState message={res.error?.message} onRetry={res.reload} />;

  const dayLevel = day.analysis.issues.filter((i) => i.code === "packed" || i.code === "outside_trip");
  const unknownTravel = day.analysis.issues.filter((i) => i.code === "travel_unknown").length;
  const visited = day.stops.filter((s) => s.visited).length;

  return (
    <div>
      <PageHeader
        title="Itinerary"
        subtitle={`${res.data!.totals.stops} ${res.data!.totals.stops === 1 ? "activity" : "activities"} planned across ${days.length} days`}
        actions={
          <>
            <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
              Add activity
            </Button>
            <Button icon={<Sparkles className="h-4 w-4" />} onClick={() => setPlanning(true)} disabled={planning}>
              Plan with AI
            </Button>
          </>
        }
      />

      <div className="relative -mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:px-0" role="tablist" aria-label="Trip days" onKeyDown={rovingKeyDown}>
        {days.map((d) => {
          const crit = d.analysis.issues.some((i) => i.level === "critical");
          const active = d.id === day.id;
          return (
            <button
              key={d.id}
              ref={active ? revealInStrip : undefined}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={rovingTabIndex(active)}
              onClick={() => {
                setSelectedId(d.id);
                setMapLocation(null);
                setScheduleIssues(null);
              }}
              className={clsx("flex min-w-[96px] shrink-0 flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition-colors", active ? "border-navy-900 bg-navy-900 text-white shadow-[var(--shadow-raised)]" : "border-line bg-white hover:border-navy-300 hover:shadow-[var(--shadow-card)]", !d.in_trip && "border-dashed")}
            >
              <span className={clsx("text-[11px] font-semibold uppercase tracking-wide", active ? "text-navy-200" : "text-muted")}>{d.in_trip ? `Day ${d.index}` : "Outside trip"}</span>
              <span className="text-sm font-semibold">{formatDate(d.date, { weekday: "short", day: "numeric", month: "short" })}</span>
              <span className={clsx("mt-0.5 flex items-center gap-1 text-xs", active ? "text-navy-100/80" : "text-muted")}>
                {d.stops.length} stop{d.stops.length === 1 ? "" : "s"}
                {crit && <OctagonAlert className={clsx("h-3.5 w-3.5", active ? "text-peach-300" : "text-danger")} aria-label="Has conflicts" />}
              </span>
              <WeatherChip w={forecast.get(d.date)} active={active} />
            </button>
          );
        })}
      </div>

      {planning && (
        <DayPlanner
          key={day.id}
          trip={trip}
          day={day}
          dayIndex={day.index}
          initialRequest={params.get("plan") || undefined}
          onApplied={res.reload}
          onClose={() => setPlanning(false)}
        />
      )}

      {/* Phones and tablets: one obvious switch between the plan and a large map. */}
      <div id="day-view-switch" className="mb-4 scroll-mt-16 xl:hidden">
        <SegmentedControl
          aria-label="Show the day as"
          value={view}
          onChange={setView}
          options={[
            { value: "list", label: <span className="inline-flex items-center gap-1.5"><ListIcon className="h-4 w-4" /> Plan</span> },
            { value: "map", label: <span className="inline-flex items-center gap-1.5"><MapIcon className="h-4 w-4" /> Map</span> },
          ]}
          className="w-full [&>button]:flex-1"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card className={clsx(view === "map" && "hidden xl:block")}>
          <CardBody className="p-3.5 sm:p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold text-navy-900">{day.title || `Day ${day.index}`}</h2>
                <p className="text-sm text-muted">
                  {formatDate(day.date, { weekday: "long", day: "numeric", month: "long" })} · starts {formatTime12(day.day_start.slice(0, 5))}
                  {day.stops.length > 0 && ` · ${visited}/${day.stops.length} visited`}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => setDaySettings(true)}>
                  Day settings
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Sparkles className="h-4 w-4" />}
                  disabled={busy || day.stops.length === 0}
                  onClick={() =>
                    run(async () => {
                      const data = await api<Itinerary>(`/trips/${trip.id}/itinerary/days/${day.id}/auto-schedule`, { method: "POST" });
                      setScheduleIssues(data.schedule_issues ?? []);
                      if (!(data.schedule_issues ?? []).some((i) => i.level === "critical")) toast("Times filled in");
                      return data;
                    })
                  }
                >
                  Auto-schedule
                </Button>
              </div>
            </div>

            {forecast.get(day.date)?.wet && (
              <Notice tone="info" title={`Rain likely: ${forecast.get(day.date)!.precip_probability}% chance`} className="mb-4">
                Consider an indoor alternative for outdoor plans, or keep an umbrella handy. Forecast by Open-Meteo.
              </Notice>
            )}
            {dayLevel.map((i, k) => (
              <Notice key={k} tone={i.level === "critical" ? "danger" : "warning"} className="mb-4">
                {i.message}
              </Notice>
            ))}
            {unknownTravel > 0 && (
              <p className="mb-4 flex items-start gap-1.5 text-xs leading-5 text-muted" data-testid="travel-unknown-note">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {unknownTravel === 1 ? "One travel time isn't set" : `${unknownTravel} travel times aren't set`}, so timing checks assume no travel there. Use &ldquo;Compare ways to get here&rdquo; between stops to add real ones.
              </p>
            )}
            {scheduleIssues && scheduleIssues.some((i) => i.level === "critical") && (
              <Notice tone="danger" title="Auto-schedule couldn't fit everything" className="mb-4">
                {scheduleIssues
                  .filter((i) => i.level === "critical")
                  .map((i) => i.message)
                  .join(" ")}
              </Notice>
            )}

            {!!day.carry_in?.length && (
              <ul aria-label="Continuing from earlier days">
              {(day.carry_in ?? []).map((c) => (
                <li key={`carry-${c.stop_id}`} className="mb-3" data-testid="carry-in">
                  <button
                    type="button"
                    onClick={() => {
                      const from = days.find((d) => d.id === c.day);
                      if (!from) return;
                      setSelectedId(from.id);
                      requestAnimationFrame(() => document.getElementById(`stop-${c.stop_id}`)?.scrollIntoView({ block: "center", behavior: scrollBehavior() }));
                    }}
                    className="flex w-full items-center gap-3 rounded-xl border border-dashed border-navy-200 bg-navy-50/60 px-3.5 py-2.5 text-left text-sm hover:border-navy-300 hover:bg-navy-50"
                  >
                    <MoonStar className="h-4 w-4 shrink-0 text-navy-600" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold text-navy-900">{c.title}</span>{" "}
                      <span className="text-muted">
                        continues from {shortDay(c.starts_at)} until {c.ends_at.slice(0, 10) === day.date ? "" : `${shortDay(c.ends_at)}, `}
                        {formatTime12(c.ends_at.slice(11, 16))}
                      </span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-navy-700">View</span>
                  </button>
                </li>
              ))}
              </ul>
            )}
            {day.stops.length === 0 ? (
              <EmptyState
                icon={<CalendarRange className="h-6 w-6" />}
                title={day.carry_in?.length ? "Nothing else planned yet" : "Nothing planned yet"}
                description="Tell TripWise what you'd like to do and get a suggested timeline, or add activities yourself."
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button icon={<Sparkles className="h-4 w-4" />} onClick={() => setPlanning(true)}>
                      Plan this day with AI
                    </Button>
                    <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
                      Add activity
                    </Button>
                  </div>
                }
                className="py-12"
              />
            ) : (
              <ol>
                {day.stops.map((s, i) => (
                  <Fragment key={s.id}>
                  {s.starts_next_day && !day.stops[i - 1]?.starts_next_day && (
                    <li className="my-2 flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.06em] text-navy-700" aria-label="After midnight">
                      <span className="h-px flex-1 bg-navy-200" />
                      After midnight · {formatDate(s.starts_at!.slice(0, 10), { weekday: "short", day: "numeric", month: "short" })}
                      <span className="h-px flex-1 bg-navy-200" />
                    </li>
                  )}
                  <StopRow
                    stop={s}
                    index={i}
                    count={day.stops.length}
                    day={day}
                    issues={issuesByStop.get(s.id) ?? []}
                    lockedUp={s.is_locked || !!day.stops[i - 1]?.is_locked}
                    lockedDown={s.is_locked || !!day.stops[i + 1]?.is_locked}
                    busy={busy}
                    onMove={(dir) => moveWithin(s, dir)}
                    onToggle={(field) => run(() => api(`/trips/${trip.id}/itinerary/stops/${s.id}`, { method: "PATCH", body: { [field]: !s[field] } }))}
                    onEdit={() => setEditing(s)}
                    onDelete={() => setDeleting(s)}
                    highlighted={mapLocation != null && s.location?.id === mapLocation}
                    onShowOnMap={() => {
                      setMapLocation(s.location?.id ?? null);
                      if (window.matchMedia("(max-width: 1279px)").matches) {
                        setView("map");
                        requestAnimationFrame(() => document.getElementById("day-view-switch")?.scrollIntoView({ block: "start" }));
                      }
                    }}
                    onCompare={i > 0 && s.location?.latitude != null && day.stops[i - 1].location?.latitude != null ? () => setComparing({ from: day.stops[i - 1], to: s }) : undefined}
                    onMoveDay={() => {
                      setMoveTarget(String(days.find((d) => d.id !== day.id)?.id ?? ""));
                      setMoving(s);
                    }}
                    drag={{
                      draggable: !s.is_locked && !busy,
                      over: overId === s.id && dragId !== s.id,
                      onDragStart: (e) => {
                        e.dataTransfer.effectAllowed = "move";
                        setDragId(s.id);
                      },
                      onDragOver: (e) => {
                        if (dragId == null || s.is_locked) return;
                        e.preventDefault();
                        setOverId(s.id);
                      },
                      onDrop: (e) => {
                        e.preventDefault();
                        dropOn(s);
                      },
                      onDragEnd: () => {
                        setDragId(null);
                        setOverId(null);
                      },
                    }}
                  />
                  </Fragment>
                ))}
              </ol>
            )}
          </CardBody>
        </Card>

        <div ref={sideRef} style={{ "--side-top": `${sideTop}px` } as CSSProperties} className="flex flex-col gap-6 xl:sticky xl:top-[var(--side-top)] xl:self-start">
          <div className={clsx(view === "list" && "hidden xl:block")}>
            <DayMap
              tripId={trip.id}
              day={day}
              tall={view === "map"}
              selectedLocationId={mapLocation}
              onSelect={(id) => {
                setMapLocation(id);
                const stop = id != null ? day.stops.find((s) => s.location?.id === id) : undefined;
                if (stop) document.getElementById(`stop-${stop.id}`)?.scrollIntoView({ behavior: scrollBehavior(), block: "nearest" });
              }}
            />
            {view === "map" && selectedStop && (
              <div className="mt-3 flex items-center gap-3 rounded-[var(--radius-card)] border border-navy-200 bg-white p-3.5 shadow-[var(--shadow-card)] xl:hidden">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-navy-900 text-sm font-semibold text-white">{day.stops.indexOf(selectedStop) + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-navy-900">{selectedStop.title}</span>
                  <span className="block truncate text-xs text-muted">
                    {selectedStop.start_time ? formatTime12(hhmm(selectedStop.start_time)!) : "No time yet"}
                    {selectedStop.location?.address ? ` · ${selectedStop.location.address}` : ""}
                  </span>
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setView("list");
                    requestAnimationFrame(() => document.getElementById(`stop-${selectedStop.id}`)?.scrollIntoView({ block: "center" }));
                  }}
                >
                  See in plan
                </Button>
              </div>
            )}
            {selectedStop && <NextLeg stops={day.stops} from={selectedStop} onCompare={(to) => setComparing({ from: selectedStop, to })} onPick={(id) => setMapLocation(id)} />}
          </div>
          {/* A day that's over doesn't need an AI plan; the empty-day prompt still offers one. */}
          {!planning && view === "list" && day.stops.length > 0 && day.date >= todayISO() && (
            <Card className="border-navy-200 bg-gradient-to-br from-navy-50 to-white">
              <CardBody>
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy-900">
                  <Sparkles className="h-4 w-4 text-navy-500" /> Plan Day {day.index} with AI
                </div>
                <p className="mb-3 text-[13px] leading-5 text-slate-600">Describe what you&apos;d like to do and TripWise suggests a timeline you can edit before anything is saved.</p>
                <Button size="sm" onClick={() => setPlanning(true)}>
                  Start planning
                </Button>
              </CardBody>
            </Card>
          )}
          <Card className={clsx(view === "map" && "hidden xl:block", day.stops.length === 0 && "hidden")}>
            <CardBody>
              <h3 className="mb-3 font-semibold text-navy-900">Day at a glance</h3>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-muted">Planned time</dt>
                  <dd className="font-semibold">{minutesToLabel(day.analysis.scheduled_minutes)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Pace</dt>
                  <dd className="font-semibold">{day.analysis.packed ? "Packed" : day.stops.length ? "Comfortable" : "—"}</dd>
                </div>
              </dl>
              {day.analysis.free_time.length > 0 && (
                <div className="mt-4">
                  <div className="text-sm font-medium text-navy-900">Free time</div>
                  <ul className="mt-1 text-sm text-muted">
                    {day.analysis.free_time.map((f, i) => (
                      <li key={i}>
                        {f.from}–{f.to} ({minutesToLabel(f.minutes)})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {day.analysis.clusters.length > 0 && (
                <div className="mt-4">
                  <div className="text-sm font-medium text-navy-900">Close together</div>
                  <ul className="mt-1 text-sm text-muted">
                    {day.analysis.clusters.map((c, i) => (
                      <li key={i}>{c.map((id) => day.stops.find((s) => s.id === id)?.title).join(" · ")}</li>
                    ))}
                  </ul>
                </div>
              )}
            </CardBody>
          </Card>
          {day.spending && view === "list" && <DaySpendingCard tripId={trip.id} date={day.date} s={day.spending} />}
          <p className="px-1 text-xs leading-5 text-muted">
            {weather.data?.available && (
              <>
                Weather {weather.data.location?.basis === "saved_places" ? "around your saved places" : `for ${weather.data.location?.label}`}:{" "}
                <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="underline">
                  {weather.data.attribution}
                </a>
                , updated {weather.data.fetched_at ? formatDateTime(weather.data.fetched_at) : ""}.{" "}
              </>
            )}
            {!weather.data?.available && weather.data?.message && <>{weather.data.message} </>}
            {res.data!.notes} Drag activities to reorder them. Auto-schedule starts at the first stop&apos;s time (or the day start) and never moves locked stops.
          </p>
        </div>
      </div>

      {(adding || editing) && (
        <StopFormModal
          tripId={trip.id}
          days={days}
          dayId={day.id}
          stop={editing ?? undefined}
          locations={locations.data ?? []}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSaved={() => {
            toast(editing ? "Stop updated" : "Stop added");
            res.reload();
          }}
        />
      )}
      {daySettings && <DaySettingsModal tripId={trip.id} day={day} onClose={() => setDaySettings(false)} onSaved={res.reload} />}
      {moving && (
        <Modal
          open
          size="sm"
          onClose={() => setMoving(null)}
          title={`Move “${moving.title}”`}
          footer={
            <>
              <Button variant="secondary" onClick={() => setMoving(null)}>
                Cancel
              </Button>
              <Button
                loading={busy}
                disabled={!moveTarget}
                onClick={async () => {
                  await run(() => api<Itinerary>(`/trips/${trip.id}/itinerary/stops/${moving.id}/move`, { body: { day: Number(moveTarget) } }), "Stop moved");
                  setMoving(null);
                }}
              >
                Move
              </Button>
            </>
          }
        >
          <Field label="To day" htmlFor="move-day" hint="It's added at the end of that day.">
            <Select id="move-day" value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)}>
              {days
                .filter((d) => d.id !== day.id)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    Day {d.index} · {formatDate(d.date, { weekday: "short", day: "numeric", month: "short" })}
                  </option>
                ))}
            </Select>
          </Field>
        </Modal>
      )}
      <TravelCompareModal tripId={trip.id} from={comparing?.from ?? null} to={comparing?.to ?? null} onClose={() => setComparing(null)} onSaved={res.reload} />
      <ConfirmDialog
        open={!!deleting}
        title={`Remove “${deleting?.title ?? ""}”?`}
        message="It will be removed from the itinerary. A saved place stays saved."
        confirmLabel="Remove stop"
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await api(`/trips/${trip.id}/itinerary/stops/${deleting.id}`, { method: "DELETE" });
          toast("Stop removed");
          await res.reload();
        }}
      />
    </div>
  );
}
