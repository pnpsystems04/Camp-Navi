import type { LineString, Point } from "geojson";
import type { ServiceErrorCode } from "../../contracts/serviceErrors";
import type { AnySafeRouteV2, SafeRouteReasonCode } from "../../contracts/safeRouteV2";
import type { LeafletLatLng } from "../map/coordinates";

export const ROUTE_DEBOUNCE_MS = 850;
export const ROUTE_MOVEMENT_THRESHOLD_M = 8;
export const ROUTE_DEVIATION_THRESHOLD_M = 18;
export const GPS_STALE_AFTER_MS = 15_000;
export const GPS_POOR_ACCURACY_M = 25;

export type GpsFreshness = "waiting" | "fresh" | "stale" | "simulated" | "fallback";

/** Gate fallback, simulation and old/imprecise fixes cannot confirm physical arrival. */
export function canConfirmArrival(source: "initial" | "device" | "fallback" | "simulated", freshness: GpsFreshness, accuracyMeters: number | null, distanceMeters: number | null): boolean {
  return source === "device" && freshness === "fresh"
    && accuracyMeters !== null && Number.isFinite(accuracyMeters) && accuracyMeters >= 0 && accuracyMeters <= GPS_POOR_ACCURACY_M
    && distanceMeters !== null && Number.isFinite(distanceMeters) && distanceMeters >= 0 && distanceMeters <= 30;
}

export interface RouteGuidanceResult {
  positions: LeafletLatLng[];
  route: AnySafeRouteV2;
  snappedStart: LeafletLatLng;
  snappedDestination: LeafletLatLng;
  durationMs: number;
}

export type RouteGuidanceState =
  | { status: "idle"; result: null; errorCode: null; message: null }
  | { status: "waiting" | "routing"; result: RouteGuidanceResult | null; errorCode: null; message: string }
  | { status: "ready"; result: RouteGuidanceResult; errorCode: null; message: null }
  | { status: "off_network" | "no_route" | "map_changed" | "error"; result: null; errorCode: ServiceErrorCode | null; message: string };

export const initialRouteGuidanceState: RouteGuidanceState = {
  status: "idle",
  result: null,
  errorCode: null,
  message: null,
};

type RouteGuidanceFailureState = Extract<
  RouteGuidanceState,
  { status: "off_network" | "no_route" | "map_changed" | "error" }
>;

export function pointToLeaflet(point: Point): LeafletLatLng {
  return [point.coordinates[1], point.coordinates[0]];
}

export function classifyGpsFreshness(
  source: "initial" | "device" | "fallback" | "simulated",
  lastUpdatedAt: number | null,
  now: number,
): GpsFreshness {
  if (source === "simulated") return "simulated";
  if (source === "fallback") return "fallback";
  if (lastUpdatedAt === null) return "waiting";
  return now - lastUpdatedAt > GPS_STALE_AFTER_MS ? "stale" : "fresh";
}

export function haversineMeters(a: LeafletLatLng, b: LeafletLatLng): number {
  const radians = Math.PI / 180;
  const dLat = (b[0] - a[0]) * radians;
  const dLng = (b[1] - a[1]) * radians;
  const lat1 = a[0] * radians;
  const lat2 = b[0] * radians;
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function pointToSegmentMeters(point: LeafletLatLng, a: LeafletLatLng, b: LeafletLatLng): number {
  const latitudeScale = 111_320;
  const longitudeScale = latitudeScale * Math.cos(point[0] * Math.PI / 180);
  const ax = (a[1] - point[1]) * longitudeScale;
  const ay = (a[0] - point[0]) * latitudeScale;
  const bx = (b[1] - point[1]) * longitudeScale;
  const by = (b[0] - point[0]) * latitudeScale;
  const dx = bx - ax;
  const dy = by - ay;
  const denominator = dx * dx + dy * dy;
  const t = denominator === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / denominator));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

export function distanceFromRouteMeters(point: LeafletLatLng, route: LeafletLatLng[]): number {
  if (route.length === 0) return Number.POSITIVE_INFINITY;
  if (route.length === 1) return haversineMeters(point, route[0]);
  let nearest = Number.POSITIVE_INFINITY;
  for (let index = 1; index < route.length; index += 1) {
    nearest = Math.min(nearest, pointToSegmentMeters(point, route[index - 1], route[index]));
  }
  return nearest;
}

export function shouldRequestRoute({
  current,
  lastRequested,
  route,
  accuracy,
}: {
  current: LeafletLatLng;
  lastRequested: LeafletLatLng | null;
  route: LeafletLatLng[];
  accuracy: number | null;
}): boolean {
  if (!lastRequested) return true;
  const movement = haversineMeters(current, lastRequested);
  const movementThreshold = Math.max(
    ROUTE_MOVEMENT_THRESHOLD_M,
    Math.min(GPS_POOR_ACCURACY_M, accuracy ?? 0),
  );
  return movement >= movementThreshold
    || (
      movement >= 3
      && distanceFromRouteMeters(current, route) >= ROUTE_DEVIATION_THRESHOLD_M
    );
}

export function classifyRouteFailure(code: ServiceErrorCode | null, fallback: string): RouteGuidanceFailureState {
  if (code === "SNAP_TOO_FAR" || code === "NO_SAFE_SNAP" || code === "OUTSIDE_ACTIVE_MAP") {
    return { status: "off_network", result: null, errorCode: code, message: fallback };
  }
  if (code === "NO_SAFE_ROUTE" || code === "NO_USABLE_NETWORK" || code === "NO_ACCESSIBLE_ENTRANCE") {
    return { status: "no_route", result: null, errorCode: code, message: fallback };
  }
  if (code === "MAP_VERSION_CHANGED") {
    return { status: "map_changed", result: null, errorCode: code, message: fallback };
  }
  return { status: "error", result: null, errorCode: code, message: fallback };
}

export function reasonLabel(reason: SafeRouteReasonCode): string {
  if (reason === "SAME_EDGE") return "Direct route on the same pathway";
  if (reason === "SAME_NODE") return "Both points use the same network junction";
  return "Shortest restriction-safe network route";
}

function normalizeBearingDelta(delta: number): number {
  return ((delta + 540) % 360) - 180;
}

function bearingBetween(a: LeafletLatLng, b: LeafletLatLng): number {
  const radians = Math.PI / 180;
  const latitudeA = a[0] * radians;
  const latitudeB = b[0] * radians;
  const longitudeDelta = (b[1] - a[1]) * radians;
  return (Math.atan2(
    Math.sin(longitudeDelta) * Math.cos(latitudeB),
    Math.cos(latitudeA) * Math.sin(latitudeB)
      - Math.sin(latitudeA) * Math.cos(latitudeB) * Math.cos(longitudeDelta),
  ) * 180 / Math.PI + 360) % 360;
}

function cardinalDirection(bearing: number): string {
  return ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][
    Math.round(bearing / 45) % 8
  ];
}

function formatRouteDistance(distanceMeters: number): string {
  if (distanceMeters < 1_000) return `${Math.max(1, Math.round(distanceMeters))} m`;
  return `${(distanceMeters / 1_000).toFixed(1)} km`;
}

function turnInstruction(delta: number): string {
  if (Math.abs(delta) >= 150) return "Make a U-turn";
  return delta < 0 ? "Turn left" : "Turn right";
}

export interface CampusLandmark {
  name: string;
  position: LeafletLatLng;
}

export const CAMP_LANDMARKS: CampusLandmark[] = [
  { name: "PNP Gymnasium", position: [14.6085, 121.0535] },
  { name: "Transformation Oval", position: [14.6078, 121.0530] },
  { name: "NHQ Flagpole", position: [14.6088, 121.0520] },
  { name: "St. Joseph Chapel", position: [14.6065, 121.0540] },
  { name: "Gate 2 Sentry Post", position: [14.610426, 121.053093] },
  { name: "Camp Crame Multi-Purpose Center", position: [14.6070, 121.0525] },
  { name: "PNP Health Service", position: [14.6080, 121.0545] },
];

export function findNearestLandmark(point: LeafletLatLng, maxDistanceM = 50): string | null {
  let closest: string | null = null;
  let minDistance = maxDistanceM;
  for (const landmark of CAMP_LANDMARKS) {
    const dist = haversineMeters(point, landmark.position);
    if (dist < minDistance) {
      minDistance = dist;
      closest = landmark.name;
    }
  }
  return closest;
}

/** Converts calculated route geometry into concise civilian turn-by-turn guidance with landmark references. */
export function createRouteSteps(
  route: LeafletLatLng[],
  destinationName?: string,
): string[] {
  const points = route.filter((point, index) => index === 0 || haversineMeters(route[index - 1], point) >= 0.5);
  if (points.length < 2) {
    return [destinationName ? `You have arrived at ${destinationName}.` : "You have arrived at your destination."];
  }

  const segments = points.slice(1).map((point, index) => ({
    bearing: bearingBetween(points[index], point),
    distance: haversineMeters(points[index], point),
  }));
  const legs: { bearing: number; distance: number; turnDelta: number | null; turnPoint: LeafletLatLng | null }[] = [];
  let currentBearing = segments[0].bearing;
  let currentDistance = segments[0].distance;
  let currentTurnDelta: number | null = null;
  let currentTurnPoint: LeafletLatLng | null = null;

  for (let i = 1; i < segments.length; i += 1) {
    const segment = segments[i];
    const turnDelta = normalizeBearingDelta(segment.bearing - currentBearing);
    if (Math.abs(turnDelta) >= 28) {
      legs.push({ bearing: currentBearing, distance: currentDistance, turnDelta: currentTurnDelta, turnPoint: currentTurnPoint });
      currentBearing = segment.bearing;
      currentDistance = segment.distance;
      currentTurnDelta = turnDelta;
      currentTurnPoint = points[i];
    } else {
      currentDistance += segment.distance;
    }
  }
  legs.push({ bearing: currentBearing, distance: currentDistance, turnDelta: currentTurnDelta, turnPoint: currentTurnPoint });

  const steps = legs.map((leg, index) => {
    const distance = formatRouteDistance(leg.distance);
    if (index === 0) return `Start by heading ${cardinalDirection(leg.bearing)} for ${distance}.`;
    const landmark = leg.turnPoint ? findNearestLandmark(leg.turnPoint) : null;
    const turn = turnInstruction(leg.turnDelta ?? 0);
    if (landmark) {
      return `${turn} past the ${landmark} and continue for ${distance}.`;
    }
    return `${turn} onto the next approved route segment and continue for ${distance}.`;
  });
  steps.push(`Arrive at ${destinationName ?? "your destination"}.`);
  return steps;
}

export function lineStringToLeaflet(line: LineString): LeafletLatLng[] {
  return line.coordinates.map(([longitude, latitude]) => [latitude, longitude]);
}

export function percentile95(samples: number[]): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

/** Validates whether coordinates fall within the general PNP Camp Crame perimeter envelope. */
export function isCoordinateWithinCampBounds(coords: LeafletLatLng): boolean {
  const [lat, lng] = coords;
  return lat >= 14.6040 && lat <= 14.6125 && lng >= 121.0490 && lng <= 121.0580;
}
