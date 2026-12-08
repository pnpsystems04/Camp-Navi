/**
 * Authentic OpenStreetMap raster basemap tiles used across Camp-Navi.
 *
 * Proxied through the Camp-Navi application server with valid PNP User-Agent
 * credentials to adhere to OpenStreetMap's Tile Usage Policy without 403 blocks.
 */
export const OPENSTREETMAP_TILE_URL = "/tiles/{z}/{x}/{y}.png";
export const OPENSTREETMAP_SUBDOMAINS = "";
export const OPENSTREETMAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

/**
 * High-resolution satellite basemap tiles proxied through the Camp-Navi application server,
 * strictly bounded to the Camp Crame geographic perimeter.
 */
export const SATELLITE_TILE_URL = "/tiles/satellite/{z}/{x}/{y}.jpg";
export const SATELLITE_ATTRIBUTION =
  'Tiles &copy; <a href="https://www.esri.com" target="_blank" rel="noopener noreferrer">Esri</a> &mdash; Source: Esri, Maxar, Earthstar Geographics';

export type MapBasemap = "campus" | "street" | "satellite";

export const DEFAULT_MAP_BASEMAP: MapBasemap = "campus";
export const MAP_BASEMAP_OPTIONS = [
  { value: "campus", label: "Campus", description: "Published public facilities and walkways" },
  { value: "street", label: "Street", description: "Surrounding streets and landmarks" },
  { value: "satellite", label: "Satellite", description: "Aerial imagery with campus features" },
] as const;
