import assert from "node:assert/strict";
import test from "node:test";
import { routeMidpoint } from "./routeMidpoint";

test("route midpoint follows cumulative walking geometry rather than vertex count", () => {
  assert.deepEqual(routeMidpoint([[0, 0], [0.001, 0], [0.004, 0]]), [0.002, 0]);
});

test("route midpoint preserves single-point and zero-length routes", () => {
  assert.deepEqual(routeMidpoint([[121.05, 14.61]]), [121.05, 14.61]);
  assert.deepEqual(routeMidpoint([[121.05, 14.61], [121.05, 14.61]]), [121.05, 14.61]);
});

test("route midpoint rejects empty or invalid geometry", () => {
  assert.equal(routeMidpoint([]), null);
  assert.equal(routeMidpoint([[121.05, Number.NaN], [121.06, 14.61]]), null);
});
