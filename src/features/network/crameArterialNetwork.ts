import { CRAME_ARTERIAL_DATA } from "./crameArterialData";
import { parseNetwork } from "./graph";
import type { NavigationNetwork } from "./types";

export const STARTER_DESCRIPTION = "OpenStreetMap road and footway geometry with six proposed facility access points. Verify sidewalks, crossings, doorways, and visitor permission before publication.";

export function createCrameArterialNetwork(): NavigationNetwork {
  return parseNetwork(CRAME_ARTERIAL_DATA);
}

/** Stable IDs make repeat imports explicit; existing work is never replaced. */
export function mergeCrameArterialNetwork(current: NavigationNetwork): NavigationNetwork {
  if (current.edges.some((edge) => edge.id === "starter-gate-connection")) throw new Error("The starter is already in this draft. Undo the import before loading it again.");
  const starter = createCrameArterialNetwork();
  const gate = current.nodes.find((node) => node.id === current.entryNodeId)!;
  const nodes = starter.nodes.filter((node) => node.id !== starter.entryNodeId);
  if (nodes.some((node) => current.nodes.some((existing) => existing.id === node.id))) throw new Error("This draft already contains starter node IDs. Keep the existing work or undo the earlier import.");
  const places = [...current.places];
  for (const place of starter.places) {
    const index = places.findIndex((existing) => existing.id === place.id);
    if (index < 0) places.push(place);
    else if (!places[index].point && place.point) places[index] = place;
  }
  return parseNetwork({
    ...current, places, nodes: [...current.nodes, ...nodes],
    entrances: [...current.entrances, ...starter.entrances],
    edges: [...current.edges, ...starter.edges.map((edge) => edge.source === starter.entryNodeId
      ? { ...edge, source: current.entryNodeId, coordinates: [gate.point, ...edge.coordinates.slice(1)] } : edge)],
    review: starter.review,
  });
}
