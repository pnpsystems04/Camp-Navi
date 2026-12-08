import { activityDayBounds, parseActivityHistoryPage, parseActivitySummary } from "../contracts/activityHistory";

export async function loadActivitySummary(fetchAsAdmin: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>, day: string, signal?: AbortSignal) {
  activityDayBounds(day);
  const response = await fetchAsAdmin(`/api/live/activity-summary?${new URLSearchParams({ day })}`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Unable to load activity totals. Try again.");
  const summary = parseActivitySummary(await response.json());
  if (summary.day !== day) throw new Error("Activity summary date does not match.");
  return summary;
}

export async function loadActivityHistoryPage(
  fetchAsAdmin: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  day: string,
  cursor: string | null,
  signal?: AbortSignal,
) {
  activityDayBounds(day);
  const query = new URLSearchParams({ day, limit: "100" });
  if (cursor) query.set("cursor", cursor);
  const response = await fetchAsAdmin(`/api/live/alerts?${query}`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Unable to load activity history. Try again.");
  return parseActivityHistoryPage(await response.json());
}

export async function loadVisitorActivityPage(
  fetchAsAdmin: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
  sessionId: string, cursor: string | null, signal?: AbortSignal,
) {
  if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(sessionId)) throw new Error("Choose a linked visitor session.");
  const query = new URLSearchParams({ sessionId, limit: "100" });
  if (cursor) query.set("cursor",cursor);
  const response = await fetchAsAdmin(`/api/live/alerts?${query}`, { signal, cache:"no-store" });
  if (!response.ok) throw new Error("Unable to load this visitor's activity. Try again.");
  const page = parseActivityHistoryPage(await response.json());
  if (page.items.some(event => event.sessionId !== sessionId)) throw new Error("Visitor activity response does not match this session.");
  return page;
}
