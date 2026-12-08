import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AdminLiveAnalytics from "../../src/components/admin/AdminLiveAnalytics";
import AdminTablePagination from "../../src/components/admin/AdminTablePagination";
import LiveActivityStream from "../../src/components/admin/LiveActivityStream";
import { RecentVisitorArrivals } from "../../src/components/admin/VisitorArrivalNotifications";
import type { VisitorLedgerEntry } from "../../src/features/live/visitorLedger";

const noop = () => undefined;

test("the live overview separates civilian sessions and never displays stale KPI values as live", () => {
  const props = { activeCount: 17, civilianCount: 13, outsideCount: 2, routeNoticeCount: 4, facilityAreas: [] };
  const live = renderToStaticMarkup(createElement(AdminLiveAnalytics, { ...props, feedState: "live" }));
  assert.match(live, /Active campus visitors.*>17<.*13 civilian visitors.*Outside boundary.*>2<.*Route notices.*>4</);
  assert.match(live, /Campus Facility Areas.*admin-analytics-facility-placeholder-row/);
  assert.doesNotMatch(live, /Clearance Center|PNP General Hospital|Crime Laboratory|65% capacity/);

  const offline = renderToStaticMarkup(createElement(AdminLiveAnalytics, { ...props, feedState: "unavailable" }));
  assert.match(offline, /Live feed unavailable/);
  assert.doesNotMatch(offline, />17<|>13<|>2<|>4</);
  assert.equal((offline.match(/>—<\/p>/g) ?? []).length, 3);
});

test("recent-arrival cards keep all records reachable in pages of three", () => {
  const items = ["Anita", "Mark", "Miguel", "Fourth visitor"].map((name, index) => ({
    id: `visit-${index}`, name, purpose: "Test purpose", destinationName: "Test facility",
    destinationId: "facility", createdAt: "2026-11-18T02:00:00Z", unread: index === 0,
  }));
  const html = renderToStaticMarkup(createElement(RecentVisitorArrivals, {
    inbox: { items, unreadCount: 1 }, error: null, onOpenProfile: noop, onOpenInbox: noop, onRefresh: noop,
  }));
  assert.match(html, /Recent visitor arrivals.*1 unread.*Anita.*Mark.*Miguel/);
  assert.doesNotMatch(html, /Fourth visitor/);
  assert.match(html, /aria-label="Search recent arrivals"/);
  assert.match(html, /aria-label="Filter by destination department"/);
  assert.match(html, /aria-label="Recent arrival pagination".*1–3 of 4/);
  assert.match(html, /View profile.*View profile.*View profile/);
  assert.equal((html.match(/>Open inbox</g) ?? []).length, 1);

  const empty = renderToStaticMarkup(createElement(RecentVisitorArrivals, {
    inbox: { items: [], unreadCount: 0 }, error: null, onOpenProfile: noop, onOpenInbox: noop, onRefresh: noop,
  }));
  assert.match(empty, /No completed visitor check-ins yet/);
  assert.doesNotMatch(empty, /admin-arrival-placeholder-card/);
  assert.doesNotMatch(empty, /Juan Dela Cruz|Maria Santos|Carlo Reyes/);

  const last = renderToStaticMarkup(createElement(AdminTablePagination, { label: "Recent arrival pagination", page: 2, total: 4, pageSize: 3, onPageChange: noop }));
  assert.match(last, /4–4 of 4.*Page 2 of 2/);
  assert.match(last, /<button[^>]*disabled=""[^>]*>Next<\/button>/);

  const page = renderToStaticMarkup(createElement(LiveActivityStream, {
    alerts: [], sessions: [], nowMs: Date.parse("2026-11-18T02:00:00Z"), loadPage: async () => ({ items: [], hasMore: false, nextCursor: null }),
    logSearch: "", onLogSearchChange: noop, logCategory: "all", onLogCategoryChange: noop, onLocate: noop,
    visitorArrivals: createElement(RecentVisitorArrivals, { inbox: { items, unreadCount: 1 }, error: null, onOpenProfile: noop, onRefresh: noop }),
  }));
  assert.match(page, /class="admin-analytics-top-grid" data-has-arrivals="true"/);
  assert.ok(page.indexOf('id="admin_activity_date"') < page.indexOf('id="recent-visitor-arrivals"'));
  assert.ok(page.indexOf('id="recent-visitor-arrivals"') < page.indexOf('id="admin-activity-title"'));
  assert.match(page, /Today · live feed/);
  assert.doesNotMatch(page, /Live telemetry status|admin-analytics-statusbar|WebSocket:/);
  assert.doesNotMatch(page, /24ms latency|42 visitors reporting/);

  const disconnected = renderToStaticMarkup(createElement(LiveActivityStream, {
    alerts: [], sessions: [], nowMs: Date.parse("2026-11-18T02:00:00Z"), loadPage: async () => ({ items: [], hasMore: false, nextCursor: null }),
    logSearch: "", onLogSearchChange: noop, logCategory: "all", onLogCategoryChange: noop, onLocate: noop,
    liveFeedState: "unavailable",
  }));
  assert.match(disconnected, /class="admin-analytics-top-grid" data-has-arrivals="false"/);
  assert.doesNotMatch(disconnected, /Recent visitor arrivals/);
  assert.match(disconnected, /Live feed unavailable/);
});

test("visit-history actions only appear for activity linked to a visitor record", () => {
  const timestamp = "2026-11-18T02:00:00Z";
  const event = { id: "event", sessionId: "session", userName: "Test visitor", userType: "civilian", kind: "checkin", severity: "info", timestamp, message: "Checked in." } as const;
  const visit: VisitorLedgerEntry = {
    key: "visit:visit", visitId: "visit", sessionId: "session", name: event.userName, events: [event], updatedAt: timestamp,
    record: { id: "visit", session_id: "session", full_name: event.userName, purpose: "Test", destination_name: "Office", status: "active", gate_code: "GATE", submitted_at: null, activated_at: null, checked_out_at: null, created_at: timestamp },
  };
  const props = {
    alerts: [event], sessions: [], nowMs: Date.parse(timestamp), loadPage: async () => ({ items: [], hasMore: false, nextCursor: null }),
    logSearch: "", onLogSearchChange: noop, logCategory: "all" as const, onLogCategoryChange: noop, onLocate: noop, onOpenVisitor: noop,
  };
  const linked = renderToStaticMarkup(createElement(LiveActivityStream, { ...props, activityVisits: new Map([["session", visit]]) }));
  const unlinked = renderToStaticMarkup(createElement(LiveActivityStream, props));
  assert.match(linked, /aria-haspopup="dialog"[^>]*>.*Visit history<\/button>/);
  assert.doesNotMatch(unlinked, /Visit history<\/button>/);
});
