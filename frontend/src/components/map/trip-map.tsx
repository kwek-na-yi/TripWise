"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import type * as ML from "maplibre-gl";
import { BedDouble, Coffee, Drama, Landmark, MapPin, ShoppingBag, Store, Train, UtensilsCrossed } from "lucide-react";
import { useEffect, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getMapStyle } from "@/lib/map-provider";
import type { LocationCategory } from "@/lib/types";

/** Six marker groups people recognise at a glance; each saved category belongs to one. */
export const MARKER_GROUPS = {
  food: { label: "Food & drink", color: "#c2410c", icon: UtensilsCrossed },
  sights: { label: "Sights", color: "#1d4ed8", icon: Landmark },
  shopping: { label: "Shopping", color: "#0f766e", icon: ShoppingBag },
  stay: { label: "Stay", color: "#15803d", icon: BedDouble },
  transport: { label: "Transport", color: "#475569", icon: Train },
  other: { label: "Other", color: "#7c3aed", icon: MapPin },
} as const;
export type MarkerGroup = keyof typeof MARKER_GROUPS;

export const CATEGORY_GROUP: Record<LocationCategory, MarkerGroup> = {
  RESTAURANT: "food",
  CAFE: "food",
  NIGHT_MARKET: "food",
  ATTRACTION: "sights",
  ENTERTAINMENT: "sights",
  SHOPPING: "shopping",
  ACCOMMODATION: "stay",
  TRANSPORT: "transport",
  OTHER: "other",
};

export const PLACE_META: Record<LocationCategory, { label: string; icon: typeof MapPin }> = {
  ATTRACTION: { label: "Attraction", icon: Landmark },
  RESTAURANT: { label: "Restaurant", icon: UtensilsCrossed },
  CAFE: { label: "Cafe", icon: Coffee },
  NIGHT_MARKET: { label: "Night market", icon: Store },
  SHOPPING: { label: "Shopping", icon: ShoppingBag },
  ENTERTAINMENT: { label: "Entertainment", icon: Drama },
  ACCOMMODATION: { label: "Accommodation", icon: BedDouble },
  TRANSPORT: { label: "Transport hub", icon: Train },
  OTHER: { label: "Other", icon: MapPin },
};

export interface MapPoint {
  id: number;
  name: string;
  lat: number;
  lng: number;
  category: LocationCategory;
  /** Position in a day's itinerary; when set, markers are numbered and never clustered. */
  number?: number;
  visited?: boolean;
  approximate?: boolean;
}

export interface MapRoute {
  /** "provider" = a real route from the routing service; "order" = straight lines showing order only. */
  kind: "provider" | "order";
  lines: [number, number][][]; // [lng, lat]
}

const iconSvg: Record<string, string> = {};
function svgFor(cat: LocationCategory, size: number) {
  const k = `${cat}-${size}`;
  if (!iconSvg[k]) {
    const Icon = PLACE_META[cat]?.icon ?? MapPin;
    iconSvg[k] = renderToStaticMarkup(<Icon width={size} height={size} color="#ffffff" strokeWidth={2.25} />);
  }
  return iconSvg[k];
}

function markerKey(p: MapPoint, sel: number | null) {
  return `p${p.id}-${p.id === sel ? "s" : "n"}-${p.number ?? ""}-${p.visited ? 1 : 0}-${p.lat},${p.lng}`;
}

function pointEl(p: MapPoint, selected: boolean, onClick: () => void) {
  const color = MARKER_GROUPS[CATEGORY_GROUP[p.category] ?? "other"].color;
  const size = selected ? 42 : 34;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "tw-marker";
  b.setAttribute("aria-label", `${p.number ? `Stop ${p.number}: ` : ""}${p.name}${p.approximate ? " (approximate location)" : ""}`);
  b.setAttribute("aria-pressed", String(selected));
  b.dataset.placeId = String(p.id);
  b.title = p.name;
  b.style.cssText = `width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:${selected ? 3 : 2}px ${p.approximate ? "dashed" : "solid"} #fff;box-shadow:0 0 0 ${selected ? 3 : 0}px #0b1a33, 0 4px 12px rgba(11,26,51,.35);display:flex;align-items:center;justify-content:center;cursor:pointer;color:#fff;font:700 ${selected ? 16 : 14}px/1 system-ui,sans-serif;padding:0;${p.visited ? "opacity:.55;" : ""}`;
  b.innerHTML = p.number ? String(p.number) : svgFor(p.category, selected ? 19 : 16);
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

function clusterEl(count: number, onClick: () => void) {
  const size = count < 10 ? 38 : count < 50 ? 46 : 54;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "tw-marker";
  b.setAttribute("aria-label", `${count} places here. Zoom in`);
  b.style.cssText = `width:${size}px;height:${size}px;border-radius:9999px;background:#0b1a33;color:#fff;border:3px solid rgba(255,255,255,.9);box-shadow:0 0 0 4px rgba(11,26,51,.18),0 4px 12px rgba(11,26,51,.3);font:700 14px/1 system-ui,sans-serif;cursor:pointer;padding:0`;
  b.textContent = String(count);
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

/**
 * The trip map (MapLibre GL). Interactive: pan, zoom, rotate, current location, clustering,
 * numbered day stops, real routes when the provider returns one, and a draggable pin for
 * confirming or placing a location.
 */
export function TripMap({
  points,
  selectedId,
  onSelect,
  route,
  draft,
  onDraftMove,
  picking = false,
  onPick,
  fitKey,
  initialView,
  extraAttribution,
  className,
}: {
  points: MapPoint[];
  selectedId: number | null;
  onSelect: (id: number | null) => void;
  route?: MapRoute | null;
  draft?: { lat: number; lng: number } | null;
  onDraftMove?: (lat: number, lng: number) => void;
  picking?: boolean;
  onPick?: (lat: number, lng: number) => void;
  /** Changing this re-fits the view to the current points. */
  fitKey?: string;
  /** Where to open before any places exist (e.g. the destination). Defaults to a world view. */
  initialView?: { lat: number; lng: number; zoom: number } | null;
  /** Extra attribution HTML for data providers used on the page (e.g. Geoapify search and routes). Read once, on load. */
  extraAttribution?: string;
  className?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const lib = useRef<typeof ML | null>(null);
  const map = useRef<ML.Map | null>(null);
  const markers = useRef(new Map<string, ML.Marker>());
  const draftMarker = useRef<ML.Marker | null>(null);
  const ready = useRef(false);
  const clustered = useRef(true);
  const state = useRef({ points, selectedId, onSelect, onDraftMove, picking, onPick });
  const initialRef = useRef(initialView);
  const extraAttributionRef = useRef(extraAttribution);
  useEffect(() => {
    state.current = { points, selectedId, onSelect, onDraftMove, picking, onPick };
  });

  // Rebuild HTML markers for what is visible (clusters or single places).
  const sync = useRef<() => void>(() => {});
  useEffect(() => {
    sync.current = () => {
      const m = map.current;
      const L = lib.current;
      if (!m || !L || !ready.current || !m.getSource("places")) return;
      const { points: pts, selectedId: sel } = state.current;
      const next = new Map<string, ML.Marker>();
      // querySourceFeatures can return the same feature more than once (it may span tile boundaries),
      // so reuse a marker already placed in this pass; otherwise the first copy is orphaned on the map.
      const add = (key: string, make: () => ML.Marker) => {
        if (!next.has(key)) next.set(key, markers.current.get(key) ?? make());
      };
      const byId = new Map(pts.map((p) => [p.id, p]));
      if (!clustered.current) {
        // Numbered day views are never clustered: draw every stop.
        for (const p of pts) add(markerKey(p, sel), () => new L.Marker({ element: pointEl(p, p.id === sel, () => state.current.onSelect(p.id)) }).setLngLat([p.lng, p.lat]).addTo(m));
      } else {
        for (const f of m.querySourceFeatures("places")) {
          const props = f.properties as Record<string, unknown>;
          const coords = (f.geometry as GeoJSON.Point).coordinates as [number, number];
          if (props.cluster) {
            const cid = Number(props.cluster_id);
            add(`c${cid}-${props.point_count}`, () =>
              new L.Marker({
                element: clusterEl(Number(props.point_count), () => {
                  (m.getSource("places") as ML.GeoJSONSource).getClusterExpansionZoom(cid).then((z) => m.easeTo({ center: coords, zoom: z + 0.5 }));
                }),
              })
                .setLngLat(coords)
                .addTo(m),
            );
          } else {
            const p = byId.get(Number(props.id));
            if (p) add(markerKey(p, sel), () => new L.Marker({ element: pointEl(p, p.id === sel, () => state.current.onSelect(p.id)) }).setLngLat([p.lng, p.lat]).addTo(m));
          }
        }
      }
      for (const [k, mk] of markers.current) if (!next.has(k)) mk.remove();
      markers.current = next;
    };
  });

  // Create the map once.
  useEffect(() => {
    let cancelled = false;
    const mounted = markers.current;
    import("maplibre-gl").then((mod) => {
      if (cancelled || !el.current || map.current) return;
      const L = ((mod as unknown as { default?: typeof ML }).default ?? mod) as typeof ML;
      lib.current = L;
      const { style, attribution } = getMapStyle();
      const start = initialRef.current;
      const m = new L.Map({ container: el.current, style, center: start ? [start.lng, start.lat] : [10, 20], zoom: start ? start.zoom : 1.5, attributionControl: false });
      m.addControl(new L.NavigationControl({ visualizePitch: false }), "top-right");
      m.addControl(new L.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: false, showAccuracyCircle: true }), "top-right");
      m.addControl(new L.ScaleControl({ unit: "metric" }), "bottom-left");
      m.addControl(new L.AttributionControl({ compact: true, customAttribution: [attribution, extraAttributionRef.current].filter((a): a is string => !!a) }), "bottom-right");
      m.on("load", () => {
        m.addSource("route", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
        m.addLayer({ id: "route-casing", type: "line", source: "route", filter: ["==", ["get", "kind"], "provider"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#ffffff", "line-width": 8, "line-opacity": 0.9 } });
        m.addLayer({ id: "route-line", type: "line", source: "route", filter: ["==", ["get", "kind"], "provider"], layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#1d4ed8", "line-width": 5 } });
        m.addLayer({ id: "order-line", type: "line", source: "route", filter: ["==", ["get", "kind"], "order"], paint: { "line-color": "#0b1a33", "line-width": 2.5, "line-dasharray": [2, 2], "line-opacity": 0.75 } });
        ready.current = true;
        el.current?.dispatchEvent(new Event("tw-map-ready"));
      });
      m.on("render", () => sync.current());
      m.on("click", (e) => {
        if (state.current.picking) state.current.onPick?.(e.lngLat.lat, e.lngLat.lng);
        else state.current.onSelect(null);
      });
      map.current = m;
    });
    return () => {
      cancelled = true;
      for (const mk of mounted.values()) mk.remove();
      mounted.clear();
      map.current?.remove();
      map.current = null;
      ready.current = false;
    };
  }, []);

  // Data: places (clustered unless numbered) and the route.
  useEffect(() => {
    const apply = () => {
      const m = map.current;
      if (!m || !ready.current) return;
      const numbered = points.some((p) => p.number != null);
      const data: GeoJSON.FeatureCollection = {
        type: "FeatureCollection",
        features: points.map((p) => ({ type: "Feature", properties: { id: p.id }, geometry: { type: "Point", coordinates: [p.lng, p.lat] } })),
      };
      // Clustering is a source option, so rebuild the source when switching views.
      const src = m.getSource("places") as ML.GeoJSONSource | undefined;
      if (src && clustered.current === !numbered) src.setData(data);
      else {
        if (m.getLayer("places-hit")) m.removeLayer("places-hit");
        if (src) m.removeSource("places");
        m.addSource("places", { type: "geojson", data, cluster: !numbered, clusterRadius: 46, clusterMaxZoom: 14 });
        // An invisible layer so MapLibre loads the source; markers are HTML buttons (keyboard accessible).
        m.addLayer({ id: "places-hit", type: "circle", source: "places", paint: { "circle-radius": 1, "circle-opacity": 0 } }, "route-casing");
        clustered.current = !numbered;
      }
      (m.getSource("route") as ML.GeoJSONSource | undefined)?.setData({
        type: "FeatureCollection",
        features: route ? [{ type: "Feature", properties: { kind: route.kind }, geometry: { type: "MultiLineString", coordinates: route.lines } }] : [],
      });
      m.triggerRepaint();
      sync.current();
    };
    apply();
    const node = el.current;
    node?.addEventListener("tw-map-ready", apply);
    return () => node?.removeEventListener("tw-map-ready", apply);
  }, [points, route, selectedId]);

  // Fit to the visible places when the view changes.
  useEffect(() => {
    const fit = () => {
      const m = map.current;
      const L = lib.current;
      if (!m || !L || !ready.current) return;
      const coords = state.current.points.map((p) => [p.lng, p.lat] as [number, number]);
      if (!coords.length) return;
      if (coords.length === 1) {
        m.easeTo({ center: coords[0], zoom: Math.max(m.getZoom(), 15) });
        return;
      }
      const b = new L.LngLatBounds(coords[0], coords[0]);
      coords.forEach((c) => b.extend(c));
      m.fitBounds(b, { padding: 60, maxZoom: 15, duration: 500 });
    };
    fit();
    const node = el.current;
    node?.addEventListener("tw-map-ready", fit);
    return () => node?.removeEventListener("tw-map-ready", fit);
  }, [fitKey]);

  // Centre on the selected place.
  useEffect(() => {
    const p = state.current.points.find((x) => x.id === selectedId);
    if (p && map.current) map.current.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.current.getZoom(), 15), duration: 500 });
  }, [selectedId]);

  // Draggable confirmation pin.
  useEffect(() => {
    const place = () => {
      const m = map.current;
      const L = lib.current;
      if (!m || !L) return;
      if (!draft) {
        draftMarker.current?.remove();
        draftMarker.current = null;
        return;
      }
      if (!draftMarker.current) {
        const mk = new L.Marker({ color: "#dc2626", draggable: true }).setLngLat([draft.lng, draft.lat]).addTo(m);
        mk.getElement().setAttribute("aria-label", "New place pin. Drag to adjust");
        mk.on("dragend", () => {
          const ll = mk.getLngLat();
          state.current.onDraftMove?.(ll.lat, ll.lng);
        });
        draftMarker.current = mk;
        m.easeTo({ center: [draft.lng, draft.lat], zoom: Math.max(m.getZoom(), 16), duration: 500 });
      } else {
        const cur = draftMarker.current.getLngLat();
        if (Math.abs(cur.lat - draft.lat) > 1e-7 || Math.abs(cur.lng - draft.lng) > 1e-7) {
          // A different place was chosen (a drag has already moved the pin itself).
          draftMarker.current.setLngLat([draft.lng, draft.lat]);
          m.easeTo({ center: [draft.lng, draft.lat], zoom: Math.max(m.getZoom(), 16), duration: 500 });
        }
      }
    };
    place();
    const node = el.current;
    node?.addEventListener("tw-map-ready", place);
    return () => node?.removeEventListener("tw-map-ready", place);
  }, [draft]);

  useEffect(() => {
    const c = map.current?.getCanvas();
    if (c) c.style.cursor = picking ? "crosshair" : "";
  }, [picking]);

  return <div ref={el} className={className} role="region" aria-label="Interactive trip map" data-testid="trip-map" />;
}
