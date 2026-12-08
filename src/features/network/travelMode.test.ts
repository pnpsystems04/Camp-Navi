import assert from "node:assert/strict";
import test from "node:test";
import { createNavigationNetwork, parseNetwork } from "./graph";
import { solveClientNavigationRoute } from "./clientRouteSolver";
import { networkForTravelMode, travelMinutes } from "./travelMode";
import { createCrameCampusNetwork } from "./crameCampusNetwork";
import { draftRouteNetwork } from "./networkReview";
import type { Coordinate, NavigationNetwork } from "./types";

function fixture(): NavigationNetwork {
  const network = createNavigationNetwork(), gate = network.nodes[0];
  const end: Coordinate = [121.0532, 14.6095], detour: Coordinate = [121.054, 14.61];
  return { ...network, nodes: [gate, { id: "end", point: end }, { id: "detour", point: detour }],
    places: [{ id: "office", name: "Fixture office", code: "", aliases: [], point: end, access: "public" }],
    entrances: [{ id: "door", placeId: "office", nodeId: "end", name: "Fixture entrance", approved: true, modes: ["walk", "vehicle"] }],
    edges: [
      { id: "crossing", source: gate.id, target: "end", coordinates: [gate.point, end], access: "public", open: true, direction: "both", modes: ["walk"], pathType: "crossing" },
      { id: "road-a", source: gate.id, target: "detour", coordinates: [gate.point, detour], access: "public", open: true, direction: "both", modes: ["vehicle"], pathType: "road", vehicleDirection: "forward" },
      { id: "road-b", source: "detour", target: "end", coordinates: [detour, end], access: "public", open: true, direction: "both", modes: ["vehicle"], pathType: "road", vehicleDirection: "forward" },
    ] };
}

test("walking uses a crossing while vehicles take their separate road route and obey one-way restrictions", () => {
  const network = parseNetwork(fixture());
  const walk = solveClientNavigationRoute({ network, travelMode: "walk", destinations: ["office"] });
  const drive = solveClientNavigationRoute({ network, travelMode: "vehicle", destinations: ["office"] });
  assert.deepEqual(walk.edgeIds, ["crossing"]);
  assert.deepEqual(drive.edgeIds, ["road-a", "road-b"]);
  assert.ok(drive.distanceM > walk.distanceM);
  assert.throws(() => solveClientNavigationRoute({ network, travelMode: "vehicle", startNode: "end", destinations: ["@gate"] }), /No available route/);
});

test("GPS projection and destination entrances use only the selected travel network", () => {
  const network = fixture();
  const startPoint: Coordinate = [121.05315, 14.60996];
  assert.ok(solveClientNavigationRoute({ network, travelMode: "walk", destinations: ["office"], startPoint }).edgeIds.length);
  assert.throws(() => solveClientNavigationRoute({ network, travelMode: "vehicle", destinations: ["office"], startPoint }), /GPS location/);
  network.entrances[0].modes = ["walk"];
  assert.throws(() => solveClientNavigationRoute({ network, travelMode: "vehicle", destinations: ["office"] }), /No available route/);
});

test("legacy paths remain walking-only and invalid pedestrian vehicle permissions are rejected", () => {
  const network = fixture();
  delete network.edges[0].modes;
  assert.equal(networkForTravelMode(network, "vehicle").edges.some(edge => edge.id === "crossing"), false);
  network.edges[0].modes = ["vehicle"];
  assert.throws(() => parseNetwork(network), /Invalid path/);
  network.edges[0].modes = [];
  assert.throws(() => parseNetwork(network), /Invalid path/);
});

test("both monument crossings are mapped for walking and excluded from vehicle routing", () => {
  const campus = draftRouteNetwork(createCrameCampusNetwork());
  for (const side of ["west", "east"]) {
    const crossings = campus.edges.filter(edge => edge.name === `General Rafael Crame Monument · ${side} pedestrian crossing`);
    assert.ok(crossings.length > 0);
    assert.ok(crossings.every(edge => edge.pathType === "crossing" && edge.open && JSON.stringify(edge.modes) === '["walk"]'));
    assert.ok(crossings.every(edge => !networkForTravelMode(campus, "vehicle").edges.some(other => other.id === edge.id)));
  }
  assert.equal(travelMinutes(720, "walk"), 10);
  assert.equal(travelMinutes(720, "vehicle"), 5);
  const monument = campus.places.find(place => place.name === "General Rafael Crame Monument")!;
  const walk = solveClientNavigationRoute({ network: campus, travelMode: "walk", destinations: [monument.id] });
  assert.ok(walk.edgeIds.every(id => !campus.edges.find(edge => edge.id === id)?.sourceUrl?.endsWith("/561276332")));
  assert.equal(campus.entrances.filter(entrance => entrance.id.startsWith("campus-monument-")).length, 2);
});
