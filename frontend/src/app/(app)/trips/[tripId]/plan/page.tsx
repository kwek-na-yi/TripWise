"use client";

import { clsx } from "clsx";
import { AlertTriangle, CalendarCheck, Heart, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { AIBadge, AIErrorNotice, AIUnavailableHint, UsageNote, useAIStatus } from "@/components/ai/ai-bits";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/data";
import { Notice, Skeleton } from "@/components/ui/feedback";
import { Checkbox, Field, SegmentedControl, Select, Textarea } from "@/components/ui/form";
import { TimeField } from "@/components/ui/time-input";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { formatDate, todayISO } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { formatTime12 } from "@/lib/time-input";
import { useTrip } from "@/lib/trip-context";
import type { AIDayPlan, Itinerary, PlanItem } from "@/lib/types";

const MAX_DAYS = 5;
const IDEAS = ["A mix of sights and food", "Relaxed, with late starts", "Hidden gems away from the crowds", "Good for a rainy day"];

interface TripPlan {
  batch: string;
  summary: string;
  plans: AIDayPlan[];
  skipped_days: { id: number; date: string }[];
}

type Pace = "relaxed" | "balanced" | "packed";

/** Draft several days at once from what the group wants, then choose what to add. */
export default function TripPlannerPage() {
  const { trip } = useTrip();
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  const status = useAIStatus(trip.id);
  const itinerary = useApi<Itinerary>(`/trips/${trip.id}/itinerary`);
  const batchId = params.get("batch");
  const loaded = useApi<TripPlan>(batchId ? `/trips/${trip.id}/ai/trip-plans/${batchId}` : null);

  const [request, setRequest] = useState("");
  const [dayIds, setDayIds] = useState<number[] | null>(null);
  const [pace, setPace] = useState<Pace>("balanced");
  const [budget, setBudget] = useState("moderate");
  const [start, setStart] = useState("09:30");
  const [end, setEnd] = useState("21:30");
  const [meals, setMeals] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<TripPlan | null>(null);

  const days = useMemo(() => itinerary.data?.days ?? [], [itinerary.data]);
  // Default: the first days without many plans yet, up to the limit, from today on (days already
  // over aren't worth drafting); a trip that has ended falls back to all its days.
  const today = todayISO();
  const upcoming = days.filter((d) => d.date >= today);
  const selected = dayIds ?? (upcoming.length ? upcoming : days).filter((d) => d.stops.length < 4).slice(0, MAX_DAYS).map((d) => d.id);
  const plan = result ?? loaded.data ?? null;
  const connected = status.data?.connected ?? true;

  function toggleDay(id: number) {
    const has = selected.includes(id);
    if (!has && selected.length >= MAX_DAYS) {
      toast(`Plan up to ${MAX_DAYS} days at a time`, "error");
      return;
    }
    setDayIds(has ? selected.filter((x) => x !== id) : [...selected, id]);
  }

  async function draft() {
    if (busy || selected.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const out = await api<TripPlan>(`/trips/${trip.id}/ai/trip-plans`, {
        body: { request, days: selected, pace, budget, start_time: start, end_time: end, include_meals: meals },
      });
      setResult(out);
      router.replace(`/trips/${trip.id}/plan?batch=${out.batch}`, { scroll: false });
      status.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow={trip.destination}
        title="Plan the trip with AI"
        subtitle={`Describe what you'd like. TripWise drafts up to ${MAX_DAYS} days in one go, starting with the places your group is keen on. Nothing is added to the itinerary until you choose.`}
        actions={
          <ButtonLink href={`/trips/${trip.id}/board`} variant="secondary" icon={<Heart className="h-4 w-4" />}>
            Group board
          </ButtonLink>
        }
      />

      {!plan && (
        <Card className="p-5 sm:p-6">
          <AIUnavailableHint status={status.data} tripId={trip.id} />
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              draft();
            }}
          >
            <Field label="What would you like?" htmlFor="trip-request" optional hint="Leave it empty to build around what the group is keen on.">
              <Textarea id="trip-request" rows={3} maxLength={1500} value={request} onChange={(e) => setRequest(e.target.value)} placeholder="e.g. Views, night markets and one museum. We're slow in the mornings." />
            </Field>
            <div className="-mt-2 flex flex-wrap gap-2">
              {IDEAS.map((i) => (
                <button key={i} type="button" onClick={() => setRequest((r) => (r ? `${r} ${i}.` : `${i}.`))} className="rounded-full border border-line-strong bg-white px-3 py-1 text-xs font-medium text-navy-700 hover:bg-navy-50">
                  {i}
                </button>
              ))}
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-navy-900">
                Days to plan <span className="font-normal text-muted">({selected.length} of up to {MAX_DAYS})</span>
              </legend>
              {itinerary.loading && !itinerary.data ? (
                <Skeleton className="h-12" />
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                  {days.map((d) => {
                    const on = selected.includes(d.id);
                    const past = d.date < today;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleDay(d.id)}
                        className={clsx(
                          "rounded-xl border px-3 py-2 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy-400",
                          on ? "border-navy-900 bg-navy-900 text-white" : past ? "border-dashed border-line-strong bg-canvas text-navy-800/70 hover:bg-navy-50" : "border-line-strong bg-white text-navy-800 hover:bg-navy-50",
                        )}
                      >
                        <span className="flex items-center justify-between gap-2 font-semibold">
                          Day {d.index}
                          {past && <span className={clsx("text-[10px] font-medium uppercase tracking-wide", on ? "text-white/70" : "text-muted")}>Past</span>}
                        </span>
                        <span className={on ? "text-white/80" : "text-muted"}>
                          <span className="block">{formatDate(d.date, { weekday: "short", day: "numeric", month: "short" })}</span>
                          <span className="block">{d.stops.length ? `${d.stops.length} planned` : "Nothing planned"}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Pace">
                <SegmentedControl<Pace> aria-label="Pace" value={pace} onChange={setPace} size="sm" options={[{ value: "relaxed", label: "Relaxed" }, { value: "balanced", label: "Balanced" }, { value: "packed", label: "Packed" }]} />
              </Field>
              <Field label="Budget" htmlFor="trip-budget">
                <Select id="trip-budget" value={budget} onChange={(e) => setBudget(e.target.value)}>
                  <option value="budget">Budget-conscious</option>
                  <option value="moderate">Moderate</option>
                  <option value="splurge">Happy to splurge</option>
                </Select>
              </Field>
              <Field label="Start each day" htmlFor="trip-start">
                <TimeField id="trip-start" value={start} onChange={(v) => setStart(v)} />
              </Field>
              <Field label="Finish by" htmlFor="trip-end">
                <TimeField id="trip-end" value={end} onChange={(v) => setEnd(v)} />
              </Field>
            </div>
            <Checkbox label="Include meal breaks (saved restaurants first)" checked={meals} onChange={(e) => setMeals(e.target.checked)} />

            <AIErrorNotice error={error} manualHint="You can still add activities yourself on the itinerary." />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" loading={busy} disabled={!connected || selected.length === 0} icon={<Sparkles className="h-4 w-4" />}>
                {busy ? "Drafting your days…" : `Draft ${selected.length} day${selected.length === 1 ? "" : "s"}`}
              </Button>
              <span className="text-xs text-muted">Uses one AI request.</span>
              <UsageNote status={status.data} />
            </div>
          </form>
        </Card>
      )}

      {batchId && !plan && loaded.error && <Notice tone="warning" title="That draft isn't available any more">Start a new plan above.</Notice>}

      {plan && (
        <PlanReview
          key={plan.batch}
          plan={plan}
          tripId={trip.id}
          dayIndex={(id) => days.find((d) => d.id === id)?.index}
          onChange={(p) => setResult(p)}
          onReset={() => {
            setResult(null);
            router.replace(`/trips/${trip.id}/plan`, { scroll: false });
          }}
        />
      )}
    </div>
  );
}

function PlanReview({ plan, tripId, dayIndex, onChange, onReset }: { plan: TripPlan; tripId: number; dayIndex: (dayId: number) => number | undefined; onChange: (p: TripPlan) => void; onReset: () => void }) {
  const toast = useToast();
  // Keyed by batch, so this starts from the AI's accepted items once per draft.
  const [picked, setPicked] = useState<Record<number, string[]>>(() => Object.fromEntries(plan.plans.map((p) => [p.id, p.items.filter((i) => i.source !== "existing" && i.accepted).map((i) => i.ref)])));
  const [adding, setAdding] = useState<number | "all" | null>(null);

  const drafts = plan.plans.filter((p) => p.status === "DRAFT");
  const total = drafts.reduce((n, p) => n + (picked[p.id]?.length ?? 0), 0);

  function toggle(planId: number, ref: string) {
    setPicked((s) => {
      const cur = s[planId] ?? [];
      return { ...s, [planId]: cur.includes(ref) ? cur.filter((r) => r !== ref) : [...cur, ref] };
    });
  }

  async function add(which: AIDayPlan[]) {
    const todo = which.filter((p) => p.status === "DRAFT" && (picked[p.id]?.length ?? 0) > 0);
    if (!todo.length) return;
    setAdding(which.length === 1 ? which[0].id : "all");
    let added = 0;
    const unpinned: string[] = [];
    const done = new Set<number>();
    try {
      for (const p of todo) {
        const res = await api<{ added: unknown[]; unpinned?: string[] }>(`/trips/${tripId}/ai/plans/${p.id}/apply`, { body: { refs: picked[p.id] } });
        added += res.added.length;
        unpinned.push(...(res.unpinned ?? []));
        done.add(p.id);
      }
      toast(`Added ${added} ${added === 1 ? "activity" : "activities"} to the itinerary${unpinned.length ? `. Not found on the map, so add a pin yourself: ${unpinned.join(", ")}` : ""}`);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Couldn't add everything. Check the itinerary.", "error");
    } finally {
      onChange({ ...plan, plans: plan.plans.map((p) => (done.has(p.id) ? { ...p, status: "APPLIED" } : p)) });
      setAdding(null);
    }
  }

  async function discard() {
    try {
      await api(`/trips/${tripId}/ai/trip-plans/${plan.batch}`, { method: "DELETE" });
    } catch {
      /* drafts are private and harmless; start over regardless */
    }
    onReset();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-line bg-white p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <AIBadge label="AI draft" />
            <span className="text-sm font-semibold text-navy-900">
              {plan.plans.length} day{plan.plans.length === 1 ? "" : "s"} drafted
            </span>
          </div>
          {plan.summary && <p className="mt-1 text-sm text-navy-700">{plan.summary}</p>}
          <p className="mt-1 text-xs text-muted">
            Adding never changes or removes what&apos;s already planned. Named places TripWise finds on the map are saved to the board and pinned; anything else is added by name. Check opening hours, prices and travel times before you go.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button variant="ghost" onClick={discard}>
            Start over
          </Button>
          <Button onClick={() => add(drafts)} loading={adding === "all"} disabled={total === 0} icon={<CalendarCheck className="h-4 w-4" />}>
            Add {total} selected
          </Button>
        </div>
      </div>

      {plan.skipped_days.length > 0 && (
        <Notice tone="info" title="Some days weren't planned">
          The AI didn&apos;t suggest anything usable for {plan.skipped_days.map((d) => formatDate(d.date, { weekday: "short", day: "numeric", month: "short" })).join(", ")}. Plan those days on the itinerary, or try again.
        </Notice>
      )}

      {plan.plans.map((p) => {
        const idx = dayIndex(p.day);
        const n = picked[p.id]?.length ?? 0;
        return (
          <Card key={p.id} className="p-4 sm:p-5" data-testid="trip-plan-day">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-navy-500">
                  {idx ? `Day ${idx} · ` : ""}
                  {formatDate(p.date, { weekday: "long", day: "numeric", month: "long" })}
                </p>
                <h2 className="text-lg font-semibold text-navy-900">{p.title}</h2>
                {p.summary && <p className="text-sm text-muted">{p.summary}</p>}
              </div>
              {p.status === "APPLIED" ? (
                <Badge tone="success">Added to itinerary</Badge>
              ) : p.status === "DISCARDED" ? (
                <Badge>Discarded</Badge>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => add([p])} loading={adding === p.id} disabled={n === 0}>
                  Add {n} to {idx ? `Day ${idx}` : "this day"}
                </Button>
              )}
            </div>
            <ol className="divide-y divide-line">
              {p.items.map((i) => (
                <ItemRow key={i.ref} item={i} checked={picked[p.id]?.includes(i.ref) ?? false} disabled={p.status !== "DRAFT"} onToggle={() => toggle(p.id, i.ref)} />
              ))}
            </ol>
            {p.rationale && <p className="mt-3 border-t border-line pt-3 text-xs text-muted">Why this order: {p.rationale}</p>}
          </Card>
        );
      })}
      <p className="text-center text-sm">
        <Link href={`/trips/${tripId}/itinerary`} className="font-semibold text-navy-700 underline">
          Open the itinerary
        </Link>
      </p>
    </div>
  );
}

function ItemRow({ item: i, checked, disabled, onToggle }: { item: PlanItem; checked: boolean; disabled: boolean; onToggle: () => void }) {
  const existing = i.source === "existing";
  const time = i.start_time ? `${formatTime12(i.start_time)}${i.end_time ? ` – ${formatTime12(i.end_time)}` : ""}` : "Any time";
  return (
    <li className={clsx("flex gap-3 py-3", existing && "opacity-70")}>
      <div className="pt-0.5">
        {existing ? (
          <span className="flex h-5 w-5 items-center justify-center rounded bg-navy-100 text-navy-600" title="Already in your itinerary" aria-hidden>
            <CalendarCheck className="h-3.5 w-3.5" />
          </span>
        ) : (
          <input type="checkbox" className="h-5 w-5 accent-navy-900" checked={checked} disabled={disabled} onChange={onToggle} aria-label={`Include ${i.title}`} />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="w-32 shrink-0 text-xs font-semibold tabular-nums text-navy-600">{time}</span>
          <span className="font-medium text-navy-900">{i.title}</span>
          {existing && <span className="text-xs text-muted">Already planned</span>}
        </div>
        {i.place_name && i.place_name !== i.title && <p className="text-xs text-muted">{i.place_name}</p>}
        {!existing && i.reason && <p className="mt-0.5 text-sm text-navy-700">{i.reason}</p>}
        {[...i.computed, ...i.warnings].map((w) => (
          <p key={w} className="mt-1 flex items-start gap-1 text-xs text-amber-700">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {w}
          </p>
        ))}
      </div>
    </li>
  );
}
