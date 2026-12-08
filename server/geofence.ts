/**
 * Input boundaries for the live geofence service.
 *
 * The authoritative geofence and restricted-zone evaluation remains inside
 * the versioned Supabase live-operation RPCs. Keeping coordinate validation
 * here makes that boundary explicit and prevents route/WebSocket drift.
 */
export function isCoordinate(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && value >= minimum
    && value <= maximum;
}

export function isLatitude(value: unknown): value is number {
  return isCoordinate(value, -90, 90);
}

export function isLongitude(value: unknown): value is number {
  return isCoordinate(value, -180, 180);
}
