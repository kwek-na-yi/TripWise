"use client";

import { clsx } from "clsx";
import { Check, Heart, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/feedback";
import { useApi } from "@/lib/hooks";
import type { Board, BoardPlace, LocationCategory } from "@/lib/types";

export const MAX_PICKS = 12;

const FILTERS: { key: string; label: string; cats: LocationCategory[] | null }[] = [
  { key: "all", label: "All", cats: null },
  { key: "sights", label: "Sights", cats: ["ATTRACTION", "ENTERTAINMENT"] },
  { key: "food", label: "Food", cats: ["RESTAURANT", "CAFE", "NIGHT_MARKET"] },
  { key: "shopping", label: "Shopping", cats: ["SHOPPING"] },
  { key: "other", label: "Other", cats: ["ACCOMMODATION", "TRANSPORT", "OTHER"] },
];

/**
 * Choose saved Discovery Board places for a day. These are the group's real entries (never copies);
 * the planner sends their ids, and the AI must prioritise them.
 */
export function BoardPicker({ tripId, selected, onChange }: { tripId: number; selected: number[]; onChange: (ids: number[]) => void }) {
  const board = useApi<Board>(`/trips/${tripId}/board`);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const places = useMemo(() => board.data?.places ?? [], [board.data]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map((f) => [f.key, f.cats ? places.filter((p) => f.cats!.includes(p.category)).length : places.length])), [places]);
  const shown = useMemo(() => {
    const cats = FILTERS.find((f) => f.key === filter)?.cats;
    const needle = q.trim().toLowerCase();
    return places
      .filter((p) => (!cats || cats.includes(p.category)) && (!needle || `${p.name} ${p.address}`.toLowerCase().includes(needle)))
      // A fixed order (most keen first): rows must not jump while people tick them.
      .sort((a, b) => b.keen_count - a.keen_count || a.name.localeCompare(b.name));
  }, [places, filter, q]);

  const toggle = (p: BoardPlace) => onChange(selected.includes(p.id) ? selected.filter((id) => id !== p.id) : selected.length >= MAX_PICKS ? selected : [...selected, p.id]);

  if (board.loading && !board.data) return <Skeleton className="h-40" />;
  if (!places.length)
    return <p className="rounded-xl bg-navy-50 px-4 py-3 text-sm text-slate-600">Nothing on the Discovery Board yet. Save places there and you can pick them here, or just describe the day below.</p>;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search saved places" aria-label="Search saved places" className="pl-9" />
        </div>
        <div className="flex gap-1 overflow-x-auto" role="group" aria-label="Filter by type">
          {FILTERS.filter((f) => f.key === "all" || counts[f.key]).map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={clsx("min-h-9 shrink-0 rounded-full border px-3 text-[13px] font-semibold", filter === f.key ? "border-navy-900 bg-navy-900 text-white" : "border-line bg-white text-slate-700 hover:border-navy-300")}
            >
              {f.label} <span className={filter === f.key ? "text-navy-200" : "text-muted"}>{counts[f.key]}</span>
            </button>
          ))}
        </div>
      </div>
      <ul className="grid max-h-80 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2" aria-label="Saved places">
        {shown.map((p) => {
          const on = selected.includes(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(p)}
                disabled={!on && selected.length >= MAX_PICKS}
                className={clsx("flex w-full items-center gap-3 rounded-xl border p-2 text-left transition-colors disabled:opacity-50", on ? "border-navy-700 bg-navy-50 ring-1 ring-navy-700" : "border-line bg-white hover:border-navy-300")}
              >
                {p.photo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- Wikimedia Commons thumbnail
                  <img src={p.photo_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-navy-100 text-sm font-semibold text-navy-700">{p.name.slice(0, 1)}</span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-navy-900">{p.name}</span>
                  <span className="block truncate text-xs text-muted">
                    {p.category_label}
                    {p.added_by ? ` · added by ${p.added_by.name.split(" ")[0]}` : ""}
                    {p.days.length ? ` · on Day ${p.days.map((d) => d.index).join(", ")}` : ""}
                  </span>
                </span>
                {p.keen_count > 0 && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-peach-600" title={`${p.keen_count} keen: ${p.keen.map((k) => k.name).join(", ")}`}>
                    <Heart className="h-3.5 w-3.5 fill-current" aria-hidden /> {p.keen_count}
                    <span className="sr-only">keen</span>
                  </span>
                )}
                <span className={clsx("flex h-5 w-5 shrink-0 items-center justify-center rounded-md border", on ? "border-navy-800 bg-navy-800 text-white" : "border-line-strong bg-white")} aria-hidden>
                  {on && <Check className="h-3.5 w-3.5" />}
                </span>
              </button>
            </li>
          );
        })}
        {!shown.length && <li className="py-6 text-center text-sm text-muted sm:col-span-2">No saved places match.</li>}
      </ul>
    </div>
  );
}

/** The chosen places as removable chips, in the order picked. */
export function PickedChips({ tripId, selected, onChange }: { tripId: number; selected: number[]; onChange: (ids: number[]) => void }) {
  const board = useApi<Board>(`/trips/${tripId}/board`);
  const byId = new Map((board.data?.places ?? []).map((p) => [p.id, p]));
  if (!selected.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Picked places">
      {selected.map((id) => (
        <li key={id} className="inline-flex items-center gap-1 rounded-full bg-navy-900 py-1 pl-3 pr-1 text-xs font-semibold text-white">
          {byId.get(id)?.name ?? "Saved place"}
          <button type="button" onClick={() => onChange(selected.filter((x) => x !== id))} className="rounded-full px-1.5 text-navy-200 hover:bg-white/10 hover:text-white" aria-label={`Remove ${byId.get(id)?.name ?? "place"}`}>
            ×
          </button>
        </li>
      ))}
    </ul>
  );
}
