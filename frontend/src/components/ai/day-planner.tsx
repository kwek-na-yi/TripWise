"use client";

import { clsx } from "clsx";
import {
  AlertTriangle,
  BedDouble,
  Check,
  ChevronDown,
  Coffee,
  ExternalLink,
  Footprints,
  Info,
  Lock,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Ruler,
  Send,
  Sparkles,
  Train,
  TramFront,
  Undo2,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AIBadge, AIErrorNotice, UsageNote, useAIStatus } from "@/components/ai/ai-bits";
import { BoardPicker, MAX_PICKS, PickedChips } from "@/components/ai/board-picker";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/data";
import { Skeleton } from "@/components/ui/feedback";
import { Checkbox, Disclosure, Field, Input, Select, SegmentedControl, Textarea } from "@/components/ui/form";
import { TimeField } from "@/components/ui/time-input";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { formatDate, minutesToLabel } from "@/lib/format";
import { formatTime12 } from "@/lib/time-input";
import { useApi } from "@/lib/hooks";
import type { AIDayPlan, ItineraryDay, PlanAnalysis, PlanItem, PlanItemKind, PlanLeg, Trip } from "@/lib/types";

const KIND: Record<PlanItemKind, { label: string; icon: typeof MapPin; cls: string }> = {
  ACTIVITY: { label: "Activity", icon: MapPin, cls: "bg-navy-100 text-navy-700" },
  MEAL: { label: "Meal", icon: UtensilsCrossed, cls: "bg-warning-soft text-[#8a5a12]" },
  REST: { label: "Free time", icon: Coffee, cls: "bg-success-soft text-success" },
  TRANSPORT: { label: "Getting around", icon: Train, cls: "bg-slate-100 text-slate-700" },
  STAY: { label: "Stay", icon: BedDouble, cls: "bg-slate-100 text-slate-700" },
};

const IDEA_CHIPS = ["Not too early", "Local food", "A night market", "Some shopping", "Museums", "A relaxed afternoon", "Good views"];
const REFINE_PRESETS = [
  { key: "relax", label: "Too packed? Relax it" },
  { key: "optimise", label: "Minimise backtracking" },
  { key: "tighten", label: "Fit in a bit more" },
];

const PACE_HINT = {
  relaxed: "Fewer stops and long breaks. Best with small children or after a late night.",
  balanced: "A comfortable mix of sights, meals and breathing room.",
  packed: "As much as fits comfortably. Less downtime, more walking.",
};

type Busy = null | "generate" | "refine" | "save" | "apply" | "undo";

function minutes(t: string | null) {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Turn what the group wants to do into a reviewable timeline.
 * Gemini is only called by "Suggest a plan", "Regenerate" and the refine actions.
 * Every other interaction (accept, skip, edit, move, add) is local and saved without AI.
 * Nothing reaches the itinerary until "Add to Day N".
 */
export function DayPlanner({ trip, day, dayIndex, onApplied, onClose, initialRequest }: { trip: Trip; day: ItineraryDay; dayIndex: number; onApplied: () => void; onClose: () => void; initialRequest?: string }) {
  const toast = useToast();
  const status = useAIStatus(trip.id);
  const drafts = useApi<AIDayPlan[]>(`/trips/${trip.id}/ai/plans`, { day: day.id });
  const [plan, setPlan] = useState<AIDayPlan | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<unknown>(null);
  const [request, setRequest] = useState(initialRequest ?? "");
  const [start, setStart] = useState("10:00");
  const [end, setEnd] = useState("21:30");
  const [pace, setPace] = useState<"relaxed" | "balanced" | "packed">("balanced");
  const [budget, setBudget] = useState<"budget" | "moderate" | "splurge">("moderate");
  const [meals, setMeals] = useState(true);
  const [refineText, setRefineText] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [mode, setMode] = useState<"only" | "mix">("mix");
  const [showRationale, setShowRationale] = useState(false);
  const busyRef = useRef(false);

  // Resume the latest unfinished draft for this day (a plain database read, no AI).
  const latestDraft = drafts.data?.[0];
  function adoptDraft(d: AIDayPlan) {
    setPlan(d);
    setPicked(d.analysis?.selected_place_ids ?? []);
    if (d.analysis?.mode === "only" || d.analysis?.mode === "mix") setMode(d.analysis.mode);
  }
  // Only when the planner opens: after "Start over" the form must stay, not snap back to the old draft.
  const adopted = useRef(false);
  useEffect(() => {
    if (latestDraft && !plan && !adopted.current) {
      adopted.current = true;
      adoptDraft(latestDraft);
    }
  }, [latestDraft, plan]);

  async function act<T>(kind: Exclude<Busy, null>, fn: () => Promise<T>): Promise<T | undefined> {
    if (busyRef.current) return; // guard against double clicks
    busyRef.current = true;
    setBusy(kind);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(err);
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  const generate = (fresh = false, o: { start?: string; pace?: typeof pace; picked?: number[] } = {}) =>
    act("generate", async () => {
      if (plan && fresh) await api(`/trips/${trip.id}/ai/plans/${plan.id}`, { method: "DELETE" }).catch(() => undefined);
      const ids = o.picked ?? picked;
      const p = await api<AIDayPlan>(`/trips/${trip.id}/ai/plans`, {
        body: {
          day: day.id, request: request.trim() || (ids.length ? "" : plan?.request ?? ""), place_ids: ids, mode: ids.length ? mode : "suggest",
          start_time: o.start ?? start, end_time: end, pace: o.pace ?? pace, budget, include_meals: meals, fresh,
        },
      });
      setPlan(p);
    });

  /** One-click fixes offered when a plan may not fit. */
  const applySuggestion = (action: string) => {
    if (action === "start_earlier") {
      const m = Math.max(6 * 60, (minutes(start) ?? 600) - 60);
      const s = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      setStart(s);
      generate(true, { start: s });
    } else if (action.startsWith("pace:")) {
      const v = action.slice(5) as typeof pace;
      setPace(v);
      generate(true, { pace: v });
    } else if (action.startsWith("drop:")) {
      const ids = picked.filter((id) => id !== Number(action.slice(5)));
      setPicked(ids);
      generate(true, { picked: ids });
    }
  };

  const refine = (instruction: string, focus: string[] = []) =>
    plan &&
    act("refine", async () => {
      const p = await api<AIDayPlan>(`/trips/${trip.id}/ai/plans/${plan.id}/refine`, { body: { instruction, focus } });
      setPlan(p);
      setRefineText("");
    });

  const saveItems = (items: PlanItem[]) =>
    plan &&
    act("save", async () => {
      const p = await api<AIDayPlan>(`/trips/${trip.id}/ai/plans/${plan.id}`, { method: "PATCH", body: { items } });
      setPlan(p);
    });

  const startOver = () =>
    plan &&
    act("save", async () => {
      await api(`/trips/${trip.id}/ai/plans/${plan.id}`, { method: "DELETE" });
      setRequest(plan.request === "Plan the day around the places we picked." ? "" : plan.request);
      setPlan(null);
    });

  const apply = () =>
    plan &&
    act("apply", async () => {
      const res = await api<{ added: unknown[]; unpinned?: string[] }>(`/trips/${trip.id}/ai/plans/${plan.id}/apply`, { body: {} });
      const missing = res.unpinned ?? [];
      toast(`Added ${res.added.length} ${res.added.length === 1 ? "activity" : "activities"} to Day ${dayIndex}${missing.length ? `. Not found on the map, so add a pin yourself: ${missing.join(", ")}` : ""}`);
      setPlan(null);
      onApplied();
      onClose();
    });

  const update = (ref: string, patch: Partial<PlanItem>) => plan && saveItems(plan.items.map((i) => (i.ref === ref ? { ...i, ...patch } : i)));
  const remove = (ref: string) => plan && saveItems(plan.items.filter((i) => i.ref !== ref));

  const ai = status.data;
  const offline = ai && !ai.connected;
  const accepted = plan?.items.filter((i) => i.source !== "existing" && i.accepted) ?? [];

  return (
    <Card className="mb-6 overflow-hidden border-navy-200">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-navy-900 to-navy-700 px-5 py-4 text-white">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10">
            <Sparkles className="h-5 w-5 text-navy-200" />
          </span>
          <div>
            <h2 className="text-[15px] font-semibold">Plan Day {dayIndex} with TripWise AI</h2>
            <p className="text-xs text-navy-200">{formatDate(day.date, { weekday: "long", day: "numeric", month: "long" })} · suggestions only, you decide what to keep</p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-2 text-navy-200 hover:bg-white/10 hover:text-white" aria-label="Close planner">
          <X className="h-5 w-5" />
        </button>
      </div>
      <CardBody className="flex flex-col gap-5">
        {offline && (
          <AIErrorNotice error={new ApiError(503, "AI assistance isn't set up on this server.", "ai_not_connected")} manualHint="Use “Add activity” to plan this day yourself." />
        )}
        <AIErrorNotice error={error} manualHint="You can keep planning manually with “Add activity”." />

        {drafts.loading && !plan ? (
          <Skeleton className="h-40" />
        ) : !plan ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              generate(false);
            }}
          >
            <section className="flex flex-col gap-3" aria-labelledby="pick-title">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 id="pick-title" className="text-sm font-semibold text-navy-900">
                  Choose places for this day <span className="font-normal text-muted">from your Discovery Board</span>
                </h3>
                {picked.length > 0 && (
                  <button type="button" className="text-xs font-semibold text-navy-700 hover:underline" onClick={() => setPicked([])}>
                    Clear {picked.length} picked
                  </button>
                )}
              </div>
              <BoardPicker tripId={trip.id} selected={picked} onChange={setPicked} />
              {picked.length >= MAX_PICKS && <p className="text-xs text-muted">That&apos;s the most for one day ({MAX_PICKS}).</p>}
              {picked.length > 0 && (
                <>
                  <PickedChips tripId={trip.id} selected={picked} onChange={setPicked} />
                  <Field label="How should TripWise use them?">
                    <SegmentedControl
                      aria-label="How to use the picked places"
                      value={mode}
                      onChange={setMode}
                      options={[
                        { value: "only", label: "Just these places" },
                        { value: "mix", label: "These, plus a few ideas" },
                      ]}
                    />
                  </Field>
                </>
              )}
            </section>
            <Field
              label={picked.length ? "Anything else? (optional)" : "What would you like to do?"}
              htmlFor="plan-request"
              hint={picked.length ? "e.g. a late start, local food for lunch, nothing too far apart." : "Mention places, food, the mood of the day and anything to avoid. Or pick places from your board above."}
            >
              <Textarea
                id="plan-request"
                value={request}
                onChange={(e) => setRequest(e.target.value)}
                rows={3}
                maxLength={1500}
                placeholder={`e.g. Visit Taipei 101, explore Ximending, eat beef noodles and end at a night market. We'd rather not wake up early.`}
              />
            </Field>
            <div className="flex flex-wrap gap-1.5" aria-label="Quick ideas">
              {IDEA_CHIPS.map((c) => (
                <button key={c} type="button" onClick={() => setRequest((r) => (r.trim() ? `${r.trim().replace(/[.,]$/, "")}, ${c.toLowerCase()}` : c))} className="rounded-full border border-line bg-white px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-navy-300 hover:text-navy-900">
                  + {c}
                </button>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]">
              <Field label="Start around" htmlFor="plan-start">
                <TimeField id="plan-start" value={start} onChange={(v, ok) => ok && v && setStart(v)} placeholder="e.g. 9:30am" />
              </Field>
              <Field label="Finish by" htmlFor="plan-end">
                <TimeField id="plan-end" value={end} onChange={(v, ok) => ok && v && setEnd(v)} placeholder="e.g. 9:30pm" />
              </Field>
              <Field label="Pace" hint={PACE_HINT[pace]}>
                <SegmentedControl aria-label="Pace" value={pace} onChange={setPace} options={[{ value: "relaxed", label: "Relaxed" }, { value: "balanced", label: "Balanced" }, { value: "packed", label: "Packed" }]} />
              </Field>
            </div>
            <Disclosure label="More options">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Budget feel" htmlFor="plan-budget">
                  <Select id="plan-budget" value={budget} onChange={(e) => setBudget(e.target.value as typeof budget)}>
                    <option value="budget">Budget-conscious</option>
                    <option value="moderate">Moderate</option>
                    <option value="splurge">Happy to splurge</option>
                  </Select>
                </Field>
                <div className="flex items-end pb-2">
                  <Checkbox label="Include meal breaks" checked={meals} onChange={(e) => setMeals(e.target.checked)} />
                </div>
              </div>
            </Disclosure>
            {day.stops.length > 0 && (
              <p className="flex items-center gap-2 text-[13px] text-muted">
                <Lock className="h-3.5 w-3.5" /> Your {day.stops.length} saved {day.stops.length === 1 ? "stop" : "stops"} on this day will be kept exactly as they are.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <UsageNote status={ai} />
              <Button type="submit" icon={<Sparkles className="h-4 w-4" />} loading={busy === "generate"} disabled={!!busy || (request.trim().length < 3 && !picked.length) || !!offline}>
                {busy === "generate" ? "Planning your day…" : picked.length ? `Plan the day with ${picked.length} ${picked.length === 1 ? "place" : "places"}` : "Suggest a plan"}
              </Button>
            </div>
            {busy === "generate" && (
              <p className="text-right text-xs text-muted">Checking opening hours and travel between places as well, so this can take up to a minute.</p>
            )}
          </form>
        ) : (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-semibold text-navy-900">{plan.title}</h3>
                  <AIBadge />
                </div>
                {plan.summary && <p className="mt-1 text-sm text-slate-600">{plan.summary}</p>}
                <p className="mt-1 text-xs text-muted">
                  {plan.analysis?.selected_place_ids?.length
                    ? `Built around ${plan.analysis.selected_place_ids.length} ${plan.analysis.selected_place_ids.length === 1 ? "place" : "places"} from your board${plan.request && plan.request !== "Plan the day around the places we picked." ? ` · “${plan.request}”` : ""}`
                    : `You asked: “${plan.request}”`}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {plan.can_undo && (
                  <Button size="sm" variant="ghost" icon={<Undo2 className="h-4 w-4" />} disabled={!!busy} onClick={() => act("undo", async () => setPlan(await api<AIDayPlan>(`/trips/${trip.id}/ai/plans/${plan.id}/undo`, { method: "POST" })))}>
                    Undo change
                  </Button>
                )}
                <Button size="sm" variant="secondary" icon={<RefreshCw className="h-4 w-4" />} disabled={!!busy} loading={busy === "generate"} onClick={() => generate(true)} title="Ask for a completely new suggestion">
                  Regenerate
                </Button>
                <Button size="sm" variant="ghost" disabled={!!busy} onClick={startOver}>
                  Start over
                </Button>
              </div>
            </div>

            {plan.analysis && <FeasibilityPanel analysis={plan.analysis} busy={!!busy} onAction={applySuggestion} onAdjust={startOver} />}

            {plan.rationale && (
              <div className="rounded-xl bg-navy-50 px-4 py-3">
                <button type="button" onClick={() => setShowRationale((v) => !v)} aria-expanded={showRationale} className="flex w-full items-center justify-between text-left text-[13px] font-semibold text-navy-800">
                  Why this order?
                  <ChevronDown className={clsx("h-4 w-4 transition-transform", showRationale && "rotate-180")} />
                </button>
                {showRationale && <p className="mt-2 text-sm leading-6 text-slate-700">{plan.rationale}</p>}
              </div>
            )}

            <ol className={clsx("relative flex flex-col gap-3 transition-opacity", busy === "refine" && "pointer-events-none opacity-50")} aria-busy={busy === "refine"}>
              {plan.items.map((item, idx) => (
                <PlanItemCard
                  key={item.ref}
                  item={item}
                  showDistance={idx > 0}
                  disabled={!!busy}
                  onToggle={() => update(item.ref, { accepted: !item.accepted })}
                  onSave={(patch) => update(item.ref, patch)}
                  onRemove={() => remove(item.ref)}
                  onRegenerate={() => refine("Suggest a different option for this time slot that fits the rest of the day.", [item.ref])}
                />
              ))}
            </ol>

            <AddOwnItem disabled={!!busy} onAdd={(item) => plan && saveItems([...plan.items, item as PlanItem])} />

            <div className="rounded-xl border border-line p-4">
              <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-navy-900">
                <Sparkles className="h-4 w-4 text-navy-500" /> Ask for changes
              </div>
              <div className="mb-3 flex flex-wrap gap-1.5">
                {REFINE_PRESETS.map((p) => (
                  <button key={p.key} type="button" disabled={!!busy} onClick={() => refine(p.key)} className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-navy-300 hover:text-navy-900 disabled:opacity-50">
                    {p.label}
                  </button>
                ))}
              </div>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (refineText.trim().length >= 3) refine(refineText.trim());
                }}
              >
                <Input value={refineText} onChange={(e) => setRefineText(e.target.value)} placeholder="e.g. Can we move the night market earlier?" aria-label="Describe a change" maxLength={800} />
                <Button type="submit" icon={<Send className="h-4 w-4" />} loading={busy === "refine"} disabled={!!busy || refineText.trim().length < 3}>
                  <span className="hidden sm:inline">Update</span>
                </Button>
              </form>
              {busy === "refine" && <p className="mt-2 text-xs text-muted">Updating the plan…</p>}
            </div>

            <div className="flex flex-col-reverse gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-muted">Nothing changes in your itinerary until you add it. Travel times are approximate (Geoapify, no timetable); check prices before you go.</p>
              <Button icon={<Check className="h-4 w-4" />} loading={busy === "apply"} disabled={!!busy || accepted.length === 0} onClick={apply}>
                Add {accepted.length} to Day {dayIndex}
              </Button>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function PlanItemCard({ item, showDistance, disabled, onToggle, onSave, onRemove, onRegenerate }: { item: PlanItem; showDistance: boolean; disabled: boolean; onToggle: () => void; onSave: (patch: Partial<PlanItem>) => void; onRemove: () => void; onRegenerate: () => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [startTime, setStartTime] = useState(item.start_time ?? "");
  const [duration, setDuration] = useState(String(item.duration_minutes));
  const [kind, setKind] = useState<PlanItemKind>(item.kind);
  const [notes, setNotes] = useState(item.notes);
  const meta = KIND[item.kind] ?? KIND.ACTIVITY;
  const existing = item.source === "existing";
  const skipped = !existing && !item.accepted;
  const warnings = [...item.computed, ...item.warnings];

  return (
    <li className={clsx("rounded-xl border bg-white transition-colors", skipped ? "border-dashed border-line-strong bg-navy-50/50" : existing ? "border-line bg-slate-50" : "border-line hover:border-navy-200")} data-testid="plan-item">
      {showDistance && item.leg ? (
        <LegRow leg={item.leg} />
      ) : (
        showDistance &&
        item.distance_km != null && (
          <div className="-mt-2 mb-1 ml-14 inline-flex items-center gap-1 rounded-full bg-white px-2 text-[11px] text-muted ring-1 ring-line" title="Straight-line distance between saved places, not a route">
            <Ruler className="h-3 w-3" /> {item.distance_km} km straight-line
          </div>
        )
      )}
      <div className="flex gap-3 p-3.5">
        <div className="flex w-12 shrink-0 flex-col items-center gap-1">
          <span className={clsx("flex h-9 w-9 items-center justify-center rounded-lg", meta.cls)}>
            <meta.icon className="h-4.5 w-4.5" />
          </span>
          <span className="whitespace-nowrap text-xs font-semibold tabular text-navy-900">{item.start_time ? formatTime12(item.start_time) : "—"}</span>
        </div>
        <div className={clsx("min-w-0 flex-1", skipped && "opacity-60")}>
          {editing ? (
            <form
              className="grid gap-3 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                const d = Number(duration);
                if (!title.trim() || !startTime || !(d >= 5 && d <= 720)) return;
                onSave({ title: title.trim(), start_time: startTime, duration_minutes: d, kind, notes });
                setEditing(false);
              }}
            >
              <Field label="Activity" htmlFor={`t-${item.ref}`} className="sm:col-span-2">
                <Input id={`t-${item.ref}`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} required />
              </Field>
              <Field label="Start" htmlFor={`s-${item.ref}`}>
                <TimeField id={`s-${item.ref}`} value={startTime} onChange={(v, ok) => ok && setStartTime(v)} />
              </Field>
              <Field label="Minutes" htmlFor={`d-${item.ref}`}>
                <Input id={`d-${item.ref}`} type="number" min={5} max={720} step={5} value={duration} onChange={(e) => setDuration(e.target.value)} required />
              </Field>
              <Field label="Type" htmlFor={`k-${item.ref}`}>
                <Select id={`k-${item.ref}`} value={kind} onChange={(e) => setKind(e.target.value as PlanItemKind)}>
                  {Object.entries(KIND).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Notes" htmlFor={`n-${item.ref}`}>
                <Input id={`n-${item.ref}`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={600} />
              </Field>
              <div className="flex gap-2 sm:col-span-2">
                <Button type="submit" size="sm" disabled={disabled}>
                  Save
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span className={clsx("font-semibold text-navy-900", skipped && "line-through decoration-1")}>{item.title}</span>
                {existing ? (
                  <Badge tone="neutral">
                    <Lock className="mr-1 h-3 w-3" /> Already planned
                  </Badge>
                ) : item.source === "user" ? (
                  <Badge tone="navy">Added by you</Badge>
                ) : null}
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
                <span>
                  {item.start_time && item.end_time ? `${formatTime12(item.start_time)} – ${formatTime12(item.end_time)} · ` : ""}
                  {minutesToLabel(item.duration_minutes)}
                </span>
                <span>{meta.label}</span>
                {item.place_name && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3" /> {item.place_name}
                    {item.place_id && <span className="text-success">(saved place)</span>}
                  </span>
                )}
              </div>
              {item.reason && !existing && <p className="mt-1.5 text-sm text-slate-700">{item.reason}</p>}
              {!existing && item.hours?.status === "open" && item.hours.today && (
                <p className="mt-1 flex items-center gap-1.5 text-xs text-success">
                  <Check className="h-3.5 w-3.5" /> Open {item.hours.today} that day
                  <span className="text-muted">· {item.hours.source}{item.hours.checked_at ? `, checked ${new Date(item.hours.checked_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}</span>
                </p>
              )}
              {!existing && item.hours?.status === "unverified" && <p className="mt-1 text-xs text-muted">{item.hours.message}</p>}
              {item.notes && <p className="mt-1 text-[13px] text-muted">{item.notes}</p>}
              {warnings.length > 0 && (
                <ul className="mt-1.5 flex flex-col gap-0.5">
                  {item.computed.map((w, i) => (
                    <li key={`c${i}`} className="flex items-start gap-1.5 text-xs text-danger">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {w}
                    </li>
                  ))}
                  {item.warnings.map((w, i) => (
                    <li key={`w${i}`} className="flex items-start gap-1.5 text-xs text-warning">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {w}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
        {!existing && !editing && (
          <div className="flex shrink-0 flex-col items-end gap-1">
            <button
              type="button"
              onClick={onToggle}
              disabled={disabled}
              aria-pressed={item.accepted}
              className={clsx("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-50", item.accepted ? "bg-success-soft text-success hover:bg-success/15" : "bg-white text-slate-600 ring-1 ring-line hover:text-navy-900")}
            >
              {item.accepted ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {item.accepted ? "Keep" : "Skipped"}
            </button>
            <div className="flex">
              <button type="button" title="Edit" aria-label={`Edit ${item.title}`} disabled={disabled} onClick={() => setEditing(true)} className="rounded-lg p-1.5 text-muted hover:bg-navy-100 hover:text-navy-800 disabled:opacity-40">
                <Pencil className="h-4 w-4" />
              </button>
              {item.source === "ai" ? (
                <button type="button" title="Suggest something else here (uses AI)" aria-label={`Suggest an alternative to ${item.title}`} disabled={disabled} onClick={onRegenerate} className="rounded-lg p-1.5 text-muted hover:bg-navy-100 hover:text-navy-800 disabled:opacity-40">
                  <RefreshCw className="h-4 w-4" />
                </button>
              ) : (
                <button type="button" title="Remove" aria-label={`Remove ${item.title}`} disabled={disabled} onClick={onRemove} className="rounded-lg p-1.5 text-muted hover:bg-danger-soft hover:text-danger disabled:opacity-40">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

function AddOwnItem({ disabled, onAdd }: { disabled: boolean; onAdd: (item: Partial<PlanItem>) => void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState("60");
  const [kind, setKind] = useState<PlanItemKind>("ACTIVITY");
  if (!open)
    return (
      <button type="button" disabled={disabled} onClick={() => setOpen(true)} className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong py-3 text-sm font-semibold text-slate-600 transition-colors hover:border-navy-400 hover:text-navy-900 disabled:opacity-50">
        <Plus className="h-4 w-4" /> Add your own activity
      </button>
    );
  return (
    <form
      className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim() || minutes(time) === null) return;
        onAdd({ title: title.trim(), start_time: time, duration_minutes: Number(duration) || 60, kind, accepted: true, notes: "", reason: "" });
        setTitle("");
        setTime("");
        setOpen(false);
      }}
    >
      <Field label="Activity" htmlFor="own-title">
        <Input id="own-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Coffee at the hotel" maxLength={160} required autoFocus />
      </Field>
      <Field label="Start" htmlFor="own-time">
        <TimeField id="own-time" value={time} onChange={(v, ok) => ok && setTime(v)} />
      </Field>
      <Field label="Minutes" htmlFor="own-dur">
        <Input id="own-dur" type="number" min={5} max={720} step={5} value={duration} onChange={(e) => setDuration(e.target.value)} />
      </Field>
      <Field label="Type" htmlFor="own-kind">
        <Select id="own-kind" value={kind} onChange={(e) => setKind(e.target.value as PlanItemKind)}>
          {Object.entries(KIND).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="md" disabled={disabled}>
          Add
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

const MODE_TEXT = { walk: "walk", transit: "by public transport", drive: "by car" } as const;

/** How to get to this item from the previous one: provider routes only, never estimated here. */
function LegRow({ leg }: { leg: PlanLeg }) {
  const [open, setOpen] = useState(false);
  if (leg.status === "same_place") return null;
  const best = leg.options.find((o) => o.mode === leg.best);
  const other = leg.options.find((o) => o.mode !== leg.best);
  const tight = best && leg.gap_minutes != null && best.minutes > Math.max(leg.gap_minutes, 0);
  const Icon = best?.mode === "transit" ? TramFront : Footprints;
  return (
    <div className="mx-3.5 mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700" data-testid="plan-leg">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {best ? (
          <>
            <Icon className={clsx("h-3.5 w-3.5 shrink-0", tight ? "text-danger" : "text-navy-600")} aria-hidden />
            <span className={clsx("font-semibold", tight ? "text-danger" : "text-navy-900")}>
              {best.mode === "walk" ? `${minutesToLabel(best.minutes)} walk` : `${minutesToLabel(best.minutes)} ${MODE_TEXT[best.mode]}`}
            </span>
            <span className="text-muted">
              from {leg.from} · {best.distance_km} km{best.approximate ? " · approximate" : ""}
            </span>
            {other && <span className="text-muted">· or {minutesToLabel(other.minutes)} {other.mode === "walk" ? "on foot" : MODE_TEXT[other.mode]}</span>}
            {best.steps.length > 0 && (
              <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="font-semibold text-navy-700 hover:underline">
                {open ? "Hide steps" : "Steps"}
              </button>
            )}
          </>
        ) : leg.status === "unavailable" ? (
          <span className="text-muted">Travel time from {leg.from} couldn&apos;t be retrieved.</span>
        ) : (
          <span className="text-muted">Travel time unknown: {leg.from} or this stop has no map location.</span>
        )}
        {leg.directions_url && (
          <a href={leg.directions_url} target="_blank" rel="noopener noreferrer" className="ml-auto inline-flex items-center gap-1 font-semibold text-navy-700 hover:underline">
            Directions <ExternalLink className="h-3 w-3" aria-hidden />
            <span className="sr-only">(opens Google Maps in a new tab)</span>
          </a>
        )}
      </div>
      {open && best && (
        <ol className="mt-2 flex flex-col gap-1 border-l-2 border-navy-200 pl-3">
          {best.steps.map((st, i) => (
            <li key={i} className="flex items-start gap-1.5">
              {st.kind === "ride" ? <TramFront className="mt-0.5 h-3 w-3 shrink-0 text-navy-600" aria-hidden /> : <Footprints className="mt-0.5 h-3 w-3 shrink-0 text-muted" aria-hidden />}
              <span>{st.kind === "ride" ? st.text : `Walk about ${minutesToLabel(st.minutes)}`}</span>
            </li>
          ))}
          <li className="text-[11px] text-muted">Route by Geoapify from OpenStreetMap and transit data. No timetable: check times locally.</li>
        </ol>
      )}
    </div>
  );
}

/** Why a plan may not work for the day, and one-click ways to fix it. */
function FeasibilityPanel({ analysis, busy, onAction, onAdjust }: { analysis: PlanAnalysis; busy: boolean; onAction: (action: string) => void; onAdjust: () => void }) {
  const f = analysis.feasibility;
  const [showFixed, setShowFixed] = useState(false);
  if (!f) return null;
  const fixed = analysis.repaired ?? [];
  if (f.fits && !f.reasons.length)
    return (
      <div className="flex flex-col gap-1 rounded-xl bg-success-soft px-4 py-3 text-sm text-success" data-testid="plan-fits">
        <p className="flex items-center gap-2 font-semibold">
          <Check className="h-4 w-4" /> This day looks doable
        </p>
        <p className="text-[13px] text-slate-700">
          Opening hours and travel between stops were checked where map data has them.
          {fixed.length > 0 && (
            <>
              {" "}
              TripWise adjusted the first draft to fix {fixed.length} {fixed.length === 1 ? "problem" : "problems"}.{" "}
              <button type="button" className="font-semibold text-navy-700 hover:underline" onClick={() => setShowFixed((v) => !v)}>
                {showFixed ? "Hide" : "What was fixed?"}
              </button>
            </>
          )}
        </p>
        {showFixed && (
          <ul className="list-disc pl-5 text-[13px] text-slate-700">
            {fixed.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        )}
        {analysis.provider_note && <p className="text-[13px] text-slate-700">{analysis.provider_note}</p>}
      </div>
    );
  const actions = f.suggestions.filter((sg) => sg.action);
  const ideas = f.suggestions.filter((sg) => !sg.action);
  return (
    <div className={clsx("rounded-xl border px-4 py-3.5", f.fits ? "border-warning/40 bg-warning-soft/60" : "border-danger/30 bg-danger-soft/50")} data-testid="plan-feasibility" role="status">
      <p className="flex items-center gap-2 text-sm font-semibold text-navy-900">
        <AlertTriangle className={clsx("h-4 w-4", f.fits ? "text-warning" : "text-danger")} />
        {f.fits ? "A few things to check" : "Your selected activities may not fit into this day"}
      </p>
      <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-muted">Why</p>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-[13px] text-slate-700">
        {f.reasons.map((r, i) => (
          <li key={i}>{r.text}</li>
        ))}
      </ul>
      {(actions.length > 0 || ideas.length > 0) && (
        <>
          <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted">What would help</p>
          {ideas.length > 0 && (
            <ul className="mt-1 flex list-disc flex-col gap-1 pl-5 text-[13px] text-slate-700">
              {ideas.map((sg, i) => (
                <li key={i}>{sg.text}</li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {actions.map((sg) => (
              <Button key={sg.action} size="sm" variant="secondary" disabled={busy} onClick={() => onAction(sg.action)}>
                {sg.text}
              </Button>
            ))}
            <Button size="sm" variant="ghost" disabled={busy} onClick={onAdjust}>
              Change picks and try again
            </Button>
          </div>
          {actions.length > 0 && <p className="mt-1.5 text-[11px] text-muted">Each fix plans the day again (one AI request).</p>}
        </>
      )}
      {analysis.provider_note && <p className="mt-2 text-[13px] text-slate-700">{analysis.provider_note}</p>}
    </div>
  );
}
