import assert from "node:assert/strict";
import test from "node:test";
import type { SafeRouteV2 } from "../../contracts/safeRouteV2";
import { isSafeRouteResponseCurrentV2 } from "../../lib/safeRouteV2";
import {
  canConfirmArrival,
  classifyGpsFreshness,
  classifyRouteFailure,
  createRouteSteps,
  percentile95,
  shouldRequestRoute,
} from "./routeGuidance";

test("arrival requires a fresh accurate device fix even at zero fallback distance", () => {
  for (const source of ["initial", "fallback", "simulated"] as const) {
    assert.equal(canConfirmArrival(source, "fresh", 5, 0), false);
  }
  for (const freshness of ["waiting", "stale", "simulated", "fallback"] as const) {
    assert.equal(canConfirmArrival("device", freshness, 5, 0), false);
  }
  for (const accuracy of [null, -1, 26, NaN, Infinity]) {
    assert.equal(canConfirmArrival("device", "fresh", accuracy, 0), false);
  }
  for (const distance of [null, -1, 31, NaN, Infinity]) {
    assert.equal(canConfirmArrival("device", "fresh", 5, distance), false);
  }
  assert.equal(canConfirmArrival("device", "fresh", 5, 0), true);
  assert.equal(canConfirmArrival("device", "fresh", 25, 30), true);
});

test("slow GPS updates become stale while simulated positions remain explicit", () => {
  const now = 1_725_000_020_000;
  assert.equal(classifyGpsFreshness("device", now - 2_000, now), "fresh");
  assert.equal(classifyGpsFreshness("device", now - 16_000, now), "stale");
  assert.equal(classifyGpsFreshness("simulated", now - 60_000, now), "simulated");
  assert.equal(classifyGpsFreshness("fallback", null, now), "fallback");
});

test("GPS jitter does not reroute, but meaningful movement does", () => {
  const origin: [number, number] = [14.610426, 121.053093];
  const shortMove: [number, number] = [14.61044, 121.053093];
  const meaningfulMove: [number, number] = [14.61053, 121.053093];
  const route: [number, number][] = [origin, [14.611, 121.053093]];

  assert.equal(shouldRequestRoute({ current: shortMove, lastRequested: origin, route, accuracy: 5 }), false);
  assert.equal(shouldRequestRoute({ current: meaningfulMove, lastRequested: origin, route, accuracy: 5 }), true);
  assert.equal(shouldRequestRoute({ current: meaningfulMove, lastRequested: origin, route, accuracy: 20 }), false);
});

test("out-of-bounds and map-version failures produce recoverable states", () => {
  assert.equal(classifyRouteFailure("OUTSIDE_ACTIVE_MAP", "outside").status, "off_network");
  assert.equal(classifyRouteFailure("NO_SAFE_ROUTE", "none").status, "no_route");
  assert.equal(classifyRouteFailure("MAP_VERSION_CHANGED", "changed").status, "map_changed");
});

test("stale request IDs and superseded map versions cannot be committed", () => {
  const route = { request_id: "old-request", map: { version: 4 } } as SafeRouteV2;
  const latest = { requestId: "new-request", expectedMapVersion: 4 };
  assert.equal(isSafeRouteResponseCurrentV2(route, latest, 4), false);

  const matchingRequest = { ...route, request_id: "new-request" };
  assert.equal(isSafeRouteResponseCurrentV2(matchingRequest, latest, 5), false);
  assert.equal(isSafeRouteResponseCurrentV2(matchingRequest, latest, 4), true);
});

test("phone routing measurements report a deterministic p95", () => {
  assert.equal(percentile95([]), null);
  assert.equal(percentile95([500, 120, 300, 200, 100]), 500);
});

test("calculated route geometry becomes civilian step-by-step directions", () => {
  const steps = createRouteSteps([
    [14.610, 121.053],
    [14.611, 121.053],
    [14.611, 121.054],
  ], "Visitor Center");

  assert.match(steps[0], /heading north/i);
  assert.ok(steps.some((step) => /turn right/i.test(step)));
  assert.match(steps.at(-1) ?? "", /arrive at Visitor Center/i);
});
