import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AdminLiveAnalytics from "../../src/components/admin/AdminLiveAnalytics";

const snapshot = { activeCount: 17, civilianCount: 17, outsideCount: 4, routeNoticeCount: 6, facilityAreas: [] };

test("live analytics distinguishes a ready feed from a missing or unavailable snapshot", () => {
  const live = renderToStaticMarkup(createElement(AdminLiveAnalytics, { ...snapshot, feedState: "live" }));
  const waiting = renderToStaticMarkup(createElement(AdminLiveAnalytics, { ...snapshot, feedState: "waiting" }));
  const unavailable = renderToStaticMarkup(createElement(AdminLiveAnalytics, { ...snapshot, feedState: "unavailable" }));

  assert.match(live, /role="status"[^>]*>Live</);
  assert.match(live, />17<\/p>/);
  for (const html of [waiting, unavailable]) {
    assert.doesNotMatch(html, />17<\/p>|>4<\/p>|>6<\/p>/);
    assert.equal((html.match(/>—<\/p>/g) ?? []).length, 3);
  }
  assert.match(waiting, /Waiting for live feed/);
  assert.match(unavailable, /Live feed unavailable/);
});

test("facility areas label cached data and omit capacity indicators", () => {
  const html = renderToStaticMarkup(createElement(AdminLiveAnalytics, {
    ...snapshot,
    feedState: "unavailable",
    facilityAreas: [{ code: "OFFICE", name: "Office", description: "", activeCount: 2, capacityLimit: null, capacityPercent: null }],
  }));
  assert.match(html, /Last reported/);
  assert.match(html, /Office/);
  assert.match(html, /OFFICE/);
  assert.match(html, /2 active visitors/);
  assert.doesNotMatch(html, /Capacity|capacity|admin-meter/);
});
