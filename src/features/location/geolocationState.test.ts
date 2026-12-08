import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyGeolocationError,
  createInitialGeolocationState,
  geolocationStateReducer,
  isFreshDeviceObservation,
} from "./geolocationState";

const gate: [number, number] = [14.610426, 121.053093];

test("device observations preserve acquisition time and reject malformed or older fixes",()=>{
  const first=geolocationStateReducer(createInitialGeolocationState(gate),{type:"device_position",position:gate,accuracy:5,updatedAt:1000});
  assert.equal(first.lastUpdatedAt,1000);
  for(const action of [
    {type:"device_position" as const,position:gate,accuracy:5,updatedAt:999},
    {type:"device_position" as const,position:gate,accuracy:NaN,updatedAt:2000},
    {type:"device_position" as const,position:[NaN,121] as [number,number],accuracy:5,updatedAt:2000},
  ]) assert.deepEqual(geolocationStateReducer(first,action),first);
});

test("maps browser permission, timeout, and unavailable errors to stable UI states", () => {
  assert.equal(classifyGeolocationError(1).status, "denied");
  assert.equal(classifyGeolocationError(3).status, "timed_out");
  assert.equal(classifyGeolocationError(2).status, "error");
  assert.match(classifyGeolocationError(3).message, /browser.*location.*access/);
});

test("only genuinely fresh device observations can be submitted as live location updates", () => {
  assert.equal(isFreshDeviceObservation("device", 100_000, 100_000), true);
  assert.equal(isFreshDeviceObservation("device", 100_000, 115_000), true);
  for (const time of [null, NaN, Infinity, 84_999, 101_001]) assert.equal(isFreshDeviceObservation("device", time, 100_000), false);
  for (const source of ["initial", "fallback", "simulated"] as const) assert.equal(isFreshDeviceObservation(source, 100_000, 100_000), false);
});

test("tracks request and successful device position states", () => {
  const requesting = geolocationStateReducer(createInitialGeolocationState(gate), {
    type: "request",
  });
  assert.equal(requesting.status, "requesting");

  const tracking = geolocationStateReducer(requesting, {
    type: "device_position",
    position: [14.609198, 121.055585],
    accuracy: 6,
    updatedAt: 1_725_000_000_000,
  });
  assert.equal(tracking.status, "tracking");
  assert.equal(tracking.source, "device");
  assert.equal(tracking.accuracy, 6);
  assert.equal(tracking.lastUpdatedAt, 1_725_000_000_000);
});

test("preserves a distinct denied state while using the gate fallback", () => {
  const denied = geolocationStateReducer(createInitialGeolocationState(gate), {
    type: "fallback",
    position: gate,
    status: "denied",
    message: "Location permission was denied.",
  });
  assert.equal(denied.status, "denied");
  assert.equal(denied.source, "fallback");
  assert.deepEqual(denied.position, gate);
});

test("a transient provider timeout retains the actual reading and acquisition time", () => {
  const position: [number, number] = [14.608, 121.053];
  const tracked = geolocationStateReducer(createInitialGeolocationState(gate), { type: "device_position", position, accuracy: 8, updatedAt: 2_000 });
  const failed = geolocationStateReducer(tracked, { type: "fallback", position: gate, status: "timed_out", message: "Location request timed out." });
  assert.equal(failed.status, "timed_out");
  assert.equal(failed.source, "device");
  assert.deepEqual(failed.position, position);
  assert.equal(failed.accuracy, 8);
  assert.equal(failed.lastUpdatedAt, 2_000);
  assert.equal(failed.error, "Location request timed out.");
  assert.equal(geolocationStateReducer(failed, { type: "device_position", position: gate, accuracy: 5, updatedAt: 1_000 }), failed);
  const recovered = geolocationStateReducer(failed, { type: "device_position", position, accuracy: 5, updatedAt: 3_000 });
  assert.equal(recovered.status, "tracking");
  assert.equal(recovered.error, null);
});

test("a late one-shot timeout cannot replace a newer fresh watch observation", () => {
  const tracked = geolocationStateReducer(createInitialGeolocationState(gate), { type: "device_position", position: [14.608, 121.053], accuracy: 5, updatedAt: 2_000 });
  const lateTimeout = { type: "fallback" as const, position: gate, status: "timed_out" as const, message: "Timed out", afterFixTime: 1_000, now: 3_000 };
  assert.equal(geolocationStateReducer(tracked, lateTimeout), tracked);
  const stale = geolocationStateReducer(tracked, { ...lateTimeout, now: 18_000 });
  assert.equal(stale.status, "timed_out");
  assert.equal(stale.lastUpdatedAt, 2_000);
  const denied = geolocationStateReducer(tracked, { ...lateTimeout, status: "denied" });
  assert.equal(denied.status, "denied");
  assert.equal(denied.source, "fallback");
});

test("a repeated fresh observation settles a request without renewing its GPS timestamp", () => {
  const observation = { type: "device_position" as const, position: [14.608, 121.053] as [number, number], accuracy: 5, updatedAt: 2_000 };
  const tracked = geolocationStateReducer(createInitialGeolocationState(gate), observation);
  const requesting = geolocationStateReducer(tracked, { type: "request" });
  const settled = geolocationStateReducer(requesting, observation);
  assert.equal(settled.status, "tracking");
  assert.equal(settled.lastUpdatedAt, 2_000);
  assert.deepEqual(settled.position, observation.position);
  assert.equal(geolocationStateReducer(requesting, { ...observation, position: gate }), requesting);
});
