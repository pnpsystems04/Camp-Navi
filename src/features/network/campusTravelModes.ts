import { CAMPUS_WAY_PERMISSIONS } from "./campusWayPermissions";
import type { NavigationNetwork, NetworkEdge, TravelMode } from "./types";

/** Enrich proposed source paths only. Explicit administrator permissions take precedence. */
export function withCampusTravelModes(network: NavigationNetwork): NavigationNetwork {
  if (network.review?.status !== "proposed") return network;
  const upgradingMonument = network.edges.some(edge => !edge.modes && edge.sourceUrl?.endsWith("/561276332"));
  const edges = network.edges.map((edge): NetworkEdge => {
    if (edge.modes) return edge;
    const wayId = edge.sourceUrl?.split("/").at(-1);
    const rule = wayId ? CAMPUS_WAY_PERMISSIONS[wayId] : /^(campus|starter)-gate-connection$/.test(edge.id)
      ? { modes: ["walk", "vehicle"] as TravelMode[], pathType: "road" as const, vehicleDirection: "both" as const } : undefined;
    if (!rule) return edge;
    const name = wayId === "561276333" ? "General Rafael Crame Monument · west pedestrian crossing"
      : wayId === "561276334" ? "General Rafael Crame Monument · east pedestrian crossing" : edge.name;
    // Keep pedestrians on the source crossings around the monument, away from its circular vehicle carriageway.
    return { ...edge, ...rule, modes: wayId === "561276332" ? ["vehicle"] : [...rule.modes], name };
  });
  const entrances = network.entrances.map(entrance => {
    if (entrance.modes || !/proposed|verify doorway/i.test(entrance.name)) return entrance;
    const modes = (["walk", "vehicle"] as TravelMode[]).filter(mode => edges.some(edge => edge.open && edge.modes?.includes(mode)
      && (edge.source === entrance.nodeId || edge.target === entrance.nodeId)));
    return modes.length ? { ...entrance, modes } : entrance;
  });
  const monument = network.places.find(place => place.name === "General Rafael Crame Monument");
  if (upgradingMonument && monument) for (const [side, way] of [["west", "561276333"], ["east", "561276334"]]) {
    const id = `campus-monument-${side}-pedestrian`;
    if (entrances.some(entrance => entrance.id === id)) continue;
    const crossing = edges.filter(edge => edge.sourceUrl?.endsWith(`/${way}`));
    const nodeIds = new Set(crossing.flatMap(edge => [edge.source, edge.target]));
    const nodes = network.nodes.filter(node => nodeIds.has(node.id));
    const node = nodes.sort((a, b) => Math.hypot(a.point[0] - monument.point![0], a.point[1] - monument.point![1]) - Math.hypot(b.point[0] - monument.point![0], b.point[1] - monument.point![1]))[0];
    if (node) entrances.push({ id, placeId: monument.id, nodeId: node.id, name: `Monument ${side} pedestrian access · verify approach`, approved: true, modes: ["walk"] });
  }
  return { ...network, edges, entrances };
}
