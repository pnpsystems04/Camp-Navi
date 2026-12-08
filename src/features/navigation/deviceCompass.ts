export interface CompassReading {
  absolute?: boolean;
  alpha: number | null;
  beta: number | null;
  gamma: number | null;
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
}

export interface CompassPermissionSource {
  requestPermission?: (absolute?: boolean) => Promise<"granted" | "denied">;
}

const degrees = Math.PI / 180;
const normalize = (angle: number) => (angle % 360 + 360) % 360;

/** Use Earth-referenced readings only; relative alpha cannot tell us where north is. */
export function deviceCompassHeading(reading: CompassReading, screenAngle = 0): number | null {
  if (!Number.isFinite(screenAngle)) return null;
  if (Number.isFinite(reading.webkitCompassHeading)) {
    if (reading.webkitCompassHeading! < 0 || reading.webkitCompassHeading! >= 360
      || (reading.webkitCompassAccuracy !== undefined && (!Number.isFinite(reading.webkitCompassAccuracy) || reading.webkitCompassAccuracy < 0 || reading.webkitCompassAccuracy > 45))) return null;
    return normalize(reading.webkitCompassHeading! + screenAngle);
  }
  if (!reading.absolute || reading.alpha === null || !Number.isFinite(reading.alpha)) return null;
  if (reading.beta !== null && reading.gamma !== null && Number.isFinite(reading.beta) && Number.isFinite(reading.gamma)) {
    const a = reading.alpha * degrees, b = reading.beta * degrees, g = reading.gamma * degrees;
    // W3C orientation-event appendix A.1: project the back of an upright screen onto the ground.
    const east = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g);
    const north = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g);
    if (Math.hypot(east, north) > 0.5) return normalize(Math.atan2(east, north) / degrees);
  }
  // Near horizontal, the top edge of the current screen supplies the forward direction.
  return normalize(360 - reading.alpha + screenAngle);
}

export function smoothCompassHeading(previous: number | null, next: number): number {
  if (previous === null) return normalize(next);
  const delta = ((next - previous + 540) % 360) - 180;
  return normalize(previous + delta * 0.25);
}

export function needsCompassPermissionGesture(source: CompassPermissionSource | undefined): boolean {
  return typeof source?.requestPermission === "function";
}

export function compassReadingFromEvent(reading: CompassReading, forceAbsolute = false): CompassReading {
  return {
    alpha: reading.alpha,
    beta: reading.beta,
    gamma: reading.gamma,
    webkitCompassHeading: reading.webkitCompassHeading,
    webkitCompassAccuracy: reading.webkitCompassAccuracy,
    absolute: forceAbsolute ? reading.absolute !== false : reading.absolute,
  };
}

/** Requests compass permission when required (e.g. from a user gesture on iOS 13+). */
export async function requestCompassPermission(source: CompassPermissionSource | undefined): Promise<boolean> {
  if (!source) return false;
  try { return !source.requestPermission || await source.requestPermission(true) === "granted"; }
  catch { return false; }
}
