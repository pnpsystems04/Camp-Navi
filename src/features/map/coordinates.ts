import type { LineString, Point, Polygon } from "geojson";

export type LeafletLatLng = [latitude: number, longitude: number];

export function geoJsonPointToLeaflet(
  coordinates: Point["coordinates"],
): LeafletLatLng {
  const [longitude, latitude] = coordinates;
  return [latitude, longitude];
}

export function leafletPointToGeoJson(
  coordinates: LeafletLatLng,
): Point["coordinates"] {
  const [latitude, longitude] = coordinates;
  return [longitude, latitude];
}

export function geoJsonLineToLeaflet(
  coordinates: LineString["coordinates"],
): LeafletLatLng[] {
  return coordinates.map(geoJsonPointToLeaflet);
}

export function geoJsonPolygonToLeaflet(
  coordinates: Polygon["coordinates"],
): LeafletLatLng[][] {
  return coordinates.map((ring) => ring.map(geoJsonPointToLeaflet));
}
