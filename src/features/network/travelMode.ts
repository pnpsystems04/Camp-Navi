import type { NavigationNetwork, NetworkEdge, TravelMode } from "./types";

// Existing work was authored for walking. Missing permissions never enable driving.
export const travelModes = (item: { modes?: TravelMode[] }): readonly TravelMode[] => item.modes ?? ["walk"];
export const pathAllowsMode = (edge: NetworkEdge, mode: TravelMode): boolean => travelModes(edge).includes(mode)
  && (mode !== "vehicle" || edge.pathType === "road");

/** The same filtered graph owns display, GPS matching, entrances and route solving. */
export function networkForTravelMode(network: NavigationNetwork, mode: TravelMode): NavigationNetwork {
  return { ...network,
    edges: network.edges.filter(edge => pathAllowsMode(edge, mode)).map(edge => mode === "vehicle" ? { ...edge, direction: edge.vehicleDirection ?? edge.direction } : edge),
    entrances: network.entrances.filter(entrance => travelModes(entrance).includes(mode)),
  };
}

/** Planning estimate: 4.32 km/h on foot; 10 km/h for campus vehicle travel. */
export const travelMetresPerMinute = (mode: TravelMode = "walk") => mode === "vehicle" ? 10000 / 60 : 72;
export const travelMinutes = (distanceM: number, mode: TravelMode = "walk") => Math.max(1, Math.ceil(distanceM / travelMetresPerMinute(mode)));
