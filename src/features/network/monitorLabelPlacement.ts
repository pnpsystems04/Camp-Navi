import { screenRectsOverlap, type ScreenRect } from "./referenceLabelPlacement";

/** Screen bounds follow the current map bearing and pitch, not compass north. */
export function projectedBounds(points: readonly { x: number; y: number }[]): ScreenRect {
  return { left: Math.min(...points.map(point => point.x)), right: Math.max(...points.map(point => point.x)),
    top: Math.min(...points.map(point => point.y)), bottom: Math.max(...points.map(point => point.y)) };
}

/** Keep the name above its own footprint/point; hide it rather than cover a neighbour. */
export function placeMonitorLabel(anchor: ScreenRect, size: { width: number; height: number }, viewport: ScreenRect, occupied: readonly ScreenRect[]) {
  if (!Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) return null;
  const left = (anchor.left + anchor.right - size.width) / 2, top = anchor.top - 8 - size.height;
  const bounds = { left, top, right: left + size.width, bottom: top + size.height };
  if (bounds.left < viewport.left + 8 || bounds.right > viewport.right - 8
    || bounds.top < viewport.top + 8 || bounds.bottom > viewport.bottom - 8
    || occupied.some(other => screenRectsOverlap(bounds, other))) return null;
  return { side: "top" as const, bounds };
}
