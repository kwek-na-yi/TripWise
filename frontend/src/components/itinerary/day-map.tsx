"use client";

import { Map as MapIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useMemo } from "react";
import type { MapPoint, MapRoute } from "@/components/map/trip-map";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/feedback";
import { useApi } from "@/lib/hooks";
import type { ItineraryDay, LocationCategory, MapStatus } from "@/lib/types";

const TripMap = dynamic(() => import("@/components/map/trip-map").then((m) => m.TripMap), { ssr: false, loading: () => <Skeleton className="h-full w-full rounded-none" /> });

/** The selected day's stops on a small map beside the itinerary, numbered in visiting order. */
export function DayMap({ tripId, day, selectedLocationId, onSelect, tall = false }: { tripId: number; day: ItineraryDay; selectedLocationId: number | null; onSelect: (locationId: number | null) => void; /** Phone map view: most of the screen. */ tall?: boolean }) {
  const status = useApi<MapStatus>(`/trips/${tripId}/map/status`);

  const points: MapPoint[] = useMemo(() => {
    const out: MapPoint[] = [];
    day.stops.forEach((s, i) => {
      const loc = s.location;
      if (loc && loc.latitude != null && loc.longitude != null && !out.some((p) => p.id === loc.id)) {
        out.push({ id: loc.id, name: s.title, lat: Number(loc.latitude), lng: Number(loc.longitude), category: loc.category as LocationCategory, number: i + 1, visited: s.visited });
      }
    });
    return out;
  }, [day.stops]);

  // Straight lines that show the visiting order only; real routes live on the full map.
  const route: MapRoute | null = points.length >= 2 ? { kind: "order", lines: [points.map((p) => [p.lng, p.lat] as [number, number])] } : null;
  const missing = day.stops.length - day.stops.filter((s) => s.location?.latitude != null).length;
  const center = status.data?.center;

  return (
    <Card className="overflow-hidden" data-testid="day-map">
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
        <h3 className="text-sm font-semibold text-navy-900">Day {day.index} on the map</h3>
        <Link href={`/trips/${tripId}/map?day=${day.id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-navy-700 hover:underline">
          <MapIcon className="h-3.5 w-3.5" /> Full map and routes
        </Link>
      </div>
      <div className={tall ? "relative h-[58vh] min-h-72 border-y border-line bg-navy-50" : "relative h-72 border-y border-line bg-navy-50"}>
        {points.length === 0 && !center ? (
          <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted">Add a place with a location to an activity to see this day on the map.</div>
        ) : (
          <TripMap
            points={points}
            selectedId={selectedLocationId}
            onSelect={onSelect}
            route={route}
            fitKey={`${day.id}|${points.map((p) => p.id).join(",")}`}
            initialView={center ? { lat: center.latitude, lng: center.longitude, zoom: center.zoom } : null}
            className="h-full w-full"
          />
        )}
      </div>
      <p className="px-4 py-2.5 text-xs text-muted">
        {points.length >= 2 && "Lines show the order only, not a route. "}
        {missing > 0 && `${missing} ${missing === 1 ? "activity has" : "activities have"} no location yet.`}
        {points.length < 2 && missing === 0 && day.stops.length > 0 && "Numbers follow the order of your day."}
      </p>
    </Card>
  );
}
