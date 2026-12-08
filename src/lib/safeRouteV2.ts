// Validators for retained server safe-route contracts and response identity.
// Live authored-network routes use navigationNetwork.ts.
import type { LineString, Point, Position } from "geojson";
import type { Json } from "../contracts/database.types";
import type {
  AnySafeRouteV2,
  FacilitySafeRouteV2,
  SafeRouteRequestContextV2,
  SafeRouteV2,
} from "../contracts/safeRouteV2";
import {
  MAX_MAX_SNAP_DISTANCE_M,
  MIN_MAX_SNAP_DISTANCE_M,
  SAFE_ROUTE_CONTRACT_VERSION,
  SAFE_ROUTE_REASON_CODES,
} from "../contracts/safeRouteV2";

type JsonRecord = { [key: string]: Json | undefined };

const reasonCodes = new Set<string>(Object.values(SAFE_ROUTE_REASON_CODES));

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

function isNode(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function isNullableNode(value: unknown): value is number | null {
  return value === null || isNode(value);
}

function isPosition(value: unknown): value is Position {
  return Array.isArray(value)
    && value.length >= 2
    && value.every(isFiniteNumber);
}

function isPoint(value: unknown): value is Point {
  return isRecord(value)
    && value.type === "Point"
    && isPosition(value.coordinates);
}

function isLineString(value: unknown): value is LineString {
  return isRecord(value)
    && value.type === "LineString"
    && Array.isArray(value.coordinates)
    && value.coordinates.length >= 2
    && value.coordinates.every(isPosition);
}

function hasValidMap(value: unknown): boolean {
  return isRecord(value)
    && typeof value.canvas_id === "string"
    && value.canvas_id.length > 0
    && Number.isSafeInteger(value.version)
    && (value.version as number) > 0
    && (value.published_at === null || typeof value.published_at === "string");
}

function hasValidDistance(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (
    !isNonNegativeNumber(value.route_m)
    || !isNonNegativeNumber(value.start_snap_m)
    || !isNonNegativeNumber(value.destination_snap_m)
    || !isNonNegativeNumber(value.total_m)
    || !isFiniteNumber(value.max_snap_m)
    || value.max_snap_m < MIN_MAX_SNAP_DISTANCE_M
    || value.max_snap_m > MAX_MAX_SNAP_DISTANCE_M
    || value.start_snap_m > value.max_snap_m + 0.01
    || value.destination_snap_m > value.max_snap_m + 0.01
  ) {
    return false;
  }

  const expectedTotal = value.route_m
    + value.start_snap_m
    + value.destination_snap_m;
  return Math.abs(value.total_m - expectedTotal)
    <= Math.max(0.05, expectedTotal * 0.000001);
}

function hasValidNodes(value: unknown): boolean {
  return isRecord(value)
    && isNullableNode(value.start)
    && isNullableNode(value.destination)
    && Array.isArray(value.traversed)
    && value.traversed.every(isNode);
}

function hasValidPointPair(value: unknown): boolean {
  return isRecord(value)
    && isPoint(value.start)
    && isPoint(value.destination);
}

function hasValidSnappedPoint(value: unknown): boolean {
  return isRecord(value)
    && isNode(value.edge_id)
    && isPoint(value.geojson)
    && isNonNegativeNumber(value.distance_m);
}

function hasValidSnappedPoints(value: unknown): boolean {
  return isRecord(value)
    && hasValidSnappedPoint(value.start)
    && hasValidSnappedPoint(value.destination);
}

function hasValidFacility(value: unknown): boolean {
  return isRecord(value)
    && isNode(value.id)
    && isNode(value.entrance_location_id)
    && isPoint(value.destination_geojson);
}

function parseRouteBase(value: Json): JsonRecord {
  if (
    !isRecord(value)
    || value.contract_version !== SAFE_ROUTE_CONTRACT_VERSION
    || (
      value.kind !== "campnavi.safe-route"
      && value.kind !== "campnavi.facility-safe-route"
    )
    || !(
      value.request_id === null
      || (
        typeof value.request_id === "string"
        && value.request_id.trim().length > 0
        && value.request_id.length <= 128
      )
    )
    || typeof value.reason_code !== "string"
    || !reasonCodes.has(value.reason_code)
    || !hasValidMap(value.map)
    || !hasValidDistance(value.distance)
    || !hasValidNodes(value.nodes)
    || !hasValidPointPair(value.requested_points)
    || !hasValidSnappedPoints(value.snapped_points)
    || !isLineString(value.route_geojson)
  ) {
    throw new Error("Safe route payload does not match contract version 2.");
  }

  const distance = value.distance as JsonRecord;
  const snappedPoints = value.snapped_points as JsonRecord;
  const startSnap = snappedPoints.start as JsonRecord;
  const destinationSnap = snappedPoints.destination as JsonRecord;
  if (
    Math.abs(
      (distance.start_snap_m as number) - (startSnap.distance_m as number),
    ) > 0.01
    || Math.abs(
      (distance.destination_snap_m as number)
        - (destinationSnap.distance_m as number),
    ) > 0.01
  ) {
    throw new Error("Safe route snap metadata is internally inconsistent.");
  }

  const nodes = value.nodes as JsonRecord;
  const traversed = nodes.traversed as Json[];
  if (
    value.reason_code === SAFE_ROUTE_REASON_CODES.SAME_EDGE
    && (
      nodes.start !== null
      || nodes.destination !== null
      || traversed.length !== 0
    )
  ) {
    throw new Error("A same-edge route cannot claim traversed graph nodes.");
  }
  if (
    value.reason_code === SAFE_ROUTE_REASON_CODES.SAME_NODE
    && (
      !isNode(nodes.start)
      || nodes.start !== nodes.destination
      || traversed.length !== 1
      || traversed[0] !== nodes.start
    )
  ) {
    throw new Error("A same-node route must identify exactly one graph node.");
  }
  if (
    value.reason_code === SAFE_ROUTE_REASON_CODES.ROUTE_FOUND
    && (
      !isNode(nodes.start)
      || !isNode(nodes.destination)
      || traversed.length < 2
      || traversed[0] !== nodes.start
      || traversed[traversed.length - 1] !== nodes.destination
    )
  ) {
    throw new Error("A graph route must identify its ordered traversed nodes.");
  }

  return value;
}

export function parseSafeRouteV2(value: Json): SafeRouteV2 {
  const parsed = parseRouteBase(value);
  if (parsed.kind !== "campnavi.safe-route" || parsed.facility !== undefined) {
    throw new Error("Expected a coordinate safe-route payload.");
  }
  return parsed as unknown as SafeRouteV2;
}

export function parseFacilitySafeRouteV2(value: Json): FacilitySafeRouteV2 {
  const parsed = parseRouteBase(value);
  if (
    parsed.kind !== "campnavi.facility-safe-route"
    || !hasValidFacility(parsed.facility)
  ) {
    throw new Error("Expected a facility safe-route payload.");
  }
  return parsed as unknown as FacilitySafeRouteV2;
}

export function createSafeRouteRequestContextV2(
  expectedMapVersion?: number,
): SafeRouteRequestContextV2 {
  if (
    expectedMapVersion !== undefined
    && (!Number.isSafeInteger(expectedMapVersion) || expectedMapVersion < 1)
  ) {
    throw new RangeError("Expected map version must be a positive integer.");
  }

  return {
    requestId: globalThis.crypto.randomUUID(),
    expectedMapVersion,
  };
}

/**
 * Use this immediately before committing route state. It prevents an older
 * request, or a response calculated for a superseded map, replacing the route
 * currently expected by the UI.
 */
export function isSafeRouteResponseCurrentV2(
  response: AnySafeRouteV2,
  latestRequest: SafeRouteRequestContextV2,
  activeMapVersion = latestRequest.expectedMapVersion,
): boolean {
  return response.request_id === latestRequest.requestId
    && (
      activeMapVersion === undefined
      || response.map.version === activeMapVersion
    );
}
