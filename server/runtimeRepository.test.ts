import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../src/contracts/database.types";
import { visitorMapMarkers } from "../src/features/network/visitorMarkers";
import { createLogger } from "./logging";
import { createRuntimeRepository, parseAnalyticsSnapshot } from "./runtimeRepository";

test("parses the live analytics snapshot contract into the admin wire shape", () => {
  const analytics = parseAnalyticsSnapshot({
    contract_version: 1,
    kind: "campnavi.analytics-snapshot",
    as_of: "2026-08-24T02:00:00.000Z",
    business_timezone: "Asia/Manila",
    active_map_canvas_id: "canvas-1",
    active_map_version: 7,
    total_checkins_today: 12,
    current_active_users: 4,
    civilian_count: 3,
    outside_boundary_count: 2,
    route_notice_count: 1,
    gate_traffic: [
      {
        gate_code: "GATE_EDSA_1",
        gate_name: "EDSA Main Gate",
        active_count: 3,
        checkins_today: 8,
      },
      { gate_code: "", gate_name: "ignored", active_count: 99, checkins_today: 99 },
      null,
    ],
    facility_areas: [
      {
        code: "NHQ",
        name: "National Headquarters Area",
        description: "Administrative Sector",
        active_count: 2,
        capacity_limit: 10,
        capacity_percent: 20,
      },
    ],
  });

  assert.deepEqual(analytics, {
    asOf: "2026-08-24T02:00:00.000Z",
    businessTimezone: "Asia/Manila",
    activeMapCanvasId: "canvas-1",
    activeMapVersion: 7,
    totalUsersToday: 12,
    currentActiveUsers: 4,
    civilianCount: 3,
    outsideBoundaryCount: 2,
    routeNoticeCount: 1,
    gateTraffic: [
      {
        gateCode: "GATE_EDSA_1",
        gateName: "EDSA Main Gate",
        activeCount: 3,
        checkInsToday: 8,
      },
    ],
    facilityAreas: [
      {
        code: "NHQ",
        name: "National Headquarters Area",
        description: "Administrative Sector",
        activeCount: 2,
        capacityLimit: 10,
        capacityPercent: 20,
      },
    ],
    geofenceViolations: 2,
    restrictedIntrusions: 1,
  });
});

test("rejects an analytics payload with an unknown contract", () => {
  assert.throws(
    () => parseAnalyticsSnapshot({ contract_version: 2, kind: "campnavi.analytics-snapshot" }),
    /Analytics snapshot does not match contract version 1/,
  );
});

test("live repository sends stationary confirmation through the session contract to map markers", async t => {
  const start = Date.parse("2026-11-08T14:00:00Z");
  let clock = start;
  let latitude = 14.607;
  t.mock.method(Date, "now", () => clock);
  const db = createClient<Database>("https://fixture.example.test", "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async input => {
      const path = new URL(String(input)).pathname;
      if (path === "/rest/v1/rpc/expire_live_sessions_v1") return Response.json(null);
      assert.equal(path, "/rest/v1/active_sessions");
      return Response.json([{
        session_id: "visitor", user_id: "user", user_name: "Visitor", gate_id: "gate", gate_code: "GATE_BONI_2",
        created_at: new Date(start).toISOString(), checked_in_at: new Date(start).toISOString(),
        last_active: new Date(clock).toISOString(), last_location_at: new Date(clock).toISOString(),
        expires_at: new Date(start + 3_600_000).toISOString(), status: "active", current_latitude: latitude, current_longitude: 121.054,
        is_geofenced: true, is_in_restricted_zone: false, current_zone_id: null, visitor_visit_id: null,
        checked_out_at: null, expired_at: null, ended_reason: null, map_canvas_id: null, map_version: null,
      }]);
    } },
  });
  const repository = createRuntimeRepository(db, createLogger(() => {}));
  for (const seconds of [0, 100, 200, 300]) {
    clock = start + seconds * 1000;
    const sessions = await repository.getActiveSessions();
    const expected = seconds === 300 ? new Date(start).toISOString() : null;
    assert.equal(sessions[0].stationarySince, expected);
    assert.equal(visitorMapMarkers(sessions, clock)[0].stationarySince, expected);
  }
  latitude += 0.0003;
  clock += 100_000;
  const moved = (await repository.getActiveSessions())[0];
  assert.equal(moved.stationarySince, null);
  assert.equal(moved.lastMovementAt, new Date(clock).toISOString());
});
