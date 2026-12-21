"use client";

import { usePhotoLookup } from "@/components/place-photo";
import { clsx } from "clsx";
import { Columns3, Plus, Search, UtensilsCrossed, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FOOD_CATEGORIES, priceLabel, R_STATUS, RestaurantCard, RestaurantFormModal, VoteButtons } from "@/components/food/food";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/data";
import { Modal } from "@/components/ui/dialog";
import { EmptyState, ErrorState, Notice, Skeleton } from "@/components/ui/feedback";
import { Input, SegmentedControl, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useApi } from "@/lib/hooks";
import { useTrip } from "@/lib/trip-context";
import type { Restaurant } from "@/lib/types";

type View = "all" | "wishlist" | "shortlist" | "visited";

function CompareModal({ items, tripId, onClose, onChange }: { items: Restaurant[]; tripId: number; onClose: () => void; onChange: (r: Restaurant) => void }) {
  const rows: { label: string; get: (r: Restaurant) => React.ReactNode }[] = [
    { label: "Type", get: (r) => FOOD_CATEGORIES.find((c) => c.value === r.category)?.label },
    { label: "Cuisine", get: (r) => r.cuisine || "—" },
    { label: "Price (estimate)", get: (r) => [priceLabel(r.price_level), r.price_note].filter(Boolean).join(" · ") || "—" },
    { label: "Hours (as noted)", get: (r) => r.hours_note || "—" },
    { label: "Must try", get: (r) => r.must_try || "—" },
    { label: "Dietary", get: (r) => r.dietary || "—" },
    { label: "Reservation", get: (r) => (r.reservation_needed ? "Needed" : "Not noted") },
    { label: "Status", get: (r) => <Badge tone={R_STATUS[r.status].tone}>{R_STATUS[r.status].label}</Badge> },
    { label: "Wishlisted by", get: (r) => `${r.wishlist.count} member${r.wishlist.count === 1 ? "" : "s"}` },
    { label: "Group vote", get: (r) => <VoteButtons r={r} tripId={tripId} onChange={onChange} size="sm" /> },
  ];
  const best = Math.max(...items.map((r) => r.votes.score));
  const tied = items.filter((r) => r.votes.score === best).length > 1;
  return (
    <Modal open onClose={onClose} size="xl" title="Compare places" description="Side by side, from what your group entered.">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr>
              <th className="w-36" />
              {items.map((r) => (
                <th key={r.id} className="px-3 pb-3 text-left align-bottom">
                  <Link href={`/trips/${tripId}/food/${r.id}`} className="font-semibold text-navy-900 hover:underline">
                    {r.name}
                  </Link>
                  {r.votes.score === best && items.length > 1 && best > 0 && (
                    <div className="mt-1">
                      <Badge tone="success">{tied ? "Tied for top votes" : "Group favourite"}</Badge>
                    </div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={row.label}>
                <th className="py-2.5 pr-3 text-left text-xs font-medium text-muted">{row.label}</th>
                {items.map((r) => (
                  <td key={r.id} className="px-3 py-2.5 align-top">
                    {row.get(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

export default function FoodPage() {
  const { trip } = useTrip();
  const toast = useToast();
  const [view, setView] = useState<View>("all");
  const [category, setCategory] = useState("");
  const [price, setPrice] = useState("");
  const [ordering, setOrdering] = useState("votes");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [compare, setCompare] = useState<number[]>([]);
  const [showCompare, setShowCompare] = useState(false);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const res = useApi<Restaurant[]>(`/trips/${trip.id}/restaurants`, {
    category,
    price,
    ordering,
    search: debounced,
    wishlist: view === "wishlist" ? 1 : undefined,
    status: view === "shortlist" ? "SHORTLIST" : undefined,
    visited: view === "visited" ? 1 : undefined,
  });
  usePhotoLookup(trip.id, (res.data ?? []).some((r) => r.latitude != null && !r.photo), res.reload);
  const list = res.data ?? [];
  // Nothing saved at all (not just filtered out): skip the search, filters and caveat.
  const blank = !res.loading && !res.error && list.length === 0 && !category && !price && !debounced && view === "all";

  function replace(r: Restaurant) {
    res.setData((prev) => (prev ?? []).map((x) => (x.id === r.id ? r : x)));
  }

  function toggleCompare(id: number, on: boolean) {
    setCompare((c) => {
      if (!on) return c.filter((x) => x !== id);
      if (c.length >= 4) {
        toast("You can compare up to 4 places", "error");
        return c;
      }
      return [...c, id];
    });
  }

  const compared = list.filter((r) => compare.includes(r.id));
  const filtered = Boolean(category || price || debounced || view !== "all");

  return (
    <div>
      <PageHeader
        title="Food Discovery"
        subtitle="Collect places to eat, vote as a group and plan the best ones."
        actions={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
            Save a place
          </Button>
        }
      />
      {!blank && (
        <>
      <div className="mb-5 flex flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
        <SegmentedControl<View>
          aria-label="Which places to show"
          className="self-start"
          value={view}
          onChange={setView}
          options={[
            { value: "all", label: "All" },
            { value: "wishlist", label: "My wishlist" },
            { value: "shortlist", label: "Shortlist" },
            { value: "visited", label: "Visited" },
          ]}
        />
        <div className="grid grid-cols-3 gap-2 sm:flex 2xl:w-auto">
          <div className="relative col-span-3 sm:min-w-0 sm:flex-1 2xl:w-64 2xl:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input aria-label="Search places" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, cuisine, dish…" className="pl-9" />
          </div>
          <div className="min-w-0 sm:w-40 sm:shrink-0">
            <Select className="max-sm:pl-2.5 max-sm:pr-7 max-sm:text-[13px]" aria-label="Type" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All types</option>
              {FOOD_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-0 sm:w-32 sm:shrink-0">
            <Select className="max-sm:pl-2.5 max-sm:pr-7 max-sm:text-[13px]" aria-label="Price" value={price} onChange={(e) => setPrice(e.target.value)}>
              <option value="">Any price</option>
              {[1, 2, 3, 4].map((p) => (
                <option key={p} value={p}>
                  {priceLabel(p)}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-0 sm:w-36 sm:shrink-0">
            <Select className="max-sm:pl-2.5 max-sm:pr-7 max-sm:text-[13px]" aria-label="Sort" value={ordering} onChange={(e) => setOrdering(e.target.value)}>
              <option value="votes">Most votes</option>
              <option value="newest">Newest</option>
              <option value="name">Name</option>
              <option value="price">Price</option>
            </Select>
          </div>
        </div>
      </div>

      <Notice tone="info" className="mb-5">
        Ratings, reviews, prices and opening hours aren&apos;t pulled from any service. What you see is what your group entered, so double-check before you go.
      </Notice>
        </>
      )}

      {res.loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-52" />
          ))}
        </div>
      ) : res.error ? (
        <ErrorState message={res.error.message} onRetry={res.reload} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<UtensilsCrossed className="h-6 w-6" />}
          title={filtered ? "Nothing matches" : "No food spots yet"}
          description={filtered ? "Try a different filter or search." : "Save restaurants, cafes and night markets your group wants to try."}
          action={
            filtered ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setView("all");
                  setCategory("");
                  setPrice("");
                  setSearch("");
                }}
              >
                Clear filters
              </Button>
            ) : (
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
                Save the first place
              </Button>
            )
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((r) => (
            <RestaurantCard key={r.id} r={r} tripId={trip.id} placeholder={list.some((x) => x.photo)} selected={compare.includes(r.id)} onSelect={(v) => toggleCompare(r.id, v)} onChange={replace} />
          ))}
        </div>
      )}

      {compare.length > 0 && (
        <div className="fixed inset-x-0 bottom-20 z-30 flex justify-center px-4 lg:bottom-6">
          <div className={clsx("flex items-center gap-3 rounded-full bg-navy-900 py-2 pl-5 pr-2 text-sm text-white shadow-[var(--shadow-pop)]")}>
            <span>{compare.length} selected</span>
            <Button size="sm" variant="accent" icon={<Columns3 className="h-4 w-4" />} disabled={compared.length < 2} onClick={() => setShowCompare(true)}>
              Compare
            </Button>
            <button type="button" aria-label="Clear comparison" onClick={() => setCompare([])} className="rounded-full p-2 hover:bg-white/10">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {showCompare && compared.length >= 2 && <CompareModal items={compared} tripId={trip.id} onClose={() => setShowCompare(false)} onChange={replace} />}
      {adding && (
        <RestaurantFormModal
          tripId={trip.id}
          onClose={() => setAdding(false)}
          onSaved={(r) => {
            toast(`${r.name} saved`);
            res.reload();
          }}
        />
      )}
    </div>
  );
}
