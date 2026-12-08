export interface ScreenRect { left: number; top: number; right: number; bottom: number }
export type ReferenceLabelSide = "right" | "left" | "bottom" | "top";

export function screenRectsOverlap(a: ScreenRect, b: ScreenRect): boolean {
  return a.left < b.right + 4 && a.right > b.left - 4 && a.top < b.bottom + 4 && a.bottom > b.top - 4;
}

/** Building names stay on their map anchor; collisions hide names without moving them. */
export function placeBuildingLabel(
  anchor: { x: number; y: number },
  size: { width: number; height: number },
  viewport: ScreenRect,
  occupied: readonly ScreenRect[],
): ScreenRect | null {
  if (!Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) return null;
  const left = anchor.x - size.width / 2, top = anchor.y - size.height / 2;
  const bounds = { left, top, right: left + size.width, bottom: top + size.height };
  if (bounds.left < viewport.left + 8 || bounds.right > viewport.right - 8
    || bounds.top < viewport.top + 8 || bounds.bottom > viewport.bottom - 8
    || occupied.some(other => screenRectsOverlap(bounds, other))) return null;
  return bounds;
}

/** Keep the geographic pin fixed; try the name on each side before hiding text. */
export function placeReferenceLabel(
  pin: ScreenRect,
  size: { width: number; height: number },
  viewport: ScreenRect,
  occupied: readonly ScreenRect[],
): { side: ReferenceLabelSide; bounds: ScreenRect } | null {
  const { width, height } = size;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  const centerX = (pin.left + pin.right) / 2, centerY = (pin.top + pin.bottom) / 2;
  const candidates: Array<[ReferenceLabelSide, number, number]> = [
    ["right", pin.right + 6, centerY - height / 2],
    ["left", pin.left - 6 - width, centerY - height / 2],
    ["bottom", centerX - width / 2, pin.bottom + 6],
    ["top", centerX - width / 2, pin.top - 6 - height],
  ];
  for (const [side, left, top] of candidates) {
    const bounds = { left, top, right: left + width, bottom: top + height };
    if (bounds.left < viewport.left + 8 || bounds.right > viewport.right - 8
      || bounds.top < viewport.top + 8 || bounds.bottom > viewport.bottom - 8) continue;
    if (occupied.some((other) => screenRectsOverlap(bounds, other))) continue;
    return { side, bounds };
  }
  return null;
}
