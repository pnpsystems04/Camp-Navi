import assert from "node:assert/strict";
import test from "node:test";
import type { ActiveSession } from "../../types";
import { countVisitorMovement, filterVisitorMovement, visitorMovement } from "./visitorMovement";

const now = Date.parse("2026-11-18T08:00:00Z");
const time = (secondsAgo: number) => new Date(now - secondsAgo * 1000).toISOString();
const base: ActiveSession = {
  sessionId: "visitor", userId: "user", userName: "Visitor", userType: "civilian", gateId: "gate", gateCode: "GATE_2",
  createdAt: time(600), lastActive: time(0), lastLocationAt: time(0), latitude: 14.607, longitude: 121.054,
  isGeofenced: true, isInRestrictedZone: false,
};

test("moving requires a recent reported position change and fresh GPS", () => {
  assert.equal(visitorMovement({ ...base, lastMovementAt: time(30) }, now), "moving");
  assert.equal(visitorMovement({ ...base, lastMovementAt: time(150) }, now), "moving");
  for (const change of [time(151), time(-5), "bad", null, undefined]) {
    assert.equal(visitorMovement({ ...base, lastMovementAt: change }, now), "unknown");
  }
  assert.equal(visitorMovement({ ...base, lastLocationAt: time(151), lastMovementAt: time(10) }, now), "unknown");
  assert.equal(visitorMovement({ ...base, lastLocationAt: time(30), lastMovementAt: time(10) }, now), "unknown");
  assert.equal(visitorMovement({ ...base, latitude: undefined, lastMovementAt: time(10) }, now), "unknown");
});

test("stationary uses the existing five-minute confirmation and rejects stale or ended sessions", () => {
  assert.equal(visitorMovement({ ...base, stationarySince: time(300) }, now), "stationary");
  assert.equal(visitorMovement({ ...base, stationarySince: time(299) }, now), "unknown");
  assert.equal(visitorMovement({ ...base, stationarySince: time(300), lastLocationAt: time(151) }, now), "unknown");
  assert.equal(visitorMovement({ ...base, stationarySince: time(300), status: "checked_out" }, now), "unknown");
});

test("counts and filters keep unclassified visitors separate", () => {
  const moving = { ...base, sessionId: "moving", lastMovementAt: time(30) };
  const stationary = { ...base, sessionId: "stationary", stationarySince: time(300) };
  const unknown = { ...base, sessionId: "unknown" };
  const sessions = [moving, stationary, unknown];
  assert.deepEqual(countVisitorMovement(sessions, now), { all: 3, moving: 1, stationary: 1, unknown: 1 });
  assert.deepEqual(filterVisitorMovement(sessions, "moving", now).map(item => item.sessionId), ["moving"]);
  assert.deepEqual(filterVisitorMovement(sessions, "stationary", now).map(item => item.sessionId), ["stationary"]);
  assert.deepEqual(filterVisitorMovement(sessions, "all", now), sessions);
});
