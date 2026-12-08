import type { AlertNotification } from "./runtimeOperations";

export const ACTIVITY_TIME_ZONE = "Asia/Manila";
const DAY_MS = 86_400_000;
const PH_OFFSET_MS = 8 * 60 * 60 * 1_000;

export type ActivityEvent = AlertNotification & { kind?: string };
export interface ActivityHistoryPage {
  items: ActivityEvent[];
  hasMore: boolean;
  nextCursor: string | null;
}
export interface ActivitySummary { day: string; total: number; checkins: number; checkouts: number; safety: number }
export function parseActivitySummary(value: unknown): ActivitySummary {
  if (!value || typeof value !== "object") throw new Error("Activity summary response is invalid.");
  const summary = value as Record<string, unknown>;
  if (typeof summary.day !== "string" || ![summary.total, summary.checkins, summary.checkouts, summary.safety].every(count => typeof count === "number" && Number.isSafeInteger(count) && count >= 0)) throw new Error("Activity summary response is invalid.");
  activityDayBounds(summary.day);
  if (Number(summary.checkins) + Number(summary.checkouts) + Number(summary.safety) > Number(summary.total)) throw new Error("Activity summary counts are inconsistent.");
  return summary as unknown as ActivitySummary;
}

export function activityDay(nowMs = Date.now()): string {
  return new Date(nowMs + PH_OFFSET_MS).toISOString().slice(0, 10);
}

/** Half-open Philippine calendar day, independent of the browser/server timezone. */
export function activityDayBounds(day: string): { start: string; end: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("INVALID_REQUEST: Choose a valid activity date.");
  const midnight = Date.parse(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) {
    throw new Error("INVALID_REQUEST: Choose a valid activity date.");
  }
  return { start: new Date(midnight - PH_OFFSET_MS).toISOString(), end: new Date(midnight + DAY_MS - PH_OFFSET_MS).toISOString() };
}

export function parseActivityHistoryPage(value: unknown): ActivityHistoryPage {
  if (!value || typeof value !== "object") throw new Error("Activity history response is invalid.");
  const page = value as Record<string, unknown>;
  if (!Array.isArray(page.items) || typeof page.hasMore !== "boolean"
    || !(page.nextCursor === null || typeof page.nextCursor === "string")
    || (page.hasMore && !page.nextCursor)
    || !page.items.every((item: unknown) => {
      if (!item || typeof item !== "object") return false;
      const event = item as Record<string, unknown>;
      return ["id", "sessionId", "userName", "message", "timestamp"].every((key) => typeof event[key] === "string")
        && typeof event.id === "string" && event.id.length > 0 && Number.isFinite(Date.parse(String(event.timestamp)))
        && event.userType === "civilian" && ["info", "warning", "critical"].includes(String(event.severity))
        && (event.kind === undefined || typeof event.kind === "string");
    })) throw new Error("Activity history response is invalid.");
  return page as unknown as ActivityHistoryPage;
}
