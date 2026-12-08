import type { CampRoadblock } from "../../contracts/runtimeOperations";
import { distanceFromRouteMeters } from "../navigation/routeGuidance";
import { distanceMeters, edgeLength, projectToSegment } from "./graph";
import { routeMidpoint } from "./routeMidpoint";
import type { Coordinate, NavigationNetwork, NetworkEdge } from "./types";

export interface RoadblockPathSnap {
  edge: NetworkEdge;
  point: Coordinate;
  distance: number;
  segmentIndex: number;
  fraction: number;
}

export interface RoadblockSpan {
  edgeId: string;
  path: Coordinate[];
  center: [number, number];
  lengthM: number;
  locationName: string;
  edgeCount: number;
  startPoint: Coordinate;
  endPoint: Coordinate;
}

export function isRoadblockActiveAt(block: CampRoadblock, now: number): boolean {
  const start = Date.parse(block.startsAt), end = Date.parse(block.expiresAt);
  return block.isActive && Number.isFinite(now) && Number.isFinite(start) && Number.isFinite(end) && start <= now && now < end;
}

/** A shared line is closed, including later splits. Touching at a junction is not an overlap. */
export function pathsOverlap(a: readonly Coordinate[], b: readonly Coordinate[]): boolean {
  for (let i = 1; i < a.length; i++) {
    const origin = a[i - 1], scale = Math.cos(origin[1] * Math.PI / 180), meters = 111195;
    const dx = (a[i][0] - origin[0]) * scale * meters, dy = (a[i][1] - origin[1]) * meters;
    const length = Math.hypot(dx, dy);
    if (length < 0.05) continue;
    for (let j = 1; j < b.length; j++) {
      const projected = [b[j - 1], b[j]].map(point => {
        const x = (point[0] - origin[0]) * scale * meters, y = (point[1] - origin[1]) * meters;
        return { along: (x * dx + y * dy) / length, perpendicular: Math.abs(x * dy - y * dx) / length };
      });
      if (projected.some(point => point.perpendicular > 0.02)) continue;
      if (Math.min(length, Math.max(projected[0].along, projected[1].along)) - Math.max(0, Math.min(projected[0].along, projected[1].along)) > 0.05) return true;
    }
  }
  return false;
}

export function pathBlockedByRoadblock(edge: Pick<NetworkEdge, "id" | "coordinates">, block: CampRoadblock): boolean {
  if (block.path) return edge.id === block.edgeId || pathsOverlap(edge.coordinates, block.path);
  return distanceFromRouteMeters(block.center, edge.coordinates.map(([lng, lat]) => [lat, lng])) <= block.radiusMeters;
}

export function avoidRoadblocks(network: NavigationNetwork, roadblocks: readonly CampRoadblock[], now = Date.now()): NavigationNetwork {
  const active = roadblocks.filter(block => isRoadblockActiveAt(block, now));
  return active.length ? { ...network, edges: network.edges.filter(edge => !active.some(block => pathBlockedByRoadblock(edge, block))) } : network;
}

export function nearestRoadblockPath(network: NavigationNetwork, point: Coordinate, toleranceM = 18): RoadblockPathSnap | null {
  let best: RoadblockPathSnap | null = null;
  for (const edge of network.edges.filter(edge => edge.open)) for (let i = 1; i < edge.coordinates.length; i++) {
    const projection = projectToSegment(point, edge.coordinates[i - 1], edge.coordinates[i]);
    if (projection.distance <= toleranceM && (!best || projection.distance < best.distance)) {
      best = { edge, ...projection, segmentIndex: i - 1 };
    }
  }
  return best;
}

const sameCoordinate = (a: Coordinate, b: Coordinate) => Math.abs(a[0] - b[0]) <= 1e-8 && Math.abs(a[1] - b[1]) <= 1e-8;

function deduplicatePath(points: readonly Coordinate[]): Coordinate[] {
  const result: Coordinate[] = [];
  for (const point of points) {
    if (!result.length || !sameCoordinate(result[result.length - 1], point)) result.push([point[0], point[1]]);
  }
  return result;
}

function isGenericPathName(name?: string): boolean {
  const trimmed = name?.trim() ?? "";
  return !trimmed || /^(mapped|proposed|disconnected|unnamed)\b/i.test(trimmed);
}

function normalizeStreetKey(name?: string): string {
  if (isGenericPathName(name)) return "";
  return name!.split("·")[0].trim().toLocaleLowerCase();
}

function displayStreetName(name?: string): string {
  return name?.split("·")[0].trim() || "Mapped campus path";
}

function spanEdgeId(path: readonly Coordinate[]): string {
  let hash = 2166136261;
  for (const [lng, lat] of path) {
    const text = `${lng.toFixed(6)},${lat.toFixed(6)}`;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
  }
  return `span_${(hash >>> 0).toString(16)}`;
}

function formatSpanLocation(edgeNames: readonly (string | undefined)[], lengthM: number, fullStreet?: string): string {
  const rounded = Math.max(1, Math.round(lengthM));
  if (fullStreet) {
    const suffix = ` (full street · ${rounded} m)`;
    return `${fullStreet.slice(0, Math.max(1, 160 - suffix.length))}${suffix}`;
  }
  const named: string[] = [];
  for (const raw of edgeNames) {
    if (isGenericPathName(raw)) continue;
    const label = raw!.trim();
    if (!named.includes(label)) named.push(label);
  }
  const fallback = edgeNames.find(item => item?.trim()) ? displayStreetName(edgeNames.find(item => item?.trim())) : "Mapped campus path";
  const prefix = named.length === 0 ? fallback
    : named.length === 1 ? named[0]
      : named.length === 2 ? `${named[0]} → ${named[1]}`
        : `${named[0]} → ${named[1]} (+${named.length - 2} more)`;
  const suffix = ` · ${rounded} m`;
  return `${prefix.slice(0, Math.max(1, 160 - suffix.length))}${suffix}`;
}

function buildRoadblockSpan(rawPath: readonly Coordinate[], edgeNames: readonly (string | undefined)[], edgeCount: number, fullStreet?: string): RoadblockSpan | null {
  const path = deduplicatePath(rawPath);
  if (path.length < 2 || path.length > 1000) return null;
  const lengthM = edgeLength(path);
  if (!Number.isFinite(lengthM) || lengthM < 0.5) return null;
  const start = path[0], end = path[path.length - 1];
  const midpoint = routeMidpoint(path) ?? [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
  return {
    edgeId: spanEdgeId(path),
    path,
    center: [midpoint[1], midpoint[0]],
    lengthM,
    locationName: formatSpanLocation(edgeNames, lengthM, fullStreet),
    edgeCount,
    startPoint: [start[0], start[1]],
    endPoint: [end[0], end[1]],
  };
}

function halfEdgeCoords(edge: NetworkEdge, snap: RoadblockPathSnap, toward: "source" | "target"): Coordinate[] {
  return toward === "source"
    ? deduplicatePath([snap.point, ...edge.coordinates.slice(0, snap.segmentIndex + 1).reverse()])
    : deduplicatePath([snap.point, ...edge.coordinates.slice(snap.segmentIndex + 1)]);
}

/** Trace a continuous roadblock stretch along open paths from Point A to Point B. */
export function roadblockSpanBetweenPoints(network: NavigationNetwork, pointA: Coordinate, pointB: Coordinate, toleranceM = 18): RoadblockSpan | null {
  const snapA = nearestRoadblockPath(network, pointA, toleranceM);
  const snapB = nearestRoadblockPath(network, pointB, toleranceM);
  if (!snapA || !snapB) return null;

  if (snapA.edge.id === snapB.edge.id) {
    const forward = snapA.segmentIndex < snapB.segmentIndex || (snapA.segmentIndex === snapB.segmentIndex && snapA.fraction <= snapB.fraction);
    const first = forward ? snapA : snapB, second = forward ? snapB : snapA;
    const sliced = [first.point, ...snapA.edge.coordinates.slice(first.segmentIndex + 1, second.segmentIndex + 1), second.point];
    return buildRoadblockSpan(forward ? sliced : sliced.reverse(), [snapA.edge.name], 1);
  }

  interface SpanLink { to: string; cost: number; coords: Coordinate[]; edge?: NetworkEdge }
  const adj = new Map<string, SpanLink[]>();
  const addLink = (from: string, link: SpanLink) => {
    const list = adj.get(from);
    if (list) list.push(link);
    else adj.set(from, [link]);
  };

  for (const edge of network.edges) {
    if (!edge.open || edge.id === snapA.edge.id || edge.id === snapB.edge.id) continue;
    const cost = edgeLength(edge.coordinates);
    if (cost <= 0) continue;
    addLink(edge.source, { to: edge.target, cost, coords: edge.coordinates, edge });
    addLink(edge.target, { to: edge.source, cost, coords: [...edge.coordinates].reverse(), edge });
  }

  const attachVirtual = (virtualId: string, snap: RoadblockPathSnap, outbound: boolean) => {
    for (const [nodeId, toward] of [[snap.edge.source, "source"], [snap.edge.target, "target"]] as const) {
      const coords = halfEdgeCoords(snap.edge, snap, toward);
      const len = coords.length >= 2 ? edgeLength(coords) : 0;
      const valid = len >= 0.05;
      const forwardCoords = valid ? coords : [snap.point];
      const reverseCoords = valid ? [...coords].reverse() : [snap.point];
      if (outbound) addLink(virtualId, { to: nodeId, cost: valid ? len : 0, coords: forwardCoords, edge: valid ? snap.edge : undefined });
      else addLink(nodeId, { to: virtualId, cost: valid ? len : 0, coords: reverseCoords, edge: valid ? snap.edge : undefined });
    }
  };
  attachVirtual("__rb_a", snapA, true);
  attachVirtual("__rb_b", snapB, false);

  const dist = new Map<string, number>([["__rb_a", 0]]);
  const prev = new Map<string, { from: string; coords: Coordinate[]; edge?: NetworkEdge }>();
  const visited = new Set<string>();
  const queue: Array<{ node: string; d: number }> = [{ node: "__rb_a", d: 0 }];

  while (queue.length) {
    let bestIdx = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].d < queue[bestIdx].d) bestIdx = i;
    const [{ node, d }] = queue.splice(bestIdx, 1);
    if (visited.has(node)) continue;
    visited.add(node);
    if (node === "__rb_b") break;
    for (const link of adj.get(node) ?? []) {
      const nextDist = d + link.cost;
      if (nextDist < (dist.get(link.to) ?? Number.POSITIVE_INFINITY)) {
        dist.set(link.to, nextDist);
        prev.set(link.to, { from: node, coords: link.coords, edge: link.edge });
        queue.push({ node: link.to, d: nextDist });
      }
    }
  }

  if (!prev.has("__rb_b")) return null;
  const steps: Array<{ coords: Coordinate[]; edge?: NetworkEdge }> = [];
  let cursor = "__rb_b";
  while (cursor !== "__rb_a") {
    const step = prev.get(cursor)!;
    steps.unshift(step);
    cursor = step.from;
  }

  const stitched: Coordinate[] = [];
  const names: (string | undefined)[] = [];
  const usedEdges = new Set<string>();
  for (const step of steps) {
    stitched.push(...step.coords);
    if (step.edge) {
      usedEdges.add(step.edge.id);
      names.push(step.edge.name);
    }
  }
  return buildRoadblockSpan(stitched, names, Math.max(1, usedEdges.size));
}

/** Trace the connected street sharing the clicked path's name (or just that edge if unnamed). */
export function fullStreetRoadblockSpan(network: NavigationNetwork, point: Coordinate, toleranceM = 18): RoadblockSpan | null {
  const snap = nearestRoadblockPath(network, point, toleranceM);
  if (!snap) return null;
  const streetKey = normalizeStreetKey(snap.edge.name);
  if (!streetKey) return buildRoadblockSpan(snap.edge.coordinates, [snap.edge.name], 1);

  const matching = network.edges.filter(edge => edge.open && normalizeStreetKey(edge.name) === streetKey);
  const byNode = new Map<string, NetworkEdge[]>();
  for (const edge of matching) {
    byNode.set(edge.source, [...(byNode.get(edge.source) ?? []), edge]);
    byNode.set(edge.target, [...(byNode.get(edge.target) ?? []), edge]);
  }

  const componentNodes = new Set<string>([snap.edge.source, snap.edge.target]);
  const bfsQueue = [snap.edge.source, snap.edge.target];
  const componentEdgesMap = new Map<string, NetworkEdge>();
  for (let i = 0; i < bfsQueue.length; i++) {
    for (const edge of byNode.get(bfsQueue[i]) ?? []) {
      componentEdgesMap.set(edge.id, edge);
      for (const end of [edge.source, edge.target]) {
        if (!componentNodes.has(end)) {
          componentNodes.add(end);
          bfsQueue.push(end);
        }
      }
    }
  }
  const componentEdges = [...componentEdgesMap.values()];
  const fullName = snap.edge.name!.trim();
  if (componentEdges.length === 1) {
    return buildRoadblockSpan(componentEdges[0].coordinates, [fullName], 1, fullName);
  }

  const adj = new Map<string, Array<{ to: string; edge: NetworkEdge; len: number; coords: Coordinate[] }>>();
  for (const edge of componentEdges) {
    const len = edgeLength(edge.coordinates);
    adj.set(edge.source, [...(adj.get(edge.source) ?? []), { to: edge.target, edge, len, coords: edge.coordinates }]);
    adj.set(edge.target, [...(adj.get(edge.target) ?? []), { to: edge.source, edge, len, coords: [...edge.coordinates].reverse() }]);
  }

  const endpoints = [...componentNodes].filter(id => (adj.get(id)?.length ?? 0) === 1);
  const starts = endpoints.length ? endpoints : [snap.edge.source];

  let bestWithClicked: { len: number; coords: Coordinate[]; count: number } | null = null;
  let bestAny: { len: number; coords: Coordinate[]; count: number } | null = null;
  let expansions = 0;
  const maxExpansions = 4000;

  const used = new Set<string>();
  const currentCoords: Coordinate[] = [];
  const dfs = (node: string, totalLen: number, hasClicked: boolean) => {
    if (expansions++ > maxExpansions) return;
    const candidate = { len: totalLen, coords: [...currentCoords], count: used.size };
    if (hasClicked && (!bestWithClicked || totalLen > bestWithClicked.len)) bestWithClicked = candidate;
    if (!bestAny || totalLen > bestAny.len) bestAny = candidate;
    for (const step of adj.get(node) ?? []) {
      if (used.has(step.edge.id)) continue;
      used.add(step.edge.id);
      const prevLen = currentCoords.length;
      currentCoords.push(...(prevLen ? step.coords.slice(1) : step.coords));
      dfs(step.to, totalLen + step.len, hasClicked || step.edge.id === snap.edge.id);
      currentCoords.length = prevLen;
      used.delete(step.edge.id);
    }
  };

  for (const start of starts) {
    if (expansions > maxExpansions) break;
    dfs(start, 0, false);
  }

  const chosen = bestWithClicked ?? bestAny;
  if (!chosen) return buildRoadblockSpan(snap.edge.coordinates, [fullName], 1, fullName);
  return buildRoadblockSpan(chosen.coords, [fullName], chosen.count, fullName);
}
