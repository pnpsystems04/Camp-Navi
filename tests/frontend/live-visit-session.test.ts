import assert from "node:assert/strict";
import test from "node:test";
import { closeVisitorVisit } from "../../src/lib/visitorAccess";
import { createLiveVisitCheckoutController, type LiveVisitState } from "../../src/hooks/useLiveVisitSession";
import { isCurrentLiveSession } from "../../src/features/live/liveOperationsState";
import { visitorLedgerForActivity, type VisitorLedgerRecord } from "../../src/features/live/visitorLedger";
import { dailyActivityLogs } from "../../src/features/live/activityLog";
import type { CampNaviSupabaseClient } from "../../src/lib/supabase";
import type { LiveSafetyV1 } from "../../src/contracts/liveOperationsV1";
import type { ActiveSession, AlertNotification } from "../../src/types";

const safety: LiveSafetyV1 = {
  is_within_geofence: true,
  is_in_restricted_zone: false,
  zone_id: null,
  map_canvas_id: "navigation:1",
  map_version: 1,
};

test("closeVisitorVisit forwards the supplied Supabase client and arguments", async () => {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const client = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return { data: { status: "checked_out" }, error: null };
    },
  } as unknown as CampNaviSupabaseClient;

  await closeVisitorVisit("visit-123", "live_123", "client_exit", client);
  assert.deepEqual(calls, [
    {
      fn: "close_visitor_visit_v1",
      args: {
        p_visit_id: "visit-123",
        p_session_id: "live_123",
        p_reason: "client_exit",
      },
    },
  ]);
});

test("interrupted checkout stops tracking after live session checkout, preserves visit recovery for retry, and deduplicates concurrent submissions", async () => {
  const calls: string[] = [];
  let failCloseVisit = true;
  let resolveFirstCheckoutRpc: (() => void) | null = null;

  const client = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push(`${fn}:${String(args.p_session_id ?? "")}:${String(args.p_visit_id ?? "")}`);
      if (fn === "check_out_live_session_v1") {
        if (resolveFirstCheckoutRpc) {
          await new Promise<void>((resolve) => {
            const finish = resolveFirstCheckoutRpc!;
            resolveFirstCheckoutRpc = () => {
              finish();
              resolve();
            };
          });
        }
        return {
          data: {
            contract_version: 1,
            kind: "campnavi.live-session-checkout",
            session_id: "live_123",
            status: "checked_out",
            checked_out_at: "2026-11-11T01:00:00Z",
          },
          error: null,
        };
      }
      if (fn === "close_visitor_visit_v1") {
        if (failCloseVisit) {
          return { data: null, error: { message: "Temporary network interruption" } };
        }
        return { data: { status: "checked_out" }, error: null };
      }
      throw new Error(`Unexpected RPC ${fn}`);
    },
  } as unknown as CampNaviSupabaseClient;

  let session: { id: string; userId: string; safety: LiveSafetyV1 } | null = {
    id: "live_123",
    userId: "user-123",
    safety,
  };
  let trackingStoppedCount = 0;
  let state = {
    status: "active",
    message: "Secure live visit active",
    sessionId: "live_123",
    safety,
  } as LiveVisitState;

  const controller = createLiveVisitCheckoutController<LiveVisitState>({
    getSession: () => session,
    clearSession: () => {
      session = null;
    },
    stopTracking: () => {
      trackingStoppedCount += 1;
    },
    getStateStatus: () => state.status,
    setState: (updater) => {
      state = typeof updater === "function" ? updater(state) : updater;
    },
  });

  // 1. First attempt: check_out_live_session_v1 succeeds, close_visitor_visit_v1 fails.
  const firstAttempt = await controller.checkOut({
    authClient: client,
    initialSession: session,
    visitorVisitId: "visit-123",
  });
  assert.equal(firstAttempt, false);
  assert.equal(trackingStoppedCount, 1, "tracking must stop as soon as live session checkout succeeds");
  assert.equal(controller.isTrackingBlocked(), true, "subsequent location updates must stay blocked after partial checkout");
  assert.ok(session, "session reference must remain available so retry can close the visitor record");
  assert.match(state.message, /Checkout failed: Temporary network interruption/);
  assert.deepEqual(calls, [
    "check_out_live_session_v1:live_123:",
    "close_visitor_visit_v1:live_123:visit-123",
  ]);

  // 2. Concurrent retry submissions coalesce into a single retry that closes the visitor record without repeating live-session checkout.
  failCloseVisit = false;
  const [retryA, retryB] = await Promise.all([
    controller.checkOut({ authClient: client, initialSession: session, visitorVisitId: "visit-123" }),
    controller.checkOut({ authClient: client, initialSession: session, visitorVisitId: "visit-123" }),
  ]);
  assert.equal(retryA, true);
  assert.equal(retryB, true);
  assert.equal(session, null);
  assert.equal(state.status, "checked_out");
  assert.equal(state.sessionId, "live_123");
  assert.deepEqual(calls, [
    "check_out_live_session_v1:live_123:",
    "close_visitor_visit_v1:live_123:visit-123",
    "close_visitor_visit_v1:live_123:visit-123",
  ]);

  // 3. Repeated submission after completion is an idempotent no-op.
  const afterComplete = await controller.checkOut({
    authClient: client,
    initialSession: { id: "live_123", userId: "user-123", safety },
    visitorVisitId: "visit-123",
  });
  assert.equal(afterComplete, true);
  assert.equal(calls.length, 3);
});

test("civilian visit lifecycle keeps monitoring map, visitor ledger, and activity stream consistent from check-in through checkout", () => {
  const nowMs = Date.parse("2026-11-11T02:05:00Z");
  const checkInAt = "2026-11-11T02:00:00Z";
  const checkOutAt = "2026-11-11T02:04:30Z";

  const activeVisit: VisitorLedgerRecord = {
    id: "visit-1",
    session_id: "live_1",
    full_name: "Juan Dela Cruz",
    purpose: "Document clearance",
    status: "active",
    gate_code: "GATE_BONI_2",
    destination_name: "PNP Multi-Purpose Center",
    submitted_at: checkInAt,
    activated_at: checkInAt,
    checked_out_at: null,
    created_at: checkInAt,
  };
  const activeSession: ActiveSession = {
    sessionId: "live_1",
    userId: "user-1",
    userName: "Juan Dela Cruz",
    userType: "civilian",
    gateId: "gate_2",
    gateCode: "GATE_BONI_2",
    createdAt: checkInAt,
    lastActive: "2026-11-11T02:04:50Z",
    expiresAt: "2026-11-11T10:00:00Z",
    status: "active",
    latitude: 14.608,
    longitude: 121.053,
    isGeofenced: true,
    isInRestrictedZone: false,
    visitorVisitId: "visit-1",
  };
  const checkInAlert: AlertNotification = {
    id: "alert_checkin_1",
    sessionId: "live_1",
    userName: "Juan Dela Cruz",
    userType: "civilian",
    message: "A live navigation session checked in at Gate 2.",
    timestamp: checkInAt,
    severity: "info",
    kind: "checkin",
    status: "open",
  };

  // At check-in / during navigation, arrival, and return-to-gate:
  // session is live on the monitoring map, visible in Visitor Records, and listed in Activity Stream.
  assert.equal(isCurrentLiveSession(activeSession, nowMs), true);
  const activeLedger = visitorLedgerForActivity([activeVisit], [activeSession], [checkInAlert]);
  assert.equal(activeLedger.length, 1);
  assert.equal(activeLedger[0].visitId, "visit-1");
  assert.equal(activeLedger[0].record?.status, "active");
  assert.deepEqual(activeLedger[0].events.map((event) => event.kind), ["checkin"]);
  const activeLogs = dailyActivityLogs([checkInAlert], [], "2026-11-11", "", "visit");
  assert.deepEqual(activeLogs.map((item) => item.badgeText), ["Check-in"]);

  // After checkout: monitoring map excludes the session, Visitor Records shows checked_out with both events,
  // and Activity Stream lists Check-out followed by Check-in.
  const checkedOutSession: ActiveSession = {
    ...activeSession,
    status: "checked_out",
    latitude: undefined,
    longitude: undefined,
  };
  const checkedOutVisit: VisitorLedgerRecord = {
    ...activeVisit,
    status: "checked_out",
    checked_out_at: checkOutAt,
  };
  const exitAlert: AlertNotification = {
    id: "alert_exit_1",
    sessionId: "live_1",
    userName: "Juan Dela Cruz",
    userType: "civilian",
    message: "A live navigation session checked out (client_exit).",
    timestamp: checkOutAt,
    severity: "info",
    kind: "exit",
    status: "resolved",
  };

  assert.equal(isCurrentLiveSession(checkedOutSession, nowMs), false);
  const closedLedger = visitorLedgerForActivity(
    [checkedOutVisit],
    [checkedOutSession],
    [exitAlert, checkInAlert],
  );
  assert.equal(closedLedger.length, 1);
  assert.equal(closedLedger[0].record?.status, "checked_out");
  assert.equal(closedLedger[0].session?.status, "checked_out");
  assert.deepEqual(closedLedger[0].events.map((event) => event.kind), ["exit", "checkin"]);
  const closedLogs = dailyActivityLogs([checkInAlert, exitAlert], [], "2026-11-11", "", "visit");
  assert.deepEqual(closedLogs.map((item) => item.badgeText), ["Check-out", "Check-in"]);
});

