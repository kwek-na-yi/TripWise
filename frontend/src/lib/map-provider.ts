/**
 * Map tile provider abstraction. The default is OpenStreetMap's public tiles:
 * free, keyless, and attribution-required. Point NEXT_PUBLIC_MAP_TILE_URL at
 * another XYZ tile server (self-hosted, MapTiler, Stadia…) to switch providers
 * without code changes. Never put secret keys here: this runs in the browser.
 */
export interface MapProvider {
  name: string;
  tileUrl: string;
  attribution: string;
  maxZoom: number;
}

export function getMapProvider(): MapProvider {
  const custom = process.env.NEXT_PUBLIC_MAP_TILE_URL;
  if (custom) {
    return {
      name: "custom",
      tileUrl: custom,
      attribution: process.env.NEXT_PUBLIC_MAP_ATTRIBUTION || "Map data © OpenStreetMap contributors",
      maxZoom: 19,
    };
  }
  return {
    name: "openstreetmap",
    tileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  };
}
