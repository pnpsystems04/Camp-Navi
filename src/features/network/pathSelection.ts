import type { Coordinate, NetworkEdge } from "./types";

type ScreenPoint = readonly [x: number, y: number];

/** Choose by distance to the visible line, not renderer order or endpoint proximity. */
export function nearestPathAtPoint(paths: readonly NetworkEdge[], point: ScreenPoint, project: (coordinate: Coordinate) => ScreenPoint, tolerancePx = 14): string | null {
  let best: { id: string; distanceSquared: number } | null = null;
  const limit = tolerancePx * tolerancePx;
  for (const path of paths) {
    for (let index = 1; index < path.coordinates.length; index++) {
      const a = project(path.coordinates[index - 1]), b = project(path.coordinates[index]);
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const lengthSquared = dx * dx + dy * dy;
      const fraction = lengthSquared ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / lengthSquared)) : 0;
      const distanceSquared = (point[0] - a[0] - fraction * dx) ** 2 + (point[1] - a[1] - fraction * dy) ** 2;
      if (distanceSquared <= limit && (!best || distanceSquared < best.distanceSquared - 1e-8 || (Math.abs(distanceSquared - best.distanceSquared) <= 1e-8 && path.id < best.id))) best = { id: path.id, distanceSquared };
    }
  }
  return best?.id ?? null;
}
