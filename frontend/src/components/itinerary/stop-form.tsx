"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Checkbox, Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { ItineraryDay, ItineraryStop, SavedLocation, StopKind } from "@/lib/types";

export const STOP_KINDS: { value: StopKind; label: string }[] = [
  { value: "ACTIVITY", label: "Activity" },
  { value: "MEAL", label: "Meal" },
  { value: "TRANSPORT", label: "Getting around" },
  { value: "REST", label: "Rest / free time" },
  { value: "STAY", label: "Check-in / stay" },
];

const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240, 360];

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
    duration_minutes: String(stop?.duration_minutes ?? pre?.estimated_duration_minutes ?? 60),
    travel_minutes: stop?.travel_minutes == null ? "" : String(stop.travel_minutes),
    travel_mode: stop?.travel_mode ?? "",
    notes: stop?.notes ?? "",
    is_locked: stop?.is_locked ?? false,
    };
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  function pickLocation(id: string) {
    const loc = locations.find((l) => String(l.id) === id);
    setForm((f) => ({
      ...f,
      location: id,
      title: f.title || loc?.name || "",
      duration_minutes: !stop && loc?.estimated_duration_minutes ? String(loc.estimated_duration_minutes) : f.duration_minutes,
      start_time: !f.start_time && loc?.preferred_visit_time ? loc.preferred_visit_time.slice(0, 5) : f.start_time,
      kind: loc && ["RESTAURANT", "CAFE", "NIGHT_MARKET"].includes(loc.category) ? "MEAL" : f.kind,
    }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.title.trim() && !form.location) errs.title = "Give the stop a name or choose a saved place.";
    const dur = Number(form.duration_minutes);
    if (!(dur >= 5 && dur <= 1440)) errs.duration_minutes = "Between 5 minutes and 24 hours.";
    if (form.travel_minutes && !(Number(form.travel_minutes) >= 0 && Number(form.travel_minutes) <= 1440)) errs.travel_minutes = "Between 0 and 1440 minutes.";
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
      duration_minutes: dur,
      travel_minutes: form.travel_minutes === "" ? null : Number(form.travel_minutes),
      travel_mode: form.travel_mode.trim(),
      notes: form.notes,
      is_locked: form.is_locked,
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
        <Field label="Start time" htmlFor="stop-start" error={errors.start_time} hint="Leave empty to schedule later">
          <Input id="stop-start" type="time" value={form.start_time} onChange={(e) => set("start_time", e.target.value)} />
        </Field>
        <Field label="Duration" htmlFor="stop-dur" error={errors.duration_minutes}>
          <Select id="stop-dur" value={DURATIONS.includes(Number(form.duration_minutes)) ? form.duration_minutes : "custom"} onChange={(e) => e.target.value !== "custom" && set("duration_minutes", e.target.value)}>
            {DURATIONS.map((d) => (
              <option key={d} value={d}>
                {d < 60 ? `${d} min` : `${d / 60} h`}
              </option>
            ))}
            {!DURATIONS.includes(Number(form.duration_minutes)) && <option value="custom">{form.duration_minutes} min</option>}
          </Select>
        </Field>
        <Field label="Travel time from previous stop (min)" htmlFor="stop-travel" error={errors.travel_minutes} hint="Only what you know; we never guess travel times.">
          <Input id="stop-travel" inputMode="numeric" value={form.travel_minutes} onChange={(e) => set("travel_minutes", e.target.value.replace(/\D/g, ""))} placeholder="Unknown" />
        </Field>
        <Field label="How (optional)" htmlFor="stop-mode">
          <Input id="stop-mode" value={form.travel_mode} onChange={(e) => set("travel_mode", e.target.value)} maxLength={20} placeholder="MRT, walk, taxi…" />
        </Field>
        <Field label="Notes" htmlFor="stop-notes" className="sm:col-span-2">
          <Textarea id="stop-notes" value={form.notes} onChange={(e) => set("notes", e.target.value)} maxLength={2000} className="min-h-[64px]" />
        </Field>
        <Checkbox className="sm:col-span-2" label="Lock this stop's time and position (e.g. a booked slot)" checked={form.is_locked} onChange={(e) => set("is_locked", e.target.checked)} />
      </form>
    </Modal>
  );
}
