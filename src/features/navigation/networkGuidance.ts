import { CAMP_CRAME_GEOFENCE_POLYGON } from "../../data";
import { distanceMeters, edgeLength, projectToSegment, publicNetwork, withinCamp } from "../network/graph";
import type { Coordinate, NavigationNetwork, NetworkEdge, NetworkRoute } from "../network/types";

export interface NetworkFix { point: Coordinate; accuracy: number | null; updatedAt: number | null; source?: "device" | "simulated" }
export type LocationQuality = "waiting" | "fresh" | "weak" | "stale" | "simulated";
export type GuidanceMode = "operational" | "simulation";
export const guidanceQualityUsable = (quality: LocationQuality, mode: GuidanceMode = "operational") => quality === "fresh" || (mode === "simulation" && quality === "simulated");
export const GPS_MATCH_DISTANCE_M = 8;
export const GPS_STALE_MS = 15_000;
export interface PathMatch { point: Coordinate; edgeId: string; distanceM: number }
export interface NetworkManeuver { id: string; point: Coordinate; offsetM: number; instruction: string; kind: "start" | "continue" | "left" | "right" | "uturn" | "stop" | "arrival" }

/** An approximate observation can locate the map without qualifying as a walking-route origin. */
export function canDisplayNetworkPosition(fix: NetworkFix | null | undefined, now: number, mode: GuidanceMode = "operational"): fix is NetworkFix {
  return Boolean(fix && fix.point.every(Number.isFinite) && Math.abs(fix.point[0]) <= 180 && Math.abs(fix.point[1]) <= 90
    && fix.accuracy !== null && Number.isFinite(fix.accuracy) && fix.accuracy >= 0
    && fix.updatedAt !== null && Number.isFinite(fix.updatedAt) && fix.updatedAt <= now + 1000 && now - fix.updatedAt <= GPS_STALE_MS
    && (fix.source !== "simulated" || mode === "simulation"));
}

export function locationQuality(fix: NetworkFix | null | undefined, now: number): LocationQuality {
  if (!fix || fix.updatedAt === null) return "waiting";
  if (!fix.point.every(Number.isFinite) || Math.abs(fix.point[0]) > 180 || Math.abs(fix.point[1]) > 90 || fix.accuracy === null || !Number.isFinite(fix.accuracy) || fix.accuracy < 0 || fix.accuracy > 25 || !Number.isFinite(fix.updatedAt) || fix.updatedAt > now + 1000) return "weak";
  if (now - fix.updatedAt > GPS_STALE_MS) return "stale";
  return fix.source === "simulated" ? "simulated" : "fresh";
}

export function matchNetworkPosition(network: NavigationNetwork, fix: NetworkFix, previous?: PathMatch | null, mode: GuidanceMode = "operational"): PathMatch | null {
  if (!fix.point.every(Number.isFinite) || fix.accuracy === null || !Number.isFinite(fix.accuracy) || fix.accuracy < 0 || fix.accuracy > 25 || (fix.source === "simulated" && mode !== "simulation")) return null;
  const edges = publicNetwork(network).edges.filter((edge) => edge.open);
  const candidates: Array<PathMatch & { edge: NetworkEdge }> = [];
  for (const edge of edges) {
    let best: PathMatch | null = null;
    for (let i = 1; i < edge.coordinates.length; i++) {
      const projection = projectToSegment(fix.point, edge.coordinates[i - 1], edge.coordinates[i]);
      if (projection.distance <= GPS_MATCH_DISTANCE_M && (!best || projection.distance < best.distanceM)) best = { point: projection.point, edgeId: edge.id, distanceM: projection.distance };
    }
    if (best) candidates.push({ ...best, edge });
  }
  candidates.sort((a, b) => a.distanceM - b.distanceM);
  const best = candidates[0];
  if (!best) return null;
  const continuous = previous && candidates.find((candidate) => candidate.edgeId === previous.edgeId && candidate.distanceM <= best.distanceM + 2);
  if (continuous) return { point: continuous.point, edgeId: continuous.edgeId, distanceM: continuous.distanceM };
  const rival = candidates.find((candidate) => {
    if (candidate.edgeId === best.edgeId) return false;
    const shared = [best.edge.source, best.edge.target].find((id) => id === candidate.edge.source || id === candidate.edge.target);
    const junction = shared && network.nodes.find((node) => node.id === shared);
    // Two paths meeting somewhere else do not resolve local GPS ambiguity.
    return !junction || distanceMeters(best.point, junction.point) > 8 || distanceMeters(candidate.point, junction.point) > 8;
  });
  if (rival && rival.distanceM - best.distanceM < Math.max(2, Math.min(8, fix.accuracy ?? 25))) return null;
  return { point: best.point, edgeId: best.edgeId, distanceM: best.distanceM };
}

const bearing = (a: Coordinate, b: Coordinate) => Math.atan2((b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180), b[1] - a[1]) * 180 / Math.PI;

export function createNetworkManeuvers(route: NetworkRoute, names: Record<string, string> = {}, edges: readonly NetworkEdge[] = []): NetworkManeuver[] {
  const steps: NetworkManeuver[] = [];
  const routedIds = new Set(route.edgeIds);
  const publicEdges = edges.filter(edge => edge.open && edge.access === "public");
  const routedEdges = publicEdges.filter(edge => routedIds.has(edge.id));
  const hasGpsSplit = route.edgeIds.some(id => /^gps_[a-f0-9]{32}_[ab]$/.test(id));
  const segmentName = (from: Coordinate, to: Coordinate): string | null => {
    const followsSegment = (edge: NetworkEdge) => edge.coordinates.some((end, index) => index > 0
      && projectToSegment(from, edge.coordinates[index - 1], end).distance <= 0.05
      && projectToSegment(to, edge.coordinates[index - 1], end).distance <= 0.05);
    let matches = routedEdges.filter(followsSegment);
    // GPS splitting creates temporary IDs. Recover a label only from the same
    // geometry, never from a merely nearby road or an ambiguous overlap.
    if (!matches.length && hasGpsSplit) matches = publicEdges.filter(followsSegment);
    const labels = new Set(matches.map(edge => {
      const name = edge.name?.trim();
      return name && !/\b(?:proposed|review required)\b|^(?:unnamed|mapped)\b/i.test(name) ? name : null;
    }));
    return labels.size === 1 ? [...labels][0] : null;
  };
  let offset = 0;
  route.legs.forEach((leg, legIndex) => {
    const points = leg.coordinates.filter((p, i) => i === 0 || distanceMeters(leg.coordinates[i - 1], p) > 0.5);
    if (points.length < 2) return;
    const segmentNames = points.slice(1).map((point, index) => segmentName(points[index], point));
    if (!steps.length) steps.push({ id: "start", point: points[0], offsetM: 0, instruction: segmentNames[0] ? `Start on ${segmentNames[0]}.` : route.travelMode === "vehicle" ? "Follow the highlighted vehicle route." : "Follow the highlighted walking route.", kind: "start" });
    for (let i = 1; i < points.length; i++) {
      offset += distanceMeters(points[i - 1], points[i]);
      if (i < points.length - 1) {
        const delta = ((bearing(points[i], points[i + 1]) - bearing(points[i - 1], points[i]) + 540) % 360) - 180;
        const incoming = segmentNames[i - 1], outgoing = segmentNames[i];
        const sameName = incoming?.toLocaleLowerCase() === outgoing?.toLocaleLowerCase();
        if (Math.abs(delta) >= 28) {
          const kind = Math.abs(delta) >= 150 ? "uturn" : delta < 0 ? "left" : "right";
          const instruction = kind === "uturn" ? `Make a U-turn on ${outgoing ?? "the mapped path"}.`
            : outgoing ? `Turn ${kind} ${sameName ? "to stay on" : "onto"} ${outgoing}.` : `Turn ${kind} onto the next mapped path.`;
          steps.push({ id: `${legIndex}-turn-${i}`, point: points[i], offsetM: offset, kind, instruction });
        } else if (!sameName && (incoming || outgoing)) {
          steps.push({ id: `${legIndex}-continue-${i}`, point: points[i], offsetM: offset, kind: "continue", instruction: outgoing ? `Continue onto ${outgoing}.` : route.travelMode === "vehicle" ? "Continue along the mapped vehicle road." : "Continue along the mapped walkway." });
        }
      }
    }
    const destination = names[leg.placeId] ?? (leg.placeId === "@gate" ? "Gate 2" : "your destination");
    const last = legIndex === route.legs.length - 1;
    steps.push({ id: `${legIndex}-${last ? "arrival" : "stop"}`, point: points.at(-1)!, offsetM: offset, kind: last ? "arrival" : "stop", instruction: `${last ? "Arrive at" : "Reach"} ${destination}.` });
  });
  return steps;
}

export function projectOnRoute(point: Coordinate, coordinates: Coordinate[], minOffset = 0, maxOffset = Infinity) {
  // An already-there route is a single entrance point, with zero progress.
  if (coordinates.length === 1 && minOffset <= 0 && maxOffset >= 0) return { point: coordinates[0], offsetM: 0, distanceM: distanceMeters(point, coordinates[0]), segment: 0 };
  let traversed = 0;
  let best: { point: Coordinate; offsetM: number; distanceM: number; segment: number } | null = null;
  for (let i = 1; i < coordinates.length; i++) {
    const length = distanceMeters(coordinates[i - 1], coordinates[i]);
    const projection = projectToSegment(point, coordinates[i - 1], coordinates[i]);
    const offsetM = traversed + length * projection.fraction;
    if (offsetM >= minOffset && offsetM <= maxOffset && (!best || projection.distance < best.distanceM - 0.01)) best = { point: projection.point, offsetM, distanceM: projection.distance, segment: i - 1 };
    traversed += length;
  }
  return best;
}

export function splitRouteProgress(coordinates: Coordinate[], offsetM: number): { completed: Coordinate[]; remaining: Coordinate[] } {
  let length = 0;
  for (let i = 1; i < coordinates.length; i++) {
    const segment = distanceMeters(coordinates[i - 1], coordinates[i]);
    if (length + segment >= offsetM) {
      const fraction = segment ? Math.max(0, Math.min(1, (offsetM - length) / segment)) : 0;
      const point: Coordinate = [coordinates[i - 1][0] + fraction * (coordinates[i][0] - coordinates[i - 1][0]), coordinates[i - 1][1] + fraction * (coordinates[i][1] - coordinates[i - 1][1])];
      return { completed: [...coordinates.slice(0, i), point], remaining: [point, ...coordinates.slice(i)] };
    }
    length += segment;
  }
  return { completed: coordinates, remaining: coordinates.length ? [coordinates.at(-1)!] : [] };
}

export function classifyNetworkBoundary(fix: NetworkFix): "inside" | "uncertain" | "outside" {
  const ring = CAMP_CRAME_GEOFENCE_POLYGON.map(([lat, lng]) => [lng, lat] as Coordinate);
  const distance = Math.min(...ring.map((point, i) => projectToSegment(fix.point, point, ring[(i + 1) % ring.length]).distance));
  if (distance <= Math.max(3, fix.accuracy ?? 25)) return "uncertain";
  return withinCamp(fix.point) ? "inside" : "outside";
}

export interface NetworkProgress {
  offsetM: number; match: PathMatch | null; lastFix: NetworkFix | null;
  deviationCount: number; deviationSince: number | null; outsideCount: number; outsideSince: number | null;
  arrivalCount: number; arrived: boolean; reroutePoint: Coordinate | null; lastRerouteAt: number;
  status: "tracking" | "uncertain" | "off_network" | "outside";
}
export const initialNetworkProgress = (): NetworkProgress => ({ offsetM: 0, match: null, lastFix: null, deviationCount: 0, deviationSince: null, outsideCount: 0, outsideSince: null, arrivalCount: 0, arrived: false, reroutePoint: null, lastRerouteAt: 0, status: "tracking" });

/** One observation advances progress; timers can mark freshness without manufacturing new observations. */
export function advanceNetworkProgress(network: NavigationNetwork, route: NetworkRoute, fix: NetworkFix, previous: NetworkProgress, now: number, mode: GuidanceMode = "operational"): NetworkProgress {
  if (!guidanceQualityUsable(locationQuality(fix, now), mode) || (previous.lastFix?.updatedAt ?? -Infinity) >= fix.updatedAt!) return previous;
  const elapsed = previous.lastFix?.updatedAt == null ? 0 : (fix.updatedAt! - previous.lastFix.updatedAt) / 1000;
  const movement = previous.lastFix ? distanceMeters(previous.lastFix.point, fix.point) : 0;
  if (previous.lastFix && movement > Math.max(35, elapsed * 3.5 + (fix.accuracy ?? 0) * 2)) return { ...previous, status: "uncertain", reroutePoint: null };
  const boundary = classifyNetworkBoundary(fix);
  const outsideCount = boundary === "outside" ? previous.outsideCount + 1 : 0;
  const outsideSince = boundary === "outside" ? previous.outsideSince ?? fix.updatedAt : null;
  const outside = outsideCount >= 2 && now - (outsideSince ?? now) >= 2000;
  const match = matchNetworkPosition(network, fix, previous.match, mode);
  const projection = projectOnRoute(fix.point, route.coordinates);
  const deviated = !projection || projection.distanceM > Math.max(18, fix.accuracy ?? 25);
  const deviationCount = deviated ? previous.deviationCount + 1 : 0;
  const deviationSince = deviated ? previous.deviationSince ?? fix.updatedAt : null;
  const confirmedDeviation = deviationCount >= 2 && now - (deviationSince ?? now) >= 2000;
  const shouldReroute = !outside && confirmedDeviation && match && now - previous.lastRerouteAt >= 10_000;
  const local = projectOnRoute(fix.point, route.coordinates, Math.max(0, previous.offsetM - 8), previous.offsetM + Math.max(30, movement * 2 + 10));
  const offsetM = !outside && match && local && local.distanceM <= Math.max(8, fix.accuracy ?? 0) ? Math.max(previous.offsetM, local.offsetM) : previous.offsetM;
  const remaining = Math.max(0, edgeLength(route.coordinates) - offsetM);
  const nearEnd = Boolean(match && remaining <= 8 && distanceMeters(fix.point, route.coordinates.at(-1)!) <= Math.max(5, Math.min(10, fix.accuracy ?? 25)));
  const arrivalCount = nearEnd ? previous.arrivalCount + 1 : 0;
  return { ...previous, offsetM, match: match ?? previous.match, lastFix: fix, deviationCount, deviationSince, outsideCount, outsideSince, arrivalCount,
    arrived: boundary !== "outside" && !deviated && arrivalCount >= 2, status: outside ? "outside" : !match || confirmedDeviation ? "off_network" : deviated || boundary === "outside" ? "uncertain" : "tracking",
    reroutePoint: shouldReroute ? match.point : null, lastRerouteAt: shouldReroute ? now : previous.lastRerouteAt };
}
