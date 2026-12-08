import assert from "node:assert/strict";
import test from "node:test";
import { createStationaryTracker } from "./stationaryVisitors";

const start = Date.parse("2026-11-08T14:00:00Z");
const iso = (seconds: number) => new Date(start + seconds * 1000).toISOString();
const observation = (seconds: number, metres = 0) => ({
  sessionId: "visitor-1", latitude: 14.607 + metres / 6_371_000 * 180 / Math.PI, longitude: 121.054,
  lastLocationAt: iso(seconds), status: "active" as const, expiresAt: iso(3600),
});

test("stationary requires five minutes of continuing GPS reports within twenty metres", () => {
  const track = createStationaryTracker();
  for (const seconds of [0, 100, 200, 299]) assert.equal(track([observation(seconds, seconds ? 19.9 : 0)], start + seconds * 1000).stationary.size, 0);
  assert.equal(track([observation(300, 10)], start + 300_000).stationary.get("visitor-1"), iso(0));
});

test("leaving the original radius resets the five-minute period, including gradual movement", () => {
  const track = createStationaryTracker();
  track([observation(0)], start);
  track([observation(100, 12)], start + 100_000);
  track([observation(200, 24)], start + 200_000);
  for (const seconds of [300, 400, 499]) assert.equal(track([observation(seconds, 24)], start + seconds * 1000).stationary.size, 0);
  assert.equal(track([observation(500, 24)], start + 500_000).stationary.get("visitor-1"), iso(200));
});

test("an unchanged old GPS timestamp cannot become stationary as the clock advances", () => {
  const track = createStationaryTracker();
  track([observation(0)], start);
  assert.equal(track([observation(0)], start + 150_000).stationary.size, 0);
  assert.equal(track([observation(0)], start + 300_000).stationary.size, 0);
  assert.equal(track([observation(301)], start + 301_000).stationary.size, 0);
});

test("a gap in GPS reports restarts observation even if the visitor returns to the same point", () => {
  const track = createStationaryTracker();
  track([observation(0)], start);
  track([observation(100)], start + 100_000);
  assert.equal(track([observation(300)], start + 300_000).stationary.size, 0);
  for (const seconds of [400, 500]) track([observation(seconds)], start + seconds * 1000);
  assert.equal(track([observation(600)], start + 600_000).stationary.get("visitor-1"), iso(300));
});

test("late or duplicate snapshots cannot reset the anchor or advance the observation period", () => {
  const track = createStationaryTracker();
  track([observation(0)], start);
  track([observation(100)], start + 100_000);
  assert.equal(track([observation(50, 100)], start + 110_000).stationary.size, 0);
  assert.equal(track([observation(100, 100)], start + 120_000).stationary.size, 0);
  track([observation(200)], start + 200_000);
  assert.equal(track([observation(300)], start + 300_000).stationary.get("visitor-1"), iso(0));
});

test("missing, future, invalid and old GPS reports never imply stationary movement", () => {
  for (const bad of [
    { lastLocationAt: null }, { lastLocationAt: "bad" }, { lastLocationAt: iso(5) },
    { lastLocationAt: iso(-151) }, { latitude: undefined }, { latitude: NaN }, { longitude: 181 }, { expiresAt: "bad" },
  ]) {
    assert.equal(createStationaryTracker()([{ ...observation(0), ...bad }], start).stationary.size, 0);
  }
});

test("departed, checked-out and expired visitors lose their observation window", () => {
  for (const end of ["missing", "checked_out", "expired"] as const) {
    const track = createStationaryTracker();
    for (const seconds of [0, 100, 200, 300]) track([observation(seconds)], start + seconds * 1000);
    const rows = end === "missing" ? [] : [{ ...observation(301), ...(end === "expired" ? { expiresAt: iso(301) } : { status: end }) }];
    assert.equal(track(rows, start + 301_000).stationary.size, 0);
    assert.equal(track([observation(302)], start + 302_000).stationary.size, 0);
  }
});

test("visitors maintain independent observation windows and new trackers start empty", () => {
  const track = createStationaryTracker();
  for (const seconds of [0, 100, 200, 300]) {
    const { stationary } = track([observation(seconds), { ...observation(seconds, seconds / 2), sessionId: "moving-visitor" }], start + seconds * 1000);
    assert.equal(stationary.has("moving-visitor"), false);
    if (seconds === 300) assert.equal(stationary.get("visitor-1"), iso(0));
  }
  assert.equal(createStationaryTracker()([observation(300)], start + 300_000).stationary.size, 0);
});

test("recent movement requires a new position more than twenty metres away and expires", () => {
  const track = createStationaryTracker();
  assert.equal(track([observation(0)], start).movement.size, 0);
  assert.equal(track([observation(20, 19)], start + 20_000).movement.size, 0);
  assert.equal(track([observation(30, 21)], start + 30_000).movement.get("visitor-1"), iso(30));
  assert.equal(track([observation(100, 21)], start + 100_000).movement.get("visitor-1"), iso(30));
  assert.equal(track([observation(180, 21)], start + 180_000).movement.get("visitor-1"), iso(30));
  assert.equal(track([observation(181, 21)], start + 181_000).movement.size, 0);
  assert.equal(track([observation(181, 21)], start + 181_000).stationary.size, 0);
});

test("duplicates, old observations, and long gaps do not create movement", () => {
  const track = createStationaryTracker();
  track([observation(0)], start);
  assert.equal(track([observation(0, 100)], start + 1_000).movement.size, 0);
  track([observation(100, 0)], start + 100_000);
  assert.equal(track([observation(50, 100)], start + 110_000).movement.size, 0);
  assert.equal(track([observation(300, 100)], start + 300_000).movement.size, 0);
});

test("a displacement accumulated over longer than the movement window remains unclassified", () => {
  const track = createStationaryTracker();
  track([observation(0)], start);
  track([observation(100, 12)], start + 100_000);
  const result = track([observation(200, 24)], start + 200_000);
  assert.equal(result.movement.size, 0);
  assert.equal(result.stationary.size, 0);
});

test("a new displacement ends confirmed stationary status and records recent movement", () => {
  const track = createStationaryTracker();
  for (const seconds of [0, 100, 200, 300]) track([observation(seconds)], start + seconds * 1000);
  const result = track([observation(310, 21)], start + 310_000);
  assert.equal(result.stationary.size, 0);
  assert.equal(result.movement.get("visitor-1"), iso(310));
});

test("a large change between consecutive reports resets the stationary window", () => {
  const track = createStationaryTracker();
  track([observation(0)], start);
  track([observation(100, 19)], start + 100_000);
  const result = track([observation(200, -19)], start + 200_000);
  assert.equal(result.stationary.size, 0);
  assert.equal(result.movement.get("visitor-1"), iso(200));
});
