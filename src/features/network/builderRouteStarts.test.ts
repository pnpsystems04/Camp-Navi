import assert from "node:assert/strict";
import test from "node:test";
import { builderRouteStarts } from "./builderRouteStarts";
import type { NavigationNetwork } from "./types";

function fixture(): NavigationNetwork {
  return { version: 1, name: "Route-start fixture", entryNodeId: "gate", edges: [],
    nodes: [{ id: "gate", point: [121.053, 14.608] }, { id: "hospital-door", point: [121.054, 14.608] }, { id: "bank-door", point: [121.055, 14.608] }, { id: "osm-junction", point: [121.056, 14.608] }],
    places: [
      { id: "hospital", name: "Camp Crame General Hospital", code: "Hospital", aliases: [], access: "public", point: [121.054, 14.608] },
      { id: "bank", name: "Land Bank", code: "LB", aliases: [], access: "public", point: [121.055, 14.608] },
    ],
    entrances: [
      { id: "hospital-entrance", placeId: "hospital", nodeId: "hospital-door", name: "Proposed access; verify doorway", approved: true },
      { id: "bank-entrance", placeId: "bank", nodeId: "bank-door", name: "Door", approved: true, modes: ["walk", "vehicle"] },
    ],
  };
}

test("route starts show full facility names and preserve exact entrance nodes for the selected travel mode", () => {
  const network = fixture();
  const before = structuredClone(network);
  assert.deepEqual(builderRouteStarts(network, "walk"), [
    { id: "hospital-entrance", nodeId: "hospital-door", label: "Camp Crame General Hospital" },
    { id: "bank-entrance", nodeId: "bank-door", label: "Land Bank" },
  ]);
  assert.deepEqual(builderRouteStarts(network, "vehicle"), [{ id: "bank-entrance", nodeId: "bank-door", label: "Land Bank" }]);
  assert.deepEqual(network, before, "listing starts never modifies the map");
});

test("route starts exclude unnamed junctions, dangling entrances, unapproved access and private or unplaced facilities", () => {
  const network = fixture();
  network.entrances.push(
    { ...network.entrances[0], id: "unapproved", approved: false },
    { ...network.entrances[0], id: "missing-node", nodeId: "missing" },
    { ...network.entrances[0], id: "missing-facility", placeId: "missing" },
  );
  for (const change of [{ access: "personnel" as const }, { access: "restricted" as const }, { point: null }, { name: " " }]) {
    network.places[0] = { ...fixture().places[0], ...change };
    assert.deepEqual(builderRouteStarts(network, "walk").map(item => item.label), ["Land Bank"]);
  }
});

test("multiple entrances and facilities sharing a node retain distinct choices without exposing node identifiers", () => {
  const network = fixture();
  network.entrances.push({ ...network.entrances[0], id: "hospital-second", nodeId: "bank-door" });
  const starts = builderRouteStarts(network, "walk");
  assert.deepEqual(starts, [
    { id: "hospital-entrance", nodeId: "hospital-door", label: "Camp Crame General Hospital — Entrance 1" },
    { id: "hospital-second", nodeId: "bank-door", label: "Camp Crame General Hospital — Entrance 2" },
    { id: "bank-entrance", nodeId: "bank-door", label: "Land Bank" },
  ]);
  assert.equal(new Set(starts.map(item => item.id)).size, starts.length);
});

test("route starts exclude restricted officer condos", () => {
  const network = fixture();
  network.places.push({ id: "campus-reference-4913a4292cccdfdc", name: "Condo 15", code: "", aliases: [], access: "public", point: [121.05237, 14.6048618] });
  network.entrances.push({ id: "condo-entrance", placeId: "campus-reference-4913a4292cccdfdc", nodeId: "bank-door", name: "Door", approved: true });
  assert.equal(builderRouteStarts(network, "walk").some(item => /condo/i.test(item.label)), false);
});
