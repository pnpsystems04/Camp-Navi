import type { Feature, Geometry } from "geojson";
import { isRestrictedCondoPlace, publicNetwork } from "./graph";
import type { NavigationNetwork, NetworkSelection } from "./types";

export type MapAudience = "network" | "visitor" | "monitor";
export interface MapCameraRequest { kind: "route" | "campus" | "north"; sequence: number }
export function networkPlaceVisible(id: string, audience: MapAudience, visiblePlaceIds?: readonly string[]) {
  return audience !== "visitor" || !visiblePlaceIds || visiblePlaceIds.includes(id);
}
export function networkMapFeatures(network: NavigationNetwork, selection: NetworkSelection | undefined, editing: boolean, showRestrictedAreas: boolean, audience: MapAudience, visiblePlaceIds?: readonly string[], showFacilities = true, selectedEdgeIds?: readonly string[], selectedNodeIds?: readonly string[]): Feature[] {
  const visitor = audience === "visitor", visible = visitor ? publicNetwork(network) : network;
  const selected = (kind: string, id: string) =>
    (selection?.kind === kind && selection.id === id)
    || (kind === "edge" && Boolean(selectedEdgeIds?.includes(id)))
    || (kind === "node" && Boolean(selectedNodeIds?.includes(id)));
  const feature = (geometry: Geometry, properties: Record<string, unknown>): Feature => ({ type: "Feature", geometry, properties });
  const features: Feature[] = visible.edges.filter((edge) => audience !== "monitor" && (!visitor || edge.open)).map((edge) => feature({ type: "LineString", coordinates: edge.coordinates }, visitor
    ? { id: edge.id, kind: "edge", pathType: edge.pathType ?? "footway", open: true, access: "public", selected: false, proposed: false }
    : { ...edge, kind: "edge", proposed: network.review?.status === "proposed", selected: selected("edge", edge.id) }));
  if (!visitor && (editing || showRestrictedAreas)) for (const area of network.restrictedAreas ?? []) features.push(feature({ type: "Polygon", coordinates: [area.coordinates] }, { kind: "restricted-area", id: area.id }));
  for (const place of visible.places) {
    if (audience !== "visitor" && !showFacilities) continue;
    if (audience !== "network" && isRestrictedCondoPlace(place)) continue;
    if (audience !== "monitor" && place.point && networkPlaceVisible(place.id, audience, visiblePlaceIds)) features.push(feature({ type: "Point", coordinates: place.point }, { id: place.id, kind: "place", selected: selected("place", place.id) }));
    if (place.footprint) features.push(feature({ type: "Polygon", coordinates: [place.footprint] }, { id: place.id, kind: "footprint", selected: selected("place", place.id), height: place.height ?? 7 }));
  }
  for (const node of visible.nodes) {
    if (audience === "monitor") continue;
    const entrance = visible.entrances.some((item) => item.nodeId === node.id);
    if (audience !== "network" ? node.id !== visible.entryNodeId : !editing && node.id !== visible.entryNodeId && !entrance) continue;
    features.push(feature({ type: "Point", coordinates: node.point }, { id: node.id, kind: node.id === visible.entryNodeId ? "gate" : entrance ? "entrance" : "node", selected: !visitor && selected("node", node.id) }));
  }
  return features;
}
