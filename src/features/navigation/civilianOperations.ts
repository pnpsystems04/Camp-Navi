import type {
  CampRoadblock,
  FacilityCongestionInfo,
} from "../../contracts/runtimeOperations";
import type { LeafletLatLng } from "../map/coordinates";
import { distanceFromRouteMeters } from "./routeGuidance";
import { parseRoadblockPath } from "../../contracts/roadblocks";
import { isRoadblockActiveAt, pathsOverlap } from "../network/roadblockRouting";
export { isRoadblockActiveAt } from "../network/roadblockRouting";

const ROADBLOCK_REASONS = new Set<CampRoadblock["reason"]>([
  "ceremony",
  "motorcade",
  "tactical",
  "maintenance",
]);
const CONGESTION_LEVELS = new Set<FacilityCongestionInfo["level"]>([
  "light",
  "moderate",
  "high",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isFiniteCoordinatePair(value: unknown): value is LeafletLatLng {
  return Array.isArray(value)
    && value.length === 2
    && typeof value[0] === "number"
    && Number.isFinite(value[0])
    && value[0] >= -90
    && value[0] <= 90
    && typeof value[1] === "number"
    && Number.isFinite(value[1])
    && value[1] >= -180
    && value[1] <= 180;
}

function isValidTimestamp(value: unknown): value is string {
  return isNonEmptyString(value) && Number.isFinite(Date.parse(value));
}

/** Reject malformed public runtime data before it reaches Leaflet. */
export function parseRoadblockPayload(payload: unknown): CampRoadblock[] {
  if (!isRecord(payload) || !Array.isArray(payload.roadblocks)) return [];

  return payload.roadblocks.flatMap((candidate): CampRoadblock[] => {
    if (!isRecord(candidate)) return [];
    const reason = candidate.reason;
    const radiusMeters = candidate.radiusMeters;
    if (
      !isNonEmptyString(candidate.id)
      || !isNonEmptyString(candidate.title)
      || !isNonEmptyString(candidate.locationName)
      || typeof candidate.description !== "string"
      || typeof reason !== "string"
      || !ROADBLOCK_REASONS.has(reason as CampRoadblock["reason"])
      || !isFiniteCoordinatePair(candidate.center)
      || typeof radiusMeters !== "number"
      || !Number.isFinite(radiusMeters)
      || radiusMeters <= 0
      || radiusMeters > 2_000
      || typeof candidate.isActive !== "boolean"
      || !isValidTimestamp(candidate.startsAt)
      || !isValidTimestamp(candidate.expiresAt)
    ) return [];

    let pathFields;
    try { pathFields = parseRoadblockPath(candidate); } catch { return []; }
    return [{
      ...pathFields,
      id: candidate.id,
      ...(typeof candidate.createdBy === "string" ? { createdBy: candidate.createdBy } : {}),
      ...(typeof candidate.createdByName === "string" ? { createdByName: candidate.createdByName } : {}),
      ...(isValidTimestamp(candidate.createdAt) ? { createdAt: candidate.createdAt } : {}),
      ...(typeof candidate.updatedByName === "string" ? { updatedByName: candidate.updatedByName } : {}),
      ...(isValidTimestamp(candidate.updatedAt) ? { updatedAt: candidate.updatedAt } : {}),
      ...(Number.isSafeInteger(candidate.revision) && (candidate.revision as number) > 0 ? { revision: candidate.revision as number } : {}),
      title: candidate.title,
      reason: reason as CampRoadblock["reason"],
      locationName: candidate.locationName,
      description: candidate.description,
      center: candidate.center,
      radiusMeters,
      isActive: candidate.isActive,
      startsAt: candidate.startsAt,
      expiresAt: candidate.expiresAt,
    }];
  });
}

/** Reject impossible or unrecognized queue records before presenting estimates. */
export function parseFacilityCongestionPayload(payload: unknown): FacilityCongestionInfo[] {
  if (!isRecord(payload) || !Array.isArray(payload.facilities)) return [];

  return payload.facilities.flatMap((candidate): FacilityCongestionInfo[] => {
    if (!isRecord(candidate)) return [];
    const facilityId = candidate.facilityId;
    const activeCount = candidate.activeCount;
    const estimatedWaitMinutes = candidate.estimatedWaitMinutes;
    const level = candidate.level;
    if (
      (facilityId !== undefined && facilityId !== null
        && (typeof facilityId !== "number" || !Number.isSafeInteger(facilityId) || facilityId <= 0))
      || !isNonEmptyString(candidate.name)
      || !isNonEmptyString(candidate.code)
      || typeof activeCount !== "number"
      || !Number.isSafeInteger(activeCount)
      || activeCount < 0
      || typeof level !== "string"
      || !CONGESTION_LEVELS.has(level as FacilityCongestionInfo["level"])
      || !isNonEmptyString(candidate.label)
      || typeof estimatedWaitMinutes !== "number"
      || !Number.isFinite(estimatedWaitMinutes)
      || estimatedWaitMinutes < 0
    ) return [];

    return [{
      ...(typeof facilityId === "number" ? { facilityId } : {}),
      name: candidate.name,
      code: candidate.code,
      activeCount,
      level: level as FacilityCongestionInfo["level"],
      label: candidate.label,
      estimatedWaitMinutes,
    }];
  });
}

export function buildFacilityCongestionIndex(
  facilities: FacilityCongestionInfo[],
): Record<string, FacilityCongestionInfo> {
  const index: Record<string, FacilityCongestionInfo> = {};
  for (const facility of facilities) {
    index[facility.code.trim().toLocaleLowerCase()] = facility;
    index[facility.name.trim().toLocaleLowerCase()] = facility;
  }
  return index;
}

export function routeIntersectsRoadblock(
  route: LeafletLatLng[],
  roadblock: CampRoadblock,
): boolean {
  if (roadblock.path) return pathsOverlap(route.map(([lat, lng]) => [lng, lat]), roadblock.path);
  if (route.length < 2 || roadblock.radiusMeters <= 0) return false;
  return distanceFromRouteMeters(roadblock.center, route) <= roadblock.radiusMeters;
}

export type RoadblockAdvisoryKind = "none" | "campus_advisory" | "route_conflict";

export interface RoadblockAdvisory {
  kind: RoadblockAdvisoryKind;
  message: string | null;
  activeRoadblocks: CampRoadblock[];
  routeRoadblocks: CampRoadblock[];
}

/**
 * A closure conflict pauses stale guidance while the network router finds an allowed detour.
 * The warning remains when no alternative route is available.
 */
export function buildRoadblockAdvisory(
  roadblocks: CampRoadblock[],
  route: LeafletLatLng[],
  now: number,
): RoadblockAdvisory {
  const activeRoadblocks = roadblocks.filter((roadblock) => isRoadblockActiveAt(roadblock, now));
  const routeRoadblocks = route.length >= 2
    ? activeRoadblocks.filter((roadblock) => routeIntersectsRoadblock(route, roadblock))
    : [];

  if (routeRoadblocks.length > 0) {
    const primary = routeRoadblocks[0];
    const additional = routeRoadblocks.length > 1
      ? ` and ${routeRoadblocks.length - 1} other closure${routeRoadblocks.length === 2 ? "" : "s"}`
      : "";
    return {
      kind: "route_conflict",
      activeRoadblocks,
      routeRoadblocks,
      message: `Roadblock ahead: the visible route crosses a temporary closure at ${primary.locationName}${additional}. Do not enter the marked area; follow on-site personnel instructions.`,
    };
  }

  if (activeRoadblocks.length > 0) {
    return {
      kind: "campus_advisory",
      activeRoadblocks,
      routeRoadblocks,
      message: `${activeRoadblocks.length} temporary campus closure${activeRoadblocks.length === 1 ? " is" : "s are"} active and marked on the map.`,
    };
  }

  return {
    kind: "none",
    message: null,
    activeRoadblocks,
    routeRoadblocks,
  };
}
