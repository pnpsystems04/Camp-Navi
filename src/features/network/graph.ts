import { CAMP_CRAME_GEOFENCE_POLYGON, CAMP_GATES } from "../../data";
import { REFERENCE_BUILDINGS } from "./reference";
import { pathIntersectsPolygon } from "./networkGeometry";
import type { Coordinate, NavigationNetwork, NetworkEdge, NetworkIssue, NetworkNode, NetworkSelection, PathType, TravelMode } from "./types";

const radians = Math.PI / 180;
const uid = () => crypto.randomUUID();
export function distanceMeters(a: Coordinate, b: Coordinate): number {
  const latitude = (b[1] - a[1]) * radians;
  const longitude = (b[0] - a[0]) * radians;
  const h = Math.sin(latitude / 2) ** 2 + Math.cos(a[1] * radians) * Math.cos(b[1] * radians) * Math.sin(longitude / 2) ** 2;
  return 6371008.8 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}
export const edgeLength = (coordinates: Coordinate[]) => coordinates.slice(1).reduce((total, point, index) => total + distanceMeters(coordinates[index], point), 0);

export function withinCamp(point: Coordinate): boolean {
  // The approximate perimeter falls just inside the supplied Gate 2 position.
  // Preserve the actual gate coordinate rather than moving it to fit the box.
  const gate = CAMP_GATES.find((item) => item.code === "GATE_BONI_2")!;
  if (distanceMeters(point,[gate.longitude,gate.latitude]) <= 1) return true;
  const polygon = CAMP_CRAME_GEOFENCE_POLYGON.map(([lat, lng]) => [lng, lat] as Coordinate);
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if (distanceMeters(projectToSegment(point, a, b).point, point) < 0.15) return true;
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function createNavigationNetwork(): NavigationNetwork {
  const gate = CAMP_GATES.find((item) => item.code === "GATE_BONI_2")!;
  return {
    version: 1, name: "Camp Crame", entryNodeId: "gate-2",
    nodes: [{ id: "gate-2", point: [gate.longitude, gate.latitude] }], edges: [], entrances: [],
    // Map listing names are inventory, not evidence of a visitor entrance.
    // Start unplaced and private until the administrator maps/reviews access.
    places: REFERENCE_BUILDINGS.map((place) => ({ ...place, aliases: [place.code], point: null, access: "restricted" })),
  };
}

export function projectToSegment(point: Coordinate, a: Coordinate, b: Coordinate) {
  const scale = Math.cos(point[1] * radians);
  const dx = (b[0] - a[0]) * scale, dy = b[1] - a[1];
  const denominator = dx * dx + dy * dy;
  const fraction = denominator ? Math.max(0, Math.min(1, (((point[0] - a[0]) * scale * dx) + (point[1] - a[1]) * dy) / denominator)) : 0;
  const projected: Coordinate = [a[0] + fraction * (b[0] - a[0]), a[1] + fraction * (b[1] - a[1])];
  return { point: projected, fraction, distance: distanceMeters(point, projected) };
}

export function closestConnection(network: NavigationNetwork, point: Coordinate, tolerance = 2) {
  let best: { point: Coordinate; nodeId?: string; edgeId?: string; segment?: number; distance: number } | null = null;
  for (const node of network.nodes) {
    const distance = distanceMeters(point, node.point);
    if (distance <= tolerance && (!best || distance < best.distance)) best = { point: node.point, nodeId: node.id, distance };
  }
  if (best) return best;
  for (const edge of network.edges) {
    for (let i = 1; i < edge.coordinates.length; i++) {
      const projection = projectToSegment(point, edge.coordinates[i - 1], edge.coordinates[i]);
      if (projection.distance <= tolerance && (!best || projection.distance < best.distance)) best = { ...projection, edgeId: edge.id, segment: i - 1 };
    }
  }
  return best;
}

/** An edge attachment splits only that edge. Crossing lines stay separate. */
function attach(network: NavigationNetwork, point: Coordinate, tolerance = 2): { network: NavigationNetwork; node: NetworkNode } {
  const snap = closestConnection(network, point, tolerance);
  if (snap?.nodeId) return { network, node: network.nodes.find((node) => node.id === snap.nodeId)! };
  const node: NetworkNode = { id: uid(), point: snap?.point ?? point };
  let edges = network.edges;
  if (snap?.edgeId !== undefined) {
    const original = edges.find((edge) => edge.id === snap.edgeId)!;
    const segment = snap.segment!;
    const left = [...original.coordinates.slice(0, segment + 1), node.point];
    const right = [node.point, ...original.coordinates.slice(segment + 1)];
    edges = edges.filter((edge) => edge.id !== original.id).concat([
      { ...original, target: node.id, coordinates: left },
      { ...original, id: uid(), source: node.id, coordinates: right },
    ]);
  }
  return { node, network: { ...network, nodes: [...network.nodes, node], edges } };
}

export function addWalkway(network: NavigationNetwork, points: Coordinate[], tolerance = 2, permissions?: { modes: TravelMode[]; pathType: PathType }): NavigationNetwork {
  const coordinates = points.filter((point, i) => i === 0 || distanceMeters(points[i - 1], point) > 0.05);
  if (coordinates.length < 2 || edgeLength(coordinates) < 0.5) throw new Error("Draw a path at least half a meter long.");
  if (coordinates.some((point) => !withinCamp(point))) throw new Error("Keep the path inside Camp Crame.");
  const start = attach(network, coordinates[0], tolerance);
  const end = attach(start.network, coordinates[coordinates.length - 1], tolerance);
  if (start.node.id === end.node.id) throw new Error("Choose different path endpoints. Split a loop at its real junctions.");
  const edge: NetworkEdge = { id: uid(), source: start.node.id, target: end.node.id,
    coordinates: [start.node.point, ...coordinates.slice(1, -1), end.node.point], open: true, access: "public", direction: "both", ...permissions };
  return { ...end.network, edges: [...end.network.edges, edge] };
}

/** Explicit junction command connects all paths passing through this position. */
export function connectJunction(network: NavigationNetwork, point: Coordinate, tolerance = 2): NavigationNetwork {
  const first = attach(network, point, tolerance);
  if (!closestConnection(network, point, tolerance)) throw new Error("Click a path or crossing to make a junction.");
  const merged = new Set(first.network.nodes.filter((node) => node.id!==first.node.id && distanceMeters(node.point,first.node.point)<=tolerance).map((node) => node.id));
  let result: NavigationNetwork = { ...first.network,
    nodes: first.network.nodes.filter((node) => !merged.has(node.id)),
    entrances: first.network.entrances.map((entrance) => merged.has(entrance.nodeId) ? { ...entrance,nodeId:first.node.id } : entrance),
    edges: first.network.edges.map((edge) => ({ ...edge,
      source:merged.has(edge.source) ? first.node.id : edge.source,
      target:merged.has(edge.target) ? first.node.id : edge.target,
      coordinates:edge.coordinates.map((point,i) => (i===0 && merged.has(edge.source)) || (i===edge.coordinates.length-1 && merged.has(edge.target)) ? first.node.point : point),
    })).filter((edge) => edge.source!==edge.target && edgeLength(edge.coordinates)>=0.05),
  };
  for (const edge of [...result.edges]) {
    if (edge.source === first.node.id || edge.target === first.node.id) continue;
    for (let i = 1; i < edge.coordinates.length; i++) {
      const projected = projectToSegment(first.node.point, edge.coordinates[i - 1], edge.coordinates[i]);
      if (projected.distance > tolerance) continue;
      const pieces: NetworkEdge[] = [
        { ...edge, target: first.node.id, coordinates: [...edge.coordinates.slice(0, i), first.node.point] },
        { ...edge, id: uid(), source: first.node.id, coordinates: [first.node.point, ...edge.coordinates.slice(i)] },
      ];
      result = { ...result, edges: result.edges.filter((item) => item.id !== edge.id).concat(pieces.filter((piece) => edgeLength(piece.coordinates) >= 0.05)) };
      break;
    }
  }
  return result;
}

export function addEntrance(network: NavigationNetwork, placeId: string, point: Coordinate, modes?: TravelMode[]): NavigationNetwork {
  const place = network.places.find((item) => item.id === placeId);
  if (!place?.point) throw new Error("Place the building on the map first.");
  if (!withinCamp(point)) throw new Error("Place the entrance inside Camp Crame.");
  const attached = attach(network, point);
  return { ...attached.network, entrances: [...attached.network.entrances, {
    id: uid(), placeId, nodeId: attached.node.id, name: `${place.code || place.name} ${modes?.includes("vehicle") ? "vehicle access / drop-off" : "entrance"}`, approved: true, ...(modes ? { modes } : {}),
  }] };
}

export function moveNode(network: NavigationNetwork, id: string, point: Coordinate): NavigationNetwork {
  if (!withinCamp(point)) throw new Error("Keep the junction inside Camp Crame.");
  return { ...network, nodes: network.nodes.map((node) => node.id === id ? { ...node, point } : node),
    edges: network.edges.map((edge) => ({ ...edge, coordinates: edge.coordinates.map((coordinate, i) =>
      (i === 0 && edge.source === id) || (i === edge.coordinates.length - 1 && edge.target === id) ? point : coordinate) })) };
}

export function deleteSelection(network: NavigationNetwork, selection: NetworkSelection): NavigationNetwork {
  if (!selection) return network;
  if (selection.kind === "node") {
    if (selection.id === network.entryNodeId) throw new Error("Gate 2 is the starting point. Move it instead of deleting it.");
    return { ...network, nodes: network.nodes.filter((item) => item.id !== selection.id),
      entrances: network.entrances.filter((item) => item.nodeId !== selection.id),
      edges: network.edges.filter((item) => item.source !== selection.id && item.target !== selection.id) };
  }
  if (selection.kind === "place") return { ...network, places: network.places.filter((item) => item.id !== selection.id), entrances: network.entrances.filter((item) => item.placeId !== selection.id) };
  return { ...network, edges: network.edges.filter((item) => item.id !== selection.id) };
}

/** Returns node IDs not referenced by Gate 2, entrances, or active edges. */
export function findLooseNodeIds(
  network: NavigationNetwork,
  excludedEdgeIds: ReadonlySet<string> = new Set(),
): string[] {
  const used = new Set<string>([network.entryNodeId]);
  for (const entrance of network.entrances) used.add(entrance.nodeId);
  for (const edge of network.edges) {
    if (!excludedEdgeIds.has(edge.id)) {
      used.add(edge.source);
      used.add(edge.target);
    }
  }
  return network.nodes.filter((node) => !used.has(node.id)).map((node) => node.id);
}

/** Deletes multiple nodes and their incident edges/entrances while always protecting Gate 2. */
export function deleteNodes(network: NavigationNetwork, ids: readonly string[]): NavigationNetwork {
  const existingIds = new Set(network.nodes.map((node) => node.id));
  const requested = new Set(ids);
  const removed = new Set(ids.filter((id) => id !== network.entryNodeId && existingIds.has(id)));
  if (removed.size === 0 && requested.has(network.entryNodeId)) {
    throw new Error("Gate 2 is the starting point. Move it instead of deleting it.");
  }
  if (removed.size === 0) return network;
  return {
    ...network,
    nodes: network.nodes.filter((item) => !removed.has(item.id)),
    entrances: network.entrances.filter((item) => !removed.has(item.nodeId)),
    edges: network.edges.filter((item) => !removed.has(item.source) && !removed.has(item.target)),
  };
}

/** Atomically removes multiple paths and nodes, optionally pruning orphaned endpoints of the removed paths. */
export function deletePathsAndNodes(
  network: NavigationNetwork,
  pathIds: readonly string[],
  nodeIds: readonly string[],
  options?: { pruneOrphanedPathEndpoints?: boolean },
): NavigationNetwork {
  const removedPaths = new Set(pathIds);
  const removedNodes = new Set(nodeIds.filter((id) => id !== network.entryNodeId));
  if (options?.pruneOrphanedPathEndpoints && removedPaths.size > 0) {
    const endpointCandidates = new Set<string>();
    for (const edge of network.edges) {
      if (removedPaths.has(edge.id)) {
        endpointCandidates.add(edge.source);
        endpointCandidates.add(edge.target);
      }
    }
    const looseAfterPathRemoval = new Set(findLooseNodeIds(network, removedPaths));
    for (const nodeId of endpointCandidates) {
      if (nodeId !== network.entryNodeId && looseAfterPathRemoval.has(nodeId)) {
        removedNodes.add(nodeId);
      }
    }
  }
  if (removedPaths.size === 0 && removedNodes.size === 0) return network;
  return {
    ...network,
    nodes: network.nodes.filter((item) => !removedNodes.has(item.id)),
    entrances: network.entrances.filter((item) => !removedNodes.has(item.nodeId)),
    edges: network.edges.filter((item) => !removedPaths.has(item.id) && !removedNodes.has(item.source) && !removedNodes.has(item.target)),
  };
}

export function reachableNodes(network: NavigationNetwork, start = network.entryNodeId): Set<string> {
  const adjacency = new Map<string, string[]>();
  for (const edge of network.edges.filter((item) => item.open && item.access === "public" && !(network.restrictedAreas ?? []).some((zone) => pathIntersectsPolygon(item.coordinates, zone.coordinates)))) {
    if (edge.direction !== "reverse") adjacency.set(edge.source, [...(adjacency.get(edge.source) ?? []), edge.target]);
    if (edge.direction !== "forward") adjacency.set(edge.target, [...(adjacency.get(edge.target) ?? []), edge.source]);
  }
  const reached = new Set<string>([start]), queue = [start];
  for (let i = 0; i < queue.length; i++) for (const next of adjacency.get(queue[i]) ?? []) if (!reached.has(next)) { reached.add(next); queue.push(next); }
  return reached;
}

export function checkNetwork(network: NavigationNetwork): NetworkIssue[] {
  const issues: NetworkIssue[] = [];
  const reached = reachableNodes(network);
  if (network.review?.status === "proposed") issues.push({ id: network.entryNodeId, kind: "warning", message: "Starter draft: verify pedestrian access and entrance positions before publication." });
  if (!network.edges.some((edge) => edge.open && edge.access === "public")) issues.push({ id: network.entryNodeId, kind: "error", message: "Draw walkways from Gate 2 to public entrances." });
  for (const place of network.places.filter((item) => item.access === "public")) {
    if (!place.point) { issues.push({ id: place.id, kind: "warning", message: `${place.code || place.name}: place this building on the map.` }); continue; }
    const entrances = network.entrances.filter((item) => item.placeId === place.id && item.approved);
    if (!entrances.length) issues.push({ id: place.id, kind: "error", message: `${place.code || place.name}: add a visitor entrance.` });
    else for (const entrance of entrances) {
      if (!reached.has(entrance.nodeId)) issues.push({ id: place.id, kind: "error", message: `${place.code || place.name}: entrance is not reachable from Gate 2.` });
      else if (!reachableNodes(network, entrance.nodeId).has(network.entryNodeId)) issues.push({ id: place.id, kind: "warning", message: `${place.code || place.name}: no allowed return route to Gate 2.` });
    }
  }
  for (const edge of network.edges.filter((item) => item.access === "public" && item.open)) {
    if (!reached.has(edge.source) || !reached.has(edge.target)) issues.push({ id: edge.id, kind: "error", message: "An open public path is disconnected from Gate 2." });
    if ((network.restrictedAreas ?? []).some((zone) => pathIntersectsPolygon(edge.coordinates, zone.coordinates))) issues.push({ id: edge.id, kind: "error", message: "A path touches a restricted area. Close or redraw it." });
  }
  return issues;
}

const normalized = (text: string) => text.normalize("NFKC").trim().toLocaleLowerCase().replace(/\s+/g, " ");
const cleanAcronym = (text: string) => text.normalize("NFKC").trim().toLocaleLowerCase().replace(/[.\-_]/g, "").replace(/\s+/g, " ");
const RESTRICTED_CONDO_IDS = new Set([
  "reference-5f706ee3b367bd6b",
  "campus-reference-5f706ee3b367bd6b",
  "reference-4913a4292cccdfdc",
  "campus-reference-4913a4292cccdfdc",
]);
const RESTRICTED_CONDO_PATTERN = /\bcondo(?:minium)?s?\b/i;

export function isRestrictedCondoPlace(place: {
  id?: string;
  name: string;
  code?: string;
  aliases?: readonly string[];
}): boolean {
  if (place.id && RESTRICTED_CONDO_IDS.has(place.id)) return true;
  return [place.name, place.code, ...(place.aliases ?? [])].some(
    (value) => typeof value === "string" && RESTRICTED_CONDO_PATTERN.test(value),
  );
}

export function searchPlaces(network: NavigationNetwork, query: string, publicOnly = false) {
  const needle = normalized(query);
  const cleanNeedle = cleanAcronym(query);
  const tokens = needle.split(" ").filter(Boolean);

  return network.places.filter((place) => !publicOnly || (place.access === "public" && place.point !== null && !isRestrictedCondoPlace(place)))
    .map((place, index) => {
      const values = [place.name, place.code, ...place.aliases].map(normalized);
      const cleanValues = [place.name, place.code, ...place.aliases].map(cleanAcronym);

      let rank = 3;
      if (!needle) {
        rank = 0;
      } else if (values.some((value) => value === needle) || cleanValues.some((v) => v === cleanNeedle)) {
        rank = 0;
      } else if (values.some((value) => value.startsWith(needle)) || cleanValues.some((v) => v.startsWith(cleanNeedle))) {
        rank = 1;
      } else if (
        values.some((value) => value.includes(needle))
        || (tokens.length > 1 && tokens.every((token) => values.some((val) => val.includes(token))))
      ) {
        rank = 2;
      }

      return { place, rank, index };
    }).filter((item) => item.rank < 3).sort((a, b) => a.rank - b.rank || a.index - b.index).map((item) => item.place);
}

export function publicNetwork(network: NavigationNetwork): NavigationNetwork {
  if (network.review?.status === "proposed") return { version: 1, name: network.name, entryNodeId: network.entryNodeId, nodes: network.nodes.filter((node) => node.id === network.entryNodeId), edges: [], places: [], entrances: [] };
  const places = network.places.filter((place) => place.access === "public" && place.point && !isRestrictedCondoPlace(place));
  const entrances = network.entrances.filter((entrance) => entrance.approved && places.some((place) => place.id === entrance.placeId));
  const edges = network.edges.filter((edge) => edge.access === "public" && !(network.restrictedAreas ?? []).some((zone) => pathIntersectsPolygon(edge.coordinates, zone.coordinates)));
  const nodeIds = new Set([network.entryNodeId, ...entrances.map((entrance) => entrance.nodeId), ...edges.flatMap((edge) => [edge.source,edge.target])]);
  return { version: 1, name: network.name, entryNodeId: network.entryNodeId, places, entrances, edges, nodes: network.nodes.filter((node) => nodeIds.has(node.id)) };
}

function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function coordinate(value: unknown): value is Coordinate {
  return Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === "number" && Number.isFinite(n)) && withinCamp(value as Coordinate);
}
function identifier(value: unknown): value is string { return typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value); }
const access = (value: unknown) => ["public", "personnel", "restricted"].includes(String(value));
const validModes = (value: unknown) => value === undefined || (Array.isArray(value) && value.length >= 1 && value.length <= 2
  && new Set(value).size === value.length && value.every(mode => mode === "walk" || mode === "vehicle"));

/** Untrusted files and RPC data cross this parser before reaching map layers. */
export function parseNetwork(value: unknown): NavigationNetwork {
  if (!record(value) || value.version !== 1 || typeof value.name !== "string" || !value.name.trim() || value.name.length > 160 || !identifier(value.entryNodeId)) throw new Error("This is not a Camp Navi navigation network.");
  for (const key of ["nodes", "edges", "places", "entrances"] as const) {
    if (!Array.isArray(value[key]) || value[key].length > (key === "edges" ? 5000 : 2000)) throw new Error(`Invalid network ${key}.`);
    const ids = new Set<string>();
    for (const item of value[key]) {
      if (!record(item) || !identifier(item.id) || ids.has(item.id)) throw new Error(`Invalid or duplicate ${key} ID.`);
      ids.add(item.id);
    }
  }
  const nodes = value.nodes as unknown as NetworkNode[];
  if (!nodes.every((node) => coordinate(node.point)) || !nodes.some((node) => node.id === value.entryNodeId)) throw new Error("Invalid network nodes or Gate 2.");
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const places = value.places as unknown as NavigationNetwork["places"];
  if (!places.every((place) => typeof place.name === "string" && place.name.trim() && place.name.length <= 250 && typeof place.code === "string" && place.code.length <= 80
    && Array.isArray(place.aliases) && place.aliases.length <= 20 && place.aliases.every((alias) => typeof alias === "string" && alias.length <= 250)
    && access(place.access) && (place.point === null || coordinate(place.point))
    && (place.height === undefined || (Number.isFinite(place.height) && place.height > 0 && place.height <= 150))
    && (place.footprint === undefined || (Array.isArray(place.footprint) && place.footprint.length >= 4 && place.footprint.length <= 500 && place.footprint.every(coordinate) && distanceMeters(place.footprint[0], place.footprint.at(-1)!) < 0.01)))) throw new Error("Invalid building data.");
  const edges = value.edges as unknown as NetworkEdge[];
  if (!edges.every((edge) => identifier(edge.source) && identifier(edge.target) && edge.source !== edge.target && byId.has(edge.source) && byId.has(edge.target)
    && validModes(edge.modes) && (edge.pathType === undefined || ["road", "footway", "crossing", "steps"].includes(edge.pathType))
    && (!edge.modes?.includes("vehicle") || edge.pathType === "road")
    && (edge.vehicleDirection === undefined || ["both", "forward", "reverse"].includes(edge.vehicleDirection))
    && (edge.name === undefined || (typeof edge.name === "string" && edge.name.length <= 250))
    && (edge.sourceUrl === undefined || (typeof edge.sourceUrl === "string" && /^https:\/\/www\.openstreetmap\.org\/way\/\d+$/.test(edge.sourceUrl)))
    && Array.isArray(edge.coordinates) && edge.coordinates.length >= 2 && edge.coordinates.length <= 1000 && edge.coordinates.every(coordinate)
    && distanceMeters(edge.coordinates[0], byId.get(edge.source)!.point) < 0.05 && distanceMeters(edge.coordinates.at(-1)!, byId.get(edge.target)!.point) < 0.05
    && edgeLength(edge.coordinates) >= 0.05 && access(edge.access) && typeof edge.open === "boolean" && ["both", "forward", "reverse"].includes(edge.direction))) throw new Error("Invalid path geometry or connection.");
  const entrances = value.entrances as unknown as NavigationNetwork["entrances"];
  if (!entrances.every((entrance) => validModes(entrance.modes) && places.some((place) => place.id === entrance.placeId) && byId.has(entrance.nodeId) && typeof entrance.name === "string" && entrance.name.length <= 250 && typeof entrance.approved === "boolean")) throw new Error("An entrance links to a missing building or node.");
  if (value.review !== undefined) {
    const review = value.review;
    if (!record(review) || !["proposed", "verified"].includes(String(review.status)) || typeof review.source !== "string" || review.source.length > 2000
      || typeof review.note !== "string" || review.note.length > 4000 || (review.status === "verified" && (typeof review.reviewedBy !== "string" || !review.reviewedBy.trim() || review.reviewedBy.length > 200 || typeof review.reviewedAt !== "string" || !Number.isFinite(Date.parse(review.reviewedAt))))) throw new Error("Invalid field review record.");
  }
  if (value.restrictedAreas !== undefined && (!Array.isArray(value.restrictedAreas) || value.restrictedAreas.length > 200 || !value.restrictedAreas.every((zone) => record(zone) && identifier(zone.id) && Array.isArray(zone.coordinates) && zone.coordinates.length >= 4 && zone.coordinates.length <= 500 && zone.coordinates.every(coordinate) && distanceMeters(zone.coordinates[0] as Coordinate, zone.coordinates.at(-1) as Coordinate) < 0.01))) throw new Error("Invalid restricted area geometry.");
  if (value.reference !== undefined) {
    const reference = value.reference;
    if (!record(reference) || typeof reference.image !== "string" || !/^data:image\/(png|jpeg|webp);base64,/.test(reference.image) || reference.image.length > 5_500_000
      || !Array.isArray(reference.corners) || reference.corners.length !== 4 || !reference.corners.every((point) => Array.isArray(point) && point.length === 2 && point.every((n) => typeof n === "number" && Number.isFinite(n)) && point[0] >= 121.049 && point[0] <= 121.058 && point[1] >= 14.603 && point[1] <= 14.612)
      || typeof reference.opacity !== "number" || reference.opacity < 0 || reference.opacity > 1) throw new Error("Invalid plan image or alignment.");
  }
  return JSON.parse(JSON.stringify(value)) as NavigationNetwork;
}
