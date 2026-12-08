import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import StaffVisitorsPanel from "../../src/components/admin/StaffVisitorsPanel";
import VisitorProfilePanel from "../../src/components/admin/VisitorProfilePanel";
import StaffSosNotifications from "../../src/components/admin/StaffSosNotifications";
import type { IncomingVisitor } from "../../src/lib/staffVisitors";

const noop = () => undefined;

const sampleVisitors: IncomingVisitor[] = [
  {
    id: "visit-1",
    name: "Juan Dela Cruz",
    purpose: "Police clearance renewal",
    destinationName: "Clearance Center",
    destinationId: "clearance",
    createdAt: "2026-11-22T02:42:00Z",
    unread: true,
  },
  {
    id: "visit-2",
    name: "Elena Villanueva",
    purpose: "Records submission",
    destinationName: "NHQ Admin Building",
    destinationId: "nhq-admin",
    createdAt: "2026-11-22T02:14:00Z",
    unread: false,
  },
];

test("StaffVisitorsPanel renders KPI summary, department and read-status filters, unread accent, and live location controls", () => {
  const html = renderToStaticMarkup(
    createElement(StaffVisitorsPanel, {
      onOpenProfile: noop,
      refreshKey: "0:",
      initialInbox: { items: sampleVisitors, unreadCount: 1 },
      liveVisitIds: new Set(["visit-1"]),
      onLocate: noop,
      liveFeedState: "live",
      onBack: noop,
    }),
  );

  assert.match(html, /<header class="admin-arrivals-header">/);
  assert.match(
    html,
    /<h1 id="staff-visitors-title">Visitor arrivals<\/h1>.*Review completed check-ins and inspect audited visitor credentials\./,
  );
  assert.doesNotMatch(html, /aria-label="Breadcrumb"/);
  assert.match(html, /Live sync.*Refresh.*Back to Analytics/);
  assert.match(html, /Unread arrivals.*>1<.*Awaiting staff profile review/);
  assert.match(html, /Loaded arrivals.*>2<.*Latest 50-record batch/);
  assert.match(html, /Reviewed in batch.*>1<.*Across 2 Camp Crame destinations/);
  assert.match(
    html,
    /aria-label="Filter by destination department".*<option value="clearance">Clearance Center<\/option>.*<option value="nhq-admin">NHQ Admin Building<\/option>/,
  );
  assert.match(html, /All arrivals \(2\).*Unread \(1\).*Viewed \(1\)/);
  assert.match(html, /<tr[^>]*data-unread="true"[^>]*>.*Juan Dela Cruz.*Clearance Center/);
  assert.equal((html.match(/>Locate live</g) ?? []).length, 1);
  assert.match(html, /Juan Dela Cruz.*Locate live.*Elena Villanueva/);
  assert.equal((html.match(/aria-haspopup="dialog"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /Arrival inbox sync status|admin-analytics-statusbar/);
});

test("StaffVisitorsPanel renders upgraded zero-state KPI strip, workflow steps, and offline feed indicator", () => {
  const emptyLive = renderToStaticMarkup(
    createElement(StaffVisitorsPanel, {
      onOpenProfile: noop,
      refreshKey: "0:",
      initialInbox: { items: [], unreadCount: 0 },
      liveFeedState: "live",
      onBack: noop,
    }),
  );

  assert.match(emptyLive, /Unread arrivals.*>0<.*All loaded arrivals reviewed/);
  assert.match(emptyLive, /Loaded arrivals.*>0<.*Waiting for completed check-ins/);
  assert.match(emptyLive, /Inbox sync.*>Live<.*Realtime updates active/);
  assert.match(emptyLive, /No visitor arrivals yet/);
  assert.match(emptyLive, /Gate QR check-in.*ID &amp; selfie submitted.*Ready for audited review/);
  assert.match(emptyLive, /Refresh inbox.*Back to Analytics/);

  const offline = renderToStaticMarkup(
    createElement(StaffVisitorsPanel, {
      onOpenProfile: noop,
      refreshKey: "0:",
      initialInbox: { items: [], unreadCount: 0 },
      liveFeedState: "unavailable",
      onBack: noop,
    }),
  );

  assert.match(offline, /Offline.*Inbox sync.*>Offline</);
});

test("VisitorProfilePanel renders audited slide-over drawer chrome and conditional Locate live action", () => {
  const withLocate = renderToStaticMarkup(
    createElement(VisitorProfilePanel, {
      selection: { visitId: "visit-1", name: "Juan Dela Cruz" },
      onClose: noop,
      onLocate: noop,
    }),
  );

  assert.match(withLocate, /class="admin-credentials-drawer"/);
  assert.match(withLocate, /id="visitor_credentials_title"[^>]*>Audited visitor credentials</);
  assert.match(withLocate, /Juan Dela Cruz/);
  assert.match(withLocate, /Protected access — Viewing submitted credentials is recorded/);
  assert.match(withLocate, /aria-label="Close visitor credentials"/);
  assert.match(withLocate, />Locate live</);
  assert.match(withLocate, />Close</);

  const withoutLocate = renderToStaticMarkup(
    createElement(VisitorProfilePanel, {
      selection: { visitId: "visit-2", name: "Elena Villanueva" },
      onClose: noop,
    }),
  );

  assert.doesNotMatch(withoutLocate, />Locate live</);
});

test("StaffSosNotifications renders urgent 4-unit responder modal with Going-To, Near/From, and Locate on Map", () => {
  const html = renderToStaticMarkup(
    createElement(StaffSosNotifications, {
      userId: "officer-1",
      role: "lobby_officer",
      showHistory: false,
      onCloseHistory: noop,
      onLocateSession: noop,
      onOpenCredentials: noop,
      initialPending: {
        id: "sos-1",
        visitId: "visit-1",
        sessionId: "sess-1",
        visitor: "VASQUEZ, SEAN MARK",
        purpose: "Submit documents",
        gate: "GATE_BONI_2",
        createdAt: "2026-12-02T07:24:00Z",
        latitude: 14.60821,
        longitude: 121.05511,
        locatedAt: "2026-12-02T07:23:58Z",
        acknowledgedAt: null,
        destinationName: "ITMS Headquarters",
        nearestFacilityName: "PNP Grandstand",
      },
    }),
  );
  assert.match(html, /Visitor Emergency SOS · Immediate Response/);
  assert.match(html, /VASQUEZ, SEAN MARK/);
  assert.match(html, /Going to \(Destination\).*ITMS Headquarters/);
  assert.match(html, /Near \/ From \(Current vicinity\).*PNP Grandstand/);
  assert.match(html, /1\. PNP Health Service/);
  assert.match(html, /2\. ITMS Headquarters/);
  assert.match(html, /3\. PNP Grandstand/);
  assert.match(html, /4\. Gate 2 Duty Officers/);
  assert.match(html, /Locate on Map/);
  assert.match(html, /Acknowledge &amp; Respond/);
});
