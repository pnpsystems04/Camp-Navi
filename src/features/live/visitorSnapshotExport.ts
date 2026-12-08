import type { ActiveSession, AlertNotification } from "../../types";
import { activityDay, ACTIVITY_TIME_ZONE } from "../../contracts/activityHistory";
import { activityLog } from "./activityLog";

export interface VisitorSnapshotRow {
  timestamp: string;
  visitor: string;
  role: string;
  gate: string;
  eventType: string;
  status: string;
  details: string;
}

const headers = ["Reference time (Asia/Manila)", "Visitor", "Role", "Gate", "Record type", "Status", "Details"];
const formatValue = (value: string | null | undefined) => value ? value.replaceAll("_", " ") : "—";
const timestampValue = (value: string | null | undefined) => value ? Date.parse(value) : NaN;

export function snapshotTimestamp(value: string | null | undefined): string {
  const time = timestampValue(value);
  return Number.isFinite(time) ? new Date(time).toLocaleString("en-PH", { timeZone: ACTIVITY_TIME_ZONE }) : "Not recorded";
}

export function snapshotDateStamp(nowMs = Date.now()): string {
  return activityDay(nowMs);
}

export function visitorSnapshotRows(sessions: readonly ActiveSession[], alerts: readonly AlertNotification[]): VisitorSnapshotRow[] {
  const sessionById = new Map(sessions.map(session => [session.sessionId, session]));
  const sessionRows = sessions.map(session => {
    const hasActivityTime = Number.isFinite(timestampValue(session.lastActive));
    const referenceTime = hasActivityTime ? session.lastActive : session.createdAt;
    const hasLocation = Number.isFinite(session.latitude) && Number.isFinite(session.longitude)
      && Math.abs(session.latitude!) <= 90 && Math.abs(session.longitude!) <= 180;
    return {
      timestamp: snapshotTimestamp(referenceTime),
      visitor: session.userName,
      role: formatValue(session.userType),
      gate: session.gateCode || session.gateId || "—",
      eventType: hasActivityTime ? "Session last activity" : "Session created",
      status: formatValue(session.status || session.connectionStatus),
      details: `Session created: ${snapshotTimestamp(session.createdAt)}. ${hasLocation
        ? `Latest reported GPS: ${session.latitude!.toFixed(6)}, ${session.longitude!.toFixed(6)}; observed: ${snapshotTimestamp(session.lastLocationAt)}.`
        : "No reported GPS position."}`,
      sortTimestamp: timestampValue(referenceTime),
    };
  });
  const eventRows = alerts.map(event => ({
    timestamp: snapshotTimestamp(event.timestamp),
    visitor: event.userName,
    role: formatValue(event.userType),
    gate: sessionById.get(event.sessionId)?.gateCode || "—",
    eventType: activityLog(event).badgeText,
    status: formatValue(event.status || event.severity),
    details: event.message,
    sortTimestamp: timestampValue(event.timestamp),
  }));
  return [...sessionRows, ...eventRows]
    .sort((a, b) => (Number.isFinite(b.sortTimestamp) ? b.sortTimestamp : 0) - (Number.isFinite(a.sortTimestamp) ? a.sortTimestamp : 0))
    .map(({ sortTimestamp: _sortTimestamp, ...row }) => row);
}

function csvCell(value: string): string {
  const safe = /^[\s]*[=+\-@]/.test(value) || /^[\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function snapshotCsv(rows: readonly VisitorSnapshotRow[]): string {
  return [headers, ...rows.map(row => [row.timestamp, row.visitor, row.role, row.gate, row.eventType, row.status, row.details])]
    .map(row => row.map(csvCell).join(",")).join("\r\n");
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

export function snapshotDocument(rows: readonly VisitorSnapshotRow[], nowMs = Date.now()): string {
  const tableRows = rows.map(row => `<tr>${[row.timestamp, row.visitor, row.role, row.gate, row.eventType, row.status, row.details]
    .map(value => `<td>${escapeHtml(value)}</td>`).join("")}</tr>`).join("");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Camp-Navi Current Snapshot</title>
    <style>
      @page { size: landscape; margin: 14mm; }
      body { color: #172033; font-family: Arial, sans-serif; margin: 0; }
      h1 { color: #4338ca; font-size: 20px; margin: 0 0 4px; }
      p { color: #64748b; font-size: 11px; margin: 0 0 16px; }
      table { border-collapse: collapse; font-size: 10px; width: 100%; }
      th { background: #eef2ff; color: #3730a3; text-align: left; }
      th, td { border: 1px solid #cbd5e1; padding: 6px 7px; vertical-align: top; }
      tr:nth-child(even) { background: #f8fafc; }
    </style>
  </head>
  <body>
    <h1>Camp-Navi Current Snapshot</h1>
    <p>Exported ${escapeHtml(snapshotTimestamp(new Date(nowMs).toISOString()))} · Philippine time (Asia/Manila) · ${rows.length} record${rows.length === 1 ? "" : "s"}</p>
    <p>Loaded session records and activity events across dates. Session reference times describe last activity or creation; event times describe the recorded event. This is not a complete visit history.</p>
    <table>
      <thead><tr>${headers.map(header => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  </body>
</html>`;
}
