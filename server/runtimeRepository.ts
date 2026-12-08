import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  ActiveSession,
  AlertNotification,
  AnalyticsSummary,
  CampDepartment,
  CampGate,
  LocationLog,
  OperationalAlert,
  OperationalLocationLog,
  OperationalSession,
  RuntimeCampConfig,
  FacilityCongestionReport,
} from "../src/contracts/runtimeOperations";
import { buildFacilityCongestionReport } from "./facilityCongestion";
import type { Database } from "../src/contracts/database.types";
import {
  parseLiveCheckoutOperation,
  parseLiveLocationOperation,
  parseLiveSessionOperation,
  type LiveCheckoutOperationV1,
  type LiveLocationOperationV1,
  type LiveSessionOperationV1,
} from "../src/contracts/liveOperationsV1";
import {
  defaultFallbackGate,
  createFallbackCampConfig,
  findFallbackGate,
} from "./catalog";
import {
  LIVE_SESSION_DEFAULT_TTL_SECONDS,
  getLiveConnectionStatus,
  decodeLivePageCursor,
  encodeLivePageCursor,
  type IssuedLiveQrPayload,
} from "./liveOperations";
import type { ServerLogger } from "./logging";
import { activityDayBounds, parseActivitySummary, type ActivitySummary } from "../src/contracts/activityHistory";
import { findRecoverableVisitorSession } from "./visitorRecovery";
import type { CivilianVisitorActivation } from "../src/contracts/visitorSession";
import { createStationaryTracker } from "./stationaryVisitors";

type ActiveSessionRow = Database["public"]["Tables"]["active_sessions"]["Row"];
type LocationLogRow = Database["public"]["Tables"]["location_logs"]["Row"];
type AlertRow = Database["public"]["Tables"]["alerts"]["Row"];
type GateRow = Database["public"]["Tables"]["gates"]["Row"];
type DepartmentRow = Database["public"]["Tables"]["departments"]["Row"];
type LiveQrChallengeInsert = Database["public"]["Tables"]["live_qr_challenges"]["Insert"];

type PageCursor = { timestamp: string; id: string } | null;

export interface SessionPageOptions {
  limit: number;
  cursor: PageCursor;
  status?: string;
  userType?: string;
  connection?: string;
}

export interface AlertPageOptions {
  limit: number;
  cursor: PageCursor;
  status?: string;
  kind?: string;
  severity?: string;
  day?: string;
  sessionId?: string;
}

export interface LocationPageOptions {
  limit: number;
  cursor: PageCursor;
  sessionId?: string;
}

export interface RuntimeRepository {
  getActivitySummary(day: string): Promise<ActivitySummary>;
  recoverVisitorSession(userId: string): Promise<CivilianVisitorActivation | null>;
  verifyDatabase(): Promise<void>;
  getActiveSessions(): Promise<OperationalSession[]>;
  findSession(sessionId: string): Promise<ActiveSession | null>;
  closeWebSocketSession(sessionId: string): Promise<LiveCheckoutOperationV1 | null>;
  touchSession(sessionId: string): Promise<void>;
  recordLiveLocationUpdate(
    sessionId: string,
    userId: string,
    latitude: number,
    longitude: number,
  ): Promise<LiveLocationOperationV1>;
  getRecentAlerts(limit?: number): Promise<OperationalAlert[]>;
  getLocationLogs(limit?: number): Promise<LocationLog[]>;
  getAnalytics(): Promise<AnalyticsSummary>;
  getFacilityCongestion(): Promise<FacilityCongestionReport>;
  getConfig(): Promise<RuntimeCampConfig>;
  getFallbackConfig(): RuntimeCampConfig;
  getLiveFeed(): Promise<{
    sessions: OperationalSession[];
    alerts: OperationalAlert[];
    analytics: AnalyticsSummary;
  }>;
  parseCursor(value: string | null | undefined): PageCursor;
  getAdminSessionsPage(options: SessionPageOptions): Promise<{
    items: OperationalSession[];
    hasMore: boolean;
    nextCursor: string | null;
  }>;
  getAdminAlertsPage(options: AlertPageOptions): Promise<{
    items: OperationalAlert[];
    hasMore: boolean;
    nextCursor: string | null;
  }>;
  getAdminLocationPage(options: LocationPageOptions): Promise<{
    items: OperationalLocationLog[];
    hasMore: boolean;
    nextCursor: string | null;
  }>;
  findGateByCode(code: string): Promise<CampGate | null>;
  getDefaultGate(): Promise<CampGate>;
  storeQrChallenge(issued: IssuedLiveQrPayload): Promise<void>;
  startAuthenticatedLiveSession(input: {
    sessionId: string;
    userId: string;
    userName: string;
    userType: ActiveSession["userType"];
    gateCode: string;
    latitude: number | null;
    longitude: number | null;
    qrTokenId: string;
    qrTokenHash: string;
  }): Promise<LiveSessionOperationV1>;
  checkOutLiveSession(
    sessionId: string,
    userId: string,
    reason: string,
  ): Promise<LiveCheckoutOperationV1>;
  applyAlertAction(
    action: "acknowledge" | "assign" | "assistance" | "resolve",
    alertId: string,
    body: Record<string, unknown>,
  ): Promise<unknown>;
  cleanupLiveData(batchSize: number): Promise<unknown>;
}

const REQUIRED_TABLES = [
  "gates",
  "departments",
  "restricted_areas",
  "active_sessions",
  "location_logs",
  "alerts",
  "alert_action_events",
  "live_qr_challenges",
  "analytics_area_configs",
  "visitor_visits",
  "visitor_media",
  "visitor_profile_access_events",
  "visitor_anonymous_auth_cleanup",
] as const satisfies readonly (keyof Database["public"]["Tables"])[];

const LIVE_FEED_OFFLINE_AFTER_MS = 120_000;

function asSessionStatus(value: string): OperationalSession["status"] {
  if (value === "active" || value === "expired") return value;
  return "checked_out";
}

function asAlertStatus(value: string): OperationalAlert["status"] {
  if (value === "acknowledged" || value === "assistance_requested" || value === "resolved") {
    return value;
  }
  return "open";
}

function rowToSession(row: ActiveSessionRow): ActiveSession {
  return {
    sessionId: row.session_id,
    userId: row.user_id,
    userName: row.user_name,
    userType: "civilian",
    gateId: row.gate_id ?? "",
    gateCode: row.gate_code,
    createdAt: row.created_at,
    lastActive: row.last_active,
    latitude: row.current_latitude ?? undefined,
    longitude: row.current_longitude ?? undefined,
    isGeofenced: row.is_geofenced,
    isInRestrictedZone: row.is_in_restricted_zone,
    currentZoneId: row.current_zone_id ?? undefined,
    visitorVisitId: row.visitor_visit_id,
  };
}

function rowToLog(row: LocationLogRow): LocationLog {
  return {
    id: row.id,
    sessionId: row.session_id,
    latitude: row.latitude,
    longitude: row.longitude,
    timestamp: row.timestamp,
    isWithinGeofence: row.is_within_geofence,
    isInRestrictedZone: row.is_in_restricted_zone,
    zoneId: row.zone_id ?? undefined,
  };
}

function toOperationalSession(row: ActiveSessionRow): OperationalSession {
  const status = asSessionStatus(row.status);
  return {
    ...rowToSession(row),
    status,
    checkedInAt: row.checked_in_at,
    expiresAt: row.expires_at,
    checkedOutAt: row.checked_out_at,
    expiredAt: row.expired_at,
    endedReason: row.ended_reason,
    lastLocationAt: row.last_location_at,
    mapCanvasId: row.map_canvas_id,
    mapVersion: row.map_version,
    connectionStatus: status === "active"
      ? getLiveConnectionStatus(row.last_active, row.expires_at)
      : "expired",
  };
}

function toOperationalAlert(row: AlertRow): OperationalAlert {
  return {
    id: row.id,
    sessionId: row.session_id ?? "",
    userName: row.user_name,
    userType: "civilian",
    message: row.message,
    timestamp: row.created_at,
    severity: row.severity === "critical" || row.severity === "info" ? row.severity : "warning",
    kind: row.kind,
    status: asAlertStatus(row.status),
    acknowledgedBy: row.acknowledged_by,
    acknowledgedAt: row.acknowledged_at,
    assignedAdminId: row.assigned_admin_id,
    assistanceAction: row.assistance_action,
    assistanceAt: row.assistance_at,
    assistanceNotes: row.assistance_notes,
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at,
    operatorNotes: row.operator_notes,
    updatedAt: row.updated_at,
    mapCanvasId: row.map_canvas_id,
    mapVersion: row.map_version,
    zoneId: row.zone_id,
  };
}

function toGate(row: GateRow): CampGate {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    latitude: row.latitude,
    longitude: row.longitude,
    description: row.description ?? "",
  };
}

function toDepartment(row: DepartmentRow): CampDepartment {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    description: row.description ?? "",
    latitude: row.latitude,
    longitude: row.longitude,
    contactNumber: row.contact_number ?? undefined,
    floorInfo: row.floor_info ?? undefined,
  };
}

function cursorFilter(
  query: any,
  timestampColumn: string,
  idColumn: string,
  cursor: PageCursor,
) {
  if (!cursor) return query;
  return query.or(
    `${timestampColumn}.lt.${cursor.timestamp},and(${timestampColumn}.eq.${cursor.timestamp},${idColumn}.lt.${cursor.id})`,
  );
}

function connectionFilter(query: any, connection?: string) {
  if (!connection) return query;
  if (connection === "expired") return query.neq("status", "active");

  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  if (connection === "fresh") {
    return query
      .gte("last_active", new Date(nowMs - 30_000).toISOString())
      .lt("last_active", now);
  }
  if (connection === "stale") {
    return query
      .gte("last_active", new Date(nowMs - 120_000).toISOString())
      .lt("last_active", new Date(nowMs - 30_000).toISOString());
  }
  return query.lt("last_active", new Date(nowMs - 120_000).toISOString());
}

type AnalyticsJsonRecord = Record<string, unknown>;

function isAnalyticsRecord(value: unknown): value is AnalyticsJsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function analyticsNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function analyticsNullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : analyticsNumber(value, 0);
}

function analyticsString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function analyticsNullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : analyticsString(value, "");
}

export function parseAnalyticsSnapshot(value: unknown): AnalyticsSummary {
  if (
    !isAnalyticsRecord(value)
    || value.contract_version !== 1
    || value.kind !== "campnavi.analytics-snapshot"
  ) {
    throw new Error("Analytics snapshot does not match contract version 1.");
  }

  const outsideBoundaryCount = analyticsNumber(value.outside_boundary_count);
  const routeNoticeCount = analyticsNumber(value.route_notice_count);
  const gateTraffic = Array.isArray(value.gate_traffic)
    ? value.gate_traffic.flatMap((item) => {
      if (!isAnalyticsRecord(item)) return [];
      const gateCode = analyticsString(item.gate_code);
      const gateName = analyticsString(item.gate_name, gateCode);
      return gateCode
        ? [{
          gateCode,
          gateName,
          activeCount: analyticsNumber(item.active_count),
          checkInsToday: analyticsNumber(item.checkins_today),
        }]
        : [];
    })
    : [];
  const facilityAreas = Array.isArray(value.facility_areas)
    ? value.facility_areas.flatMap((item) => {
      if (!isAnalyticsRecord(item)) return [];
      const code = analyticsString(item.code);
      const name = analyticsString(item.name, code);
      return code
        ? [{
          code,
          name,
          description: analyticsString(item.description),
          activeCount: analyticsNumber(item.active_count),
          capacityLimit: analyticsNullableNumber(item.capacity_limit),
          capacityPercent: analyticsNullableNumber(item.capacity_percent),
        }]
        : [];
    })
    : [];

  return {
    asOf: analyticsString(value.as_of, new Date().toISOString()),
    businessTimezone: analyticsString(value.business_timezone, "Asia/Manila"),
    activeMapCanvasId: analyticsNullableString(value.active_map_canvas_id),
    activeMapVersion: analyticsNullableNumber(value.active_map_version),
    totalUsersToday: analyticsNumber(value.total_checkins_today),
    currentActiveUsers: analyticsNumber(value.current_active_users),
    civilianCount: analyticsNumber(value.civilian_count),
    outsideBoundaryCount,
    routeNoticeCount,
    gateTraffic,
    facilityAreas,
    geofenceViolations: outsideBoundaryCount,
    restrictedIntrusions: routeNoticeCount,
  };
}

export function createRuntimeRepository(
  db: SupabaseClient<Database>,
  logger: ServerLogger,
): RuntimeRepository {
  const trackStationaryVisitors = createStationaryTracker();
  async function expireLiveSessions() {
    const { error } = await db.rpc("expire_live_sessions_v1", {
      p_now: null,
      p_limit: 500,
    });
    if (error) throw error;
  }

  async function getActiveSessions(): Promise<OperationalSession[]> {
    await expireLiveSessions();
    const nowMs = Date.now();
    const { data, error } = await db
      .from("active_sessions")
      .select("*")
      .eq("status", "active")
      .gt("expires_at", new Date(nowMs).toISOString())
      .gte("last_active", new Date(nowMs - LIVE_FEED_OFFLINE_AFTER_MS).toISOString())
      .order("created_at", { ascending: false });
    if (error) throw error;
    const sessions = (data ?? []).map(toOperationalSession);
    const { stationary, movement } = trackStationaryVisitors(sessions);
    return sessions.map(session => ({ ...session, stationarySince: stationary.get(session.sessionId) ?? null, lastMovementAt: movement.get(session.sessionId) ?? null }));
  }

  async function findSession(sessionId: string): Promise<ActiveSession | null> {
    const { data, error } = await db
      .from("active_sessions")
      .select("*")
      .eq("session_id", sessionId)
      .eq("status", "active")
      .maybeSingle();
    if (error) throw error;
    return data ? rowToSession(data) : null;
  }

  async function closeWebSocketSession(sessionId: string): Promise<LiveCheckoutOperationV1 | null> {
    const session = await findSession(sessionId);
    if (!session) return null;
    const { data, error } = await db.rpc("check_out_live_session_v1", {
      p_session_id: sessionId,
      p_user_id: session.userId,
      p_reason: "client",
    });
    if (error) throw error;
    return parseLiveCheckoutOperation(data);
  }

  async function touchSession(sessionId: string): Promise<void> {
    const { error } = await db
      .from("active_sessions")
      .update({ last_active: new Date().toISOString() })
      .eq("session_id", sessionId);
    if (error) throw error;
  }

  async function recordLiveLocationUpdate(
    sessionId: string,
    userId: string,
    latitude: number,
    longitude: number,
  ): Promise<LiveLocationOperationV1> {
    const { data, error } = await db.rpc("record_live_location_v1", {
      p_session_id: sessionId,
      p_user_id: userId,
      p_lat: latitude,
      p_lng: longitude,
      p_captured_at: null,
    });
    if (error) throw error;
    return parseLiveLocationOperation(data);
  }

  async function getRecentAlerts(limit = 80): Promise<OperationalAlert[]> {
    const { data, error } = await db
      .from("alerts")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []).map(toOperationalAlert).reverse();
  }

  async function getLocationLogs(limit = 200): Promise<LocationLog[]> {
    const { data, error } = await db
      .from("location_logs")
      .select("*")
      .gt("retention_until", new Date().toISOString())
      .order("timestamp", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);
    if (error) throw error;
    return (data ?? []).map(rowToLog).reverse();
  }

  async function getAnalytics(): Promise<AnalyticsSummary> {
    const { data, error } = await db.rpc("get_admin_analytics_snapshot_v1", {
      p_now: null,
    });
    if (error) throw error;
    return parseAnalyticsSnapshot(data);
  }
  async function getActivitySummary(day: string): Promise<ActivitySummary> {
    activityDayBounds(day);
    const { data, error } = await db.rpc("get_admin_activity_summary_v1", { p_day: day });
    if (error) throw error;
    const summary = parseActivitySummary(data);
    if (summary.day !== day) throw new Error("Activity summary date does not match.");
    return summary;
  }

  async function getFacilityCongestion(): Promise<FacilityCongestionReport> {
    try {
      const analytics = await getAnalytics();
      return buildFacilityCongestionReport(analytics.facilityAreas);
    } catch {
      return buildFacilityCongestionReport([]);
    }
  }

  async function getConfig(): Promise<RuntimeCampConfig> {
    const [gatesResult, departmentsResult] = await Promise.all([
      db.from("gates").select("*").order("id"),
      db.from("departments").select("*").order("id"),
    ]);
    if (gatesResult.error) throw gatesResult.error;
    if (departmentsResult.error) throw departmentsResult.error;
    const fallback = createFallbackCampConfig();
    return {
      ...fallback,
      gates: (gatesResult.data ?? []).map(toGate),
      departments: (departmentsResult.data ?? []).map(toDepartment),
    };
  }

  function getFallbackConfig(): RuntimeCampConfig {
    return createFallbackCampConfig();
  }

  async function getLiveFeed() {
    const [sessions, alerts, analytics] = await Promise.all([
      getActiveSessions(),
      getRecentAlerts(80),
      getAnalytics(),
    ]);
    const currentActiveUsers = sessions.length;
    const civilianCount = sessions.filter((session) => session.userType === "civilian").length;
    const outsideBoundaryCount = sessions.filter((session) => !session.isGeofenced).length;
    const gateTraffic = analytics.gateTraffic.map((gate) => ({
      ...gate,
      activeCount: sessions.filter((session) => session.gateCode === gate.gateCode).length,
    }));
    return {
      sessions,
      alerts,
      analytics: {
        ...analytics,
        currentActiveUsers,
        civilianCount,
        outsideBoundaryCount,
        geofenceViolations: outsideBoundaryCount,
        gateTraffic,
      },
    };
  }

  function parseCursor(value: string | null | undefined): PageCursor {
    if (!value) return null;
    const cursor = decodeLivePageCursor(value);
    if (!cursor) throw new Error("INVALID_CURSOR");
    return cursor;
  }

  async function getAdminSessionsPage(options: SessionPageOptions) {
    await expireLiveSessions();
    const nowMs = Date.now();
    let query = db
      .from("active_sessions")
      .select("*")
      .order("last_active", { ascending: false })
      .order("session_id", { ascending: false })
      .limit(options.limit + 1);
    if (options.status) query = query.eq("status", options.status);
    if (options.status === "active") {
      query = query.gt("expires_at", new Date(nowMs).toISOString());
      if (!options.connection) {
        query = query.gte("last_active", new Date(nowMs - LIVE_FEED_OFFLINE_AFTER_MS).toISOString());
      }
    }
    if (options.userType) query = query.eq("user_type", options.userType);
    query = connectionFilter(query, options.connection);
    query = cursorFilter(query, "last_active", "session_id", options.cursor);
    const { data, error } = await query;
    if (error) throw error;
    const rows = data ?? [];
    const hasMore = rows.length > options.limit;
    const pageRows = rows.slice(0, options.limit);
    const last = pageRows[pageRows.length - 1];
    return {
      items: pageRows.map(toOperationalSession),
      hasMore,
      nextCursor: hasMore && last
        ? encodeLivePageCursor({ timestamp: last.last_active, id: last.session_id })
        : null,
    };
  }

  async function getAdminAlertsPage(options: AlertPageOptions) {
    let query = db
      .from("alerts")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(options.limit + 1);
    if (options.day || options.sessionId) query = query.gt("retention_until", new Date().toISOString());
    if (options.sessionId) query = query.eq("session_id", options.sessionId);
    if (options.day) {
      const { start, end } = activityDayBounds(options.day);
      query = query.gte("created_at", start).lt("created_at", end);
    }
    if (options.status) query = query.eq("status", options.status);
    if (options.kind) query = query.eq("kind", options.kind);
    if (options.severity) query = query.eq("severity", options.severity);
    query = cursorFilter(query, "created_at", "id", options.cursor);
    const { data, error } = await query;
    if (error) throw error;
    const rows = data ?? [];
    const hasMore = rows.length > options.limit;
    const pageRows = rows.slice(0, options.limit);
    const last = pageRows[pageRows.length - 1];
    return {
      items: pageRows.map(toOperationalAlert),
      hasMore,
      nextCursor: hasMore && last
        ? encodeLivePageCursor({ timestamp: last.created_at, id: last.id })
        : null,
    };
  }

  async function getAdminLocationPage(options: LocationPageOptions) {
    let query = db
      .from("location_logs")
      .select("*")
      .gt("retention_until", new Date().toISOString())
      .order("timestamp", { ascending: false })
      .order("id", { ascending: false })
      .limit(options.limit + 1);
    if (options.sessionId) query = query.eq("session_id", options.sessionId);
    query = cursorFilter(query, "timestamp", "id", options.cursor);
    const { data, error } = await query;
    if (error) throw error;
    const rows = data ?? [];
    const hasMore = rows.length > options.limit;
    const pageRows = rows.slice(0, options.limit);
    const last = pageRows[pageRows.length - 1];
    return {
      items: pageRows.map((row): OperationalLocationLog => ({
        ...rowToLog(row),
        mapCanvasId: row.map_canvas_id,
        mapVersion: row.map_version,
        retentionUntil: row.retention_until,
      })),
      hasMore,
      nextCursor: hasMore && last
        ? encodeLivePageCursor({ timestamp: last.timestamp, id: last.id })
        : null,
    };
  }

  async function findGateByCode(code: string): Promise<CampGate | null> {
    const { data, error } = await db
      .from("gates")
      .select("*")
      .eq("code", code)
      .maybeSingle();
    if (error) {
      logger.warn("gate_lookup_fallback", { gateCode: code, error });
      return findFallbackGate(code);
    }
    return data ? toGate(data) : findFallbackGate(code);
  }

  async function getDefaultGate(): Promise<CampGate> {
    const preferred = await findGateByCode("GATE_BONI_2");
    if (preferred) return preferred;
    const { data, error } = await db.from("gates").select("*").order("id").limit(1);
    if (error) {
      logger.warn("default_gate_fallback", { error });
      return defaultFallbackGate();
    }
    return data?.[0] ? toGate(data[0]) : defaultFallbackGate();
  }

  async function storeQrChallenge(issued: IssuedLiveQrPayload): Promise<void> {
    const challenge: LiveQrChallengeInsert = {
      token_id: issued.tokenId,
      gate_code: issued.gateCode,
      token_hash: issued.tokenHash,
      issued_at: issued.issuedAt,
      expires_at: issued.expiresAt,
      retention_until: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    };
    const { error } = await db.from("live_qr_challenges").insert(challenge);
    if (error) throw error;
  }

  async function startAuthenticatedLiveSession(input: {
    sessionId: string;
    userId: string;
    userName: string;
    userType: ActiveSession["userType"];
    gateCode: string;
    latitude: number | null;
    longitude: number | null;
    qrTokenId: string;
    qrTokenHash: string;
  }): Promise<LiveSessionOperationV1> {
    const { data, error } = await db.rpc("start_live_session_v1", {
      p_session_id: input.sessionId,
      p_user_id: input.userId,
      p_user_name: input.userName,
      p_user_type: input.userType,
      p_gate_code: input.gateCode,
      p_lat: input.latitude,
      p_lng: input.longitude,
      p_expires_in_seconds: LIVE_SESSION_DEFAULT_TTL_SECONDS,
      p_qr_token_id: input.qrTokenId,
      p_qr_token_hash: input.qrTokenHash,
    });
    if (error) throw error;
    return parseLiveSessionOperation(data);
  }

  async function checkOutLiveSession(
    sessionId: string,
    userId: string,
    reason: string,
  ): Promise<LiveCheckoutOperationV1> {
    const { data, error } = await db.rpc("check_out_live_session_v1", {
      p_session_id: sessionId,
      p_user_id: userId,
      p_reason: reason,
    });
    if (error) throw error;
    return parseLiveCheckoutOperation(data);
  }

  async function applyAlertAction(
    action: "acknowledge" | "assign" | "assistance" | "resolve",
    alertId: string,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    const rpc = action === "acknowledge"
      ? ["acknowledge_alert_v1", {
        p_alert_id: alertId,
        p_note: typeof body.note === "string" ? body.note : null,
        p_admin_id: null,
      }]
      : action === "assign"
        ? ["assign_alert_v1", {
          p_alert_id: alertId,
          p_assigned_admin_id: body.assignedAdminId,
          p_note: typeof body.note === "string" ? body.note : null,
          p_admin_id: null,
        }]
        : action === "assistance"
          ? ["record_alert_assistance_v1", {
            p_alert_id: alertId,
            p_assistance_action: body.assistanceAction,
            p_notes: typeof body.notes === "string" ? body.notes : null,
            p_admin_id: null,
          }]
          : ["resolve_alert_v1", {
            p_alert_id: alertId,
            p_note: typeof body.note === "string" ? body.note : null,
            p_admin_id: null,
          }];
    const { data, error } = await db.rpc(rpc[0] as never, rpc[1] as never);
    if (error) throw error;
    return data;
  }

  async function cleanupLiveData(batchSize: number): Promise<unknown> {
    const { data, error } = await db.rpc("cleanup_live_data_v1", {
      p_now: null,
      p_batch_size: batchSize,
    });
    if (error) throw error;

    // Storage objects are not removed by the SQL cleanup RPC. Remove the
    // private visitor images through the Storage API first, then let the RPC
    // remove the corresponding metadata and expired draft/audit rows.
    const now = new Date().toISOString();
    const { data: expiredMedia, error: mediaLookupError } = await db
      .from("visitor_media")
      .select("id, storage_path")
      .is("deleted_at", null)
      .lte("retention_until", now)
      .order("retention_until", { ascending: true })
      .order("id", { ascending: true })
      .limit(Math.min(Math.max(batchSize, 1), 1000));
    if (mediaLookupError) throw mediaLookupError;

    if (expiredMedia.length > 0) {
      const storagePaths = expiredMedia.map((media) => media.storage_path);
      const { error: storageDeleteError } = await db.storage
        .from("visitor-verification")
        .remove(storagePaths);
      if (storageDeleteError) throw storageDeleteError;

      const { error: mediaMetadataError } = await db
        .from("visitor_media")
        .delete()
        .in("id", expiredMedia.map((media) => media.id));
      if (mediaMetadataError) throw mediaMetadataError;
    }

    const { data: visitorCleanup, error: visitorCleanupError } = await db.rpc("cleanup_visitor_access_v1", {
      p_now: now,
      p_batch_size: batchSize,
    });
    if (visitorCleanupError) throw visitorCleanupError;

    // Anonymous Supabase Auth users are technical one-visit identities, not
    // civilian accounts. Once their visitor rows and media are gone, remove
    // the Auth identity through the service-role admin API as well. A new
    // visit protects the identity from deletion if it is created concurrently.
    const { data: queuedAuthUsers, error: authQueueError } = await db
      .from("visitor_anonymous_auth_cleanup")
      .select("anonymous_user_id")
      .lte("eligible_at", now)
      .order("eligible_at", { ascending: true })
      .limit(Math.min(Math.max(batchSize, 1), 1000));
    if (authQueueError) throw authQueueError;

    let deletedAnonymousAuthUsers = 0;
    for (const candidate of queuedAuthUsers ?? []) {
      const { data: remainingVisits, error: remainingVisitsError } = await db
        .from("visitor_visits")
        .select("id")
        .eq("anonymous_user_id", candidate.anonymous_user_id)
        .limit(1);
      if (remainingVisitsError) throw remainingVisitsError;
      if (remainingVisits.length > 0) continue;

      const { error: deleteAuthError } = await db.auth.admin.deleteUser(candidate.anonymous_user_id);
      if (deleteAuthError) {
        logger.warn("visitor_anonymous_auth_cleanup_failed", { error: deleteAuthError });
        continue;
      }
      deletedAnonymousAuthUsers += 1;
      await db
        .from("visitor_anonymous_auth_cleanup")
        .delete()
        .eq("anonymous_user_id", candidate.anonymous_user_id);
    }

    return {
      live_operations: data,
      visitor_access: visitorCleanup,
      deleted_visitor_storage_objects: expiredMedia.length,
      deleted_anonymous_auth_users: deletedAnonymousAuthUsers,
    };
  }

  async function verifyDatabase(): Promise<void> {
    const missing = (await Promise.all(
      REQUIRED_TABLES.map(async (table) => {
        const { error } = await db.from(table).select("*", { count: "exact", head: true });
        if (error?.code === "42P01") return table;
        if (error) logger.warn("database_table_check_warning", { table, error });
        return null;
      }),
    )).filter((table): table is (typeof REQUIRED_TABLES)[number] => table !== null);
    if (missing.length > 0) {
      throw new Error(`DATABASE_SCHEMA_MISSING: ${missing.join(", ")}`);
    }
    logger.info("database_schema_verified", { tableCount: REQUIRED_TABLES.length });
  }

  return {
    recoverVisitorSession: (userId) => findRecoverableVisitorSession(db, userId),
    verifyDatabase,
    getActiveSessions,
    findSession,
    closeWebSocketSession,
    touchSession,
    recordLiveLocationUpdate,
    getRecentAlerts,
    getLocationLogs,
    getAnalytics,
    getActivitySummary,
    getFacilityCongestion,
    getConfig,
    getFallbackConfig,
    getLiveFeed,
    parseCursor,
    getAdminSessionsPage,
    getAdminAlertsPage,
    getAdminLocationPage,
    findGateByCode,
    getDefaultGate,
    storeQrChallenge,
    startAuthenticatedLiveSession,
    checkOutLiveSession,
    applyAlertAction,
    cleanupLiveData,
  };
}
