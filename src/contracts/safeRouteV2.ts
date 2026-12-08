import type { LineString, Point } from "geojson";

export const SAFE_ROUTE_CONTRACT_VERSION = 2 as const;
export const DEFAULT_MAX_SNAP_DISTANCE_M = 50;
export const MIN_MAX_SNAP_DISTANCE_M = 1;
export const MAX_MAX_SNAP_DISTANCE_M = 250;

export const SAFE_ROUTE_REASON_CODES = {
  ROUTE_FOUND: "ROUTE_FOUND",
  SAME_EDGE: "SAME_EDGE",
  SAME_NODE: "SAME_NODE",
} as const;

export type SafeRouteReasonCode =
  (typeof SAFE_ROUTE_REASON_CODES)[keyof typeof SAFE_ROUTE_REASON_CODES];

export interface SafeRouteRequestOptionsV2 {
  maxSnapDistanceM?: number;
  expectedMapVersion?: number;
  requestId?: string;
}

export interface SafeRouteRequestContextV2 {
  requestId: string;
  expectedMapVersion?: number;
}

export interface SafeRouteMapV2 {
  canvas_id: string;
  version: number;
  published_at: string | null;
}

export interface SafeRouteDistanceV2 {
  /** Distance along authored, restriction-safe pathways. */
  route_m: number;
  start_snap_m: number;
  destination_snap_m: number;
  /** Route distance plus the two off-network snap distances. */
  total_m: number;
  max_snap_m: number;
}

export interface SafeRouteNodesV2 {
  /** Null when both points route directly along one edge without a graph node. */
  start: number | null;
  /** Null when both points route directly along one edge without a graph node. */
  destination: number | null;
  traversed: number[];
}

export interface SafeRouteSnappedPointV2 {
  edge_id: number;
  geojson: Point;
  distance_m: number;
}

export interface SafeRouteV2 {
  contract_version: typeof SAFE_ROUTE_CONTRACT_VERSION;
  kind: "campnavi.safe-route";
  request_id: string | null;
  reason_code: SafeRouteReasonCode;
  map: SafeRouteMapV2;
  distance: SafeRouteDistanceV2;
  nodes: SafeRouteNodesV2;
  requested_points: {
    start: Point;
    destination: Point;
  };
  snapped_points: {
    start: SafeRouteSnappedPointV2;
    destination: SafeRouteSnappedPointV2;
  };
  route_geojson: LineString;
}

export interface FacilitySafeRouteV2 extends Omit<SafeRouteV2, "kind"> {
  kind: "campnavi.facility-safe-route";
  facility: {
    id: number;
    entrance_location_id: number;
    destination_geojson: Point;
  };
}

export type AnySafeRouteV2 = SafeRouteV2 | FacilitySafeRouteV2;

export interface LeafletSafeRouteV2<T extends AnySafeRouteV2 = AnySafeRouteV2> {
  route: T;
  /** Leaflet coordinate order: [latitude, longitude]. */
  positions: [latitude: number, longitude: number][];
}
