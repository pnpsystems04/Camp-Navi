import type { CampusAlignmentV1, CanvasPoint, GeographicPoint } from "../../contracts/campusAlignmentV1";
import type { MapLayoutBounds } from "../../contracts/mapLayoutV1";
import type { MapDraftLayoutV1 } from "../../contracts/mapPublicationV1";

const METERS_PER_DEGREE = 111_320;
const RAD = Math.PI / 180;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function keys(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).length === allowed.length && allowed.every((key) => key in value);
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function geographic(value: unknown): value is GeographicPoint {
  return record(value) && keys(value, ["lat", "lng"])
    && finite(value.lat) && Math.abs(value.lat) <= 85
    && finite(value.lng) && Math.abs(value.lng) <= 180;
}

/** Reject untrusted metadata rather than normalizing invalid or private fields away. */
export function parseCampusAlignment(value: unknown): CampusAlignmentV1 {
  if (!record(value) || !keys(value, ["version", "canvasW", "canvasH", "georef"])
    || value.version !== 1
    || !finite(value.canvasW) || value.canvasW < 100 || value.canvasW > 5000
    || !finite(value.canvasH) || value.canvasH < 100 || value.canvasH > 5000
    || !record(value.georef) || !keys(value.georef, ["anchor", "metersPerUnit", "bearingDeg"])
    || !geographic(value.georef.anchor)
    || !finite(value.georef.metersPerUnit) || value.georef.metersPerUnit <= 0
    || Math.max(value.canvasW, value.canvasH) * value.georef.metersPerUnit > 20_000
    || !finite(value.georef.bearingDeg) || value.georef.bearingDeg < 0 || value.georef.bearingDeg >= 360) {
    throw new RangeError("Campus alignment must contain valid canvas dimensions, anchor, scale, and bearing.");
  }
  const g = { anchor: value.georef.anchor, metersPerUnit: value.georef.metersPerUnit, bearingDeg: value.georef.bearingDeg };
  const r = g.bearingDeg * RAD;
  const halfE = value.canvasW * g.metersPerUnit / 2;
  const halfN = value.canvasH * g.metersPerUnit / 2;
  const latExtent = (halfE * Math.abs(Math.sin(r)) + halfN * Math.abs(Math.cos(r))) / METERS_PER_DEGREE;
  const lngExtent = (halfE * Math.abs(Math.cos(r)) + halfN * Math.abs(Math.sin(r))) / (METERS_PER_DEGREE * Math.cos(g.anchor.lat * RAD));
  if (Math.abs(g.anchor.lat) + latExtent > 85 || Math.abs(g.anchor.lng) + lngExtent > 180) {
    throw new RangeError("Campus alignment extends beyond supported geographic limits.");
  }
  return {
    version: 1, canvasW: value.canvasW, canvasH: value.canvasH,
    georef: { anchor: { ...g.anchor }, metersPerUnit: g.metersPerUnit, bearingDeg: g.bearingDeg },
  };
}

export function canvasToLatLng(point: CanvasPoint, frame: CampusAlignmentV1): GeographicPoint {
  const { canvasW, canvasH, georef: g } = parseCampusAlignment(frame);
  if (!finite(point.x) || !finite(point.y)) throw new RangeError("Canvas coordinates must be finite.");
  const e = (point.x - canvasW / 2) * g.metersPerUnit;
  const n = (canvasH / 2 - point.y) * g.metersPerUnit;
  const r = g.bearingDeg * RAD;
  return {
    lat: g.anchor.lat + (-e * Math.sin(r) + n * Math.cos(r)) / METERS_PER_DEGREE,
    lng: g.anchor.lng + (e * Math.cos(r) + n * Math.sin(r)) / (METERS_PER_DEGREE * Math.cos(g.anchor.lat * RAD)),
  };
}

export function latLngToCanvas(point: GeographicPoint, frame: CampusAlignmentV1): CanvasPoint {
  const { canvasW, canvasH, georef: g } = parseCampusAlignment(frame);
  if (!geographic(point)) throw new RangeError("Geographic coordinates must be finite and inside supported map limits.");
  const n = (point.lat - g.anchor.lat) * METERS_PER_DEGREE;
  const e = (point.lng - g.anchor.lng) * METERS_PER_DEGREE * Math.cos(g.anchor.lat * RAD);
  const r = g.bearingDeg * RAD;
  return {
    x: canvasW / 2 + (e * Math.cos(r) - n * Math.sin(r)) / g.metersPerUnit,
    y: canvasH / 2 - (e * Math.sin(r) + n * Math.cos(r)) / g.metersPerUnit,
  };
}

/** Corner order: top left, top right, bottom right, bottom left. */
export function campusCanvasCorners(frame: CampusAlignmentV1): GeographicPoint[] {
  return [{ x: 0, y: 0 }, { x: frame.canvasW, y: 0 },
    { x: frame.canvasW, y: frame.canvasH }, { x: 0, y: frame.canvasH }]
    .map((point) => canvasToLatLng(point, frame));
}

export function campusAlignmentBounds(frame: CampusAlignmentV1): MapLayoutBounds {
  const corners = campusCanvasCorners(frame);
  if (!corners.every(geographic)) throw new RangeError("Campus alignment extends beyond supported map limits.");
  return {
    south_west: [Math.min(...corners.map((p) => p.lat)), Math.min(...corners.map((p) => p.lng))],
    north_east: [Math.max(...corners.map((p) => p.lat)), Math.max(...corners.map((p) => p.lng))],
  };
}

/** Seeds an unrotated frame from a legacy geographic envelope without altering geometry. */
export function alignmentFromBounds(bounds: MapLayoutBounds, canvasW = 1200): CampusAlignmentV1 {
  const [south, west] = bounds.south_west;
  const [north, east] = bounds.north_east;
  if (!geographic({ lat: south, lng: west }) || !geographic({ lat: north, lng: east }) || north <= south || east <= west) {
    throw new RangeError("Campus alignment needs ordered geographic bounds.");
  }
  const lat = (south + north) / 2;
  const metersPerUnit = (east - west) * METERS_PER_DEGREE * Math.cos(lat * RAD) / canvasW;
  return parseCampusAlignment({
    version: 1, canvasW, canvasH: (north - south) * METERS_PER_DEGREE / metersPerUnit,
    georef: { anchor: { lat, lng: (east + west) / 2 }, metersPerUnit, bearingDeg: 0 },
  });
}

/** Two canvas control points and their surveyed matches determine one similarity transform. */
export function calibrateFromControlPoints(
  frame: CampusAlignmentV1,
  canvas: [CanvasPoint, CanvasPoint],
  surveyed: [GeographicPoint, GeographicPoint],
): CampusAlignmentV1 {
  parseCampusAlignment(frame);
  if (!canvas.every((p) => finite(p.x) && finite(p.y)) || !surveyed.every(geographic)) {
    throw new RangeError("Calibration control points must be finite.");
  }
  const dx = canvas[1].x - canvas[0].x;
  const dn = canvas[0].y - canvas[1].y;
  if (Math.hypot(dx, dn) < 1e-6) throw new RangeError("Choose two distinct canvas control points.");
  const midpoint = { lat: (surveyed[0].lat + surveyed[1].lat) / 2, lng: (surveyed[0].lng + surveyed[1].lng) / 2 };
  let result = { ...frame, georef: { ...frame.georef, anchor: midpoint } };
  for (let iteration = 0; iteration < 8; iteration++) {
    const east = (surveyed[1].lng - surveyed[0].lng) * METERS_PER_DEGREE * Math.cos(result.georef.anchor.lat * RAD);
    const north = (surveyed[1].lat - surveyed[0].lat) * METERS_PER_DEGREE;
    if (Math.hypot(east, north) < 1e-6) throw new RangeError("Choose two distinct surveyed control points.");
    const bearingDeg = ((Math.atan2(east, north) - Math.atan2(dx, dn)) / RAD + 720) % 360;
    const metersPerUnit = Math.hypot(east, north) / Math.hypot(dx, dn);
    const r = bearingDeg * RAD;
    const e = ((canvas[0].x + canvas[1].x) / 2 - frame.canvasW / 2) * metersPerUnit;
    const n = (frame.canvasH / 2 - (canvas[0].y + canvas[1].y) / 2) * metersPerUnit;
    result = parseCampusAlignment({ ...frame, georef: {
      metersPerUnit, bearingDeg,
      anchor: {
        lat: midpoint.lat - (-e * Math.sin(r) + n * Math.cos(r)) / METERS_PER_DEGREE,
        lng: midpoint.lng - (e * Math.cos(r) + n * Math.sin(r)) / (METERS_PER_DEGREE * Math.cos(result.georef.anchor.lat * RAD)),
      },
    } });
  }
  campusAlignmentBounds(result);
  return result;
}

/** A geographic draft is reprojected as a whole; authored canvas coordinates stay fixed. */
export function reprojectDraftLayout(
  layout: MapDraftLayoutV1,
  from: CampusAlignmentV1,
  to: CampusAlignmentV1,
): MapDraftLayoutV1 {
  const project = ([lng, lat]: number[]): number[] => {
    const point = canvasToLatLng(latLngToCanvas({ lat, lng }, from), to);
    if (!geographic(point)) throw new RangeError("Realigned draft exceeds supported geographic limits.");
    return [point.lng, point.lat];
  };
  return {
    ...layout, alignment: parseCampusAlignment(to), bounds: campusAlignmentBounds(to),
    locations: layout.locations.map((feature) => ({ ...feature,
      geometry: { ...feature.geometry, coordinates: project(feature.geometry.coordinates) } })),
    pathways: layout.pathways.map((feature) => ({ ...feature,
      geometry: { ...feature.geometry, coordinates: feature.geometry.coordinates.map(project) } })),
    facility_buildings: layout.facility_buildings.map((feature) => ({ ...feature,
      geometry: { ...feature.geometry, coordinates: feature.geometry.coordinates.map((ring) => ring.map(project)) } })),
    restricted_zones: layout.restricted_zones.map((feature) => ({ ...feature,
      geometry: { ...feature.geometry, coordinates: feature.geometry.coordinates.map((ring) => ring.map(project)) } })),
  };
}
