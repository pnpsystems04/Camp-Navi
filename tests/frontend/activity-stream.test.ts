import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import LiveActivityStream from "../../src/components/admin/LiveActivityStream";
import ActivityDailySummary from "../../src/components/admin/ActivityDailySummary";
import AdminLiveAnalytics from "../../src/components/admin/AdminLiveAnalytics";
import { RecentVisitorArrivals, VisitorMapArrivalNotice } from "../../src/components/admin/VisitorArrivalNotifications";
import type { VisitorLedgerEntry } from "../../src/features/live/visitorLedger";

const noop = () => undefined;
const base = { alerts: [], sessions: [], nowMs: Date.parse("2026-10-22T03:00:00Z"), loadPage: async () => ({ items: [], hasMore: false, nextCursor: null }), logSearch: "", onLogSearchChange: noop, logCategory: "all" as const, onLogCategoryChange: noop, onLocate: noop };

test("Analytics keeps recent arrivals visible after they are read and when the list is empty", () => {
  const visitor = {
    id: "visitor-1", name: "Test Visitor", purpose: "Submit documents",
    destinationName: "Test Hospital", destinationId: "hospital", createdAt: "2026-10-22T02:45:00Z", unread: true,
  };
  const actions = { error: null, onOpenProfile: noop, onOpenInbox: noop, onRefresh: noop };
  const newArrival = { ...actions, inbox: { items: [visitor], unreadCount: 1 } };
  const readArrival = { ...actions, inbox: { items: [{ ...visitor, unread: false }], unreadCount: 0 } };
  const notice = renderToStaticMarkup(createElement(VisitorMapArrivalNotice, newArrival));
  assert.match(notice, /aria-label="Visitor arrival notification"/);
  for (const label of ["1 new visitor arrival", visitor.name, visitor.destinationName, visitor.purpose, "View profile", "All arrivals"]) {
    assert.ok(notice.includes(label), label);
  }
  const cleared = renderToStaticMarkup(createElement(VisitorMapArrivalNotice, readArrival));
  assert.doesNotMatch(cleared, /Visitor arrival notification|Test Visitor/);
  const activity = renderToStaticMarkup(createElement(LiveActivityStream, {
    ...base,
    reportDay: "2026-10-21",
    visitorArrivals: createElement(RecentVisitorArrivals, newArrival),
  }));
  assert.match(activity, /value="2026-10-21"/);
  assert.match(activity, /id="activity-selected-date-title".*Recent visitor arrivals.*id="admin-activity-title"/);
  assert.match(activity, /1 unread/);
  assert.match(activity, /aria-label="Filter by destination department".*<option value="hospital">Test Hospital<\/option>/);
  assert.match(activity, /scope="col"[^>]*>Visitor<\/th>.*Test Visitor.*Test Hospital.*Submit documents.*View profile/);
  const read = renderToStaticMarkup(createElement(RecentVisitorArrivals, readArrival));
  assert.match(read, /Recent visitor arrivals.*0 unread.*Test Visitor/);
  assert.doesNotMatch(read, /All arrivals|>New</);
  const empty = renderToStaticMarkup(createElement(RecentVisitorArrivals, { ...actions, inbox: { items: [], unreadCount: 0 } }));
  assert.match(empty, /Recent visitor arrivals.*Open inbox.*Search recent arrivals.*No completed visitor check-ins yet/);
  assert.doesNotMatch(empty, /admin-arrival-placeholder-card|class="sr-only">No completed visitor check-ins/);
  assert.doesNotMatch(empty, /All arrivals|Juan Dela Cruz|Maria Santos|Carlo Reyes/);

  const inactive = { ...visitor, id: "visitor-2", name: "Checked Out Visitor", unread: false };
  const locatable = renderToStaticMarkup(createElement(RecentVisitorArrivals, {
    ...actions,
    inbox: { items: [visitor, inactive], unreadCount: 1 },
    liveVisitIds: new Set(["visitor-1"]),
    onLocate: noop,
  }));
  assert.equal((locatable.match(/>Locate live</g) ?? []).length, 1);
  assert.match(locatable, /Test Visitor.*Locate live.*Checked Out Visitor/);
});

test("combined analytics and activity retains full daily totals even when the visible event page is filtered or empty", () => {
  const report = { data: { day: "2026-10-21", total: 109, checkins: 101, checkouts: 2, safety: 4 }, loading: false, error: null, refresh: noop };
  const summary = renderToStaticMarkup(createElement(ActivityDailySummary, { report, dayLabel: "October 21, 2026" }));
  const activity = renderToStaticMarkup(createElement(LiveActivityStream, { ...base, reportDay: report.data.day, onReportDayChange: noop, dailyReport: report, logSearch: "No matching records" }));
  assert.ok(activity.includes(summary));
  assert.match(activity, /value="2026-10-21"/);
  assert.match(summary, /Check-ins.*>101<\/p>.*October 21, 2026.*Check-outs.*>2<\/p>.*Safety events.*>4<\/p>/);
  assert.doesNotMatch(summary, /Total Registered Visitors|Peak Simultaneous Occupancy|Average Transit Time|admin-daily-metric-placeholder/);
  assert.doesNotMatch(summary, /Not available|128/);
  assert.doesNotMatch(summary, /Expected visitors/);
  const lobby = renderToStaticMarkup(createElement(LiveActivityStream, {
    ...base, reportDay: report.data.day, dailyReport: report,
    expectedVisitors: { status: "ready", count: 0 },
  }));
  assert.match(lobby, /Safety events.*Expected visitors<\/p><p[^>]*>0<\/p>.*Active now · assigned facilities/);
  assert.match(activity, /109 events recorded · 0 loaded/);
  assert.doesNotMatch(summary, /All events/);
  const failed = renderToStaticMarkup(createElement(ActivityDailySummary, { report: { ...report, data: null, error: "Totals unavailable" } }));
  assert.match(failed, /role="alert"/);
  assert.doesNotMatch(failed, />0<\/p>/);
});

test("combined module shows one historical summary alongside independently current analytics and both export scopes", () => {
  const report = { data: { day: "2026-10-21", total: 109, checkins: 101, checkouts: 2, safety: 4 }, loading: false, error: null, refresh: noop };
  const liveProps = { activeCount: 7, civilianCount: 7, outsideCount: 1, routeNoticeCount: 3 };
  const liveAnalytics = createElement(AdminLiveAnalytics, { ...liveProps, facilityAreas: [] });
  const html = renderToStaticMarkup(createElement(LiveActivityStream, { ...base, reportDay: report.data.day, dailyReport: report, liveAnalytics, onExportSnapshot: noop }));
  assert.match(html, /<h1[^>]*>Analytics<\/h1>/);
  assert.equal((html.match(/aria-label="Daily activity totals"/g) ?? []).length, 1);
  assert.equal((html.match(/type="date"/g) ?? []).length, 1);
  for (const label of ["Selected date", "October 21, 2026", "Live now", "7 civilian visitors", "Export current snapshot", "across dates", "Export filtered activity"]) assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /Entrance Gate Traffic|Visitor records &amp; activity|Clearance Center|PNP General Hospital|Crime Laboratory|65% capacity/);
  assert.match(html, /Campus Facility Areas.*admin-analytics-facility-placeholder-row/);
  assert.ok(html.indexOf("Live now") < html.indexOf("Daily activity totals"));
  assert.ok(html.indexOf("Daily activity totals") < html.indexOf('id="admin-activity-title"'));
  const configured = renderToStaticMarkup(createElement(AdminLiveAnalytics, { ...liveProps, facilityAreas: [
    { code: "OFFICE", name: "Office", description: "", activeCount: 5, capacityLimit: 10, capacityPercent: 50 },
  ] }));
  assert.match(configured, /Campus Facility Areas.*Office.*5 active visitors.*OFFICE/);
  assert.doesNotMatch(configured, /Capacity|50% capacity|admin-meter/i);

  const manyAreas = Array.from({ length: 10 }, (_, index) => ({
    code: `AREA_${index + 1}`,
    name: `Facility ${index + 1}`,
    description: "",
    activeCount: index,
    capacityLimit: null,
    capacityPercent: null,
  }));
  const capped = renderToStaticMarkup(createElement(AdminLiveAnalytics, { ...liveProps, facilityAreas: manyAreas }));
  assert.match(capped, /Showing 9 of 10 · Active visitors/);
  assert.match(capped, /Facility 9.*AREA_9/);
  assert.doesNotMatch(capped, /Facility 10|AREA_10/);
  assert.match(html, /Check-ins.*Check-outs.*Safety events/);
});

test("dedicated activity module always exposes the calendar and filters without minimization", () => {
  const html = renderToStaticMarkup(createElement(LiveActivityStream, base));
  for (const label of ['id="admin-activity-title"', 'type="date"', "Philippine time", "Search activity records", "All events", "Export filtered activity", "Loading saved activity", "time", "15:25"]) assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /Expand activity stream|Minimize activity stream|hidden=""/);
  assert.match(html, /value="2026-10-22"/);
  assert.doesNotMatch(html, /<button[^>]*>Today<\/button>/);
});

test("activity search combines visit details and event category while unlinked events remain visible", () => {
  const linked = { id: "a", sessionId: "s", userName: "Test visitor", userType: "civilian", kind: "restricted", severity: "warning", timestamp: "2026-10-22T01:00:00Z", message: "Visitor entered a restricted area." } as const;
  const unlinked = { ...linked, id: "b", sessionId: "", userName: "System", message: "Unlinked safety event." };
  const entry: VisitorLedgerEntry = {
    key: "visit:v", visitId: "v", sessionId: "s", name: linked.userName, events: [linked], updatedAt: linked.timestamp,
    record: { id: "v", session_id: "s", full_name: linked.userName, purpose: "Document delivery", destination_name: "Archive Office", status: "active", gate_code: "GATE_BONI_2", submitted_at: null, activated_at: null, checked_out_at: null, created_at: linked.timestamp },
  };
  const props = { ...base, alerts: [linked, unlinked], activityVisits: new Map([["s", entry]]) };
  const filtered = renderToStaticMarkup(createElement(LiveActivityStream, { ...props, logSearch: "archive office", logCategory: "safety" }));
  assert.match(filtered, /1 shown · 2 loaded/);
  assert.match(filtered, /Visitor entered a restricted area/);
  assert.doesNotMatch(filtered, /Unlinked safety event/);
  const unfiltered = renderToStaticMarkup(createElement(LiveActivityStream, props));
  assert.match(unfiltered, /Unlinked safety event/);
});

test("ended visitors can open visit details from Activity without a live-location action", () => {
  const html = renderToStaticMarkup(createElement(LiveActivityStream, { ...base, onOpenVisitor: noop, alerts: [{ id: "a", sessionId: "s", userName: "<Test visitor>", userType: "civilian", kind: "exit", severity: "info", timestamp: "2026-10-22T01:00:00Z", message: "A test visitor checked out." }] }));
  assert.ok(html.includes("Check-out"));
  assert.match(html, /<button[^>]*aria-haspopup="dialog"[^>]*>&lt;Test visitor&gt;<\/button>/);
  assert.ok(html.includes("No live location"));
  assert.doesNotMatch(html, /OUTSIDE BOUNDARY|Locate live|truncate/);
});
