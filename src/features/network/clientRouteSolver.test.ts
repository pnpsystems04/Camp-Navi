import assert from "node:assert/strict";
import test from "node:test";
import { solveClientNavigationRoute } from "./clientRouteSolver";
import type { Coordinate, NavigationNetwork } from "./types";
import type { CampRoadblock } from "../../contracts/runtimeOperations";
import { fullStreetRoadblockSpan, pathBlockedByRoadblock, pathsOverlap, roadblockSpanBetweenPoints } from "./roadblockRouting";
import { parseRoadblockInput } from "../../contracts/roadblocks";

function createMockNetwork(): NavigationNetwork {
  const gatePoint: Coordinate = [121.053093, 14.610426];
  const junctionPoint: Coordinate = [121.053150, 14.609500];
  const entrancePoint: Coordinate = [121.053200, 14.608500];
  const detourPoint: Coordinate = [121.054000, 14.609500];

  return {
    version: 1,
    name: "Test Camp Crame",
    entryNodeId: "gate-2",
    nodes: [
      { id: "gate-2", point: gatePoint },
      { id: "junction-1", point: junctionPoint },
      { id: "entrance-feo", point: entrancePoint },
      { id: "detour-1", point: detourPoint },
    ],
    edges: [
      {
        id: "edge-main-1",
        source: "gate-2",
        target: "junction-1",
        coordinates: [gatePoint, junctionPoint],
        access: "public",
        open: true,
        direction: "both",
      },
      {
        id: "edge-main-2",
        source: "junction-1",
        target: "entrance-feo",
        coordinates: [junctionPoint, entrancePoint],
        access: "public",
        open: true,
        direction: "both",
      },
      {
        id: "edge-detour-1",
        source: "gate-2",
        target: "detour-1",
        coordinates: [gatePoint, detourPoint],
        access: "public",
        open: true,
        direction: "both",
      },
      {
        id: "edge-detour-2",
        source: "detour-1",
        target: "entrance-feo",
        coordinates: [detourPoint, entrancePoint],
        access: "public",
        open: true,
        direction: "both",
      },
    ],
    places: [
      {
        id: "place-feo",
        name: "Firearms and Explosives Office",
        code: "FEO",
        aliases: ["FEO", "CSG-FEO"],
        point: entrancePoint,
        access: "public",
      },
      {
        id: "place-restricted",
        name: "Restricted Armory",
        code: "ARMORY",
        aliases: ["ARMORY"],
        point: detourPoint,
        access: "restricted",
      },
    ],
    entrances: [
      {
        id: "ent-feo",
        placeId: "place-feo",
        nodeId: "entrance-feo",
        name: "FEO Front Entrance",
        approved: true,
      },
      {
        id: "ent-armory",
        placeId: "place-restricted",
        nodeId: "detour-1",
        name: "Armory Sentry Post",
        approved: true,
      },
    ],
  };
}

test("solveClientNavigationRoute finds direct shortest path", () => {
  const network = createMockNetwork();
  const route = solveClientNavigationRoute({
    network,
    destinations: ["place-feo"],
  });

  assert.equal(route.status, "found");
  assert.equal(route.stops.length, 1);
  assert.equal(route.stops[0], "place-feo");
  assert.deepEqual(route.edgeIds, ["edge-main-1", "edge-main-2"]);
  assert.ok(route.distanceM > 0);
  assert.equal(route.coordinates.length, 3);
});

test("solveClientNavigationRoute avoids closed roadblocks and takes alternate route", () => {
  const network = createMockNetwork();
  // Close the main pathway
  network.edges[0].open = false;

  const route = solveClientNavigationRoute({
    network,
    destinations: ["place-feo"],
  });

  assert.equal(route.status, "found");
  assert.deepEqual(route.edgeIds, ["edge-detour-1", "edge-detour-2"]);
});

test("saved path roadblocks cause walking and vehicle detours, and removal or expiry restores the shortest route", () => {
  const network = createMockNetwork();
  network.edges = network.edges.map(edge => ({ ...edge, modes: ["walk", "vehicle"], pathType: "road" }));
  network.entrances = network.entrances.map(entrance => ({ ...entrance, modes: ["walk", "vehicle"] }));
  const original = structuredClone(network);
  const block: CampRoadblock = { id: "roadblock-fixture", title: "Test closure", locationName: "Main path", reason: "maintenance", description: "", center: [14.61,121.0531], radiusMeters: 5,
    edgeId: network.edges[0].id, path: network.edges[0].coordinates, isActive: true, startsAt: new Date(Date.now() - 1000).toISOString(), expiresAt: new Date(Date.now() + 3600_000).toISOString() };
  for (const travelMode of ["walk", "vehicle"] as const) {
    const request = { network, travelMode, destinations: ["place-feo"] };
    assert.deepEqual(solveClientNavigationRoute({ ...request, roadblocks: [block] }).edgeIds, ["edge-detour-1", "edge-detour-2"]);
    for (const cleared of [{ ...block, isActive: false }, { ...block, expiresAt: new Date(Date.now() - 1).toISOString() }]) {
      assert.deepEqual(solveClientNavigationRoute({ ...request, roadblocks: [cleared] }).edgeIds, ["edge-main-1", "edge-main-2"]);
    }
    assert.throws(() => solveClientNavigationRoute({ ...request, network: { ...network, edges: network.edges.slice(0,2) }, roadblocks: [block] }), /No available route/);
  }
  assert.deepEqual(network, original);
  const [a,b] = block.path!, middle: Coordinate = [(a[0]+b[0])/2,(a[1]+b[1])/2];
  assert.equal(pathBlockedByRoadblock({ id: "later-split", coordinates: [middle,b] }, block), true);
  assert.equal(pathsOverlap([b, [b[0]+0.001,b[1]]], block.path!), false);
});

test("solveClientNavigationRoute enforces one-way direction constraints", () => {
  const network = createMockNetwork();
  // Set main edge 1 to reverse only (target -> source, so junction-1 -> gate-2)
  network.edges[0].direction = "reverse";

  const route = solveClientNavigationRoute({
    network,
    destinations: ["place-feo"],
  });

  // Must take the detour
  assert.deepEqual(route.edgeIds, ["edge-detour-1", "edge-detour-2"]);
});

test("solveClientNavigationRoute handles already_there when starting at destination entrance", () => {
  const network = createMockNetwork();
  const route = solveClientNavigationRoute({
    network,
    destinations: ["place-feo"],
    startNode: "entrance-feo",
  });

  assert.equal(route.status, "already_there");
  assert.equal(route.distanceM, 0);
  assert.equal(route.coordinates.length, 1);
});

test("solveClientNavigationRoute rejects destination with restricted access", () => {
  const network = createMockNetwork();
  assert.throws(
    () => solveClientNavigationRoute({ network, destinations: ["place-restricted"] }),
    /This building is not available for visitor navigation/,
  );
});

test("solveClientNavigationRoute projects valid GPS start point onto nearby edge", () => {
  const network = createMockNetwork();
  // Near the midpoint of gate-2 [121.053093, 14.610426] and junction-1 [121.053150, 14.609500]
  const nearPoint: Coordinate = [121.053120, 14.610000];

  const route = solveClientNavigationRoute({
    network,
    destinations: ["place-feo"],
    startPoint: nearPoint,
  });

  assert.equal(route.status, "found");
  assert.ok(route.coordinates.length >= 3);
});

test("solveClientNavigationRoute rejects GPS point too far from any walkway", () => {
  const network = createMockNetwork();
  const farPoint: Coordinate = [121.056000, 14.605000];

  assert.throws(
    () => solveClientNavigationRoute({ network, destinations: ["place-feo"], startPoint: farPoint }),
    /Your GPS location cannot be matched to an open walkway/,
  );
});

test("solveClientNavigationRoute supports multi-stop roundtrip with @gate", () => {
  const network = createMockNetwork();
  const route = solveClientNavigationRoute({
    network,
    destinations: ["place-feo", "@gate"],
  });

  assert.equal(route.status, "found");
  assert.equal(route.legs.length, 2);
  assert.equal(route.legs[0].placeId, "place-feo");
  assert.equal(route.legs[1].placeId, "@gate");
  assert.deepEqual(route.coordinates[0], route.coordinates[route.coordinates.length - 1]);
});

test("GPS at an interior shape vertex starts there rather than at the whole edge endpoint", () => {
  const network = createMockNetwork();
  const bend: Coordinate = [121.05315, 14.6101];
  network.edges[0].coordinates.splice(1, 0, bend);
  const route = solveClientNavigationRoute({ network, destinations: ["place-feo"], startPoint: bend });
  assert.deepEqual(route.coordinates[0], bend);
  assert.notDeepEqual(route.coordinates[0], network.nodes[0].point);
  assert.notDeepEqual(route.coordinates[0], network.nodes[1].point);
  const reverse = solveClientNavigationRoute({ network, destinations: ["@gate"], startPoint: bend });
  assert.deepEqual(reverse.coordinates[0], bend);
  assert.deepEqual(reverse.coordinates.at(-1), network.nodes[0].point);
});

test("Point A to Point B roadblock spans support partial-edge and multi-edge closures and pass contract validation", () => {
  const network = createMockNetwork();
  network.edges[0].name = "Colonel Lagman Street";
  network.edges[1].name = "Colonel Lagman Street";

  const pointA: Coordinate = [121.053110, 14.610150];
  const pointBOnSameEdge: Coordinate = [121.053135, 14.609750];
  const partialSpan = roadblockSpanBetweenPoints(network, pointA, pointBOnSameEdge);
  assert.ok(partialSpan);
  assert.equal(partialSpan.edgeCount, 1);
  assert.match(partialSpan.edgeId, /^span_/);
  assert.equal(pathBlockedByRoadblock(network.edges[0], {
    id: "rb-1", title: "Maintenance roadblock", reason: "maintenance", locationName: partialSpan.locationName, description: "",
    center: partialSpan.center, radiusMeters: 5, isActive: true, startsAt: new Date(Date.now() - 1000).toISOString(),
    expiresAt: new Date(Date.now() + 3600_000).toISOString(), edgeId: partialSpan.edgeId, path: partialSpan.path,
  }), true);
  assert.equal(pathBlockedByRoadblock(network.edges[1], {
    id: "rb-1", title: "Maintenance roadblock", reason: "maintenance", locationName: partialSpan.locationName, description: "",
    center: partialSpan.center, radiusMeters: 5, isActive: true, startsAt: new Date(Date.now() - 1000).toISOString(),
    expiresAt: new Date(Date.now() + 3600_000).toISOString(), edgeId: partialSpan.edgeId, path: partialSpan.path,
  }), false);

  const pointBAcrossJunction: Coordinate = [121.053185, 14.608800];
  const multiSpan = roadblockSpanBetweenPoints(network, pointA, pointBAcrossJunction);
  assert.ok(multiSpan);
  assert.equal(multiSpan.edgeCount, 2);
  assert.ok(multiSpan.path.length >= 3);
  const block: CampRoadblock = {
    id: "rb-2",
    ...parseRoadblockInput({
      title: "Maintenance roadblock",
      reason: "maintenance",
      locationName: multiSpan.locationName,
      description: "",
      center: multiSpan.center,
      radiusMeters: 5,
      isActive: true,
      startsAt: new Date(Date.now() - 1000).toISOString(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      edgeId: multiSpan.edgeId,
      path: multiSpan.path,
    }),
  };
  const route = solveClientNavigationRoute({ network, destinations: ["place-feo"], roadblocks: [block] });
  assert.deepEqual(route.edgeIds, ["edge-detour-1", "edge-detour-2"]);
});

test("fullStreetRoadblockSpan selects connected segments sharing a street name without spilling onto other streets", () => {
  const network = createMockNetwork();
  network.edges[0].name = "Colonel Lagman Street";
  network.edges[1].name = "Colonel Lagman Street";
  network.edges[2].name = "General de los Reyes Street";
  network.edges[3].name = "Mapped internal path · access review required";

  const fullStreet = fullStreetRoadblockSpan(network, [121.053115, 14.610050]);
  assert.ok(fullStreet);
  assert.equal(fullStreet.edgeCount, 2);
  assert.match(fullStreet.locationName, /Colonel Lagman Street \(full street/);
  assert.equal(pathsOverlap(network.edges[0].coordinates, fullStreet.path), true);
  assert.equal(pathsOverlap(network.edges[1].coordinates, fullStreet.path), true);
  assert.equal(pathsOverlap(network.edges[2].coordinates, fullStreet.path), false);

  const generic = fullStreetRoadblockSpan(network, [121.053600, 14.609000]);
  assert.ok(generic);
  assert.equal(generic.edgeCount, 1);
  assert.doesNotMatch(generic.locationName, /full street/);
});
