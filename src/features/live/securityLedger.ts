import type { AlertNotification } from "../../types";
import { filterLiveAlerts, type LiveAlertSeverityFilter, type LiveAlertStatusFilter } from "./liveOperationsState";

export function securityLedgerPage(alerts: AlertNotification[], status: LiveAlertStatusFilter, severity: LiveAlertSeverityFilter, requestedPage: number) {
  const filtered = filterLiveAlerts(alerts, status, severity).sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.id.localeCompare(a.id));
  const pageSize = 10;
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(totalPages, Math.max(1, Number.isFinite(requestedPage) ? Math.trunc(requestedPage) : 1));
  return { items: filtered.slice((page - 1) * pageSize, page * pageSize), total, totalPages, page,
    first: total ? (page - 1) * pageSize + 1 : 0, last: Math.min(page * pageSize, total) };
}
