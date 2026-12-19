"use client";

import { useState } from "react";
import { ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/dialog";
import { Field, FormError, Input, Select, Textarea } from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { COMMON_CURRENCIES } from "@/lib/currencies";
import type { Trip } from "@/lib/types";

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
    destination_currency: trip?.destination_currency ?? "TWD",
    budget: trip ? String(Number(trip.budget)) : "",
    description: trip?.description ?? "",
  }));
  const [cover, setCover] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
        <Field label="Destination" htmlFor="trip-destination" error={errors.destination} required>
          <Input id="trip-destination" value={form.destination} onChange={set("destination")} placeholder="Taipei, Taiwan" invalid={!!errors.destination} />
        </Field>
        <Field label="Start date" htmlFor="trip-start" error={errors.start_date} required>
          <Input id="trip-start" type="date" value={form.start_date} onChange={set("start_date")} invalid={!!errors.start_date} />
        </Field>
        <Field label="End date" htmlFor="trip-end" error={errors.end_date} required>
          <Input id="trip-end" type="date" min={form.start_date || undefined} value={form.end_date} onChange={set("end_date")} invalid={!!errors.end_date} />
        </Field>
        <Field label="Budget & settlement currency" htmlFor="trip-base" hint="Budgets, balances and settlements use this currency.">
          <Select id="trip-base" value={form.base_currency} onChange={set("base_currency")}>
            {COMMON_CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Destination currency" htmlFor="trip-dest-cur" hint="Default currency for new expenses.">
          <Select id="trip-dest-cur" value={form.destination_currency} onChange={set("destination_currency")}>
            {COMMON_CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={`Group budget (${form.base_currency})`} htmlFor="trip-budget" error={errors.budget}>
          <Input id="trip-budget" inputMode="decimal" value={form.budget} onChange={(e) => setForm((f) => ({ ...f, budget: e.target.value.replace(/[^0-9.]/g, "") }))} placeholder="0.00" className="tabular" invalid={!!errors.budget} />
        </Field>
        <Field label="Cover image" htmlFor="trip-cover" error={errors.cover_image} hint="JPG, PNG or WebP, up to 10 MB.">
          <label htmlFor="trip-cover" className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-line-strong bg-navy-50 px-3.5 py-2.5 text-sm text-muted hover:border-navy-300">
            <ImagePlus className="h-4 w-4" />
            <span className="truncate">{cover ? cover.name : trip?.cover_image ? "Replace current image" : "Choose an image"}</span>
          </label>
          <input id="trip-cover" type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => setCover(e.target.files?.[0] ?? null)} />
        </Field>
        <Field label="Description" htmlFor="trip-desc" className="sm:col-span-2">
          <Textarea id="trip-desc" value={form.description} onChange={set("description")} placeholder="What's the plan?" maxLength={2000} />
        </Field>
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
