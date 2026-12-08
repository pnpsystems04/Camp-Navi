import assert from "node:assert/strict";
import test from "node:test";
import type { Json } from "../../src/contracts/database.types";
import type { SafeRouteV2 } from "../../src/contracts/safeRouteV2";
import {
  createSafeRouteRequestContextV2,
  isSafeRouteResponseCurrentV2,
  parseFacilitySafeRouteV2,
  parseSafeRouteV2,
} from "../../src/lib/safeRouteV2";
import { isCoordinateWithinCampBounds } from "../../src/features/navigation/routeGuidance";

const validRoute: SafeRouteV2 = {
  contract_version: 2,
  kind: "campnavi.safe-route",
  request_id: "request-current",
  reason_code: "ROUTE_FOUND",
  map: {
    canvas_id: "d9a06e9e-1b40-4e6e-8360-6b39fd94df19",
    version: 12,
    published_at: "2026-08-17T15:00:00.000Z",
  },
  distance: {
    route_m: 120,
    start_snap_m: 3.5,
    destination_snap_m: 1.5,
    total_m: 125,
    max_snap_m: 50,
  },
  nodes: {
    start: 10,
    destination: 14,
    traversed: [10, 11, 14],
  },
  requested_points: {
    start: { type: "Point", coordinates: [121.03, 14.6] },
    destination: { type: "Point", coordinates: [121.04, 14.61] },
  },
  snapped_points: {
    start: {
      edge_id: 20,
      geojson: { type: "Point", coordinates: [121.03002, 14.60001] },
      distance_m: 3.5,
    },
    destination: {
      edge_id: 24,
      geojson: { type: "Point", coordinates: [121.03999, 14.60999] },
      distance_m: 1.5,
    },
  },
  route_geojson: {
    type: "LineString",
    coordinates: [[121.03002, 14.60001], [121.03999, 14.60999]],
  },
};

function asJson(value: unknown): Json {
  return value as Json;
}

test("safe route v2 preserves explainable map, snap, node, and distance metadata", () => {
  assert.deepEqual(parseSafeRouteV2(asJson(validRoute)), validRoute);
});

test("safe route v2 rejects inconsistent total and per-point snap distances", () => {
  assert.throws(
    () => parseSafeRouteV2(asJson({
      ...validRoute,
      distance: { ...validRoute.distance, total_m: 124 },
    })),
    /contract version 2/,
  );
  assert.throws(
    () => parseSafeRouteV2(asJson({
      ...validRoute,
      snapped_points: {
        ...validRoute.snapped_points,
        start: { ...validRoute.snapped_points.start, distance_m: 4.5 },
      },
    })),
    /internally inconsistent/,
  );
});

test("same-edge route metadata cannot claim graph nodes", () => {
  const sameEdge = {
    ...validRoute,
    reason_code: "SAME_EDGE",
    nodes: { start: null, destination: null, traversed: [] },
  };
  assert.equal(parseSafeRouteV2(asJson(sameEdge)).reason_code, "SAME_EDGE");
  assert.throws(
    () => parseSafeRouteV2(asJson({
      ...sameEdge,
      nodes: { start: 10, destination: 10, traversed: [10] },
    })),
    /same-edge route/,
  );

  const sameNode = {
    ...validRoute,
    reason_code: "SAME_NODE",
    nodes: { start: 10, destination: 10, traversed: [10] },
  };
  assert.equal(parseSafeRouteV2(asJson(sameNode)).reason_code, "SAME_NODE");
  assert.throws(
    () => parseSafeRouteV2(asJson({
      ...validRoute,
      nodes: { start: 10, destination: 14, traversed: [11, 14] },
    })),
    /ordered traversed nodes/,
  );
});

test("facility route v2 requires approved entrance destination metadata", () => {
  const facilityRoute = {
    ...validRoute,
    kind: "campnavi.facility-safe-route",
    facility: {
      id: 42,
      entrance_location_id: 77,
      destination_geojson: validRoute.requested_points.destination,
    },
  };
  assert.equal(
    parseFacilitySafeRouteV2(asJson(facilityRoute)).facility.entrance_location_id,
    77,
  );
  assert.throws(
    () => parseFacilitySafeRouteV2(asJson({
      ...facilityRoute,
      facility: { ...facilityRoute.facility, entrance_location_id: null },
    })),
    /facility safe-route/,
  );
});

test("only the latest request for the active map may replace route state", () => {
  const latestRequest = {
    requestId: "request-current",
    expectedMapVersion: 12,
  };
  assert.equal(
    isSafeRouteResponseCurrentV2(validRoute, latestRequest, 12),
    true,
  );
  assert.equal(
    isSafeRouteResponseCurrentV2(
      { ...validRoute, request_id: "request-stale" },
      latestRequest,
      12,
    ),
    false,
  );
  assert.equal(
    isSafeRouteResponseCurrentV2(validRoute, latestRequest, 13),
    false,
  );
});

test("route request contexts use unique caller-owned IDs and validate versions", () => {
  const first = createSafeRouteRequestContextV2(12);
  const second = createSafeRouteRequestContextV2(12);
  assert.notEqual(first.requestId, second.requestId);
  assert.equal(first.expectedMapVersion, 12);
  assert.throws(
    () => createSafeRouteRequestContextV2(0),
    /positive integer/,
  );
});

test("isCoordinateWithinCampBounds accepts campus coordinates and rejects out-of-bounds", () => {
  // Gate 2
  assert.equal(isCoordinateWithinCampBounds([14.610426, 121.053093]), true);
  // Transformation Oval
  assert.equal(isCoordinateWithinCampBounds([14.6078, 121.0530]), true);
  // Extreme / negative coordinates
  assert.equal(isCoordinateWithinCampBounds([-14.610426, -121.053093]), false);
  // Distant location
  assert.equal(isCoordinateWithinCampBounds([14.5000, 120.9000]), false);
});
