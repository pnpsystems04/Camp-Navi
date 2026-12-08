import assert from "node:assert/strict";
import test from "node:test";
import { resolveDeviceRouteOrigin } from "./routeOrigin";
import { GPS_SIMULATION_NETWORK } from "./gpsSimulationFixture";
import { solveClientNavigationRoute } from "../network/clientRouteSolver";
import { advanceNetworkProgress, initialNetworkProgress, matchNetworkPosition } from "./networkGuidance";

test("a fresh ±97m reading plans from its own path rather than Gate 2 without qualifying for arrival", () => {
  const fix = { point: [121.0533, 14.60785] as [number, number], accuracy: 97, updatedAt: 100_000 };
  const origin = resolveDeviceRouteOrigin(GPS_SIMULATION_NETWORK, fix, 100_000);
  assert.ok(origin);
  assert.equal(origin.estimated, true);
  assert.deepEqual(origin.point, fix.point);
  assert.notDeepEqual(origin.point, GPS_SIMULATION_NETWORK.nodes[0].point);
  const route = solveClientNavigationRoute({ network: GPS_SIMULATION_NETWORK, startPoint: origin.point, destinations: ["@gate"] });
  assert.deepEqual(route.coordinates[0], fix.point);
  assert.equal(route.stops[0], "@gate");
  assert.ok(route.distanceM > 25);
  assert.equal(matchNetworkPosition(GPS_SIMULATION_NETWORK, fix), null);
  assert.equal(advanceNetworkProgress(GPS_SIMULATION_NETWORK, route, fix, initialNetworkProgress(), 100_000).arrived, false);
});

test("planning can reach a nearby path beyond the live 8m match without drawing an unmapped connector", () => {
  const fix = { point: [121.05355, 14.60785] as [number, number], accuracy: 97, updatedAt: 100_000 };
  const origin = resolveDeviceRouteOrigin(GPS_SIMULATION_NETWORK, fix, 100_000);
  assert.ok(origin);
  assert.ok(origin.offsetM > 8 && origin.offsetM < 97);
  assert.equal(origin.estimated, true);
  const route = solveClientNavigationRoute({ network: GPS_SIMULATION_NETWORK, startPoint: origin.point, destinations: ["test-office"] });
  assert.deepEqual(route.coordinates[0], origin.point);
  assert.notDeepEqual(route.coordinates[0], fix.point);
  assert.ok(route.distanceM > 25);
});

test("stale, malformed, outside and operationally simulated readings cannot supply a planning origin", () => {
  const valid = { point: [121.0533, 14.60785] as [number, number], accuracy: 97, updatedAt: 100_000 };
  for (const fix of [null, { ...valid, updatedAt: 80_000 }, { ...valid, updatedAt: 102_000 }, { ...valid, accuracy: NaN }, { ...valid, point: [121, 14] as [number, number] }, { ...valid, source: "simulated" as const }]) {
    assert.equal(resolveDeviceRouteOrigin(GPS_SIMULATION_NETWORK, fix, 100_000), null);
  }
  assert.ok(resolveDeviceRouteOrigin(GPS_SIMULATION_NETWORK, { ...valid, source: "simulated" }, 100_000, "simulation"));
});

test("ambiguous, closed, restricted or removed paths cannot supply a GPS origin", () => {
  const ambiguous: [number, number] = [121.05315, 14.60803];
  assert.equal(resolveDeviceRouteOrigin(GPS_SIMULATION_NETWORK, { point: ambiguous, accuracy: 97, updatedAt: 100_000 }, 100_000), null);
  const point: [number, number] = [121.0533, 14.60785];
  const fix = { point, accuracy: 5, updatedAt: 100_000 };
  const origin = resolveDeviceRouteOrigin(GPS_SIMULATION_NETWORK, fix, 100_000);
  assert.ok(origin);
  assert.equal(origin.source, "device");
  assert.equal(origin.observedAt, fix.updatedAt);
  assert.equal(origin.accuracy, fix.accuracy);
  for (const unavailable of [
    { ...GPS_SIMULATION_NETWORK, edges: [] },
    { ...GPS_SIMULATION_NETWORK, edges: GPS_SIMULATION_NETWORK.edges.map(edge => ({ ...edge, open: false })) },
    { ...GPS_SIMULATION_NETWORK, edges: GPS_SIMULATION_NETWORK.edges.map(edge => ({ ...edge, access: "restricted" as const })) },
    { ...GPS_SIMULATION_NETWORK, restrictedAreas: [{ id: "blocked", coordinates: [[121.052,14.607], [121.054,14.607], [121.054,14.609], [121.052,14.609]] as [number,number][] }] },
  ]) assert.equal(resolveDeviceRouteOrigin(unavailable, fix, 100_000), null);
  assert.equal(resolveDeviceRouteOrigin(GPS_SIMULATION_NETWORK, { ...fix, point: [121.058,14.611] }, 100_000), null);
});

test("new facility and return routes use their supplied current origins independently", () => {
  const first = resolveDeviceRouteOrigin(GPS_SIMULATION_NETWORK, { point: [121.0533,14.60785], accuracy: 5, updatedAt: 100_000 }, 100_000)!;
  const outbound = solveClientNavigationRoute({ network: GPS_SIMULATION_NETWORK, startPoint: first.point, destinations: ["test-office"] });
  const second = resolveDeviceRouteOrigin(GPS_SIMULATION_NETWORK, { point: [121.05285,14.608], accuracy: 5, updatedAt: 101_000 }, 101_000)!;
  const next = solveClientNavigationRoute({ network: GPS_SIMULATION_NETWORK, startPoint: second.point, destinations: ["test-clinic"] });
  const exit = solveClientNavigationRoute({ network: GPS_SIMULATION_NETWORK, startPoint: second.point, destinations: ["@gate"] });
  assert.deepEqual(outbound.coordinates[0], first.point);
  assert.deepEqual(next.coordinates[0], second.point);
  assert.deepEqual(exit.coordinates[0], second.point);
  assert.notDeepEqual(next.coordinates[0], outbound.coordinates[0]);
});
