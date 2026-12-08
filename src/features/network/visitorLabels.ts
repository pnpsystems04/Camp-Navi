import { distanceMeters } from "./graph";
import type { Coordinate } from "./types";

export interface VisitorLabelCandidate {
  id: string;
  point: Coordinate;
  selected: boolean;
  gate: boolean;
}

/** Overview names orient the visitor; closer views reveal a bounded set near the map focus. */
export function visitorLabelPlan<T extends VisitorLabelCandidate>(labels: readonly T[], {
  zoom, width, height, center, position,
}: { zoom: number; width: number; height: number; center: Coordinate; position?: Coordinate }) {
  const focus = position ?? center;
  const detailed = zoom >= 17.8, close = zoom >= 18.8;
  const contextLimit = detailed ? Math.min(close ? 8 : 4, Math.max(1, Math.floor(width * height / 90_000)) * (close ? 2 : 1)) : 0;
  const ranked = labels.map((label) => ({ label, distance: distanceMeters(label.point, focus) }))
    .filter(({ label, distance }) => label.selected || label.gate || (detailed && distance <= (close ? 110 : 160)))
    .sort((a, b) => Number(b.label.selected) - Number(a.label.selected) || Number(b.label.gate) - Number(a.label.gate)
      || a.distance - b.distance || a.label.id.localeCompare(b.label.id));
  return { ordered: ranked.map(({ label }) => label), contextLimit };
}
