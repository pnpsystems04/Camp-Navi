export interface LocationNode {
  id: string;
  name: string;
  code: string;
  description?: string;
  latitude: number;
  longitude: number;
  category?: string;
  floorInfo?: string;
  contactNumber?: string;
}

export interface CampusAmenity {
  id: string;
  name: string;
  code: string;
  category: "restroom" | "atm" | "water" | "canteen" | "parking" | "clinic";
  description: string;
  latitude: number;
  longitude: number;
}

export interface RouteStep {
  id: string;
  stepNumber: number;
  instruction: string;
  distanceMeters: number;
  turnType: "straight" | "left" | "right" | "arrive" | "start";
}

export interface Department {
  id: string;
  name: string;
  code: string;
  description: string;
  latitude: number;
  longitude: number;
  contactNumber?: string;
  floorInfo?: string;
  operatingHours?: string;
  accessLevel?: "public" | "restricted" | "personnel";
}

export interface RestrictedZone {
  id: string;
  name: string;
  polygon: [number, number][]; // Array of [lat, lng]
  description: string;
  severity: "high" | "critical";
}

export interface Gate {
  id: string;
  name: string;
  code: string;
  latitude: number;
  longitude: number;
  description: string;
}

export interface ActiveSession {
  sessionId: string;
  userId: string;
  userName: string;
  userType: "civilian";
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
  status?: "active" | "checked_out" | "expired";
  expiresAt?: string;
  lastLocationAt?: string | null;
  stationarySince?: string | null;
  lastMovementAt?: string | null;
  mapCanvasId?: string | null;
  mapVersion?: number | null;
  connectionStatus?: "fresh" | "stale" | "offline" | "expired";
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
  /** @deprecated Use outsideBoundaryCount. Kept for compatibility. */
  geofenceViolations: number;
  /** @deprecated Use routeNoticeCount. Kept for compatibility. */
  restrictedIntrusions: number;
}

export interface AlertNotification {
  id: string;
  sessionId: string;
  userName: string;
  userType: "civilian";
  message: string;
  timestamp: string;
  severity: "info" | "warning" | "critical";
  kind?: string;
  status?: "open" | "acknowledged" | "assistance_requested" | "resolved";
  acknowledgedBy?: string | null;
  acknowledgedAt?: string | null;
  assignedAdminId?: string | null;
  assistanceAction?: string | null;
  assistanceAt?: string | null;
  assistanceNotes?: string | null;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  operatorNotes?: string | null;
  updatedAt?: string;
  mapCanvasId?: string | null;
  mapVersion?: number | null;
  zoneId?: string | null;
}

// WebSocket Message Schemas
export type ClientMessageType = "register" | "location_ping" | "session_close";
export type ServerMessageType = "session_authorized" | "unauthorized" | "live_feed_update" | "alert_broadcast";

export interface WSClientMessage {
  type: ClientMessageType;
  sessionId?: string;
  userId?: string;
  userName?: string;
  userType?: "civilian";
  gateCode?: string;
  latitude?: number;
  longitude?: number;
}

export interface WSServerMessage {
  type: ServerMessageType;
  payload: any;
}
