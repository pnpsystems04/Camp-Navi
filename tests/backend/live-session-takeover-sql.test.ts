import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const sql = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** Runs production definitions from their latest forward migrations. */
function slice(source: string, start: string, end: string) {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, `production dependency must exist: ${start}`);
  return source.slice(from, to);
}

// Minimal tables/auth stand-ins: this tests function ownership and checkout/visit
// synchronization. It does not simulate production RLS, QR activation, or PostGIS.
const fixture = `
  CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth; CREATE SCHEMA private;
  GRANT USAGE ON SCHEMA public, auth, private TO anon, authenticated, service_role;
  CREATE FUNCTION auth.jwt() RETURNS JSONB LANGUAGE sql STABLE AS $$
    SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::JSONB, '{}'::JSONB);
  $$;
  CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT NULLIF(auth.jwt() ->> 'sub', '')::UUID; $$;
  GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;
  CREATE TABLE public.active_sessions (
    session_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user_name TEXT, user_type TEXT, status TEXT NOT NULL,
    checked_out_at TIMESTAMPTZ, ended_reason TEXT, current_latitude DOUBLE PRECISION, current_longitude DOUBLE PRECISION,
    current_zone_id TEXT, last_active TIMESTAMPTZ, retention_until TIMESTAMPTZ, map_canvas_id UUID, map_version BIGINT,
    visitor_visit_id UUID
  );
  CREATE TABLE public.alerts (
    id TEXT PRIMARY KEY, session_id TEXT, user_name TEXT, user_type TEXT, message TEXT, severity TEXT, kind TEXT,
    created_at TIMESTAMPTZ, status TEXT, map_canvas_id UUID, map_version BIGINT, retention_until TIMESTAMPTZ, updated_at TIMESTAMPTZ
  );
  CREATE TABLE public.visitor_visits (
    id UUID PRIMARY KEY, status TEXT, checked_out_at TIMESTAMPTZ, updated_at TIMESTAMPTZ
  );
`;

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const OWNER_VISIT = "33333333-3333-4333-8333-333333333333";
const OTHER_VISIT = "44444444-4444-4444-8444-444444444444";

interface TakeoverOperation { contract_version: number; kind: string; ended_session_ids: string[] }

test("civilian takeover preserves ownership, normal checkout, and visit synchronization", async (t) => {
  const db = new PGlite();
  try {
    await db.exec(fixture);
    await db.exec(slice(sql("../../supabase/migrations/20260826010109_cycle_8_two_app_roles.sql"),
      "CREATE OR REPLACE FUNCTION private.campnavi_is_session_actor(p_user_id TEXT)", "COMMENT ON CONSTRAINT"));
    await db.exec(slice(sql("../../supabase/migrations/20260820100000_cycle_6_live_operations_privacy.sql"),
      "CREATE OR REPLACE FUNCTION public.check_out_live_session_v1(", "CREATE OR REPLACE FUNCTION public.expire_live_sessions_v1("));
    await db.exec(slice(sql("../../supabase/migrations/20260825100000_cycle_8_civilian_visitor_access.sql"),
      "CREATE OR REPLACE FUNCTION public.sync_visitor_visit_session_status_v1()", "-- A location history row"));
    await db.exec(sql("../../supabase/migrations/20261026040000_live_session_takeover.sql"));
    await db.exec(`
      INSERT INTO public.visitor_visits (id, status) VALUES ('${OWNER_VISIT}', 'active'), ('${OTHER_VISIT}', 'active');
      INSERT INTO public.active_sessions (session_id, user_id, user_name, user_type, status, current_latitude, current_longitude, current_zone_id, visitor_visit_id) VALUES
        ('live_owner_tab_a', '${OWNER}', 'Fixture visitor A', 'civilian', 'active', 14.61, 121.05, 'fixture-zone', '${OWNER_VISIT}'),
        ('live_owner_tab_b', '${OWNER}', 'Fixture visitor A', 'civilian', 'active', 14.61, 121.05, 'fixture-zone', NULL),
        ('live_owner_old', '${OWNER}', 'Fixture visitor A', 'civilian', 'checked_out', NULL, NULL, NULL, NULL),
        ('live_other', '${OTHER}', 'Fixture visitor B', 'civilian', 'active', 14.61, 121.05, NULL, '${OTHER_VISIT}');
    `);
    // These two owned rows test defensive cleanup of historical duplicates.
    // The normal production schema separately enforces one active session per user.
    // PGlite does not restore postgres for RESET SESSION AUTHORIZATION; switch
    // explicitly for fixture inspection, without granting table access to civilians.
    const asPostgres = () => db.exec("SET SESSION AUTHORIZATION postgres");
    const asCivilian = async (sub: string | null, appRole = "civilian") => {
      await asPostgres();
      await db.query("SELECT set_config('request.jwt.claims', $1, false)", [
        JSON.stringify({ ...(sub ? { sub } : {}), role: "authenticated", app_metadata: { role: appRole } }),
      ]);
      await db.exec("SET SESSION AUTHORIZATION authenticated");
    };
    const takeOver = (userId: string) => db.query<{ operation: TakeoverOperation }>(
      "SELECT public.take_over_live_session_v1($1) AS operation", [userId]);

    await t.test("a civilian cannot end another visitor's session or read session rows directly", async () => {
      await asCivilian(OWNER);
      await assert.rejects(db.query("SELECT * FROM public.active_sessions"), /permission denied/);
      await assert.rejects(takeOver(OTHER), /SESSION_OWNER_REQUIRED/);
    });

    await t.test("an administrator or unsupported app role cannot impersonate a civilian owner", async () => {
      for (const role of ["admin", "unsupported"]) {
        await asCivilian(OWNER, role);
        await assert.rejects(takeOver(OWNER), /SESSION_OWNER_REQUIRED/);
      }
      await asCivilian(null);
      await assert.rejects(takeOver(OWNER), /SESSION_OWNER_REQUIRED/);
    });

    await t.test("owned active sessions clear both coordinates and zone, synchronize visits, and record exits", async () => {
      await asCivilian(OWNER);
      const result = (await takeOver(OWNER)).rows[0].operation;
      assert.equal(result.contract_version, 1);
      assert.equal(result.kind, "campnavi.live-session-takeover");
      assert.deepEqual(result.ended_session_ids, ["live_owner_tab_a", "live_owner_tab_b"]);
      await asPostgres();
      const rows = await db.query<{ session_id: string; status: string; ended_reason: string | null; current_latitude: number | null; current_longitude: number | null; current_zone_id: string | null }>(
        "SELECT session_id, status, ended_reason, current_latitude, current_longitude, current_zone_id FROM public.active_sessions ORDER BY session_id");
      assert.deepEqual(rows.rows, [
        { session_id: "live_other", status: "active", ended_reason: null, current_latitude: 14.61, current_longitude: 121.05, current_zone_id: null },
        { session_id: "live_owner_old", status: "checked_out", ended_reason: null, current_latitude: null, current_longitude: null, current_zone_id: null },
        ...["live_owner_tab_a", "live_owner_tab_b"].map(session_id => ({ session_id, status: "checked_out", ended_reason: "takeover", current_latitude: null, current_longitude: null, current_zone_id: null })),
      ]);
      const alerts = await db.query<{ session_id: string; kind: string }>("SELECT session_id, kind FROM public.alerts ORDER BY session_id");
      assert.deepEqual(alerts.rows, ["live_owner_tab_a", "live_owner_tab_b"].map(session_id => ({ session_id, kind: "exit" })));
      const visits = await db.query<{ id: string; status: string; ended: boolean }>(
        "SELECT id, status, checked_out_at IS NOT NULL AS ended FROM public.visitor_visits ORDER BY id");
      assert.deepEqual(visits.rows, [
        { id: OWNER_VISIT, status: "checked_out", ended: true },
        { id: OTHER_VISIT, status: "active", ended: false },
      ]);
    });

    await t.test("repeating takeover is a no-op without duplicate exit events", async () => {
      await asCivilian(OWNER);
      assert.deepEqual((await takeOver(OWNER)).rows[0].operation.ended_session_ids, []);
      await asPostgres();
      assert.equal((await db.query<{ count: number }>("SELECT count(*)::int AS count FROM public.alerts")).rows[0].count, 2);
    });

    await t.test("anonymous callers have no execute grant", async () => {
      await asPostgres();
      await db.exec("SET SESSION AUTHORIZATION anon");
      await assert.rejects(takeOver(OWNER), /permission denied/);
    });

    await t.test("a failed checkout rolls back every session ended by that takeover", async () => {
      await asPostgres();
      await db.exec(`
        INSERT INTO public.active_sessions (session_id, user_id, user_name, user_type, status) VALUES
          ('rollback_a', '${OWNER}', 'Fixture visitor A', 'civilian', 'active'),
          ('rollback_b', '${OWNER}', 'Fixture visitor A', 'civilian', 'active');
        CREATE FUNCTION private.reject_fixture_checkout() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.session_id = 'rollback_b' AND NEW.status = 'checked_out' THEN
            RAISE EXCEPTION 'FIXTURE_CHECKOUT_FAILED';
          END IF;
          RETURN NEW;
        END;
        $$;
        CREATE TRIGGER reject_fixture_checkout BEFORE UPDATE ON public.active_sessions
          FOR EACH ROW EXECUTE FUNCTION private.reject_fixture_checkout();
      `);
      await asCivilian(OWNER);
      await assert.rejects(takeOver(OWNER), /FIXTURE_CHECKOUT_FAILED/);
      await asPostgres();
      const rows = await db.query<{ status: string }>("SELECT status FROM public.active_sessions WHERE session_id LIKE 'rollback_%'");
      assert.deepEqual(rows.rows.map(row => row.status), ["active", "active"]);
      assert.equal((await db.query<{ count: number }>("SELECT count(*)::int AS count FROM public.alerts")).rows[0].count, 2);
    });
  } finally {
    await db.close();
  }
});
