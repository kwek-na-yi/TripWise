"use client";

import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
import { BedDouble, Coffee, Drama, Landmark, MapPin, ShoppingBag, Store, Train, UtensilsCrossed } from "lucide-react";
import { useEffect, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { getMapProvider } from "@/lib/map-provider";
import type { LocationCategory, SavedLocation } from "@/lib/types";

export const PLACE_META: Record<LocationCategory, { label: string; color: string; icon: typeof MapPin }> = {
  ATTRACTION: { label: "Attractions", color: "#3d64b0", icon: Landmark },
  RESTAURANT: { label: "Restaurants", color: "#e07b4f", icon: UtensilsCrossed },
  CAFE: { label: "Cafes", color: "#c9962a", icon: Coffee },
  NIGHT_MARKET: { label: "Night markets", color: "#d0668f", icon: Store },
  SHOPPING: { label: "Shopping", color: "#1f9a8a", icon: ShoppingBag },
  ENTERTAINMENT: { label: "Entertainment", color: "#7a5cc9", icon: Drama },
  ACCOMMODATION: { label: "Accommodation", color: "#3f9a3a", icon: BedDouble },
  TRANSPORT: { label: "Transport hubs", color: "#7d786f", icon: Train },
  OTHER: { label: "Other", color: "#9a958c", icon: MapPin },
};

export interface MapLine {
  id: string;
  label: string;
  points: [number, number][];
}

function markerHtml(p: SavedLocation, selected: boolean) {
  const meta = PLACE_META[p.category] ?? PLACE_META.OTHER;
  const Icon = meta.icon;
  const size = selected ? 38 : 30;
  const svg = renderToStaticMarkup(<Icon width={selected ? 18 : 15} height={selected ? 18 : 15} color="#ffffff" strokeWidth={2.25} />);
  return `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${meta.color};border:2px solid #fff;box-shadow:0 4px 12px rgba(17,29,54,.28);display:flex;align-items:center;justify-content:center;${p.visited ? "opacity:.6;" : ""}">${svg}</div>`;
}

export function TripMap({
  places,
  selectedId,
  onSelect,
  onMapClick,
  lines = [],
  picking = false,
  className,
}: {
  places: SavedLocation[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  onMapClick?: (lat: number, lng: number) => void;
  lines?: MapLine[];
  picking?: boolean;
  className?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const L = useRef<typeof Leaflet | null>(null);
  const layer = useRef<Leaflet.LayerGroup | null>(null);
  const lineLayer = useRef<Leaflet.LayerGroup | null>(null);
  const fitted = useRef(false);
  const handlers = useRef({ onSelect, onMapClick, picking });
  useEffect(() => {
    handlers.current = { onSelect, onMapClick, picking };
  });

  // Create the map once (Leaflet touches window, so load it in the browser only).
  useEffect(() => {
    let cancelled = false;
    import("leaflet").then((mod) => {
      if (cancelled || !el.current || map.current) return;
      const leaflet = (mod as unknown as { default?: typeof Leaflet }).default ?? (mod as unknown as typeof Leaflet);
      L.current = leaflet;
      const provider = getMapProvider();
      const m = leaflet.map(el.current, { zoomControl: true, attributionControl: true }).setView([25.04, 121.55], 12);
      leaflet.tileLayer(provider.tileUrl, { attribution: provider.attribution, maxZoom: provider.maxZoom }).addTo(m);
      layer.current = leaflet.layerGroup().addTo(m);
      lineLayer.current = leaflet.layerGroup().addTo(m);
      m.on("click", (e: Leaflet.LeafletMouseEvent) => {
        if (handlers.current.picking) handlers.current.onMapClick?.(e.latlng.lat, e.latlng.lng);
      });
      map.current = m;
      // Trigger the data effects now that the map exists.
      el.current.dispatchEvent(new Event("tw-map-ready"));
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  // Markers
  useEffect(() => {
    const draw = () => {
      const leaflet = L.current;
      const m = map.current;
      if (!leaflet || !m || !layer.current) return;
      layer.current.clearLayers();
      const pts: [number, number][] = [];
      for (const p of places) {
        if (p.latitude == null || p.longitude == null) continue;
        const ll: [number, number] = [Number(p.latitude), Number(p.longitude)];
        pts.push(ll);
        const selected = p.id === selectedId;
        const size = selected ? 38 : 30;
        const marker = leaflet
          .marker(ll, {
            icon: leaflet.divIcon({ html: markerHtml(p, selected), className: "", iconSize: [size, size], iconAnchor: [size / 2, size / 2] }),
            title: p.name,
            keyboard: true,
            zIndexOffset: selected ? 1000 : 0,
          })
          .on("click", () => handlers.current.onSelect(p.id));
        marker.bindTooltip(p.name, { direction: "top", offset: [0, -size / 2] });
        marker.addTo(layer.current);
      }
      if (!fitted.current && pts.length) {
        fitted.current = true;
        if (pts.length === 1) m.setView(pts[0], 15);
        else m.fitBounds(leaflet.latLngBounds(pts), { padding: [40, 40], maxZoom: 15 });
      }
    };
    draw();
    const node = el.current;
    node?.addEventListener("tw-map-ready", draw);
    return () => node?.removeEventListener("tw-map-ready", draw);
  }, [places, selectedId]);

  // Fly to the selected place
  useEffect(() => {
    const p = places.find((x) => x.id === selectedId);
    if (p?.latitude != null && p.longitude != null && map.current) {
      map.current.flyTo([Number(p.latitude), Number(p.longitude)], Math.max(map.current.getZoom(), 15), { duration: 0.6 });
    }
  }, [selectedId, places]);

  // Itinerary order lines: straight segments, explicitly not routes.
  useEffect(() => {
    const draw = () => {
      const leaflet = L.current;
      if (!leaflet || !lineLayer.current) return;
      lineLayer.current.clearLayers();
      for (const line of lines) {
        if (line.points.length < 2) continue;
        leaflet.polyline(line.points, { color: "#223a66", weight: 2, dashArray: "6 6", opacity: 0.8 }).bindTooltip(`${line.label}: stop order (straight lines, not a route)`, { sticky: true }).addTo(lineLayer.current);
        line.points.forEach((pt, i) => {
          leaflet
            .marker(pt, {
              icon: leaflet.divIcon({ html: `<div style="width:18px;height:18px;border-radius:9999px;background:#111d36;color:#fff;font:600 10px/18px system-ui;text-align:center;border:2px solid #fff">${i + 1}</div>`, className: "", iconSize: [18, 18], iconAnchor: [-6, 22] }),
              interactive: false,
            })
            .addTo(lineLayer.current!);
        });
      }
    };
    draw();
    const node = el.current;
    node?.addEventListener("tw-map-ready", draw);
    return () => node?.removeEventListener("tw-map-ready", draw);
  }, [lines]);

  useEffect(() => {
    if (el.current) el.current.style.cursor = picking ? "crosshair" : "";
  }, [picking]);

  return <div ref={el} className={className} role="region" aria-label="Trip map" data-testid="trip-map" />;
}
