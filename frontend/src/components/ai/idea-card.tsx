"use client";

import Link from "next/link";
import { useState } from "react";
import { BadgeCheck, BookmarkPlus, Check, Clock, ExternalLink, Map as MapIcon, MapPin, MapPinOff } from "lucide-react";
import { AIBadge } from "@/components/ai/ai-bits";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api";
import { formatDate, minutesToLabel } from "@/lib/format";
import type { ActivityIdea, ItineraryDay } from "@/lib/types";

interface SaveResult {
  place: { id: number; name: string; latitude: string | null; verified: boolean };
  created: boolean;
  pinned: boolean;
  stop: { id: number; day: number; date: string } | null;
  stop_created: boolean;
}

/**
 * One AI idea, with the real place it was matched to (or a clear "not found on the map"), and
 * one-click actions: add to the group board, add straight into a day, view it on the trip map.
 * The server re-checks the place and never saves the same place, or the same stop, twice.
 */
export function IdeaCard({ idea, tripId, days, onSaved }: { idea: ActivityIdea; tripId: number; days: ItineraryDay[]; onSaved?: () => void }) {
  const toast = useToast();
  const [savedId, setSavedId] = useState<number | null>(idea.saved_place_id ?? null);
  const [pinned, setPinned] = useState<boolean>(!!idea.place || false);
  const [busy, setBusy] = useState<"board" | "day" | null>(null);
  const [dayChoice, setDayChoice] = useState("");
  const [addedDays, setAddedDays] = useState<number[]>([]);
  const place = idea.place;

  async function save(dayId?: number) {
    if (busy) return;
    setBusy(dayId ? "day" : "board");
    try {
      const res = await api<SaveResult>(`/trips/${tripId}/ai/ideas/save`, {
        body: { title: idea.title, area: idea.area, category: idea.category, why: idea.why, check: idea.check, duration_minutes: idea.duration_minutes, ...(dayId ? { day: dayId } : {}) },
      });
      setSavedId(res.place.id);
      setPinned(res.pinned);
      const name = res.place.name;
      if (res.stop) {
        const day = days.find((d) => d.id === res.stop!.day);
        const label = day ? `Day ${day.index} (${formatDate(day.date, { weekday: "short", day: "numeric", month: "short" })})` : "that day";
        setAddedDays((a) => [...a, res.stop!.day]);
        toast(res.stop_created ? `Added “${name}” to ${label}${res.pinned ? "" : ". It has no map pin yet."}` : `“${name}” is already in ${label}`);
      } else {
        toast(res.created ? `Added “${name}” to the group board${res.pinned ? "" : " without a map pin. You can pin it on the Map."}` : `“${name}” is already on the group board`);
      }
      onSaved?.();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Couldn't save that idea. Please try again.", "error");
    } finally {
      setBusy(null);
      setDayChoice("");
    }
  }

  const tripDays = days.filter((d) => d.in_trip);
  return (
    <li className="flex flex-col rounded-xl border border-line bg-white p-4 transition-[border-color,box-shadow] hover:border-navy-200 hover:shadow-[var(--shadow-card)]" data-testid="idea-card">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold text-navy-900">{idea.title}</h3>
        <span className="shrink-0">
          <AIBadge label="AI idea" className="whitespace-nowrap" />
        </span>
      </div>
      {place ? (
        <p className="mt-1 flex items-start gap-1 text-xs text-slate-600" title={`Found on ${place.source}`}>
          <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
          <span>
            <span className="sr-only">Verified place: </span>
            {place.address || place.name}
            <span className="text-muted"> · {place.source}</span>
          </span>
        </p>
      ) : (
        <p className="mt-1 flex items-start gap-1 text-xs text-muted">
          <MapPinOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            {idea.area ? `${idea.area}. ` : ""}Not found on the map, so it will be saved without a pin.
          </span>
        </p>
      )}
      {(idea.best_time || idea.duration_minutes) && (
        <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted">
          <Clock className="h-3 w-3" /> {[idea.best_time, idea.duration_minutes ? `about ${minutesToLabel(idea.duration_minutes)} (AI estimate)` : ""].filter(Boolean).join(" · ")}
        </p>
      )}
      <p className="mt-2 flex-1 text-sm leading-6 text-slate-700">{idea.why}</p>
      {idea.pairs_with && <p className="mt-1 text-xs text-navy-700">Pairs well with {idea.pairs_with}</p>}
      {idea.check && <p className="mt-1 text-xs text-warning">Check: {idea.check}</p>}

      <div className="mt-3 grid grid-cols-2 items-center gap-2 border-t border-line pt-3">
        <Button size="sm" className="w-full" variant={savedId ? "ghost" : "secondary"} icon={savedId ? <Check className="h-4 w-4" /> : <BookmarkPlus className="h-4 w-4" />} disabled={!!savedId || !!busy} loading={busy === "board"} onClick={() => save()}>
          {savedId ? "On the board" : "Add to board"}
        </Button>
        {tripDays.length > 0 && (
          <Select
            aria-label={`Add ${idea.title} to a day`}
            value={dayChoice}
            disabled={!!busy}
            onChange={(e) => {
              setDayChoice(e.target.value);
              if (e.target.value) save(Number(e.target.value));
            }}
            className="min-h-9! h-9! w-full min-w-0 py-1! pl-3! pr-7! text-[13px]! font-semibold text-navy-800"
          >
            <option value="">{busy === "day" ? "Adding…" : "Add to day"}</option>
            {tripDays.map((d) => (
              <option key={d.id} value={d.id}>
                Day {d.index} · {formatDate(d.date, { weekday: "short", day: "numeric", month: "short" })}
                {addedDays.includes(d.id) ? " ✓" : ""}
              </option>
            ))}
          </Select>
        )}
        {savedId && pinned ? (
          <Link href={`/trips/${tripId}/map?focus=${savedId}`} className="col-span-2 inline-flex items-center gap-1 px-1 text-sm font-semibold text-navy-700 hover:underline">
            <MapIcon className="h-4 w-4" /> View on map
          </Link>
        ) : place ? (
          <a href={`https://www.openstreetmap.org/?mlat=${place.latitude}&mlon=${place.longitude}#map=17/${place.latitude}/${place.longitude}`} target="_blank" rel="noopener noreferrer" className="col-span-2 inline-flex items-center gap-1 px-1 text-sm font-semibold text-navy-700 hover:underline">
            <MapPin className="h-4 w-4" /> Preview map <ExternalLink className="h-3 w-3" />
          </a>
        ) : null}
      </div>
    </li>
  );
}
