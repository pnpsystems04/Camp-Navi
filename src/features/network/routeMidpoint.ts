import { distanceMeters } from "./graph";
import type { Coordinate } from "./types";

/** Returns the point halfway along a route's geometry, preserving valid single-point routes. */
export function routeMidpoint(coordinates: readonly Coordinate[]): Coordinate | null {
  if (!coordinates.length || coordinates.some((point) => !point.every(Number.isFinite))) return null;
  if (coordinates.length === 1) return [...coordinates[0]];

  const lengths = coordinates.slice(1).map((point, index) => distanceMeters(coordinates[index], point));
  if (lengths.some((length) => !Number.isFinite(length))) return null;
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (!total) return [...coordinates[0]];

  let remaining = total / 2;
  for (let index = 0; index < lengths.length; index += 1) {
    const length = lengths[index];
    if (remaining <= length || index === lengths.length - 1) {
      const fraction = length ? Math.max(0, Math.min(1, remaining / length)) : 0;
      const start = coordinates[index], end = coordinates[index + 1];
      return [start[0] + fraction * (end[0] - start[0]), start[1] + fraction * (end[1] - start[1])];
    }
    remaining -= length;
  }
  return [...coordinates.at(-1)!];
}
