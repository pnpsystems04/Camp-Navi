/** Rebuild the proposed campus snapshot from the retained OSM source. No cloud writes. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createCrameArterialNetwork } from "../src/features/network/crameArterialNetwork";
import { addEntrance, checkNetwork, distanceMeters, parseNetwork, projectToSegment, reachableNodes, withinCamp } from "../src/features/network/graph";
import { REFERENCE_BUILDING_LABELS } from "../src/features/network/referenceBuildingLabels";
import type { Coordinate } from "../src/features/network/types";

interface SourceWay { id: string; nodes: string[]; coordinates: Coordinate[]; tags: Record<string, string> }
const source = process.argv[2] ?? "scripts/fixtures/camp-crame-paths-2026-10-21.json";
const ways: SourceWay[] = JSON.parse(readFileSync(source, "utf8").replace(/^\uFEFF/, ""));
const network = createCrameArterialNetwork();
const legacyEdgeIds = new Set(network.edges.map((edge) => edge.id));
const parents = new Map(network.edges.map((edge) => [edge.id, edge.id]));
network.review = {
  status: "proposed", source: "OpenStreetMap API snapshot 21 October 2026; Camp-Navi campus network v2; existing public facility catalogue",
  note: "Campus-wide proposal. Roads are source geometry, not permission to walk. Every proposed access point needs a physical doorway and access check. The oval inner loop and clipped EDSA footbridge remain closed until an authorized connection is mapped. Three perimeter references remain outside this draft boundary.",
};
const originalNodes = [...network.nodes];
const nodeAt = (point: Coordinate, preferredId: string, sourceUrl: string) => {
  // Equal coordinates alone do not connect different OSM nodes or bridge levels.
  const existing = network.nodes.find((node) => node.id === preferredId)
    ?? originalNodes.find((node) => !node.id.startsWith("osm-") && distanceMeters(node.point, point) < 0.03 && network.edges.some((edge) => edge.sourceUrl === sourceUrl && (edge.source === node.id || edge.target === node.id)));
  if (existing) return existing;
  const node = { id: preferredId, point };
  network.nodes.push(node); return node;
};
const eligible = new Set(["unclassified", "service", "footway", "pedestrian", "residential", "path", "living_street", "steps"]);
for (const way of ways) {
  if (!eligible.has(way.tags.highway) || way.tags.foot === "no" || way.tags.access === "no" || way.tags.area === "yes") continue;
  for (let i = 1; i < way.coordinates.length; i++) {
    const a = way.coordinates[i - 1], b = way.coordinates[i];
    if (!withinCamp(a) || !withinCamp(b) || distanceMeters(a, b) < 0.1) continue;
    const sourceUrl = `https://www.openstreetmap.org/way/${way.id}`;
    const start = nodeAt(a, `osm-${way.nodes[i - 1]}`, sourceUrl), end = nodeAt(b, `osm-${way.nodes[i]}`, sourceUrl);
    const cuts = [{ fraction: 0, node: start }, { fraction: 1, node: end }];
    // Existing six-destination access nodes already split some source segments.
    // Retain those IDs and geometry rather than overlaying duplicate full segments.
    for (const node of originalNodes) {
      if (node.id.startsWith("osm-") || !network.edges.some((edge) => edge.sourceUrl === sourceUrl && (edge.source === node.id || edge.target === node.id))) continue;
      const projection = projectToSegment(node.point, a, b);
      if (projection.distance < 0.03 && projection.fraction > 0 && projection.fraction < 1) cuts.push({ fraction: projection.fraction, node });
    }
    cuts.sort((left, right) => left.fraction - right.fraction);
    for (let part = 1; part < cuts.length; part++) {
      const left = cuts[part - 1].node, right = cuts[part].node;
      if (distanceMeters(left.point, right.point) < 0.05) continue;
      if (network.edges.some((edge) => edge.sourceUrl === sourceUrl && ((edge.source === left.id && edge.target === right.id) || (edge.source === right.id && edge.target === left.id)))) continue;
      const direction = way.tags["oneway:foot"] === "yes" ? "forward" : way.tags["oneway:foot"] === "-1" ? "reverse" : "both";
      network.edges.push({ id: `campus-osm-${way.id}-${i}-${part}`, source: left.id, target: right.id, coordinates: [left.point, right.point],
        access: "public", open: true, direction, name: way.tags.name ?? (way.tags.highway === "footway" ? "Mapped footway · access review required" : "Mapped internal path · access review required"), sourceUrl });
    }
  }
}
const reached = reachableNodes(network);
for (const edge of network.edges) if (!reached.has(edge.source) || !reached.has(edge.target)) {
  edge.open = false;
  edge.name = edge.sourceUrl?.endsWith("/566985589") ? "Oval inner loop · connection review required"
    : edge.sourceUrl?.endsWith("/547654625") ? "EDSA footbridge fragment · outside connection review required"
    : "Disconnected source path · connection review required";
}

const normalized = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const coverage: Array<{ referenceId: string; name: string; status: "connected_proposal" | "perimeter_reference"; placeId?: string; entranceId?: string; offsetM?: number }> = [];
for (const reference of REFERENCE_BUILDING_LABELS) {
  if (reference.context === "perimeter" || !withinCamp(reference.point)) {
    coverage.push({ referenceId: reference.id, name: reference.name, status: "perimeter_reference" }); continue;
  }
  let place = network.places.find((item) => normalized(item.name) === normalized(reference.name));
  if (!place) place = network.places.find((item) => !item.point && [reference.name, ...reference.aliases].some((name) => normalized(name) === normalized(item.name) || (item.code && normalized(name) === normalized(item.code))));
  if (!place) {
    place = { id: `campus-${reference.id}`, name: reference.name, code: reference.aliases.find((alias) => alias.length <= 24) ?? "", aliases: reference.aliases.slice(0, 20), point: reference.point, access: "public" };
    network.places.push(place);
  } else if (!place.point) Object.assign(place, { name: reference.name, aliases: [...new Set([...place.aliases, ...reference.aliases])].slice(0, 20), point: reference.point, access: "public" });
  let entrance = network.entrances.find((item) => item.placeId === place!.id);
  if (!entrance) {
    let nearest: { point: Coordinate; distance: number } | null = null;
    for (const edge of network.edges.filter((item) => item.open && item.access === "public")) for (let i = 1; i < edge.coordinates.length; i++) {
      const projection = projectToSegment(reference.point, edge.coordinates[i - 1], edge.coordinates[i]);
      if (!nearest || projection.distance < nearest.distance) nearest = projection;
    }
    if (!nearest || nearest.distance > 65) throw new Error(`Missing nearby source path for ${reference.name}. Do not invent a connector.`);
    const beforeNodes = new Set(network.nodes.map((node) => node.id));
    const beforeEdges = new Map(network.edges.map((edge) => [edge.id, edge]));
    const attached = addEntrance(network, place.id, nearest.point);
    for (const node of attached.nodes) if (!beforeNodes.has(node.id)) {
      const oldId = node.id; node.id = `campus-access-${reference.id}`;
      for (const edge of attached.edges) { if (edge.source === oldId) edge.source = node.id; if (edge.target === oldId) edge.target = node.id; }
      attached.entrances.forEach((item) => { if (item.nodeId === oldId) item.nodeId = node.id; });
    }
    const split = [...beforeEdges.values()].find((edge) => attached.edges.some((next) => next.id === edge.id && (next.source !== edge.source || next.target !== edge.target)));
    for (const edge of attached.edges) if (!beforeEdges.has(edge.id)) {
      edge.id = `campus-split-${reference.id}`;
      if (split) parents.set(edge.id, parents.get(split.id) ?? split.id);
    }
    Object.assign(network, attached);
    entrance = network.entrances.at(-1)!;
    entrance.id = `campus-entrance-${reference.id}`;
    entrance.name = `${place.name.slice(0, 180)} · proposed path access; verify doorway`;
  }
  const point = network.nodes.find((node) => node.id === entrance!.nodeId)!.point;
  coverage.push({ referenceId: reference.id, name: reference.name, status: "connected_proposal", placeId: place.id, entranceId: entrance.id, offsetM: Math.round(distanceMeters(reference.point, point) * 10) / 10 });
}
const gateEdge = network.edges.find((edge) => edge.id === "starter-gate-connection")!;
gateEdge.id = "campus-gate-connection"; parents.set(gateEdge.id, "starter-gate-connection");
parseNetwork(network);
const errors = checkNetwork(network).filter((issue) => issue.kind === "error");
if (errors.length) throw new Error(JSON.stringify(errors));
const splitParents = Object.fromEntries([...parents].filter(([edgeId, parent]) => network.edges.some((edge) => edge.id === edgeId) && legacyEdgeIds.has(parent)));
const output = `// Proposed campus geometry derived from OpenStreetMap contributors, ODbL.\n// Source: https://www.openstreetmap.org/api/0.6/map?bbox=121.0501,14.6045,121.0567,14.6108\n// Snapshot: 21 October 2026. Regenerate with scripts/generate-crame-campus-network.ts.\n// Road geometry and projected access points do not establish pedestrian permission or physical doorways.\nimport type { NavigationNetwork } from "./types";\nexport const CRAME_CAMPUS_DATA = ${JSON.stringify(network, null, 2)} satisfies NavigationNetwork;\nexport const CAMPUS_REFERENCE_COVERAGE = ${JSON.stringify(coverage, null, 2)} as const;\nexport const CAMPUS_LEGACY_EDGE_PARENTS: Record<string, string> = ${JSON.stringify(splitParents, null, 2)};\n`;
const destination = "src/features/network/crameCampusData.ts";
if (!existsSync(destination) || readFileSync(destination, "utf8") !== output) writeFileSync(destination, output);
console.log(JSON.stringify({ nodes: network.nodes.length, paths: network.edges.length, open: network.edges.filter((edge) => edge.open).length, closed: network.edges.filter((edge) => !edge.open).length, places: network.places.filter((place) => place.point).length, entrances: network.entrances.length, coverage: coverage.filter((item) => item.status === "connected_proposal").length, perimeter: coverage.filter((item) => item.status === "perimeter_reference").length, errors: errors.length }));
