import type { LiveAlertActionOperationV1, LiveAlertStatus } from "../../contracts/liveOperationsV1";
import type { ActiveSession, AlertNotification } from "../../types";
import {
  LIVE_CONNECTION_FRESH_SECONDS,
  LIVE_CONNECTION_STALE_SECONDS,
} from "../../contracts/liveTiming";

export type LiveConnectionFilter = "all" | "fresh" | "stale" | "offline";
export type LiveAlertStatusFilter = "all" | LiveAlertStatus;
export type LiveAlertSeverityFilter = "all" | AlertNotification["severity"];

export function connectionStatusForSession(
  session: ActiveSession,
  nowMs = Date.now(),
): "fresh" | "stale" | "offline" | "expired" {
  if (session.status === "expired" || (session.expiresAt && Date.parse(session.expiresAt) <= nowMs)) {
    return "expired";
  }
  if (session.connectionStatus === "expired") return "expired";
  const ageSeconds = Math.max(0, (nowMs - Date.parse(session.lastActive)) / 1_000);
  if (ageSeconds <= LIVE_CONNECTION_FRESH_SECONDS) return "fresh";
  if (ageSeconds <= LIVE_CONNECTION_STALE_SECONDS) return "stale";
  return "offline";
}

export function isCurrentLiveSession(
  session: ActiveSession,
  nowMs = Date.now(),
): boolean {
  if (session.status === "checked_out") return false;
  const status = connectionStatusForSession(session, nowMs);
  return status === "fresh" || status === "stale";
}

export function filterLiveSessions(
  sessions: ActiveSession[],
  search: string,
  connection: LiveConnectionFilter,
  nowMs = Date.now(),
): ActiveSession[] {
  const query = search.trim().toLowerCase();
  return sessions.filter((session) => (
    (!query || session.userName.toLowerCase().includes(query) || session.gateCode.toLowerCase().includes(query))
    && (connection === "all" || connectionStatusForSession(session, nowMs) === connection)
  ));
}

export function filterLiveAlerts(
  alerts: AlertNotification[],
  status: LiveAlertStatusFilter,
  severity: LiveAlertSeverityFilter,
): AlertNotification[] {
  return alerts.filter((alert) => (
    (status === "all" || (alert.status ?? "open") === status)
    && (severity === "all" || alert.severity === severity)
  ));
}

export function applyPersistedAlertAction(
  alert: AlertNotification,
  operation: LiveAlertActionOperationV1,
): AlertNotification {
  if (alert.id !== operation.alert.id) return alert;
  return {
    ...alert,
    status: operation.alert.status,
    acknowledgedBy: operation.alert.acknowledged_by,
    acknowledgedAt: operation.alert.acknowledged_at,
    assignedAdminId: operation.alert.assigned_admin_id,
    assistanceAction: operation.alert.assistance_action,
    assistanceAt: operation.alert.assistance_at,
    assistanceNotes: operation.alert.assistance_notes,
    resolvedBy: operation.alert.resolved_by,
    resolvedAt: operation.alert.resolved_at,
    operatorNotes: operation.alert.operator_notes,
    updatedAt: operation.alert.updated_at,
  };
}

export function mergeOperationalAlert(
  incoming: AlertNotification,
  previous?: AlertNotification,
): AlertNotification {
  return {
    ...previous,
    ...incoming,
    status: incoming.status ?? previous?.status ?? "open",
  };
}
