import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AdminVisitorSidebar from "../../src/components/admin/AdminVisitorSidebar";
import type { ActiveSession } from "../../src/types";

const now = Date.parse("2026-11-17T04:00:00Z");
const session = (name: string, isInRestrictedZone = false, isGeofenced = true): ActiveSession => ({
  sessionId: name,
  userId: name,
  userName: name,
  userType: "civilian",
  gateId: "gate-2",
  gateCode: "GATE_2",
  createdAt: new Date(now).toISOString(),
  lastActive: new Date(now).toISOString(),
  isGeofenced,
  isInRestrictedZone,
});

const base = {
  visibleOnPhone: true,
  activeCount: 4,
  attentionCount: 2,
  hasLiveSnapshot: true,
  connected: true,
  search: "",
  onSearch: () => undefined,
  movementCounts: { all: 4, moving: 1, stationary: 1, unknown: 2 },
  onMovementFilterChange: () => undefined,
  now,
  onOpen: () => undefined,
};

test("visitor list prioritizes safety flags while retaining feed order and the supplied attention count", () => {
  const sessions = [session("Normal A"), session("Restricted", true), session("Outside", false, false), session("Normal B")];
  const html = renderToStaticMarkup(createElement(AdminVisitorSidebar, { ...base, sessions }));
  assert.ok(html.indexOf("Restricted</span>") < html.indexOf("Outside</span>"));
  assert.ok(html.indexOf("Outside</span>") < html.indexOf("Normal A</span>"));
  assert.ok(html.indexOf("Normal A</span>") < html.indexOf("Normal B</span>"));
  assert.match(html, /2 visitors need attention/);
  assert.deepEqual(sessions.map(item => item.userName), ["Normal A", "Restricted", "Outside", "Normal B"]);
});

test("visitor list identifies loading and disconnected feeds without claiming the list is empty", () => {
  const loading = renderToStaticMarkup(createElement(AdminVisitorSidebar, { ...base, sessions: [], activeCount: 0, attentionCount: 0, hasLiveSnapshot: false, connected: false }));
  const disconnected = renderToStaticMarkup(createElement(AdminVisitorSidebar, { ...base, sessions: [], activeCount: 0, attentionCount: 0, connected: false }));
  assert.match(loading, /Waiting for live feed/);
  assert.match(disconnected, /Live feed unavailable/);
  assert.doesNotMatch(loading + disconnected, /No current visitors/);
});

test("visitor cards keep safety status, selection, gate, and activity time attached to each visitor", () => {
  const sessions = [session("Ordinary Visitor"), session("Restricted Visitor", true), session("Outside Visitor", false, false)];
  const html = renderToStaticMarkup(createElement(AdminVisitorSidebar, { ...base, sessions, selectedId: "Restricted Visitor" }));
  assert.equal((html.match(/aria-haspopup="dialog"/g) ?? []).length, 3);
  assert.match(html, /data-selected="true" data-attention="restricted"[^>]*>.*?Restricted Visitor.*?Restricted area/);
  assert.match(html, /data-attention="outside"[^>]*>.*?Outside Visitor.*?Outside boundary/);
  assert.match(html, /data-attention="none"[^>]*>.*?Ordinary Visitor.*?Active/);
  assert.equal((html.match(/Entrance: GATE_2/g) ?? []).length, 3);
  assert.equal((html.match(/Last activity <time/g) ?? []).length, 3);
});

test("empty roster explains when visitor cards will appear", () => {
  const html = renderToStaticMarkup(createElement(AdminVisitorSidebar, { ...base, sessions: [], activeCount: 0, attentionCount: 0 }));
  assert.match(html, /Live visitors.*0.*Connected.*Search active visitors/);
  assert.match(html, /No current visitors.*Visitor cards appear here when active sessions report to the live feed/);
  assert.doesNotMatch(html, /admin-map-visitor-row/);
});

test("a retained visitor is labeled as last reported when the feed disconnects", () => {
  const html = renderToStaticMarkup(createElement(AdminVisitorSidebar, { ...base, sessions: [session("Cached visitor")], connected: false, attentionCount: 0 }));
  assert.match(html, /Disconnected/);
  assert.match(html, /Cached visitor.*Last reported/);
  assert.doesNotMatch(html, />Active<\/span>/);
});

test("an empty movement filter explains that visitors may be unclassified", () => {
  const html = renderToStaticMarkup(createElement(AdminVisitorSidebar, { ...base, sessions: [], movementFilter: "stationary" }));
  assert.match(html, /No stationary visitors shown/);
  assert.match(html, /Try All visitors or change the search. Some visitors may be unclassified/);
});

test("roster presents search and live movement filters below its heading and disables filters when unavailable", () => {
  const connected = renderToStaticMarkup(createElement(AdminVisitorSidebar, {
    ...base,
    sessions: [session("Normal A")],
    movementFilter: "moving",
    onViewAlerts: () => undefined,
    onViewAll: () => undefined,
  }));
  assert.ok(connected.indexOf("Live visitors") < connected.indexOf("Search active visitors"));
  assert.ok(connected.indexOf("Search active visitors") < connected.indexOf("Filter visitor roster by reported movement"));
  assert.match(connected, /<span>All visitors<\/span><strong>4<\/strong>/);
  assert.match(connected, /aria-pressed="true"[^>]*><span>Moving<\/span><strong>1<\/strong>/);
  assert.match(connected, /2 unclassified · roster only/);
  assert.match(connected, /View alerts ↗/);
  assert.match(connected, /Showing 1 of 4 on-campus visitors/);
  assert.match(connected, /View all visitors →/);

  const disconnected = renderToStaticMarkup(createElement(AdminVisitorSidebar, { ...base, sessions: [], connected: false }));
  assert.equal((disconnected.match(/disabled=""/g) ?? []).length, 3);
  assert.match(disconnected, /Movement status unavailable/);
});
