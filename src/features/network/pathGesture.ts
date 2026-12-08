import type { Coordinate, NetworkEdge, NetworkNode } from "./types";
import { nearestPathAtPoint } from "./pathSelection";

export type ScreenPoint = readonly [number, number];
export interface StrokePoint { screen: ScreenPoint; coordinate: Coordinate }

/** Drop hand tremor while preserving the stroke's bends and exact endpoints. */
export function simplifyPathStroke(points: readonly StrokePoint[], tolerancePx = 2): Coordinate[] {
  if (points.length < 2) return points.map(({ coordinate }) => coordinate);
  const keep = new Set([0, points.length - 1]);
  const pending: [number, number][] = [[0, points.length - 1]];
  while (pending.length) {
    const [start, end] = pending.pop()!;
    const a = points[start].screen, b = points[end].screen;
    const dx = b[0] - a[0], dy = b[1] - a[1], length = dx * dx + dy * dy;
    let furthest = -1, distance = tolerancePx * tolerancePx;
    for (let index = start + 1; index < end; index++) {
      const point = points[index].screen;
      const t = length ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / length)) : 0;
      const squared = (point[0] - a[0] - t * dx) ** 2 + (point[1] - a[1] - t * dy) ** 2;
      if (squared > distance) { distance = squared; furthest = index; }
    }
    if (furthest !== -1) { keep.add(furthest); pending.push([start, furthest], [furthest, end]); }
  }
  return [...keep].sort((a, b) => a - b).map(index => points[index].coordinate);
}

/** Sample between pointer events so a quick eraser stroke does not skip paths. */
export function pathsAlongStroke(paths: readonly NetworkEdge[], from: ScreenPoint, to: ScreenPoint, project: (point: Coordinate) => ScreenPoint): string[] {
  const ids = new Set<string>();
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 6));
  for (let step = 0; step <= steps; step++) {
    const t = step / steps;
    const id = nearestPathAtPoint(paths, [from[0] + t * (to[0] - from[0]), from[1] + t * (to[1] - from[1])], project, 10);
    if (id) ids.add(id);
  }
  return [...ids];
}

/** Finds all nodes within screen-space tolerance of a stroke segment. */
export function nodesAlongStroke(
  nodes: readonly NetworkNode[],
  from: ScreenPoint,
  to: ScreenPoint,
  project: (point: Coordinate) => ScreenPoint,
  tolerancePx = 12,
): string[] {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const lengthSquared = dx * dx + dy * dy;
  const maxSquared = tolerancePx * tolerancePx;
  const ids: string[] = [];
  for (const node of nodes) {
    const point = project(node.point);
    const t = lengthSquared
      ? Math.max(0, Math.min(1, ((point[0] - from[0]) * dx + (point[1] - from[1]) * dy) / lengthSquared))
      : 0;
    const px = from[0] + t * dx, py = from[1] + t * dy;
    if ((point[0] - px) ** 2 + (point[1] - py) ** 2 <= maxSquared) {
      ids.push(node.id);
    }
  }
  return ids;
}
