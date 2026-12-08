import assert from "node:assert/strict";
import test from "node:test";
import { activityDay, activityDayBounds, parseActivityHistoryPage, type ActivityEvent } from "../../contracts/activityHistory";
import { loadActivityHistoryPage } from "../../lib/activityHistory";
import { activityCsv, activityLog, dailyActivityLogs } from "./activityLog";

const event: ActivityEvent = { id: "e1", sessionId: "s1", userName: "Test visitor", userType: "civilian", timestamp: "2026-10-21T16:00:00.000Z", kind: "checkin", severity: "info", message: "Checked in at Gate 2." };

test("calendar days use Philippine midnight with an exclusive next-day boundary", () => {
  assert.equal(activityDay(Date.parse("2026-10-21T15:59:59.999Z")), "2026-10-21");
  assert.equal(activityDay(Date.parse(event.timestamp)), "2026-10-22");
  assert.deepEqual(activityDayBounds("2026-10-22"), { start: event.timestamp, end: "2026-10-22T16:00:00.000Z" });
  assert.deepEqual(activityDayBounds("2024-02-29"), { start: "2024-02-28T16:00:00.000Z", end: "2024-02-29T16:00:00.000Z" });
  for (const invalid of ["2026-02-29", "2026-02-30", "2026-13-01", "2026-1-1", "today", "2026-10-22T00:00:00Z"]) assert.throws(() => activityDayBounds(invalid), /INVALID_REQUEST/);
});

test("saved event kinds distinguish check-ins and check-outs from safety events", () => {
  assert.equal(activityLog(event).badgeText, "Check-in");
  assert.equal(activityLog(event).severity, "info");
  assert.equal(activityLog({ ...event, kind: "exit" }).badgeText, "Check-out");
  assert.equal(activityLog({ ...event, kind: "geofence", severity: "warning" }).badgeText, "Boundary alert");
  assert.equal(activityLog({ ...event, kind: "restricted", severity: "critical" }).badgeText, "Restricted area");
  assert.equal(activityLog({ ...event, kind: undefined }).badgeText, "Activity");
});

test("daily logs deduplicate saved/live events, order newest first, and keep only the selected day", () => {
  const later = { ...event, id: "e2", timestamp: "2026-10-22T15:59:59.999Z", kind: "exit" };
  const nextDay = { ...event, id: "e3", timestamp: "2026-10-22T16:00:00.000Z" };
  const result = dailyActivityLogs([event, later, nextDay], [{ ...event, message: "Updated record" }], "2026-10-22", "", "all");
  assert.deepEqual(result.map((row) => row.id), ["e2", "e1"]);
  assert.equal(result[1].message, "Updated record");
  assert.equal(dailyActivityLogs([event], [], "2026-10-21", "", "all").length, 0);
});

test("search and category filters use full names and event details without inventing current-session events", () => {
  const boundary = { ...event, id: "b1", kind: "geofence", severity: "warning" as const, message: "Visitor crossed the perimeter." };
  assert.deepEqual(dailyActivityLogs([event, boundary], [], "2026-10-22", "perimeter", "safety").map((row) => row.id), ["b1"]);
  assert.deepEqual(dailyActivityLogs([event, boundary], [], "2026-10-22", "TEST visitor", "visit").map((row) => row.id), ["e1"]);
  assert.deepEqual(dailyActivityLogs([], [], "2026-10-22", "", "all"), []);
});

test("time search accepts Philippine 12-hour and 24-hour times with optional seconds", () => {
  const timed = { ...event, timestamp: "2026-10-22T07:25:58.000Z" };
  for (const query of ["3:25 PM", "03:25:58 PM", "3:25pm", "15:25", "15:25:58", "PM"]) {
    assert.equal(dailyActivityLogs([timed], [], "2026-10-22", query, "all").length, 1, query);
  }
  for (const query of ["3:25 AM", "07:25", "15:26"]) assert.equal(dailyActivityLogs([timed], [], "2026-10-22", query, "all").length, 0, query);
  const midnight = { ...event, timestamp: "2026-10-21T16:05:00.000Z" };
  for (const query of ["12:05 AM", "00:05"]) assert.equal(dailyActivityLogs([midnight], [], "2026-10-22", query, "all").length, 1, query);
  const afternoon = { ...event, id: "afternoon", timestamp: "2026-10-22T06:15:00.000Z" };
  const noon = { ...event, id: "noon", timestamp: "2026-10-22T04:15:00.000Z" };
  assert.deepEqual(dailyActivityLogs([afternoon, noon], [], "2026-10-22", "2:15 PM", "all").map((log) => log.id), ["afternoon"]);
  assert.deepEqual(dailyActivityLogs([afternoon, noon], [], "2026-10-22", "12:15 PM", "all").map((log) => log.id), ["noon"]);
});

test("history pages reject malformed records and broken pagination", () => {
  const page = { items: [event], hasMore: false, nextCursor: null };
  assert.deepEqual(parseActivityHistoryPage(page), page);
  for (const bad of [null, {}, { ...page, hasMore: true }, { ...page, items: [{ ...event, timestamp: "bad" }] }, { ...page, items: [{ ...event, severity: "unknown" }] }]) assert.throws(() => parseActivityHistoryPage(bad), /invalid/);
});

test("history loader keeps the day and cursor server-side, disables caching and forwards cancellation", async () => {
  const signal = new AbortController().signal;
  let called = false;
  const page = await loadActivityHistoryPage(async (input, options) => {
    called = true;
    const url = new URL(String(input), "https://test.invalid");
    assert.equal(url.pathname, "/api/live/alerts");
    assert.equal(url.searchParams.get("day"), "2026-10-22");
    assert.equal(url.searchParams.get("cursor"), "cursor+/=");
    assert.equal(url.searchParams.get("limit"), "100");
    assert.equal(options?.signal, signal);
    assert.equal(options?.cache, "no-store");
    return Response.json({ items: [event], hasMore: false, nextCursor: null });
  }, "2026-10-22", "cursor+/=", signal);
  assert.equal(called, true);
  assert.equal(page.items[0].id, event.id);
  await assert.rejects(loadActivityHistoryPage(async () => new Response("provider detail", { status: 500 }), "2026-10-22", null), /Unable to load activity history/);
});

test("shown-row export quotes full details and neutralizes spreadsheet formulas", () => {
  const csv = activityCsv([activityLog({ ...event, userName: "=SUM(1,2)", message: 'Full "quoted" details\nnext line' })]);
  assert.ok(csv.includes('"\'=SUM(1,2)"'));
  assert.ok(csv.includes('"Full ""quoted"" details\nnext line"'));
  assert.ok(csv.includes("Time (Asia/Manila)"));
  assert.ok(!csv.includes("latitude"));
});
