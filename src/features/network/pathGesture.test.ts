import assert from "node:assert/strict";
import test from "node:test";
import { nodesAlongStroke, pathsAlongStroke, simplifyPathStroke, type StrokePoint } from "./pathGesture";
import type { NetworkEdge, NetworkNode } from "./types";

const stroke = (screen: [number, number]): StrokePoint => ({ screen, coordinate: [121 + screen[0] / 100000, 14 + screen[1] / 100000] });
const path = (id: string, x: number): NetworkEdge => ({ id, source: `${id}-start`, target: `${id}-end`, coordinates: [[x, -20], [x, 20]], access: "public", open: true, direction: "both" });

test("drag simplification removes hand tremor while keeping exact endpoints and real turns", () => {
  const points = [[0, 0], [10, 0.5], [20, -0.5], [30, 0], [30.5, 10], [30, 20]].map(screen => stroke(screen as [number, number]));
  assert.deepEqual(simplifyPathStroke(points), [points[0].coordinate, points[3].coordinate, points[5].coordinate]);
  assert.deepEqual(simplifyPathStroke([]), []);
  assert.deepEqual(simplifyPathStroke(points.slice(0, 1)), [points[0].coordinate]);
});

test("a straight drag becomes one segment without losing the release location", () => {
  const points = Array.from({ length: 500 }, (_, x) => stroke([x, 0]));
  assert.deepEqual(simplifyPathStroke(points), [points[0].coordinate, points[499].coordinate]);
  assert.equal(points.length, 500);
});

test("fast eraser strokes find paths between events and deduplicate repeated hits", () => {
  const paths = [path("first", 30), path("second", 90)];
  assert.deepEqual(pathsAlongStroke(paths, [0, 0], [120, 0], point => point), ["first", "second"]);
  assert.deepEqual(pathsAlongStroke(paths, [120, 0], [0, 0], point => point), ["second", "first"]);
  assert.deepEqual(pathsAlongStroke(paths, [25, 0], [35, 0], point => point), ["first"]);
});

test("eraser targets only authored paths within tolerance", () => {
  assert.deepEqual(pathsAlongStroke([], [0, 0], [120, 0], point => point), []);
  assert.deepEqual(pathsAlongStroke([path("far", 30)], [0, 80], [120, 80], point => point), []);
  assert.deepEqual(pathsAlongStroke([path("near", 30)], [30, 0], [30, 0], point => point), ["near"]);
});

test("nodesAlongStroke captures multiple nodes along a drag stroke and ignores distant nodes", () => {
  const nodes: NetworkNode[] = [
    { id: "n1", point: [20, 5] },
    { id: "n2", point: [75, -4] },
    { id: "far", point: [60, 40] },
    { id: "n3", point: [110, 12] },
  ];
  assert.deepEqual(nodesAlongStroke(nodes, [0, 0], [120, 10], point => point, 12), ["n1", "n2", "n3"]);
  assert.deepEqual(nodesAlongStroke([], [0, 0], [120, 10], point => point, 12), []);
});
