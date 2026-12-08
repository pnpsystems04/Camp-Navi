import assert from "node:assert/strict";
import test from "node:test";
import { visitorLabelPlan, type VisitorLabelCandidate } from "./visitorLabels";
import type { Coordinate } from "./types";

const center: Coordinate = [121.053, 14.608];
const overview = { zoom: 16.5, width: 414, height: 777, center };
const label = (id: string, longitudeOffset: number, flags: Partial<VisitorLabelCandidate> = {}): VisitorLabelCandidate => ({
  id, point: [center[0] + longitudeOffset, center[1]], selected: false, gate: false, ...flags,
});

test("campus overview names only the selected destination and gate", () => {
  const labels = [label("nearby", 0), label("gate", 0.003, { gate: true }), label("selected", 0.004, { selected: true })];
  const before = structuredClone(labels);
  const plan = visitorLabelPlan(labels, overview);
  assert.deepEqual(plan.ordered.map(({ id }) => id), ["selected", "gate"]);
  assert.equal(plan.contextLimit, 0);
  assert.deepEqual(labels, before);
});

test("zoomed facility names prioritize nearby locations and exclude distant names", () => {
  const labels = [label("far", 0.004), label("near", 0.0001), label("middle", 0.0008), label("selected", 0.004, { selected: true })];
  const plan = visitorLabelPlan(labels, { ...overview, zoom: 18 });
  assert.deepEqual(plan.ordered.map(({ id }) => id), ["selected", "near", "middle"]);
  assert.equal(plan.contextLimit, 3);
});

test("nearby device position takes priority over the map center", () => {
  const labels = [label("map-center", 0), label("near-device", 0.0011), label("at-device", 0.001)];
  const position: Coordinate = [center[0] + 0.001, center[1]];
  assert.deepEqual(visitorLabelPlan(labels, { ...overview, zoom: 18, position }).ordered.map(({ id }) => id), ["at-device", "near-device", "map-center"]);
});

test("label density grows with zoom while staying bounded on phones and desktops", () => {
  assert.equal(visitorLabelPlan([], { ...overview, zoom: 17.79 }).contextLimit, 0);
  assert.equal(visitorLabelPlan([], { ...overview, zoom: 18 }).contextLimit, 3);
  assert.equal(visitorLabelPlan([], { ...overview, zoom: 19 }).contextLimit, 6);
  assert.equal(visitorLabelPlan([], { ...overview, zoom: 18, width: 1280, height: 900 }).contextLimit, 4);
  assert.equal(visitorLabelPlan([], { ...overview, zoom: 19, width: 1280, height: 900 }).contextLimit, 8);
});
