import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement, type ComponentProps, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type NetworkVisitorMap from "../../src/components/network/NetworkVisitorMap";
import { buildVisitorMapArrivalMetric } from "../../src/contracts/staffAccess";

type Props = ComponentProps<typeof NetworkVisitorMap>;
const output = resolve(".system_generated/tests/visitor-map-metrics.mjs");
const bundled = await build({
  entryPoints: [resolve("src/components/network/NetworkVisitorMap.tsx")],
  bundle: true, platform: "node", format: "esm", packages: "external", write: false, jsx: "automatic",
  plugins: [{
    name: "stub-map-renderer",
    setup(builder) {
      builder.onResolve({ filter: /^\.\/NetworkMap$/ }, () => ({ path: "map", namespace: "test-map" }));
      builder.onLoad({ filter: /.*/, namespace: "test-map" }, () => ({ contents: "export default function NetworkMap() { return null; }", loader: "js" }));
    },
  }],
});
await mkdir(dirname(output), { recursive: true });
await writeFile(output, bundled.outputFiles[0].text);
const { default: View } = await import(pathToFileURL(output).href) as { default: ComponentType<Props> };
const noop = () => undefined;
const props: Props = {
  network: null, loading: false, error: null, locate: null,
  sessions: [{ sessionId: "live-1", userId: "user-1", userName: "Visitor", userType: "civilian", gateId: "gate-2", gateCode: "GATE_2", createdAt: "2026-11-19T00:00:00Z", lastActive: "2026-11-19T00:00:00Z", isGeofenced: true, isInRestrictedZone: false }],
  onSelectVisitor: noop, onOpenLobby: noop, onOpenRoadblocks: noop, onOpenVisitorQr: noop,
  onOpenNotifications: noop, onOpenActivity: noop, onOpenArrivals: noop,
  arrivalMetric: null, totalToday: 12, routeNoticeCount: 0, hasLiveSnapshot: true, connected: true,
  renderLayout: () => null,
};

test("visitor overview shows today's check-ins rather than the live roster count", () => {
  const html = renderToStaticMarkup(createElement(View, props));
  assert.match(html, /All visitors<\/span><span class="admin-monitor-metric-value">12<\/span><span class="admin-monitor-metric-detail">Check-ins today · PHT/);
});

test("visitor overview does not present a stale check-in total when the live feed is unavailable", () => {
  const disconnected = renderToStaticMarkup(createElement(View, { ...props, connected: false }));
  assert.match(disconnected, /All visitors<\/span><span class="admin-monitor-metric-value">—<\/span><span class="admin-monitor-metric-detail">Live feed unavailable/);
  const waiting = renderToStaticMarkup(createElement(View, { ...props, hasLiveSnapshot: false }));
  assert.match(waiting, /All visitors<\/span><span class="admin-monitor-metric-value">—<\/span><span class="admin-monitor-metric-detail">Waiting for live feed/);
});

test("visitor map renders Expected visitors only for lobby officers and Unread arrivals for other staff roles", () => {
  const lobby = renderToStaticMarkup(
    createElement(View, {
      ...props,
      arrivalMetric: buildVisitorMapArrivalMetric("lobby_officer", { unreadCount: 2, expectedCount: 5 }, null),
    }),
  );
  assert.match(lobby, /Expected visitors<\/span><span class="admin-monitor-metric-value">5<\/span><span class="admin-monitor-metric-detail">Active visits · assigned facilities/);
  assert.doesNotMatch(lobby, /Unread arrivals/);

  for (const role of ["admin", "gate_officer"] as const) {
    const nonLobby = renderToStaticMarkup(
      createElement(View, {
        ...props,
        arrivalMetric: buildVisitorMapArrivalMetric(role, { unreadCount: 2, expectedCount: 5 }, null),
      }),
    );
    assert.match(nonLobby, /Unread arrivals<\/span><span class="admin-monitor-metric-value">2<\/span><span class="admin-monitor-metric-detail">Unread arrival notifications/);
    assert.doesNotMatch(nonLobby, /Expected visitors/);
  }

  const editor = renderToStaticMarkup(
    createElement(View, {
      ...props,
      arrivalMetric: buildVisitorMapArrivalMetric("editor", { unreadCount: 2, expectedCount: 5 }, null),
    }),
  );
  assert.doesNotMatch(editor, /Expected visitors|Unread arrivals/);
  assert.match(editor, /All visitors.*Route notices.*Active roadblocks/);

  const unavailableLobby = renderToStaticMarkup(
    createElement(View, {
      ...props,
      arrivalMetric: buildVisitorMapArrivalMetric("lobby_officer", { unreadCount: 0 }, null),
    }),
  );
  assert.match(unavailableLobby, /Expected visitors<\/span><span class="admin-monitor-metric-value">—<\/span><span class="admin-monitor-metric-detail">Count unavailable/);
});

test("visitor map single-row header renders requested control order without duplicate Roadblock button", () => {
  const activeHtml = renderToStaticMarkup(
    createElement(View, {
      ...props,
      routeNoticeCount: 3,
      arrivalMetric: buildVisitorMapArrivalMetric("admin", { unreadCount: 2, expectedCount: 5 }, null),
    }),
  );
  const actionsSegment = activeHtml.match(/<div class="admin-monitor-desktop-actions">([\s\S]*?)<\/div><details class="admin-monitor-mobile-actions"/)?.[1];
  assert.ok(actionsSegment, "desktop actions container should render");
  assert.match(
    actionsSegment,
    /Visitor QR[\s\S]*Lobby[\s\S]*Facilities[\s\S]*Notification[\s\S]*Layers/,
  );
  assert.doesNotMatch(actionsSegment, />Roadblock</);
  assert.match(activeHtml, /data-tone="teal" data-active="true"/);
  assert.match(activeHtml, /data-tone="rose" data-active="true"/);
  assert.match(activeHtml, /data-tone="amber" data-active="true"/);
  assert.match(activeHtml, /class="network-button admin-monitor-btn admin-monitor-btn-notif"[^>]*data-unread="true"/);

  const quietHtml = renderToStaticMarkup(createElement(View, { ...props, totalToday: 0, routeNoticeCount: 0 }));
  assert.doesNotMatch(quietHtml, /data-active="true"/);
  assert.doesNotMatch(quietHtml, /data-unread="true"/);
});
