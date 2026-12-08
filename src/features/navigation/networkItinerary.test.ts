import assert from "node:assert/strict";
import test from "node:test";
import { edgeLength } from "../network/graph";
import type { Coordinate, NetworkRoute } from "../network/types";
import { remainingNetworkRouteStops } from "./networkItinerary";

const a: Coordinate = [121.053, 14.608];
const b: Coordinate = [121.0533, 14.608];
const c: Coordinate = [121.0533, 14.6077];
const leg = (placeId: string, coordinates: Coordinate[]) => ({ placeId, coordinates, distanceM: Math.round(edgeLength(coordinates) * 100) / 100 });
const route: NetworkRoute = {
  status: "found", networkId: null, coordinates: [a, b, c, a],
  distanceM: edgeLength([a, b, c, a]), edgeIds: [], stops: ["office-a", "office-b", "@gate"],
  legs: [leg("office-a", [a, b]), leg("office-b", [b, c]), leg("@gate", [c, a])],
};

test("GPS reroutes keep upcoming stops and omit only reached intermediate stops", () => {
  const firstEnd = edgeLength([a, b]);
  const secondEnd = firstEnd + edgeLength([b, c]);
  assert.deepEqual(remainingNetworkRouteStops(route, firstEnd - 1), ["office-a", "office-b", "@gate"]);
  assert.deepEqual(remainingNetworkRouteStops(route, firstEnd), ["office-b", "@gate"]);
  assert.deepEqual(remainingNetworkRouteStops(route, secondEnd + 5), ["@gate"]);
  assert.deepEqual(remainingNetworkRouteStops(route, route.distanceM), ["@gate"]);
  assert.deepEqual(route.stops, ["office-a", "office-b", "@gate"]);
});

test("return-to-Gate-2 stops use the same progress rules and route replacement resets the offset", () => {
  const replacement: NetworkRoute = { ...route, coordinates: [b, c, a], stops: ["office-b", "@gate"], legs: route.legs.slice(1) };
  assert.deepEqual(remainingNetworkRouteStops(replacement, 0), ["office-b", "@gate"]);
  const viaGate: NetworkRoute = { ...route, stops: ["@gate", "office-b"], legs: [leg("@gate", [a, b]), leg("office-b", [b, c])] };
  assert.deepEqual(remainingNetworkRouteStops(viaGate, edgeLength([a, b])), ["office-b"]);
});

test("zero-length intermediate stops complete at the origin while the final stop remains explicit", () => {
  const alreadyAtStop: NetworkRoute = { ...route, stops: ["office-a", "office-b"], legs: [leg("office-a", [a]), leg("office-b", [a, b])] };
  assert.deepEqual(remainingNetworkRouteStops(alreadyAtStop, 0), ["office-b"]);
  assert.deepEqual(remainingNetworkRouteStops({ ...alreadyAtStop, stops: ["office-a"], legs: [leg("office-a", [a])] }, 0), ["office-a"]);
});

test("invalid progress never discards itinerary stops", () => {
  for (const offset of [NaN, Infinity, -1]) assert.deepEqual(remainingNetworkRouteStops(route, offset), route.stops);
});
