/**
 * Runtime wire contracts shared by the Camp Navi HTTP and WebSocket gateways.
 *
 * These definitions deliberately live outside the React-only type layer so the
 * backend never needs to import frontend state or static map data.
 */

export type CampRole = "civilian" | "admin";
export type CampUserType = "civilian";
export type AlertSeverity = "info" | "warning" | "critical";

export interface CampGate {
  id: string;
  name: string;
  code: string;
  latitude: number;
  longitude: number;
  description: string;
}

export interface CampDepartment {
  id: string;
  name: string;
  code: string;
  description: string;
  latitude: number;
  longitude: number;
  contactNumber?: string;
  floorInfo?: string;
}

export interface RuntimeRestrictedZone {
  id: string;
  name: string;
  polygon: [number, number][];
  description: string;
  severity: "high" | "critical";
}

export interface ActiveSession {
  sessionId: string;
  userId: string;
  userName: string;
  userType: CampUserType;
  gateId: string;
  gateCode: string;
  createdAt: string;
  lastActive: string;
  latitude?: number;
  longitude?: number;
  isGeofenced: boolean;
  isInRestrictedZone: boolean;
  currentZoneId?: string;
  visitorVisitId?: string | null;
}

export interface OperationalSession extends ActiveSession {
  status: "active" | "checked_out" | "expired";
  checkedInAt: string;
  expiresAt: string;
  checkedOutAt: string | null;
  expiredAt: string | null;
  endedReason: string | null;
  lastLocationAt: string | null;
  stationarySince?: string | null;
  lastMovementAt?: string | null;
  mapCanvasId: string | null;
  mapVersion: number | null;
  connectionStatus: "fresh" | "stale" | "offline" | "expired";
}

export interface LocationLog {
  id: string;
  sessionId: string;
  latitude: number;
  longitude: number;
  timestamp: string;
  isWithinGeofence: boolean;
  isInRestrictedZone: boolean;
  zoneId?: string;
}

export interface OperationalLocationLog extends LocationLog {
  mapCanvasId: string | null;
  mapVersion: number | null;
  retentionUntil: string;
}

export interface AnalyticsGateTraffic {
  gateCode: string;
  gateName: string;
  activeCount: number;
  checkInsToday: number;
}

export interface AnalyticsFacilityArea {
  code: string;
  name: string;
  description: string;
  activeCount: number;
  capacityLimit: number | null;
  capacityPercent: number | null;
}

export interface AnalyticsSummary {
  totalUsersToday: number;
  currentActiveUsers: number;
  civilianCount: number;
  asOf: string;
  businessTimezone: string;
  activeMapCanvasId: string | null;
  activeMapVersion: number | null;
  outsideBoundaryCount: number;
  routeNoticeCount: number;
  gateTraffic: AnalyticsGateTraffic[];
  facilityAreas: AnalyticsFacilityArea[];
  /** @deprecated Use outsideBoundaryCount. Kept for wire compatibility. */
  geofenceViolations: number;
  /** @deprecated Use routeNoticeCount. Kept for wire compatibility. */
  restrictedIntrusions: number;
}

export interface AlertNotification {
  id: string;
  sessionId: string;
  userName: string;
  userType: CampUserType;
  message: string;
  timestamp: string;
  severity: AlertSeverity;
}

export interface OperationalAlert extends AlertNotification {
  kind: string;
  status: "open" | "acknowledged" | "assistance_requested" | "resolved";
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  assignedAdminId: string | null;
  assistanceAction: string | null;
  assistanceAt: string | null;
  assistanceNotes: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  operatorNotes: string | null;
  updatedAt: string;
  mapCanvasId: string | null;
  mapVersion: number | null;
  zoneId: string | null;
}

export interface RuntimeCampConfig {
  campCenter: [number, number];
  geofencePolygon: [number, number][];
  gates: CampGate[];
  departments: CampDepartment[];
  restrictedZones: RuntimeRestrictedZone[];
}

export type WSClientMessage = {
  type: "register" | "location_ping" | "session_close";
  sessionId?: string;
  userId?: string;
  userName?: string;
  userType?: CampUserType;
  gateCode?: string;
  latitude?: number;
  longitude?: number;
};

export interface FacilityCongestionInfo {
  facilityId?: number | null;
  name: string;
  code: string;
  activeCount: number;
  level: "light" | "moderate" | "high";
  label: string;
  estimatedWaitMinutes: number;
}

export interface FacilityCongestionReport {
  asOf: string;
  facilities: FacilityCongestionInfo[];
}

export interface CampRoadblock {
  createdBy?: string;
  createdByName?: string;
  createdAt?: string;
  updatedByName?: string;
  updatedAt?: string;
  id: string;
  revision?: number;
  title: string;
  reason: "ceremony" | "motorcade" | "tactical" | "maintenance";
  locationName: string;
  description: string;
  center: [number, number];
  radiusMeters: number;
  edgeId?: string;
  path?: [number, number][];
  isActive: boolean;
  startsAt: string;
  expiresAt: string;
}

export type WSServerMessage = {
  type: "session_authorized" | "unauthorized" | "live_feed_update" | "alert_broadcast" | "roadblock_update";
  payload: unknown;
};
