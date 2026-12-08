import assert from "node:assert/strict";
import test from "node:test";
import { nearestPathAtPoint } from "./pathSelection";
import type { Coordinate, NetworkEdge } from "./types";

const path = (id: string, coordinates: Coordinate[]): NetworkEdge => ({ id, coordinates, source: `${id}-a`, target: `${id}-b`, open: true, access: "public", direction: "both" });
const identity = (coordinate: Coordinate) => coordinate;

test("any point along a segment selects the whole path without requiring its endpoints", () => {
  const existing = path("preloaded-path", [[0, 0], [120, 0]]), before = structuredClone(existing);
  for (const x of [0, 20, 60, 100, 120]) assert.equal(nearestPathAtPoint([existing], [x, 0], identity), existing.id);
  assert.deepEqual(existing, before);
});

test("a junction's short neighboring path does not override the line nearest to the click", () => {
  const main = path("main", [[0, 0], [100, 0]]), branch = path("branch", [[50, 4], [50, 12]]);
  for (const candidates of [[branch, main], [main, branch]]) {
    assert.equal(nearestPathAtPoint(candidates, [50, 0], identity), "main");
    assert.equal(nearestPathAtPoint(candidates, [50, 8], identity), "branch");
  }
});

test("bent and closed paths are selectable along every visible part of their geometry", () => {
  const bent = { ...path("saved-closed-path", [[0, 0], [40, 0], [40, 40]]), open: false };
  assert.equal(nearestPathAtPoint([bent], [20, 0], identity), bent.id);
  assert.equal(nearestPathAtPoint([bent], [40, 20], identity), bent.id);
  assert.equal(nearestPathAtPoint([bent], [20, 20], identity), null);
});

test("selection uses projected pixels, allowing the same click tolerance at different zooms", () => {
  const lower = path("lower", [[0, 0], [100, 0]]), upper = path("upper", [[0, 10], [100, 10]]);
  assert.equal(nearestPathAtPoint([upper, lower], [100, 7], ([x, y]) => [x * 2, y * 2]), "lower");
});

test("background clicks are rejected and exact junction ties do not depend on rendering order", () => {
  const line = path("z-line", [[0, 0], [100, 0]]), crossing = path("a-crossing", [[50, -30], [50, 30]]);
  assert.equal(nearestPathAtPoint([line], [50, 14], identity), line.id);
  assert.equal(nearestPathAtPoint([line], [50, 14.1], identity), null);
  assert.equal(nearestPathAtPoint([], [50, 0], identity), null);
  assert.equal(nearestPathAtPoint([line, crossing], [50, 0], identity), "a-crossing");
  assert.equal(nearestPathAtPoint([crossing, line], [50, 0], identity), "a-crossing");
  assert.equal(nearestPathAtPoint([path("collapsed", [[5, 5], [5, 5]])], [5, 5], identity), "collapsed");
});
