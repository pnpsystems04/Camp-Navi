import assert from "node:assert/strict";
import test from "node:test";
import { createCivilianActiveTripSummary, createCivilianHud, civilianGuidanceIssue, type CivilianGuidanceInput } from "./civilianHud";
import { createNetworkManeuvers, initialNetworkProgress } from "./networkGuidance";
import type { Coordinate, NavigationNetwork, NetworkRoute } from "../network/types";
import { edgeLength } from "../network/graph";

const a: Coordinate = [121.053, 14.608], b: Coordinate = [121.0533, 14.608], c: Coordinate = [121.0533, 14.6077];
const network: NavigationNetwork = { version: 1, name: "HUD fixture", entryNodeId: "a", nodes: [{ id: "a", point: a }, { id: "b", point: b }, { id: "c", point: c }],
  edges: [{ id: "ab", source: "a", target: "b", coordinates: [a, b], access: "public", open: true, direction: "both" }, { id: "bc", source: "b", target: "c", coordinates: [b, c], access: "public", open: true, direction: "both" }],
  places: [{ id: "office", name: "Fixture office", code: "FIX", aliases: [], point: c, access: "public" }], entrances: [{ id: "door", placeId: "office", nodeId: "c", name: "Visitor entrance", approved: true }] };
const route: NetworkRoute = { status: "found", networkId: "fixture", coordinates: [a, b, c], distanceM: edgeLength([a, b, c]), edgeIds: ["ab", "bc"], stops: ["office"], legs: [{ placeId: "office", coordinates: [a, b, c], distanceM: edgeLength([a, b, c]) }] };
const maneuvers = createNetworkManeuvers(route, { office: "Fixture office" });
function input(): CivilianGuidanceInput {
  return { network, route, routeCurrent: true, gpsMode: true, fix: { point: a, accuracy: 5, updatedAt: Date.now(), source: "device" }, quality: "fresh", locationError: null,
    busy: false, error: null, closureConflict: false, progress: initialNetworkProgress() };
}
function hud(overrides = {}) {
  return createCivilianHud({ ...input(), planned: true, pending: false, active: false, origin: "Gate 2", destination: "Fixture office", maneuvers, nextManeuver: maneuvers[1], ...overrides });
}

test("HUD derives Explore, pending Preview, and ready walking estimates from the existing route", () => {
  assert.deepEqual(hud({ planned: false }), { mode: "explore" });
  const preview = hud(); assert.equal(preview.mode, "preview");
  if (preview.mode !== "preview") return;
  assert.equal(preview.minutes, Math.max(1, Math.ceil(route.distanceM / 72)));
  assert.equal(preview.distanceM, Math.round(route.distanceM));
  const pending = hud({ pending: true, routeCurrent: false });
  assert.equal(pending.mode, "preview");
  if (pending.mode === "preview") { assert.equal(pending.distanceM, null); assert.match(pending.message!, /Updating/); }
});

test("only a current route with usable GPS on an open walkway can start guidance", () => {
  assert.equal(civilianGuidanceIssue(input()), null);
  for (const quality of ["waiting", "weak", "stale", "simulated"] as const) assert.ok(civilianGuidanceIssue({ ...input(), quality }));
  for (const override of [{ gpsMode: false }, { routeCurrent: false }, { busy: true }, { closureConflict: true }, { error: "Route failed" }, { locationError: "Location permission denied" }, { route: null }]) {
    assert.ok(civilianGuidanceIssue({ ...input(), ...override }));
  }
  assert.match(civilianGuidanceIssue({ ...input(), fix: { ...input().fix!, point: [121.0, 14.6] } })!, /outside/);
  assert.ok(civilianGuidanceIssue({ ...input(), network: { ...network, edges: network.edges.map(edge => ({ ...edge, open: false })) } }));
  assert.ok(civilianGuidanceIssue({ ...input(), progress: { ...initialNetworkProgress(), status: "off_network" } }));
});

test("simulation HUD uses its explicit policy without weakening operational eligibility", () => {
  const simulated: CivilianGuidanceInput = { ...input(), quality: "simulated", fix: { ...input().fix!, source: "simulated" }, guidanceMode: "simulation" };
  assert.equal(civilianGuidanceIssue(simulated), null);
  assert.ok(civilianGuidanceIssue({ ...simulated, guidanceMode: "operational" }));
  assert.ok(civilianGuidanceIssue({ ...simulated, quality: "stale" }));
  const preview = hud({ ...simulated });
  if (preview.mode !== "preview") assert.fail("Expected preview");
  assert.equal(preview.message, null);
  assert.equal(preview.canRetry, false);
});

test("weak GPS feedback distinguishes an approximate location from missing location", () => {
  const approximate = { ...input(), quality: "weak" as const, fix: { ...input().fix!, accuracy: 80 } };
  assert.equal(civilianGuidanceIssue(approximate), "Location found (±80 m). Walking guidance needs 25 m accuracy or better. Move to an open area or retry.");
  assert.match(civilianGuidanceIssue({ ...approximate, fix: { ...approximate.fix, accuracy: 25.1 } })!, /±26 m/);
  assert.equal(civilianGuidanceIssue({ ...approximate, locationError: "Location permission denied" }), "Location permission denied");
  for (const fix of [null, { ...approximate.fix, accuracy: NaN }, { ...approximate.fix, updatedAt: 0 }]) {
    assert.equal(civilianGuidanceIssue({ ...approximate, fix }), "Location is not accurate enough. Move to an open area and retry.");
  }
});

test("a coarse GPS preview retains its estimate and uncertainty without claiming live guidance", () => {
  const approximate = { ...input(), quality: "weak" as const, fix: { ...input().fix!, accuracy: 97 } };
  const preview = hud({ ...approximate, origin: "My location" });
  if (preview.mode !== "preview") assert.fail("Expected preview");
  assert.equal(preview.distanceM, Math.round(route.distanceM));
  assert.match(preview.message!, /Estimated route.*±97 m/);
  assert.doesNotMatch(preview.message!, /needs 25 m|start automatically at 25/);
  assert.equal(preview.canRetry, false);
  assert.ok(civilianGuidanceIssue(approximate));
});

test("disabled GPS cannot establish guidance or arrival even if an old fix suggests arrival", () => {
  const preview = hud({ gpsMode: false });
  if (preview.mode !== "preview") assert.fail("Expected preview");
  assert.equal(preview.distanceM, Math.round(route.distanceM));
  assert.match(preview.message!, /Waiting for your device location/);
  const active = hud({ gpsMode: false, active: true, progress: { ...initialNetworkProgress(), arrived: true } });
  if (active.mode !== "active") assert.fail("Expected paused active state");
  assert.ok(active.paused);
  assert.equal(active.arrived, false);
});

test("a queued start explains the GPS wait without displaying a route estimate or activating guidance", () => {
  const approximate = { ...input(), quality: "weak" as const, fix: { ...input().fix!, accuracy: 94 }, route: null, routeCurrent: false };
  const pending = hud({ ...approximate, pending: true, origin: "My location" });
  if (pending.mode !== "preview") assert.fail("GPS must remain in preview while weak");
  assert.equal(pending.pending, true);
  assert.equal(pending.minutes, null);
  assert.equal(pending.distanceM, null);
  assert.match(pending.message!, /Location found.*±94 m/);
  assert.doesNotMatch(pending.message!, /start automatically at 25/);
  assert.ok(civilianGuidanceIssue(approximate));
  const closed = hud({ ...approximate, pending: true, closureConflict: true });
  if (closed.mode === "preview") assert.match(closed.message!, /temporary closure/);
  const denied = hud({ ...approximate, pending: true, locationError: "Location permission denied" });
  if (denied.mode === "preview") assert.equal(denied.message, "Location permission denied");
  assert.equal(civilianGuidanceIssue(input()), null);
});

test("active HUD uses maneuver geometry, clamps passed-turn distances, and omits a missing following instruction", () => {
  const active = hud({ active: true, progress: { ...initialNetworkProgress(), offsetM: maneuvers[1].offsetM + 1 } });
  assert.equal(active.mode, "active");
  if (active.mode !== "active") return;
  assert.equal(active.paused, null); assert.equal(active.distanceM, 0);
  assert.equal(active.maneuver?.kind, "right"); assert.equal(active.following, maneuvers[2].instruction);
  const final = hud({ active: true, nextManeuver: maneuvers.at(-1) });
  if (final.mode === "active") assert.equal(final.following, null);
});

test("paused GPS cannot report arrival; confirmed arrival uses the existing final maneuver", () => {
  const progress = { ...initialNetworkProgress(), offsetM: route.distanceM, arrived: true };
  const paused = hud({ active: true, progress, quality: "stale" });
  if (paused.mode === "active") { assert.ok(paused.paused); assert.equal(paused.arrived, false); }
  const arrived = hud({ active: true, progress, fix: { ...input().fix!, point: c } });
  if (arrived.mode === "active") { assert.equal(arrived.arrived, true); assert.equal(arrived.maneuver?.kind, "arrival"); assert.equal(arrived.following, null); }
});

test("active trip summary uses accepted route progress and a walking arrival estimate", () => {
  const summary = createCivilianActiveTripSummary({ available: true, routeLengthM: 320, progressM: 110, arrived: false, now: Date.UTC(2026, 9, 26, 4, 30) });
  assert.deepEqual(summary, {
    remainingDistanceM: 210,
    remainingMinutes: 3,
    arrivalTime: new Intl.DateTimeFormat("en-PH", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit", hour12: true }).format(Date.UTC(2026, 9, 26, 4, 33)),
    arrived: false,
  });
  assert.equal(createCivilianActiveTripSummary({ available: false, routeLengthM: 320, progressM: 110, arrived: false, now: 0 }), null);
  assert.equal(createCivilianActiveTripSummary({ available: true, routeLengthM: 0, progressM: 0, arrived: false, now: 0 }), null);
  assert.equal(createCivilianActiveTripSummary({ available: true, routeLengthM: Number.NaN, progressM: 0, arrived: false, now: 0 }), null);
});

test("confirmed arrival uses the accepted arrival state without a future ETA", () => {
  assert.deepEqual(createCivilianActiveTripSummary({ available: true, routeLengthM: 0, progressM: 0, arrived: true, now: 0 }), {
    remainingDistanceM: 0,
    remainingMinutes: 0,
    arrivalTime: null,
    arrived: true,
  });
  assert.equal(createCivilianActiveTripSummary({ available: true, routeLengthM: 320, progressM: 320, arrived: false, now: 0 }), null);
});
