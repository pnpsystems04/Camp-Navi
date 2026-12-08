import { parseNetwork, reachableNodes } from "./graph";
import { pathIntersectsPolygon, pointInPolygon } from "./networkGeometry";
import { networkForTravelMode, travelModes } from "./travelMode";
import type { Coordinate, NavigationNetwork, NetworkEntrance } from "./types";

export interface PublicationRepairSummary {
  closedRestrictedPaths: number;
  closedDisconnectedPaths: number;
  unapprovedEntrances: number;
  trimmedEntranceModes: number;
  hiddenBuildings: number;
  restrictedBuildings: number;
  totalChanges: number;
}

/**
 * Applies safe, undoable repairs so a draft satisfies connectivity and restricted-area rules
 * without fabricating new roads or physical doorways.
 */
export function repairPublicationIssues(
  network: NavigationNetwork,
  externalRestrictedAreas: ReadonlyArray<{ id: string; coordinates: Coordinate[] }> = [],
): {
  network: NavigationNetwork;
  summary: PublicationRepairSummary;
} {
  const zones = [...(network.restrictedAreas ?? []), ...externalRestrictedAreas];
  const zoneSpecs = zones.map(zone => ({ id: zone.id, coordinates: zone.coordinates }));
  let closedRestrictedPaths = 0;
  let closedDisconnectedPaths = 0;
  let unapprovedEntrances = 0;
  let trimmedEntranceModes = 0;
  let hiddenBuildings = 0;
  let restrictedBuildings = 0;

  // 1. Close open public paths intersecting restricted areas.
  const edgesAfterRestricted = network.edges.map(edge => {
    if (edge.open && edge.access === "public" && zones.some(zone => pathIntersectsPolygon(edge.coordinates, zone.coordinates))) {
      closedRestrictedPaths++;
      return { ...edge, open: false };
    }
    return edge;
  });

  // 2. Close open public paths disconnected from Gate 2 (excluding paths crossing any restricted zone).
  const reachedStep1 = reachableNodes({ ...network, edges: edgesAfterRestricted, restrictedAreas: zoneSpecs });
  const edges = edgesAfterRestricted.map(edge => {
    if (edge.open && edge.access === "public" && (!reachedStep1.has(edge.source) || !reachedStep1.has(edge.target))) {
      closedDisconnectedPaths++;
      return { ...edge, open: false };
    }
    return edge;
  });

  // 3. Recompute reachability on the cleaned graph.
  const cleanedGraph: NavigationNetwork = { ...network, edges, restrictedAreas: zoneSpecs };
  const overallReached = reachableNodes(cleanedGraph);
  const walkReached = reachableNodes(networkForTravelMode(cleanedGraph, "walk"));
  const vehicleReached = reachableNodes(networkForTravelMode(cleanedGraph, "vehicle"));
  const nodePoint = new Map(cleanedGraph.nodes.map(node => [node.id, node.point]));

  // 4. Secure public buildings whose pin sits inside a restricted area.
  const placesStep4 = network.places.map(place => {
    if (place.access === "public" && place.point && zones.some(zone => pointInPolygon(place.point!, zone.coordinates))) {
      restrictedBuildings++;
      return { ...place, access: "restricted" as const };
    }
    return place;
  });
  const remainingPublicIds = new Set(placesStep4.filter(place => place.access === "public" && place.point).map(place => place.id));

  // 5. Disable or trim approved entrances on remaining public buildings that cannot be reached safely.
  const entrances: NetworkEntrance[] = network.entrances.map(entrance => {
    if (!entrance.approved || !remainingPublicIds.has(entrance.placeId)) return entrance;
    const point = nodePoint.get(entrance.nodeId);
    const inRestricted = Boolean(point && zones.some(zone => pointInPolygon(point, zone.coordinates)));
    if (!overallReached.has(entrance.nodeId) || inRestricted) {
      unapprovedEntrances++;
      return { ...entrance, approved: false };
    }
    const modes = travelModes(entrance);
    const reachableModes = modes.filter(mode => (mode === "walk" ? walkReached : vehicleReached).has(entrance.nodeId));
    if (reachableModes.length === 0) {
      unapprovedEntrances++;
      return { ...entrance, approved: false };
    }
    if (reachableModes.length < modes.length) {
      trimmedEntranceModes++;
      return { ...entrance, modes: [...reachableModes] };
    }
    return entrance;
  });

  // 6. Set placed public buildings with no reachable approved entrance to personnel-only.
  const reachablePublicPlaces = new Set(
    entrances.filter(entrance => entrance.approved && remainingPublicIds.has(entrance.placeId)).map(entrance => entrance.placeId),
  );
  const places = placesStep4.map(place => {
    if (place.access === "public" && place.point && !reachablePublicPlaces.has(place.id)) {
      hiddenBuildings++;
      return { ...place, access: "personnel" as const };
    }
    return place;
  });

  const totalChanges = closedRestrictedPaths + closedDisconnectedPaths + unapprovedEntrances + trimmedEntranceModes + hiddenBuildings + restrictedBuildings;
  return {
    network: parseNetwork({ ...network, edges, places, entrances }),
    summary: {
      closedRestrictedPaths,
      closedDisconnectedPaths,
      unapprovedEntrances,
      trimmedEntranceModes,
      hiddenBuildings,
      restrictedBuildings,
      totalChanges,
    },
  };
}

export function formatRepairSummary(summary: PublicationRepairSummary): string {
  const parts: string[] = [];
  if (summary.closedRestrictedPaths) parts.push(`${summary.closedRestrictedPaths} restricted path${summary.closedRestrictedPaths === 1 ? "" : "s"} closed`);
  if (summary.closedDisconnectedPaths) parts.push(`${summary.closedDisconnectedPaths} disconnected path${summary.closedDisconnectedPaths === 1 ? "" : "s"} closed`);
  if (summary.unapprovedEntrances) parts.push(`${summary.unapprovedEntrances} unreachable entrance${summary.unapprovedEntrances === 1 ? "" : "s"} disabled`);
  if (summary.trimmedEntranceModes) parts.push(`${summary.trimmedEntranceModes} entrance mode${summary.trimmedEntranceModes === 1 ? "" : "s"} adjusted`);
  if (summary.restrictedBuildings) parts.push(`${summary.restrictedBuildings} restricted building${summary.restrictedBuildings === 1 ? "" : "s"} secured`);
  if (summary.hiddenBuildings) parts.push(`${summary.hiddenBuildings} unreachable building${summary.hiddenBuildings === 1 ? "" : "s"} set to personnel-only`);
  return parts.length ? `${parts.join(", ")}. Press Ctrl+Z to undo.` : "No automatic fixes apply.";
}
