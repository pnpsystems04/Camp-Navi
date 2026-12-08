import { activityDay, ACTIVITY_TIME_ZONE, type ActivityEvent } from "../../contracts/activityHistory";

export type LiveActivityCategory = "all" | "visit" | "safety";
export interface LiveActivityLog {
  id: string;
  timestamp: string;
  userName: string;
  category: "visit" | "safety" | "system";
  severity: ActivityEvent["severity"];
  badgeText: string;
  message: string;
  rawObj: ActivityEvent;
}

const clock12 = new Intl.DateTimeFormat("en-PH", { timeZone: ACTIVITY_TIME_ZONE, hourCycle: "h12", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const clock24 = new Intl.DateTimeFormat("en-PH", { timeZone: ACTIVITY_TIME_ZONE, hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit" });
function matchesActivityTime(timestamp: string, search: string) {
  const time12 = clock12.format(new Date(timestamp));
  const time24 = clock24.format(new Date(timestamp));
  const terms = [time12, time12.replace(/:\d{2}(?=\s*[ap]m)/i, ""), time24, time24.slice(0, 5)];
  const compactSearch = search.replace(/\s+/g, "");
  const completeTime = /^\d{1,2}:\d{2}(?::\d{2})?(?:[ap]m)?$/.test(compactSearch);
  const unpadHour = (time: string) => time.replace(/^0(?=\d:)/, "");
  return terms.some((term) => {
    const compactTime = term.toLowerCase().replace(/\s+/g, "");
    return completeTime ? unpadHour(compactTime) === unpadHour(compactSearch) : compactTime.includes(compactSearch);
  });
}

export function activityLog(event: ActivityEvent): LiveActivityLog {
  const kind = event.kind;
  const visit = kind === "checkin" || kind === "exit" || kind === "checkout" || kind === "session_expired";
  const safety = kind === "geofence" || kind === "restricted" || event.severity !== "info";
  const badgeText = kind === "checkin" ? "Check-in" : kind === "exit" || kind === "checkout" ? "Check-out"
    : kind === "session_expired" ? "Session expired" : kind === "geofence" ? "Boundary alert"
    : kind === "restricted" ? "Restricted area" : event.severity === "critical" ? "Safety notice"
    : event.severity === "warning" ? "Warning" : "Activity";
  return { id: event.id, timestamp: event.timestamp, userName: event.userName,
    category: visit ? "visit" : safety ? "safety" : "system", severity: event.severity,
    badgeText, message: event.message, rawObj: event };
}

export function dailyActivityLogs(saved: readonly ActivityEvent[], live: readonly ActivityEvent[], day: string, search: string, category: LiveActivityCategory): LiveActivityLog[] {
  const events = new Map(saved.map((event) => [event.id, event]));
  for (const event of live) events.set(event.id, event);
  const logs = [...events.values()].filter((event) => Number.isFinite(Date.parse(event.timestamp)) && activityDay(Date.parse(event.timestamp)) === day)
    .map(activityLog)
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp) || b.id.localeCompare(a.id));
  return filterActivityLogs(logs, search, category);
}

export function filterActivityLogs(
  logs: LiveActivityLog[], search: string, category: LiveActivityCategory,
  visitFields?: (sessionId: string) => (string | null | undefined)[],
): LiveActivityLog[] {
  const query = search.trim().toLowerCase();
  if (!query && category === "all") return logs;
  return logs.filter(log => {
    if (category !== "all" && category !== log.category) return false;
    if (!query) return true;
    const fields = [log.userName, log.message, log.badgeText, ...(visitFields?.(log.rawObj.sessionId) ?? [])];
    return fields.some(value => value?.toLowerCase().includes(query)) || matchesActivityTime(log.timestamp, query);
  });
}

export function activityCsv(logs: readonly LiveActivityLog[]): string {
  const escape = (value: string) => `"${(/^[\s]*[=+\-@]/.test(value) || /^[\t\r]/.test(value) ? "'" : "") + value.replaceAll('"', '""')}"`;
  return [["Time (Asia/Manila)", "Visitor", "Event", "Details"], ...logs.map((log) => [
    new Date(log.timestamp).toLocaleString("en-PH", { timeZone: ACTIVITY_TIME_ZONE }), log.userName, log.badgeText, log.message,
  ])].map((row) => row.map(escape).join(",")).join("\r\n");
}
