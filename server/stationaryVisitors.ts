import { LIVE_CONNECTION_FRESH_SECONDS, LIVE_REPORTED_MOVEMENT_METERS, LIVE_REPORTED_MOVEMENT_SECONDS, LIVE_STATIONARY_SECONDS } from "../src/contracts/liveTiming";
import type { OperationalSession } from "../src/contracts/runtimeOperations";
import { haversineMeters } from "../src/features/navigation/routeGuidance";
import type { LeafletLatLng } from "../src/features/map/coordinates";

type Observation = Pick<OperationalSession, "sessionId" | "latitude" | "longitude" | "lastLocationAt" | "status" | "expiresAt">;
type Stay = { anchor: LeafletLatLng; lastPoint: LeafletLatLng; since: number; reportedAt: number; lastMovementAt: number | null };

/** Keep only the reference and previous position in memory, without persisting location history. */
export function createStationaryTracker() {
  const stays = new Map<string, Stay>();
  return (sessions: readonly Observation[], now = Date.now()): { stationary: Map<string, string>; movement: Map<string, string> } => {
    const present = new Set(sessions.map(session => session.sessionId));
    for (const id of stays.keys()) if (!present.has(id)) stays.delete(id);
    const stationary = new Map<string, string>();
    const movement = new Map<string, string>();
    const maxGap = LIVE_CONNECTION_FRESH_SECONDS * 1000;
    for (const session of sessions) {
      const { sessionId, latitude, longitude } = session;
      const reportedAt = session.lastLocationAt ? Date.parse(session.lastLocationAt) : NaN;
      const expiresAt = Date.parse(session.expiresAt);
      if (session.status !== "active" || !Number.isFinite(expiresAt) || expiresAt <= now
        || typeof latitude !== "number" || typeof longitude !== "number"
        || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180
        || !Number.isFinite(reportedAt) || reportedAt > now + 1000 || now - reportedAt > maxGap) {
        stays.delete(sessionId);
        continue;
      }
      const point: LeafletLatLng = [latitude, longitude];
      let stay = stays.get(sessionId);
      // Older snapshots cannot move the anchor or manufacture a new observation.
      if (!stay) {
        stay = { anchor: point, lastPoint: point, since: reportedAt, reportedAt, lastMovementAt: null };
        stays.set(sessionId, stay);
      } else if (reportedAt > stay.reportedAt) {
        const gap = reportedAt - stay.reportedAt;
        const displaced = haversineMeters(stay.anchor, point) > LIVE_REPORTED_MOVEMENT_METERS;
        const recentStep = haversineMeters(stay.lastPoint, point) > LIVE_REPORTED_MOVEMENT_METERS;
        if (gap > maxGap || displaced || recentStep) {
          const recentDisplacement = gap <= maxGap && (recentStep || (displaced && reportedAt - stay.since <= LIVE_REPORTED_MOVEMENT_SECONDS * 1000));
          stay = { anchor: point, lastPoint: point, since: reportedAt, reportedAt, lastMovementAt: recentDisplacement ? reportedAt : null };
          stays.set(sessionId, stay);
        } else {
          stay.reportedAt = reportedAt;
          stay.lastPoint = point;
        }
      }
      if (reportedAt < stay.reportedAt) continue;
      if (stay.reportedAt - stay.since >= LIVE_STATIONARY_SECONDS * 1000) stationary.set(sessionId, new Date(stay.since).toISOString());
      else if (stay.lastMovementAt !== null && now - stay.lastMovementAt <= LIVE_REPORTED_MOVEMENT_SECONDS * 1000) {
        movement.set(sessionId, new Date(stay.lastMovementAt).toISOString());
      }
    }
    return { stationary, movement };
  };
}
