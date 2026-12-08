import assert from "node:assert/strict";
import test from "node:test";
import type { LiveAlertActionOperationV1 } from "../../contracts/liveOperationsV1";
import type { ActiveSession, AlertNotification } from "../../types";
import {
  applyPersistedAlertAction,
  connectionStatusForSession,
  filterLiveAlerts,
  filterLiveSessions,
  isCurrentLiveSession,
} from "./liveOperationsState";
import {
  LIVE_CONNECTION_FRESH_SECONDS,
  LIVE_CONNECTION_STALE_SECONDS,
} from "../../contracts/liveTiming";

const now = Date.parse("2026-08-21T06:00:00.000Z");

function session(lastActive: string): ActiveSession {
  return {
    sessionId: "session-1",
    userId: "user-1",
    userName: "Juan Dela Cruz",
    userType: "civilian",
    gateId: "gate-2",
    gateCode: "GATE_BONI_2",
    createdAt: lastActive,
    lastActive,
    isGeofenced: true,
    isInRestrictedZone: false,
  };
}

const openAlert: AlertNotification = {
  id: "alert-1",
  sessionId: "session-1",
  userName: "Juan Dela Cruz",
  userType: "civilian",
  message: "Visitor needs guidance.",
  timestamp: "2026-08-21T05:59:30.000Z",
  severity: "warning",
  status: "open",
};

test("classifies fresh, stale, and offline sessions using backend thresholds", () => {
  assert.equal(connectionStatusForSession(session(new Date(now - LIVE_CONNECTION_FRESH_SECONDS * 1_000).toISOString()), now), "fresh");
  assert.equal(connectionStatusForSession(session(new Date(now - (LIVE_CONNECTION_FRESH_SECONDS + 1) * 1_000).toISOString()), now), "stale");
  assert.equal(connectionStatusForSession(session(new Date(now - (LIVE_CONNECTION_STALE_SECONDS + 1) * 1_000).toISOString()), now), "offline");
});

test("excludes offline sessions from the current visitor view", () => {
  assert.equal(isCurrentLiveSession(session("2026-08-21T05:59:40.000Z"), now), true);
  assert.equal(isCurrentLiveSession(session("2026-08-21T05:59:00.000Z"), now), true);
  assert.equal(isCurrentLiveSession(session(new Date(now - (LIVE_CONNECTION_STALE_SECONDS + 1) * 1_000).toISOString()), now), false);
});

test("excludes checked-out and expired visitors even with a recent location update", () => {
  const recent = session("2026-08-21T05:59:40.000Z");
  assert.equal(isCurrentLiveSession({ ...recent, status: "active" }, now), true);
  assert.equal(isCurrentLiveSession({ ...recent, status: "checked_out" }, now), false);
  assert.equal(isCurrentLiveSession({ ...recent, status: "expired" }, now), false);
  assert.equal(isCurrentLiveSession({ ...recent, expiresAt: new Date(now - 1).toISOString() }, now), false);
  assert.equal(isCurrentLiveSession({ ...recent, connectionStatus: "expired" }, now), false);
});

test("filters the admin visitor feed by connection and search", () => {
  const fresh = session("2026-08-21T05:59:40.000Z");
  const offline = { ...session(new Date(now - (LIVE_CONNECTION_STALE_SECONDS + 1) * 1_000).toISOString()), sessionId: "session-2", userName: "Maria Santos" };
  assert.deepEqual(filterLiveSessions([fresh, offline], "Juan", "fresh", now).map((item) => item.sessionId), ["session-1"]);
  assert.deepEqual(filterLiveSessions([fresh, offline], "Gate_Boni", "all", now).length, 2);
});

test("filters alerts and applies persisted assistance state", () => {
  assert.equal(filterLiveAlerts([openAlert], "open", "warning").length, 1);
  assert.equal(filterLiveAlerts([openAlert], "resolved", "all").length, 0);
  const operation: LiveAlertActionOperationV1 = {
    contract_version: 1,
    kind: "campnavi.alert-action",
    action: "assistance_requested",
    alert: {
      id: "alert-1",
      status: "assistance_requested",
      acknowledged_by: null,
      acknowledged_at: null,
      assigned_admin_id: null,
      assistance_action: "navigation_support_dispatched",
      assistance_at: "2026-08-21T06:00:00.000Z",
      assistance_notes: "Patrol notified.",
      resolved_by: null,
      resolved_at: null,
      operator_notes: null,
      updated_at: "2026-08-21T06:00:00.000Z",
    },
  };
  const updated = applyPersistedAlertAction(openAlert, operation);
  assert.equal(updated.status, "assistance_requested");
  assert.equal(updated.assistanceAction, "navigation_support_dispatched");
});
