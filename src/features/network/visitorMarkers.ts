import type { ActiveSession } from "../../types";
import type { Coordinate } from "./types";
import { LIVE_CONNECTION_FRESH_SECONDS, LIVE_STATIONARY_SECONDS } from "../../contracts/liveTiming";

export interface NetworkVisitorMarker { id: string; name: string; point: Coordinate; state: "inside" | "outside" | "restricted"; freshness: "fresh" | "stale" | "unknown"; reportedAt: string | null; stationarySince: string | null }

export function visitorMapMarkers(sessions: readonly ActiveSession[], now = Date.now()): NetworkVisitorMarker[] {
  return sessions.flatMap((session) => {
    if (session.status === "checked_out" || session.status === "expired" || (session.expiresAt && Date.parse(session.expiresAt) <= now)) return [];
    const { latitude, longitude } = session;
    if (typeof latitude !== "number" || typeof longitude !== "number" || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return [];
    const timestamp = session.lastLocationAt ? Date.parse(session.lastLocationAt) : NaN;
    const known = Number.isFinite(timestamp) && timestamp <= now + 1000;
    const freshness = !known ? "unknown" as const : now - timestamp <= LIVE_CONNECTION_FRESH_SECONDS * 1000 ? "fresh" as const : "stale" as const;
    const since = session.stationarySince ? Date.parse(session.stationarySince) : NaN;
    const stationarySince = freshness === "fresh" && Number.isFinite(since) && timestamp - since >= LIVE_STATIONARY_SECONDS * 1000 ? session.stationarySince! : null;
    return [{ id: session.sessionId, name: session.userName || "Unknown visitor", point: [longitude, latitude] as Coordinate, state: session.isInRestrictedZone ? "restricted" as const : session.isGeofenced ? "inside" as const : "outside" as const,
      freshness, reportedAt: known ? session.lastLocationAt! : null, stationarySince }];
  });
}
