import { distanceMeters, projectToSegment, publicNetwork, withinCamp } from "../network/graph";
import type { Coordinate, NavigationNetwork } from "../network/types";
import { canDisplayNetworkPosition, guidanceQualityUsable, locationQuality, matchNetworkPosition, type GuidanceMode, type NetworkFix } from "./networkGuidance";

export interface RouteOrigin {
  point: Coordinate;
  edgeId: string;
  street: string | null;
  offsetM: number;
  source: "device";
  estimated: boolean;
  accuracy: number | null;
  observedAt: number | null;
}

// Planning chooses a point on existing geometry. It never draws a connector
// from the raw observation across unmapped land or grants live GPS eligibility.
function pathOrigin(network: NavigationNetwork, point: Coordinate, radiusM: number) {
  if (!point.every(Number.isFinite) || !withinCamp(point)) return null;
  const candidates = publicNetwork(network).edges.filter(edge => edge.open).flatMap(edge => {
    const projections = edge.coordinates.slice(1).map((end, index) => projectToSegment(point, edge.coordinates[index], end));
    const nearest = projections.sort((a, b) => a.distance - b.distance)[0];
    const label = edge.name?.trim();
    const street = label && !/\b(?:proposed|review required)\b|^(?:unnamed|mapped)\b/i.test(label) ? label : null;
    return nearest && nearest.distance <= radiusM ? [{ point: nearest.point, edgeId: edge.id, street, offsetM: nearest.distance }] : [];
  }).sort((a, b) => a.offsetM - b.offsetM);
  const best = candidates[0];
  if (!best) return null;
  const ambiguous = candidates.some(other => other.offsetM - best.offsetM < 2 && distanceMeters(other.point, best.point) > 2);
  return ambiguous ? null : best;
}

export function resolveDeviceRouteOrigin(network: NavigationNetwork, fix: NetworkFix | null, now: number, mode: GuidanceMode = "operational"): RouteOrigin | null {
  if (!canDisplayNetworkPosition(fix, now, mode)) return null;
  const path = pathOrigin(network, fix.point, Math.max(8, fix.accuracy!));
  if (!path) return null;
  const precise = guidanceQualityUsable(locationQuality(fix, now), mode) && Boolean(matchNetworkPosition(network, fix, null, mode));
  return { ...path, source: "device", estimated: !precise, accuracy: fix.accuracy, observedAt: fix.updatedAt };
}
