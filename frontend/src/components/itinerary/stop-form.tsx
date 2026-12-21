"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";
import { formatDate, minutesToLabel } from "@/lib/format";
import { useDisplayMode } from "@/lib/rates";
import { durationBetween, endOf, formatTime12, minutesOf } from "@/lib/time-input";
import { useTrip } from "@/lib/trip-context";

/** Longest single activity (an overnight train, a two-night island stay); matches the API. */
const MAX_MINUTES = 3 * 24 * 60;
import { DurationField, TimeField } from "@/components/ui/time-input";
import type { ItineraryDay, ItineraryStop, SavedLocation, StopKind } from "@/lib/types";
import { cleanAmount } from "@/lib/amount-input";

export const STOP_KINDS: { value: StopKind; label: string }[] = [
  { value: "ACTIVITY", label: "Activity" },
  { value: "MEAL", label: "Meal" },
  { value: "TRANSPORT", label: "Getting around" },
  { value: "REST", label: "Rest / free time" },
  { value: "STAY", label: "Check-in / stay" },
];

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return d;
}

const shortDate = (d: Date) =>
  formatDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, { weekday: "short", day: "numeric", month: "short" });

export function StopFormModal({
  tripId,
  days,
  dayId,
  stop,
  locations,
  initialLocation,
  onClose,
  onSaved,
}: {
  tripId: number;
  days: ItineraryDay[];
  dayId: number;
  stop?: ItineraryStop;
  locations: SavedLocation[];
  /** Pre-select a saved place when adding a new stop. */
  initialLocation?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(() => {
    const pre = !stop && initialLocation ? locations.find((l) => l.id === initialLocation) : undefined;
    return {
    day: String(stop?.day ?? dayId),
    title: stop?.title ?? pre?.name ?? "",
    kind: stop?.kind ?? (pre && ["RESTAURANT", "CAFE", "NIGHT_MARKET"].includes(pre.category) ? "MEAL" : "ACTIVITY") as StopKind,
    location: stop?.location ? String(stop.location.id) : pre ? String(pre.id) : "",
    start_time: stop?.start_time?.slice(0, 5) ?? pre?.preferred_visit_time?.slice(0, 5) ?? "",
    starts_next_day: stop?.starts_next_day ?? false,
    duration_minutes: (stop?.duration_minutes ?? pre?.estimated_duration_minutes ?? 60) as number | null,
    travel_minutes: stop?.travel_minutes == null ? "" : String(stop.travel_minutes),
    travel_mode: stop?.travel_mode ?? "",
    notes: stop?.notes ?? "",
    is_locked: stop?.is_locked ?? false,
    estimated_cost: stop?.estimated_cost == null ? "" : String(Number(stop.estimated_cost)),
    estimated_cost_currency: stop?.estimated_cost_currency || "",
    };
  });
  const { trip } = useTrip();
  const { home } = useDisplayMode();
  const costCurrencies = [...new Set([trip.base_currency, trip.destination_currency, home].filter(Boolean))];
  const costCurrency = form.estimated_cost_currency || trip.base_currency;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [startOk, setStartOk] = useState(true);
  const dayDate = days.find((d) => String(d.id) === form.day)?.date;
  // Suggest starting when the chosen day's last timed stop ends (same day only; nothing invented).
  const lastEnd = (days.find((d) => String(d.id) === form.day)?.stops ?? [])
    .filter((s) => s.id !== stop?.id && s.start_time)
    .reduce((m, s) => Math.max(m, minutesOf(s.start_time!.slice(0, 5)) + (s.starts_next_day ? 1440 : 0) + (s.duration_minutes || 0)), -1);
  const suggestedStart = lastEnd >= 0 && lastEnd < 1440 ? `${String(Math.floor(lastEnd / 60)).padStart(2, "0")}:${String(lastEnd % 60).padStart(2, "0")}` : null;
  const end = form.start_time && startOk && form.duration_minutes ? endOf(form.start_time, form.duration_minutes) : null;
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  function pickLocation(id: string) {
    const loc = locations.find((l) => String(l.id) === id);
    setForm((f) => ({
      ...f,
      location: id,
      title: f.title || loc?.name || "",
      duration_minutes: !stop && loc?.estimated_duration_minutes ? loc.estimated_duration_minutes : f.duration_minutes,
      start_time: !f.start_time && loc?.preferred_visit_time ? loc.preferred_visit_time.slice(0, 5) : f.start_time,
      kind: loc && ["RESTAURANT", "CAFE", "NIGHT_MARKET"].includes(loc.category) ? "MEAL" : f.kind,
    }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.title.trim() && !form.location) errs.title = "Give the stop a name or choose a saved place.";
    const dur = form.duration_minutes ?? 0;
    if (!(dur >= 5 && dur <= MAX_MINUTES)) errs.duration_minutes = "Between 5 minutes and 3 days, e.g. 1h 30m or 26h.";
    if (!startOk) errs.start_time = "Type a time like 7pm or 19:30, or leave it empty.";
    if (form.travel_minutes && !(Number(form.travel_minutes) >= 0 && Number(form.travel_minutes) <= 1440)) errs.travel_minutes = "Between 0 and 1440 minutes.";
    if (form.estimated_cost && !(Number(form.estimated_cost) >= 0)) errs.estimated_cost = "A number, e.g. 350.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    const body = {
      day: Number(form.day),
      title: form.title.trim(),
      kind: form.kind,
      location: form.location ? Number(form.location) : null,
      start_time: form.start_time || null,
      starts_next_day: !!form.start_time && form.starts_next_day,
      duration_minutes: dur,
      travel_minutes: form.travel_minutes === "" ? null : Number(form.travel_minutes),
      travel_mode: form.travel_mode.trim(),
      notes: form.notes,
      is_locked: form.is_locked,
      estimated_cost: form.estimated_cost === "" ? null : form.estimated_cost,
      ...(form.estimated_cost === "" ? {} : { estimated_cost_currency: costCurrency }),
    };
    try {
      if (stop) await api(`/trips/${tripId}/itinerary/stops/${stop.id}`, { method: "PATCH", body });
      else await api(`/trips/${tripId}/itinerary/stops`, { body });
      onSaved();
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.message);
      } else setError("Could not save the stop");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={stop ? "Edit activity" : "Add an activity"}
      description="Times are optional. Use Auto-schedule to fill them in from the day's start time."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="stop-form" loading={busy}>
            {stop ? "Save changes" : "Add to day"}
          </Button>
        </>
      }
    >
      <form id="stop-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div className="sm:col-span-2 empty:hidden"><FormError message={error} /></div>
        <Field label="Saved place (optional)" htmlFor="stop-loc" className="sm:col-span-2" hint={locations.length ? undefined : "Save places on the Map or in Food Discovery to pick them here."}>
          <Select id="stop-loc" value={form.location} onChange={(e) => pickLocation(e.target.value)}>
            <option value="">No saved place</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
                {l.address ? ` · ${l.address}` : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Name" htmlFor="stop-title" error={errors.title} className="sm:col-span-2" required>
          <Input id="stop-title" value={form.title} onChange={(e) => set("title", e.target.value)} maxLength={160} placeholder="e.g. National Palace Museum" />
        </Field>
        <Field label="Type" htmlFor="stop-kind">
          <Select id="stop-kind" value={form.kind} onChange={(e) => set("kind", e.target.value as StopKind)}>
            {STOP_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Day" htmlFor="stop-day" error={errors.day}>
          <Select id="stop-day" value={form.day} onChange={(e) => set("day", e.target.value)}>
            {days.map((d) => (
              <option key={d.id} value={d.id}>
                Day {d.index} · {formatDate(d.date, { weekday: "short", day: "numeric", month: "short" })}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Starts" htmlFor="stop-start" error={errors.start_time} hint={errors.start_time ? undefined : "Type it, e.g. 7pm. Leave empty to schedule later."}>
          <TimeField
            id="stop-start"
            value={form.start_time}
            onChange={(v, ok) => {
              setStartOk(ok);
              setForm((f) => ({ ...f, start_time: v, starts_next_day: v && Number(v.slice(0, 2)) < 6 ? f.starts_next_day : false }));
            }}
          />
          {!form.start_time && suggestedStart && (
            <button
              type="button"
              className="mt-1.5 inline-flex rounded-full border border-navy-200 bg-navy-50 px-2.5 py-1 text-xs font-medium text-navy-800 transition-colors hover:bg-navy-100"
              onClick={() => {
                setStartOk(true);
                setForm((f) => ({ ...f, start_time: suggestedStart, starts_next_day: false }));
              }}
            >
              Right after the last stop · {formatTime12(suggestedStart)}
            </button>
          )}
        </Field>
        <Field label="Ends" htmlFor="stop-end" optional hint={form.start_time ? "An earlier time than the start means the next day." : "Set a start time first."}>
          <TimeField
            key={form.start_time ? "on" : "off"}
            id="stop-end"
            placeholder={form.start_time ? "e.g. 2am" : "—"}
            value={end ? end.time : ""}
            onChange={(v, ok) => {
              if (!(ok && v && form.start_time)) return;
              // Keep the end date the person chose; if the time would then be at or before the start, it's the next day.
              const d = (end?.dayOffset ?? 0) * 1440 + minutesOf(v) - minutesOf(form.start_time);
              set("duration_minutes", d > 0 ? d : durationBetween(form.start_time, v));
            }}
          />
        </Field>
        {end && dayDate && (
          <Field label="Ends on" htmlFor="stop-end-day" className="sm:col-span-2" hint="Change this for something that runs over more than one night, like an overnight train.">
            <Select
              id="stop-end-day"
              value={String(end.dayOffset)}
              onChange={(e) => {
                const d = Number(e.target.value) * 1440 + minutesOf(end.time) - minutesOf(form.start_time);
                if (d > 0) set("duration_minutes", d);
              }}
            >
              {[0, 1, 2, 3].map((off) => {
                const d = off * 1440 + minutesOf(end.time) - minutesOf(form.start_time);
                if (d > MAX_MINUTES) return null;
                return (
                  <option key={off} value={off} disabled={d <= 0}>
                    {shortDate(addDays(dayDate, (form.starts_next_day ? 1 : 0) + off))}
                    {off === 0 ? " (same day)" : off === 1 ? " (next day)" : ` (${off} days later)`}
                  </option>
                );
              })}
            </Select>
          </Field>
        )}
        {form.start_time && Number(form.start_time.slice(0, 2)) < 6 && dayDate && (
          <Checkbox
            className="sm:col-span-2"
            label={`Starts after midnight, on ${shortDate(addDays(dayDate, 1))}, as part of this day's night`}
            checked={form.starts_next_day}
            onChange={(e) => set("starts_next_day", e.target.checked)}
          />
        )}
        <Field label="How long" htmlFor="stop-dur" error={errors.duration_minutes} className="sm:col-span-2">
          <DurationField id="stop-dur" value={form.duration_minutes ?? 0} onChange={(m) => set("duration_minutes", m)} invalid={!!errors.duration_minutes} max={MAX_MINUTES} />
        </Field>
        {form.start_time && startOk && form.duration_minutes && dayDate && (
          <p className="-mt-1 rounded-lg bg-navy-50 px-3 py-2 text-[13px] text-navy-900 sm:col-span-2" data-testid="stop-when">
            {(() => {
              const startDay = addDays(dayDate, form.starts_next_day ? 1 : 0);
              const end = endOf(form.start_time, form.duration_minutes);
              const endDay = addDays(dayDate, (form.starts_next_day ? 1 : 0) + end.dayOffset);
              const sameDay = startDay.toDateString() === endDay.toDateString();
              return (
                <>
                  <span className="font-semibold">
                    {shortDate(startDay)}, {formatTime12(form.start_time)} → {sameDay ? "" : `${shortDate(endDay)}, `}
                    {formatTime12(end.time)}
                  </span>{" "}
                  · {minutesToLabel(form.duration_minutes)}
                  {!sameDay && <span className="ml-1 font-semibold text-navy-700">({end.dayOffset > 1 ? `runs over ${end.dayOffset} nights` : "overnight"})</span>}
                </>
              );
            })()}
          </p>
        )}
        <Field label="Travel time from previous stop (min)" htmlFor="stop-travel" error={errors.travel_minutes} hint="Only what you know; we never guess travel times.">
          <Input id="stop-travel" inputMode="numeric" value={form.travel_minutes} onChange={(e) => set("travel_minutes", e.target.value.replace(/\D/g, ""))} placeholder="Unknown" />
        </Field>
        <Field label="How (optional)" htmlFor="stop-mode">
          <Input id="stop-mode" value={form.travel_mode} onChange={(e) => set("travel_mode", e.target.value)} maxLength={20} placeholder="MRT, walk, taxi…" />
        </Field>
        <Field
          label="Estimated cost per person"
          htmlFor="stop-cost"
          optional
          error={errors.estimated_cost}
          className="sm:col-span-2"
          hint="Your own estimate (a ticket, a typical meal). It feeds the day's spending estimate; it is never recorded as an expense."
        >
          <div className="flex gap-2">
            <Select aria-label="Estimate currency" className="w-28! shrink-0" value={costCurrency} onChange={(e) => set("estimated_cost_currency", e.target.value)}>
              {costCurrencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <Input id="stop-cost" inputMode="decimal" className="min-w-0 flex-1 tabular" value={form.estimated_cost} onChange={(e) => set("estimated_cost", cleanAmount(e.target.value))} placeholder="No estimate" invalid={!!errors.estimated_cost} />
          </div>
        </Field>
        <Field label="Notes" htmlFor="stop-notes" className="sm:col-span-2">
          <Textarea id="stop-notes" value={form.notes} onChange={(e) => set("notes", e.target.value)} maxLength={2000} className="min-h-[64px]" />
        </Field>
        <Checkbox className="sm:col-span-2" label="Lock this stop's time and position (e.g. a booked slot)" checked={form.is_locked} onChange={(e) => set("is_locked", e.target.checked)} />
      </form>
    </Modal>
  );
}
