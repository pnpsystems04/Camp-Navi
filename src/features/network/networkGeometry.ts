import type { Coordinate } from "./types";

const cross = (a: Coordinate, b: Coordinate, c: Coordinate) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const onSegment = (a: Coordinate, b: Coordinate, p: Coordinate) => Math.abs(cross(a, b, p)) < 1e-14
  && p[0] >= Math.min(a[0], b[0]) - 1e-12 && p[0] <= Math.max(a[0], b[0]) + 1e-12
  && p[1] >= Math.min(a[1], b[1]) - 1e-12 && p[1] <= Math.max(a[1], b[1]) + 1e-12;

export function pointInPolygon(point: Coordinate, ring: Coordinate[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (onSegment(a, b, point)) return true;
    if ((a[1] > point[1]) !== (b[1] > point[1]) && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Touching a restricted boundary also blocks the complete path, including entrance connectors. */
export function pathIntersectsPolygon(path: Coordinate[], ring: Coordinate[]): boolean {
  if (path.some((point) => pointInPolygon(point, ring))) return true;
  for (let i = 1; i < path.length; i++) for (let j = 1; j < ring.length; j++) {
    const a = path[i - 1], b = path[i], c = ring[j - 1], d = ring[j];
    if (onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b)
      || ((cross(a, b, c) > 0) !== (cross(a, b, d) > 0) && (cross(c, d, a) > 0) !== (cross(c, d, b) > 0))) return true;
  }
  return false;
}
