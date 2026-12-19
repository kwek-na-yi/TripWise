"use client";

import { clsx } from "clsx";
import { Bike, Bus, Car, Footprints } from "lucide-react";
import { useEffect, useState } from "react";
import { GeoapifyCredit } from "@/components/map/geoapify-credit";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/data";
import { Modal } from "@/components/ui/dialog";
import { Notice, Skeleton } from "@/components/ui/feedback";
import { Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { api, ApiError } from "@/lib/api";
import { minutesToLabel } from "@/lib/format";
import type { ItineraryStop } from "@/lib/types";

type Mode = "walk" | "bicycle" | "transit" | "drive";

interface LegOption {
  mode: Mode;
  available: boolean;
  distance_m?: number;
  duration_s?: number;
  approximate?: boolean;
  message?: string;
}
interface LegCompare {
  available: boolean;
  reason?: string;
  message?: string;
  options: LegOption[];
}

const MODE_META: Record<Mode, { label: string; saveAs: string; icon: typeof Bus }> = {
  walk: { label: "Walk", saveAs: "Walk", icon: Footprints },
  bicycle: { label: "Cycle", saveAs: "Cycle", icon: Bike },
  transit: { label: "Public transport", saveAs: "Public transport", icon: Bus },
  drive: { label: "Drive or taxi", saveAs: "Drive / taxi", icon: Car },
};

/** Walking pace scales only Geoapify's walking time (an average adult pace), and says so. */
const PACES = { relaxed: { label: "Relaxed", factor: 1.25 }, average: { label: "Average", factor: 1 }, brisk: { label: "Brisk", factor: 0.85 } } as const;
type Pace = keyof typeof PACES;
const PACE_KEY = "tw-walking-pace";

const km = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

/** Minutes shown for an option; walking follows the chosen pace. */
export function optionMinutes(o: LegOption, pace: Pace) {
  const s = (o.duration_s ?? 0) * (o.mode === "walk" ? PACES[pace].factor : 1);
  return Math.max(1, Math.ceil(s / 60));
}

/** Compare real routes between two consecutive stops and save one as the travel time. */
export function TravelCompareModal({ tripId, from, to, onClose, onSaved }: { tripId: number; from: ItineraryStop | null; to: ItineraryStop | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<LegCompare | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<Mode | null>(null);
  const [pace, setPace] = useState<Pace>(() => {
    const v = typeof window !== "undefined" ? window.localStorage.getItem(PACE_KEY) : null;
    return v && v in PACES ? (v as Pace) : "average";
  });
  const open = !!from && !!to;

  useEffect(() => {
    if (!from || !to) return;
    let live = true;
    api<LegCompare>(`/trips/${tripId}/map/legs/compare`, { body: { from_stop: from.id, to_stop: to.id } })
      .then((r) => live && setData(r))
      .catch((err) => live && setError(err instanceof ApiError ? err.message : "Couldn't compare routes right now."));
    return () => {
      live = false;
    };
  }, [tripId, from, to]);

  function close() {
    setData(null);
    setError(null);
    onClose();
  }

  async function use(o: LegOption) {
    if (!to) return;
    setSaving(o.mode);
    try {
      const minutes = optionMinutes(o, pace);
      await api(`/trips/${tripId}/itinerary/stops/${to.id}`, { method: "PATCH", body: { travel_minutes: minutes, travel_mode: MODE_META[o.mode].saveAs } });
      toast(`Travel set: ${minutesToLabel(minutes)} by ${MODE_META[o.mode].label.toLowerCase()}`);
      onSaved();
      close();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Couldn't save the travel time", "error");
    } finally {
      setSaving(null);
    }
  }

  const ok = data?.options.filter((o) => o.available) ?? [];
  const fastest = ok.length ? ok.reduce((a, b) => (optionMinutes(b, pace) < optionMinutes(a, pace) ? b : a)).mode : null;

  return (
    <Modal open={open} onClose={close} title={to ? `Getting to ${to.title}` : ""} description={from ? `From ${from.title}.${data?.available ? " Real routes from Geoapify; pick one to set the travel time." : ""}` : undefined}>
      {error ? (
        <Notice tone="warning" title="Couldn't compare routes">
          {error} You can still set the travel time yourself with Edit.
        </Notice>
      ) : !data ? (
        <div className="space-y-2" aria-label="Loading routes">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : !data.available ? (
        <Notice tone="info" title={data.reason === "not_configured" ? "Route comparison is off" : "Can't compare these two"}>
          {data.message} You can still set the travel time yourself with Edit.
        </Notice>
      ) : (
        <>
          <div className="mb-3 flex items-center justify-end gap-2 text-sm">
            <label htmlFor="walk-pace" className="text-muted">
              Walking pace
            </label>
            <Select
              id="walk-pace"
              value={pace}
              onChange={(e) => {
                setPace(e.target.value as Pace);
                window.localStorage.setItem(PACE_KEY, e.target.value);
              }}
              className="!h-9 !w-auto !py-0 text-sm"
            >
              {Object.entries(PACES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </Select>
          </div>
          <ul className="space-y-2" data-testid="travel-options">
            {data.options.map((o) => {
              const meta = MODE_META[o.mode];
              const Icon = meta.icon;
              return (
                <li key={o.mode} className={clsx("flex items-center gap-3 rounded-xl border p-3", o.available ? "border-line bg-white" : "border-dashed border-line bg-navy-50/50")}>
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-navy-100 text-navy-700">
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-navy-900">{meta.label}</span>
                      {o.mode === fastest && <Badge tone="success">Fastest</Badge>}
                      {o.approximate && <Badge tone="warning">Approximate</Badge>}
                    </div>
                    {o.available ? (
                      <p className="text-sm text-navy-700">
                        <span className="font-semibold">{minutesToLabel(optionMinutes(o, pace))}</span> · {km(o.distance_m ?? 0)}
                        {o.mode === "walk" && pace !== "average" && <span className="text-xs text-muted"> · adjusted for a {PACES[pace].label.toLowerCase()} pace</span>}
                      </p>
                    ) : (
                      <p className="text-xs text-muted">{o.message}</p>
                    )}
                  </div>
                  {o.available && (
                    <Button size="sm" variant="secondary" onClick={() => use(o)} loading={saving === o.mode} disabled={!!saving}>
                      Use
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-muted">
            Times exclude waiting, parking and time at each stop.
            {data.options.some((o) => o.mode === "transit" && o.available) && " Public transport times are Geoapify's approximation: it uses official schedules where available but doesn't know your departure time, so check local timetables."}
          </p>
          <GeoapifyCredit className="mt-1" />
        </>
      )}
    </Modal>
  );
}
