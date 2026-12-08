import { CRAME_CAMPUS_DATA, CAMPUS_REFERENCE_COVERAGE, CAMPUS_LEGACY_EDGE_PARENTS } from "./crameCampusData";
import { createCrameArterialNetwork } from "./crameArterialNetwork";
import { withCampusTravelModes } from "./campusTravelModes";
import { createNavigationNetwork, distanceMeters, parseNetwork } from "./graph";
import { groupReferenceBuildingLabels } from "./referenceBuildingLabels";
import type { Coordinate, NavigationNetwork, NetworkEdge } from "./types";

export { CAMPUS_REFERENCE_COVERAGE };
export const CAMPUS_COUNTS = {
  paths: CRAME_CAMPUS_DATA.edges.length,
  openPaths: CRAME_CAMPUS_DATA.edges.filter((edge) => edge.open).length,
  closedPaths: CRAME_CAMPUS_DATA.edges.filter((edge) => !edge.open).length,
  facilities: CRAME_CAMPUS_DATA.places.filter((place) => place.point).length,
  groupedLocations: groupReferenceBuildingLabels(
    CRAME_CAMPUS_DATA.places
      .filter((place) => place.point)
      .map((place) => ({ id: place.id, name: place.name, point: place.point!, aliases: place.aliases })),
  ).length,
  references: CAMPUS_REFERENCE_COVERAGE.length,
  connectedReferences: CAMPUS_REFERENCE_COVERAGE.filter((item) => item.status === "connected_proposal").length,
  perimeterReferences: CAMPUS_REFERENCE_COVERAGE.filter((item) => item.status === "perimeter_reference").length,
};
export const CAMPUS_DESCRIPTION = `Campus source draft with ${CAMPUS_COUNTS.openPaths} connected road and walkway segments and ${CAMPUS_COUNTS.facilities} catalogue access proposals. Shared listing locations do not establish distinct buildings or doors. Verify physical entrances and pedestrian permission before publication.`;
export const CAMPUS_CONNECTION_GAPS: readonly { name: string; point: Coordinate; note: string }[] = [
  { name: "Oval inner loop", point: [121.0553066, 14.6076815], note: "The source loop has no mapped connection to the road network. Its paths stay closed for routing." },
  { name: "EDSA footbridge fragment", point: [121.0563605, 14.6073573], note: "The clipped bridge has no mapped campus entrance. It stays closed; crossing road lines do not create a junction." },
];

export const hasCrameCampusNetwork = (network: NavigationNetwork) => network.review?.source === CRAME_CAMPUS_DATA.review.source
  || network.edges.some((edge) => edge.id === "campus-gate-connection");
export const createCrameCampusNetwork = (): NavigationNetwork => parseNetwork(withCampusTravelModes(CRAME_CAMPUS_DATA));
const geometry = (edge: NetworkEdge) => JSON.stringify([edge.source, edge.target, edge.coordinates]);
const normalized = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Expand an empty or older draft. ID conflicts fail atomically instead of replacing authored geometry. */
export function mergeCrameCampusNetwork(current: NavigationNetwork): NavigationNetwork {
  parseNetwork(current);
  if (hasCrameCampusNetwork(current)) throw new Error("The campus network is already in this draft. Undo the expansion before adding it again.");
  const campus = createCrameCampusNetwork(), legacy = createCrameArterialNetwork(), initialInventory = createNavigationNetwork().places;
  const gate = current.nodes.find((node) => node.id === current.entryNodeId)!;
  if (distanceMeters(gate.point, campus.nodes.find((node) => node.id === campus.entryNodeId)!.point) > 1) throw new Error("Gate 2 was moved. Keep this draft and reconcile the gate with the campus source before expansion.");
  const nodeId = (id: string) => id === campus.entryNodeId ? current.entryNodeId : id;
  const nodes = [...current.nodes];
  for (const node of campus.nodes.filter((item) => item.id !== campus.entryNodeId)) {
    const existing = nodes.find((item) => item.id === node.id);
    if (existing && distanceMeters(existing.point, node.point) > 0.03) throw new Error("An existing starter node was moved. Your work is preserved; reconcile the moved path before campus expansion.");
    if (!existing) nodes.push(node);
  }
  const legacyIds = new Set(legacy.edges.map((edge) => edge.id));
  const usesLegacy = current.edges.some((edge) => legacyIds.has(edge.id));
  const parentCounts = new Map<string, number>();
  Object.values(CAMPUS_LEGACY_EDGE_PARENTS).forEach((parent) => parentCounts.set(parent, (parentCounts.get(parent) ?? 0) + 1));
  const replaced = new Set<string>();
  const expandedEdges = campus.edges.map((edge) => {
    const parent = CAMPUS_LEGACY_EDGE_PARENTS[edge.id];
    const direct = current.edges.find((item) => item.id === edge.id);
    const parentEdge = current.edges.find((item) => item.id === parent);
    const existing = direct ?? parentEdge;
    if (parent) replaced.add(parent);
    const original = legacy.edges.find((item) => item.id === parent);
    if (parentEdge && original && geometry(parentEdge) !== geometry(original) && (parentCounts.get(parent) ?? 0) > 1) throw new Error("An edited starter path needs new junctions. Your draft is unchanged; review that path before campus expansion.");
    let next: NetworkEdge = { ...edge, source: nodeId(edge.source), target: nodeId(edge.target), coordinates: edge.coordinates.map((point, index) => edge.source === campus.entryNodeId && index === 0 ? gate.point : edge.target === campus.entryNodeId && index === edge.coordinates.length - 1 ? gate.point : point) };
    if (direct && (!original || direct.id !== parent) && geometry(direct) !== geometry(next)) throw new Error("A campus path ID conflicts with existing work. Your draft is unchanged.");
    if (existing) {
      next = { ...next, access: existing.access, open: existing.open, direction: existing.direction, name: existing.name ?? next.name,
        ...(existing.modes ? { modes: existing.modes, pathType: existing.pathType, vehicleDirection: existing.vehicleDirection } : {}) };
      if (existing === parentEdge && original && geometry(existing) !== geometry(original)) next.coordinates = existing.coordinates;
    } else if (usesLegacy && parent) next.open = false; // An intentionally removed legacy path must not silently reopen.
    return next;
  });
  const fullIds = new Set(expandedEdges.map((edge) => edge.id));
  const edges = [...current.edges.filter((edge) => !replaced.has(edge.id) && !fullIds.has(edge.id)), ...expandedEdges];
  const places = [...current.places], placeIds = new Map<string, string>(), compatibleAccess = new Set<string>();
  for (const place of campus.places) {
    const index = places.findIndex((item) => item.id === place.id || normalized(item.name) === normalized(place.name));
    if (index < 0) { places.push(place); placeIds.set(place.id, place.id); compatibleAccess.add(place.id); }
    else {
      const existing = places[index]; placeIds.set(place.id, existing.id);
      if (!existing.point) {
        const initial = initialInventory.find((item) => item.id === existing.id);
        const untouchedInventory = initial && !initial.point && JSON.stringify(initial) === JSON.stringify(existing);
        if (untouchedInventory) { places[index] = { ...place, id: existing.id }; compatibleAccess.add(existing.id); }
      }
      else if (place.point && distanceMeters(existing.point, place.point) < 0.03) compatibleAccess.add(existing.id);
    }
  }
  const entrances = [...current.entrances];
  for (const entrance of campus.entrances) {
    const placeId = placeIds.get(entrance.placeId)!;
    // A catalogue projection belongs to its source location, not a relocated or unplaced authored record.
    if (!compatibleAccess.has(placeId)) continue;
    // Retain an authored entrance and its approval state instead of introducing a second route around it.
    if (current.entrances.some((item) => item.placeId === placeId) || entrances.some((item) => item.id === entrance.id)) continue;
    entrances.push({ ...entrance, placeId, nodeId: nodeId(entrance.nodeId) });
  }
  return parseNetwork({ ...current, nodes, edges, places, entrances, review: campus.review });
}
