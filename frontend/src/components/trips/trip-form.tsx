"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Disclosure, Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { COMMON_CURRENCIES } from "@/lib/currencies";
import { Notice } from "@/components/ui/feedback";
import { formatDate } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import type { Itinerary, Trip } from "@/lib/types";
import { cleanAmount } from "@/lib/amount-input";

interface FormState {
  name: string;
  destination: string;
  start_date: string;
  end_date: string;
  base_currency: string;
  destination_currency: string;
  budget: string;
  description: string;
}

/** Create or edit a trip. Used by My Trips, Overview and trip management. */
export function TripFormModal({ open, onClose, onSaved, trip }: { open: boolean; onClose: () => void; onSaved: (trip: Trip) => void; trip?: Trip }) {
  const { user } = useAuth();
  const [form, setForm] = useState<FormState>(() => ({
    name: trip?.name ?? "",
    destination: trip?.destination ?? "",
    start_date: trip?.start_date ?? "",
    end_date: trip?.end_date ?? "",
    base_currency: trip?.base_currency ?? user?.profile.home_currency ?? "SGD",
    destination_currency: trip?.destination_currency ?? user?.profile.home_currency ?? "SGD",
    budget: trip ? String(Number(trip.budget)) : "",
    description: trip?.description ?? "",
  }));
  // Editing dates: warn before planned activities end up outside the trip (they're kept, not deleted).
  const plan = useApi<Itinerary>(open && trip ? `/trips/${trip.id}/itinerary` : null);
  const stranded = (plan.data?.days ?? []).filter(
    (d) => d.stops.length > 0 && form.start_date && form.end_date && (d.date < form.start_date || d.date > form.end_date),
  );
  const strandedStops = stranded.reduce((n, d) => n + d.stops.length, 0);
  const [cover, setCover] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Where is it, and what money do they use there? Looked up as the destination is typed
  // (keyless geocoding, cached server-side). Never overrides a currency the member picked.
  const [lookup, setLookup] = useState<{ q: string; label: string; currency: string | null } | null>(null);
  const curTouched = useRef(!!trip);
  const query = form.destination.trim();
  const place = lookup && lookup.q === query ? lookup : null;
  useEffect(() => {
    if (query.length < 2 || (trip && query === trip.destination)) return;
    const t = setTimeout(() => {
      api<{ found: boolean; label?: string; currency?: string | null }>("/destinations/lookup", { query: { q: query } })
        .then((r) => {
          if (!r.found) return;
          setLookup({ q: query, label: r.label!, currency: r.currency ?? null });
          if (r.currency && !curTouched.current) setForm((f) => ({ ...f, destination_currency: r.currency! }));
        })
        .catch(() => {});
    }, 600);
    return () => clearTimeout(t);
  }, [query, trip]);

  const days = form.start_date && form.end_date && form.end_date >= form.start_date ? Math.round((Date.parse(form.end_date) - Date.parse(form.start_date)) / 86400000) + 1 : null;

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function validate() {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "Give your trip a name.";
    if (!form.destination.trim()) errs.destination = "Where are you going?";
    if (!form.start_date) errs.start_date = "Pick a start date.";
    if (!form.end_date) errs.end_date = "Pick an end date.";
    if (form.start_date && form.end_date && form.end_date < form.start_date) errs.end_date = "End date must be on or after the start date.";
    if (form.budget && (Number.isNaN(Number(form.budget)) || Number(form.budget) < 0)) errs.budget = "Enter a positive budget.";
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!validate()) return;
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, k === "budget" ? v || "0" : v));
      if (cover) fd.append("cover_image", cover);
      const saved = trip ? await api<Trip>(`/trips/${trip.id}`, { method: "PATCH", form: fd }) : await api<Trip>("/trips", { method: "POST", form: fd });
      onSaved(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors());
        setError(err.message);
      } else setError("Could not save the trip.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={trip ? "Edit trip" : "Create a trip"}
      description={trip ? undefined : "You'll be the trip admin. Invite your group next."}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="trip-form" loading={busy}>
            {trip ? "Save changes" : "Create trip"}
          </Button>
        </>
      }
    >
      <form id="trip-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div className="sm:col-span-2">
          <FormError message={error} />
        </div>
        <Field label="Trip name" htmlFor="trip-name" error={errors.name} required>
          <Input id="trip-name" value={form.name} onChange={set("name")} placeholder="Taiwan with the gang" invalid={!!errors.name} />
        </Field>
        <Field
          label="Destination"
          htmlFor="trip-destination"
          error={errors.destination}
          required
          hint={
            place ? (
              <span className="inline-flex items-center gap-1 text-success">
                <CheckCircle2 className="h-3.5 w-3.5" /> {place.label}
                {place.currency && ` · local currency ${place.currency}`}
              </span>
            ) : (
              "A city or region, e.g. Kyoto, Japan"
            )
          }
        >
          <Input id="trip-destination" value={form.destination} onChange={set("destination")} placeholder="Taipei, Taiwan" invalid={!!errors.destination} autoComplete="off" />
        </Field>
        {/* Start and end side by side, phones included; stacked below 360px, where the date
            text would run under the calendar icon. */}
        <div className="grid grid-cols-2 gap-3 max-[359px]:grid-cols-1 sm:col-span-2 sm:gap-4">
          <Field label="Start date" htmlFor="trip-start" error={errors.start_date} required>
            <Input id="trip-start" type="date" value={form.start_date} onChange={set("start_date")} invalid={!!errors.start_date} />
          </Field>
          <Field label="End date" htmlFor="trip-end" error={errors.end_date} required hint={days ? `${days} ${days === 1 ? "day" : "days"}` : undefined}>
            <Input id="trip-end" type="date" min={form.start_date || undefined} value={form.end_date} onChange={set("end_date")} invalid={!!errors.end_date} />
          </Field>
        </div>
        {strandedStops > 0 && (
          <Notice tone="warning" className="sm:col-span-2">
            {strandedStops === 1 ? "1 planned activity falls" : `${strandedStops} planned activities fall`} outside these dates (
            {stranded.map((d) => formatDate(d.date)).join(", ")}). {strandedStops === 1 ? "It" : "They"}&apos;ll be kept and flagged on the itinerary so
            you can move {strandedStops === 1 ? "it" : "them"} to another day.
          </Notice>
        )}
        <Field label={`Group budget in ${form.base_currency} (optional)`} htmlFor="trip-budget" error={errors.budget} hint="For the whole group. You can set or change it later." className="sm:col-span-2">
          <Input id="trip-budget" inputMode="decimal" value={form.budget} onChange={(e) => setForm((f) => ({ ...f, budget: cleanAmount(e.target.value) }))} placeholder="e.g. 3000" className="tabular sm:max-w-xs" invalid={!!errors.budget} />
        </Field>
        <Disclosure
          className="sm:col-span-2"
          defaultOpen={!!trip}
          label={
            <span>
              More options <span className="font-normal text-muted">· {form.base_currency === form.destination_currency ? `currency ${form.base_currency}` : `currencies ${form.base_currency} and ${form.destination_currency}`}, cover photo, notes</span>
            </span>
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Your group's currency" htmlFor="trip-base" hint="Budget, balances and settling up use this.">
              <Select id="trip-base" value={form.base_currency} onChange={set("base_currency")}>
                {COMMON_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Currency at the destination" htmlFor="trip-dest-cur" hint={place?.currency && form.destination_currency === place.currency ? `Set from ${place.label}. New expenses start in this currency.` : "New expenses start in this currency."}>
              <Select
                id="trip-dest-cur"
                value={form.destination_currency}
                onChange={(e) => {
                  curTouched.current = true;
                  set("destination_currency")(e);
                }}
              >
                {COMMON_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Cover photo" htmlFor="trip-cover" error={errors.cover_image} hint="Optional. Without one, TripWise shows a credited photo of the destination when it can find one.">
              <label htmlFor="trip-cover" className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line-strong bg-navy-50 px-3.5 py-2.5 text-sm text-muted hover:border-navy-300">
                <ImagePlus className="h-4 w-4" />
                <span className="truncate">{cover ? cover.name : trip?.cover_image ? "Replace current image" : "Choose an image"}</span>
              </label>
              <input id="trip-cover" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => setCover(e.target.files?.[0] ?? null)} />
            </Field>
            <Field label="Notes" htmlFor="trip-desc">
              <Textarea id="trip-desc" value={form.description} onChange={set("description")} placeholder="What's the plan?" maxLength={2000} rows={3} />
            </Field>
          </div>
        </Disclosure>
      </form>
    </Modal>
  );
}

export function JoinTripModal({ open, onClose, onJoined }: { open: boolean; onClose: () => void; onJoined: (trip: Trip) => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const clean = code.replace(/[\s-]/g, "").toUpperCase();
    if (clean.length !== 8) return setError("Invitation codes are 8 characters.");
    setBusy(true);
    setError(null);
    try {
      const trip = await api<Trip>("/trips/join", { body: { code: clean } });
      onJoined(trip);
      setCode("");
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not join the trip.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Join a trip"
      description="Enter the 8-character code a trip admin shared with you. Codes expire after 30 minutes."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="join-form" loading={busy}>
            Join trip
          </Button>
        </>
      }
    >
      <form id="join-form" onSubmit={submit} noValidate>
        <Field label="Invitation code" htmlFor="join-code" error={error ?? undefined}>
          <Input
            id="join-code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="ABCD2345"
            maxLength={10}
            autoComplete="off"
            className="text-center font-mono text-lg tracking-[0.3em]"
            invalid={!!error}
          />
        </Field>
      </form>
    </Modal>
  );
}
