"use client";

import { PhotoPlaceholder, PlacePhoto } from "@/components/place-photo";
import { clsx } from "clsx";
import {
  Coffee,
  Bookmark,
  Store,
  ThumbsDown,
  ThumbsUp,
  UtensilsCrossed,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/data";
import { Modal } from "@/components/ui/dialog";
import {
  Checkbox,
  Field,
  FormError,
  Input,
  Select,
  Textarea,
} from "@/components/ui/form";
import { api, ApiError } from "@/lib/api";
import type { FoodCategory, Restaurant, RestaurantStatus } from "@/lib/types";

export const FOOD_CATEGORIES: {
  value: FoodCategory;
  label: string;
  icon: typeof Store;
}[] = [
  { value: "RESTAURANT", label: "Restaurant", icon: UtensilsCrossed },
  { value: "CAFE", label: "Cafe", icon: Coffee },
  { value: "NIGHT_MARKET", label: "Night market", icon: Store },
];

export const R_STATUS: Record<
  RestaurantStatus,
  { label: string; tone: "neutral" | "navy" | "success" | "beige" }
> = {
  IDEA: { label: "Idea", tone: "neutral" },
  SHORTLIST: { label: "Shortlisted", tone: "navy" },
  BOOKED: { label: "Booked", tone: "success" },
  SKIPPED: { label: "Skipped", tone: "beige" },
};

export function priceLabel(level: number | null) {
  return level ? "$".repeat(level) : null;
}

/** Marks a value as entered by a trip member (not verified). */
export function MemberNote({ className }: { className?: string }) {
  return (
    <span className={clsx("text-[11px] font-normal text-muted", className)}>
      · member-entered
    </span>
  );
}

export function VoteButtons({
  r,
  tripId,
  onChange,
  size = "md",
}: {
  r: Restaurant;
  tripId: number;
  onChange: (r: Restaurant) => void;
  size?: "sm" | "md";
}) {
  const [busy, setBusy] = useState(false);
  async function vote(v: 1 | -1) {
    setBusy(true);
    try {
      onChange(
        await api<Restaurant>(`/trips/${tripId}/restaurants/${r.id}/vote`, {
          body: { value: r.votes.mine === v ? 0 : v },
        }),
      );
    } finally {
      setBusy(false);
    }
  }
  const btn = size === "sm" ? "h-8 px-2.5 text-xs" : "h-9 px-3 text-sm";
  return (
    <div
      className="inline-flex items-center gap-1"
      role="group"
      aria-label="Vote"
    >
      <button
        type="button"
        disabled={busy}
        aria-pressed={r.votes.mine === 1}
        aria-label={`Vote for ${r.name}: ${r.votes.up}`}
        onClick={() => vote(1)}
        className={clsx(
          "inline-flex items-center gap-1 rounded-full border font-medium transition-colors",
          btn,
          r.votes.mine === 1
            ? "border-success bg-success-soft text-success"
            : "border-line text-muted hover:border-navy-300",
        )}
      >
        <ThumbsUp className="h-3.5 w-3.5" /> {r.votes.up}
      </button>
      <button
        type="button"
        disabled={busy}
        aria-pressed={r.votes.mine === -1}
        aria-label={`Vote against ${r.name}: ${r.votes.down}`}
        onClick={() => vote(-1)}
        className={clsx(
          "inline-flex items-center gap-1 rounded-full border font-medium transition-colors",
          btn,
          r.votes.mine === -1
            ? "border-danger bg-danger-soft text-danger"
            : "border-line text-muted hover:border-navy-300",
        )}
      >
        <ThumbsDown className="h-3.5 w-3.5" /> {r.votes.down}
      </button>
    </div>
  );
}

export function WishButton({
  r,
  tripId,
  onChange,
}: {
  r: Restaurant;
  tripId: number;
  onChange: (r: Restaurant) => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      aria-pressed={r.wishlist.mine}
      aria-label={
        r.wishlist.mine
          ? `Remove ${r.name} from your wishlist`
          : `Add ${r.name} to your wishlist`
      }
      title={r.wishlist.mine ? "On your wishlist" : "Add to your wishlist"}
      onClick={async () => {
        setBusy(true);
        try {
          onChange(
            await api<Restaurant>(
              `/trips/${tripId}/restaurants/${r.id}/wishlist`,
              { method: r.wishlist.mine ? "DELETE" : "POST" },
            ),
          );
        } finally {
          setBusy(false);
        }
      }}
      className={clsx(
        "flex h-9 w-9 items-center justify-center rounded-full border transition-colors",
        r.wishlist.mine
          ? "border-peach-300 bg-peach-50 text-peach-600"
          : "border-line bg-white/90 text-muted hover:text-peach-600",
      )}
    >
      {/* A bookmark, not a heart: across TripWise the heart means "I'm keen" (a group vote). */}
      <Bookmark className={clsx("h-4 w-4", r.wishlist.mine && "fill-current")} />
    </button>
  );
}

export function RestaurantCard({
  r,
  tripId,
  selected,
  onSelect,
  onChange,
  placeholder = true,
}: {
  r: Restaurant;
  tripId: number;
  /** Keep an empty photo block on wider screens so rows line up with cards that have photos. */
  placeholder?: boolean;
  selected: boolean;
  onSelect: (v: boolean) => void;
  onChange: (r: Restaurant) => void;
}) {
  const cat =
    FOOD_CATEGORIES.find((c) => c.value === r.category) ?? FOOD_CATEGORIES[0];
  const Icon = cat.icon;
  const st = R_STATUS[r.status];
  return (
    <article
      className={clsx(
        "flex flex-col overflow-hidden rounded-[var(--radius-card)] border bg-white shadow-[var(--shadow-card)] transition-colors",
        selected ? "border-navy-500 ring-2 ring-navy-200" : "border-line",
      )}
      data-testid="restaurant-card"
    >
      {r.photo ? (
        <PlacePhoto photo={r.photo} name={r.name} />
      ) : placeholder ? (
        // Phones: no empty photo block (the card already shows the type icon); keeps the list scannable.
        <PhotoPlaceholder color="#c2410c" icon={<Icon />} ratio="aspect-[16/9] max-sm:hidden" />
      ) : null}
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-navy-50 text-navy-600">
            <Icon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <Link
              href={`/trips/${tripId}/food/${r.id}`}
              className="line-clamp-2 font-semibold leading-snug sm:block sm:truncate text-navy-900 hover:underline"
            >
              {r.name}
            </Link>
            <div className="truncate text-xs text-muted">
              {[r.cuisine, cat.label, priceLabel(r.price_level)]
                .filter(Boolean)
                .join(" · ")}
            </div>
          </div>
          <WishButton r={r} tripId={tripId} onChange={onChange} />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Badge tone={st.tone}>{st.label}</Badge>
          {r.visited && <Badge tone="success">Visited</Badge>}
          {r.reservation_needed && <Badge tone="warning">Reserve ahead</Badge>}
          {r.planned_stops.length > 0 && (
            <Badge tone="navy">In itinerary</Badge>
          )}
        </div>
        {r.must_try && (
          <p className="mt-3 line-clamp-2 text-sm text-ink">
            <span className="font-medium">Must try:</span> {r.must_try}
          </p>
        )}
        {r.address && (
          <p className="mt-1 truncate text-xs text-muted">{r.address}</p>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 pt-4">
          <VoteButtons r={r} tripId={tripId} onChange={onChange} size="sm" />
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--color-navy-700)]"
              checked={selected}
              onChange={(e) => onSelect(e.target.checked)}
            />
            Compare
          </label>
        </div>
      </div>
    </article>
  );
}

type FormState = {
  name: string;
  category: FoodCategory;
  cuisine: string;
  address: string;
  latitude: string;
  longitude: string;
  price_level: string;
  price_note: string;
  hours_note: string;
  must_try: string;
  dietary: string;
  source_url: string;
  reservation_needed: boolean;
  status: RestaurantStatus;
  notes: string;
  estimated_duration_minutes: string;
};

export function RestaurantFormModal({
  tripId,
  restaurant,
  onClose,
  onSaved,
}: {
  tripId: number;
  restaurant?: Restaurant;
  onClose: () => void;
  onSaved: (r: Restaurant) => void;
}) {
  const r = restaurant;
  const [form, setForm] = useState<FormState>({
    name: r?.name ?? "",
    category: r?.category ?? "RESTAURANT",
    cuisine: r?.cuisine ?? "",
    address: r?.address ?? "",
    latitude: r?.latitude ?? "",
    longitude: r?.longitude ?? "",
    price_level: r?.price_level ? String(r.price_level) : "",
    price_note: r?.price_note ?? "",
    hours_note: r?.hours_note ?? "",
    must_try: r?.must_try ?? "",
    dietary: r?.dietary ?? "",
    source_url: r?.source_url ?? "",
    reservation_needed: r?.reservation_needed ?? false,
    status: r?.status ?? "IDEA",
    notes: r?.notes ?? "",
    estimated_duration_minutes: r?.estimated_duration_minutes
      ? String(r.estimated_duration_minutes)
      : "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = "Name is required.";
    const hasLat = form.latitude.trim() !== "";
    const hasLng = form.longitude.trim() !== "";
    if (hasLat !== hasLng)
      errs.latitude = "Provide both latitude and longitude, or neither.";
    if (
      hasLat &&
      (Number.isNaN(Number(form.latitude)) ||
        Math.abs(Number(form.latitude)) > 90)
    )
      errs.latitude = "Latitude must be between -90 and 90.";
    if (
      hasLng &&
      (Number.isNaN(Number(form.longitude)) ||
        Math.abs(Number(form.longitude)) > 180)
    )
      errs.longitude = "Longitude must be between -180 and 180.";
    if (form.source_url && !/^https?:\/\//i.test(form.source_url))
      errs.source_url = "Use a full link starting with http:// or https://";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    const body = {
      ...form,
      name: form.name.trim(),
      latitude: hasLat ? Number(form.latitude).toFixed(6) : null,
      longitude: hasLng ? Number(form.longitude).toFixed(6) : null,
      price_level: form.price_level ? Number(form.price_level) : null,
      estimated_duration_minutes: form.estimated_duration_minutes
        ? Number(form.estimated_duration_minutes)
        : null,
    };
    try {
      const saved = r
        ? await api<Restaurant>(`/trips/${tripId}/restaurants/${r.id}`, {
            method: "PATCH",
            body,
          })
        : await api<Restaurant>(`/trips/${tripId}/restaurants`, { body });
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
      size="lg"
      onClose={onClose}
      title={r ? `Edit ${r.name}` : "Save a place to eat"}
      description="Everything here is what your group enters. TripWise doesn't invent ratings, prices or opening hours."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="food-form" loading={busy}>
            {r ? "Save changes" : "Save place"}
          </Button>
        </>
      }
    >
      <form
        id="food-form"
        onSubmit={submit}
        className="grid gap-4 sm:grid-cols-2"
        noValidate
      >
        <div className="sm:col-span-2 empty:hidden">
          <FormError message={error} />
        </div>
        <Field
          label="Name"
          htmlFor="f-name"
          error={errors.name}
          required
          className="sm:col-span-2"
        >
          <Input
            id="f-name"
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            maxLength={160}
            placeholder="e.g. Fu Hang Dou Jiang"
          />
        </Field>
        <Field label="Type" htmlFor="f-cat" error={errors.category}>
          <Select
            id="f-cat"
            value={form.category}
            onChange={(e) => set("category", e.target.value as FoodCategory)}
          >
            {FOOD_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Cuisine" htmlFor="f-cuisine">
          <Input
            id="f-cuisine"
            value={form.cuisine}
            onChange={(e) => set("cuisine", e.target.value)}
            maxLength={60}
            placeholder="Taiwanese breakfast"
          />
        </Field>
        <Field label="Address" htmlFor="f-addr" className="sm:col-span-2">
          <Input
            id="f-addr"
            value={form.address}
            onChange={(e) => set("address", e.target.value)}
            maxLength={300}
          />
        </Field>
        <Field
          label="Latitude (optional)"
          htmlFor="f-lat"
          error={errors.latitude}
          hint="Shows it on the map. Copy from any map app."
        >
          <Input
            id="f-lat"
            inputMode="decimal"
            value={form.latitude}
            onChange={(e) => set("latitude", e.target.value)}
            placeholder="25.0330"
          />
        </Field>
        <Field
          label="Longitude (optional)"
          htmlFor="f-lng"
          error={errors.longitude}
        >
          <Input
            id="f-lng"
            inputMode="decimal"
            value={form.longitude}
            onChange={(e) => set("longitude", e.target.value)}
            placeholder="121.5654"
          />
        </Field>
        <Field label="Price (your estimate)" htmlFor="f-price">
          <Select
            id="f-price"
            value={form.price_level}
            onChange={(e) => set("price_level", e.target.value)}
          >
            <option value="">Not sure</option>
            <option value="1">$ · cheap eats</option>
            <option value="2">$$ · moderate</option>
            <option value="3">$$$ · pricey</option>
            <option value="4">$$$$ · splurge</option>
          </Select>
        </Field>
        <Field label="Price note" htmlFor="f-pnote">
          <Input
            id="f-pnote"
            value={form.price_note}
            onChange={(e) => set("price_note", e.target.value)}
            maxLength={120}
            placeholder="About NT$300 per person"
          />
        </Field>
        <Field
          label="Opening hours (as you found them)"
          htmlFor="f-hours"
          hint="Check before going; hours change."
        >
          <Input
            id="f-hours"
            value={form.hours_note}
            onChange={(e) => set("hours_note", e.target.value)}
            maxLength={160}
            placeholder="Tue–Sun 05:30–12:30"
          />
        </Field>
        <Field label="Status" htmlFor="f-status">
          <Select
            id="f-status"
            value={form.status}
            onChange={(e) => set("status", e.target.value as RestaurantStatus)}
          >
            {(Object.keys(R_STATUS) as RestaurantStatus[]).map((s) => (
              <option key={s} value={s}>
                {R_STATUS[s].label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Must try" htmlFor="f-must" className="sm:col-span-2">
          <Input
            id="f-must"
            value={form.must_try}
            onChange={(e) => set("must_try", e.target.value)}
            maxLength={300}
            placeholder="Thick-crust egg pancake, salty soy milk"
          />
        </Field>
        <Field label="Dietary notes" htmlFor="f-diet">
          <Input
            id="f-diet"
            value={form.dietary}
            onChange={(e) => set("dietary", e.target.value)}
            maxLength={160}
            placeholder="Vegetarian options"
          />
        </Field>
        <Field label="Time to allow (min)" htmlFor="f-dur">
          <Input
            id="f-dur"
            inputMode="numeric"
            value={form.estimated_duration_minutes}
            onChange={(e) =>
              set(
                "estimated_duration_minutes",
                e.target.value.replace(/\D/g, ""),
              )
            }
            placeholder="60"
          />
        </Field>
        <Field
          label="Where you found it (link)"
          htmlFor="f-url"
          error={errors.source_url}
          className="sm:col-span-2"
        >
          <Input
            id="f-url"
            type="url"
            value={form.source_url}
            onChange={(e) => set("source_url", e.target.value)}
            maxLength={500}
            placeholder="https://…"
          />
        </Field>
        <Field label="Notes" htmlFor="f-notes" className="sm:col-span-2">
          <Textarea
            id="f-notes"
            value={form.notes}
            onChange={(e) => set("notes", e.target.value)}
            maxLength={2000}
            className="min-h-[72px]"
          />
        </Field>
        <Checkbox
          className="sm:col-span-2"
          label="Reservation needed"
          checked={form.reservation_needed}
          onChange={(e) => set("reservation_needed", e.target.checked)}
        />
      </form>
    </Modal>
  );
}
