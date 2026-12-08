import { isRestrictedCondoPlace } from "./graph";
import { travelModes } from "./travelMode";
import type { NavigationNetwork, TravelMode } from "./types";

/** Facility names label real, approved entrance nodes; junction IDs remain internal. */
export function builderRouteStarts(network: NavigationNetwork, mode?: TravelMode) {
  const nodes = new Set(network.nodes.map(node => node.id));
  return network.places.filter(place => place.point && place.access === "public" && place.name.trim() && !isRestrictedCondoPlace(place)).flatMap(place => {
    const entrances = network.entrances.filter(entrance => entrance.placeId === place.id && entrance.approved
      && nodes.has(entrance.nodeId) && (!mode || travelModes(entrance).includes(mode)));
    return entrances.map((entrance, index) => ({
      id: entrance.id,
      nodeId: entrance.nodeId,
      label: entrances.length > 1 ? `${place.name} — Entrance ${index + 1}` : place.name,
    }));
  }).sort((a, b) => a.label.localeCompare(b.label, "en"));
}
