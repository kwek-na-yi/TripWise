import type { StyleSpecification } from "maplibre-gl";

/**
 * Map style for MapLibre.
 *
 * * Default: OpenStreetMap's standard raster tiles (free, keyless, attribution required). Fine for
 *   development and light use; see https://operations.osmfoundation.org/policies/tiles/.
 * * NEXT_PUBLIC_GEOAPIFY_MAP_KEY: Geoapify's vector "osm-bright" style. Map tiles are loaded by the
 *   browser, so this must be a **separate Geoapify key restricted to your site's domain** (HTTP
 *   referrer restriction in the Geoapify dashboard). Never reuse the server's GEOAPIFY_API_KEY here.
 * * NEXT_PUBLIC_MAP_STYLE_URL: any other MapLibre style URL.
 */
export function getMapStyle(): { style: string | StyleSpecification; attribution: string; provider: string } {
  const custom = process.env.NEXT_PUBLIC_MAP_STYLE_URL;
  if (custom) return { style: custom, attribution: process.env.NEXT_PUBLIC_MAP_ATTRIBUTION || "", provider: "custom" };
  const geoKey = process.env.NEXT_PUBLIC_GEOAPIFY_MAP_KEY;
  if (geoKey) {
    return {
      style: `https://maps.geoapify.com/v1/styles/osm-bright/style.json?apiKey=${encodeURIComponent(geoKey)}`,
      attribution: '<a href="https://www.geoapify.com/" target="_blank" rel="noopener">Powered by Geoapify</a>',
      provider: "geoapify",
    };
  }
  return {
    style: {
      version: 8,
      sources: {
        osm: {
          type: "raster",
          tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
          tileSize: 256,
          maxzoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
        },
      },
      layers: [{ id: "osm", type: "raster", source: "osm" }],
    },
    attribution: "",
    provider: "openstreetmap",
  };
}
