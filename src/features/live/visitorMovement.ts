import { LIVE_REPORTED_MOVEMENT_SECONDS } from "../../contracts/liveTiming";
import type { ActiveSession } from "../../types";
import { visitorMapMarkers } from "../network/visitorMarkers";

export type VisitorMovement = "moving" | "stationary" | "unknown";
export type VisitorMovementFilter = "all" | Exclude<VisitorMovement, "unknown">;
export interface VisitorMovementCounts { all: number; moving: number; stationary: number; unknown: number }

/** Movement reflects recent reported positions; it is not proof of physical motion. */
export function visitorMovement(session: ActiveSession, now = Date.now()): VisitorMovement {
  const marker = visitorMapMarkers([session], now)[0];
  if (!marker || marker.freshness !== "fresh" || !marker.reportedAt) return "unknown";
  if (marker.stationarySince) return "stationary";
  const movedAt = session.lastMovementAt ? Date.parse(session.lastMovementAt) : NaN;
  const reportedAt = Date.parse(marker.reportedAt);
  if (!Number.isFinite(movedAt) || movedAt > now + 1000 || movedAt > reportedAt
    || now - movedAt > LIVE_REPORTED_MOVEMENT_SECONDS * 1000) return "unknown";
  return "moving";
}

export function countVisitorMovement(sessions: readonly ActiveSession[], now = Date.now()): VisitorMovementCounts {
  const counts: VisitorMovementCounts = { all: sessions.length, moving: 0, stationary: 0, unknown: 0 };
  for (const session of sessions) counts[visitorMovement(session, now)]++;
  return counts;
}

export function filterVisitorMovement(sessions: readonly ActiveSession[], filter: VisitorMovementFilter, now = Date.now()): ActiveSession[] {
  return filter === "all" ? [...sessions] : sessions.filter(session => visitorMovement(session, now) === filter);
}
