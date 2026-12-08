import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = readFileSync(new URL("../../supabase/migrations/20261016062222_property_mapping_workspaces.sql", import.meta.url), "utf8");
const uidA = "a0000000-0000-4000-8000-000000000001";
const uidB = "a0000000-0000-4000-8000-000000000002";
const publishedId = "b0000000-0000-4000-8000-000000000001";
const draftId = "b0000000-0000-4000-8000-000000000002";

// PostgreSQL integration for workspace/RLS and the preview selector. The route
// body below is a provider stand-in; this does not simulate PostGIS or pgRouting.
test("property workspaces and draft-preview isolation execute in PostgreSQL", async (t) => {
  const db = new PGlite();
  try {
    await db.exec(readFileSync(new URL("../fixtures/alignment-schema.sql", import.meta.url), "utf8"));
    await db.exec(`CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT NULLIF(auth.jwt()->>'sub','')::UUID $$;
      CREATE FUNCTION public.validate_map_version(p_canvas_id UUID) RETURNS JSONB LANGUAGE sql AS $$
        SELECT jsonb_build_object('valid', current_setting('test.invalid_draft', true) IS DISTINCT FROM 'true') $$;
      GRANT EXECUTE ON FUNCTION public.validate_map_version(UUID) TO authenticated;
      CREATE FUNCTION public.calculate_safe_route_v2(start_lat DOUBLE PRECISION, start_lng DOUBLE PRECISION,
        dest_lat DOUBLE PRECISION, dest_lng DOUBLE PRECISION, p_max_snap_distance_m DOUBLE PRECISION DEFAULT 50,
        p_expected_map_version BIGINT DEFAULT NULL, p_request_id TEXT DEFAULT NULL)
        RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER AS $$
      DECLARE active_canvas RECORD;
      BEGIN
        SELECT c.id, c.version INTO active_canvas FROM public.map_canvases AS c
        WHERE c.is_active
    AND c.status = 'published'
        ORDER BY c.version DESC LIMIT 1;
        IF NOT FOUND THEN RAISE EXCEPTION 'NO_ACTIVE_MAP'; END IF;
        IF p_request_id = 'force-failure' THEN RAISE EXCEPTION 'NO_SAFE_ROUTE'; END IF;
        RETURN jsonb_build_object('canvas_id', active_canvas.id, 'version', active_canvas.version);
      END $$;`);
    const before = (await db.query<{ definition: string }>("SELECT pg_get_functiondef('public.calculate_safe_route_v2(double precision,double precision,double precision,double precision,double precision,bigint,text)'::regprocedure) AS definition")).rows[0].definition;
    await db.exec(migration);
    const after = (await db.query<{ definition: string }>("SELECT pg_get_functiondef('public.calculate_safe_route_v2(double precision,double precision,double precision,double precision,double precision,bigint,text)'::regprocedure) AS definition")).rows[0].definition;
    assert.ok(after.includes("campnavi.admin_preview_canvas"));
    const oldTail = before.slice(before.indexOf("ORDER BY c.version"));
    assert.equal(after.slice(after.indexOf("ORDER BY c.version")), oldTail, "routing implementation after canvas selection is unchanged");
    for (const [id, status, active] of [[publishedId, "published", true], [draftId, "draft", false]] as const) {
      await db.query(`INSERT INTO public.map_canvases(id,name,storage_path,original_filename,mime_type,south_west_lat,south_west_lng,north_east_lat,north_east_lng,status,is_active)
        VALUES ($1,'Fixture','test/plan.png','plan.png','image/png',14,121,15,122,$2,$3)`, [id,status,active]);
    }
    const claims = async (id: string, role = "admin") => {
      await db.exec("SET ROLE authenticated");
      await db.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id, app_metadata: { role } })]);
    };
    const incomplete = { version: 1, name: "Unfinished property", canvas: {}, layout: { locations: [], pathways: [], facility_buildings: [], restricted_zones: [] } };
    await t.test("incomplete work saves without publication validation and is isolated by owner", async () => {
      await claims(uidA);
      await db.query("SELECT public.save_map_builder_workspace_v1($1::JSONB)", [JSON.stringify(incomplete)]);
      const saved = await db.query<{ payload: { workspace: unknown } }>("SELECT public.get_map_builder_workspace_v1() AS payload");
      assert.deepEqual(saved.rows[0].payload.workspace, incomplete);
      await claims(uidB);
      assert.equal((await db.query<{ payload: unknown }>("SELECT public.get_map_builder_workspace_v1() AS payload")).rows[0].payload, null);
      assert.equal((await db.query("SELECT * FROM public.map_builder_workspaces")).rows.length, 0);
      await assert.rejects(db.query("INSERT INTO public.map_builder_workspaces(owner_id,workspace) VALUES ($1,$2::JSONB)", [uidA, JSON.stringify(incomplete)]), /row-level security/);
    });
    await t.test("invalid payloads, anonymous users and civilian users cannot save or read work", async () => {
      await claims(uidA);
      await assert.rejects(db.query("SELECT public.save_map_builder_workspace_v1('{}'::JSONB)"), /check constraint/);
      await claims(uidA, "civilian");
      await assert.rejects(db.query("SELECT public.get_map_builder_workspace_v1()"), /ADMIN_REQUIRED/);
      await assert.rejects(db.query("SELECT public.save_map_builder_workspace_v1($1::JSONB)", [JSON.stringify(incomplete)]), /ADMIN_REQUIRED/);
      await db.exec("RESET ROLE; SET ROLE anon");
      await assert.rejects(db.query("SELECT public.get_map_builder_workspace_v1()"), /permission denied/);
      await assert.rejects(db.query("SELECT * FROM public.map_builder_workspaces"), /permission denied/);
    });
    const preview = (id = draftId, version = 2, requestId = "test") => db.query<{ route: { canvas_id: string } }>(
      "SELECT public.calculate_draft_route_v1($1::UUID,14.5,121.5,14.6,121.6,$2,$3) AS route", [id, version, requestId]);
    await t.test("preview routes the selected draft and restores active-map routing on success and failure", async () => {
      await claims(uidA);
      assert.equal((await preview()).rows[0].route.canvas_id, draftId);
      assert.equal((await db.query<{ route: { canvas_id: string } }>("SELECT public.calculate_safe_route_v2(14.5,121.5,14.6,121.6) AS route")).rows[0].route.canvas_id, publishedId);
      await assert.rejects(preview(draftId, 2, "force-failure"), /NO_SAFE_ROUTE/);
      assert.equal((await db.query<{ setting: string }>("SELECT current_setting('campnavi.admin_preview_canvas',true) AS setting")).rows[0].setting, "");
      assert.equal((await db.query("SELECT id FROM public.map_canvases WHERE is_active")).rows.length, 1);
    });
    await t.test("published, stale, invalid and unauthorized draft requests are refused", async () => {
      await claims(uidA);
      await assert.rejects(preview(publishedId, 1), /DRAFT_VERSION_REQUIRED/);
      await assert.rejects(preview(draftId, 99), /DRAFT_VERSION_REQUIRED/);
      await db.exec("SELECT set_config('test.invalid_draft','true',false)");
      await assert.rejects(preview(), /MAP_LAYOUT_INVALID/);
      await db.exec("SELECT set_config('test.invalid_draft','false',false)");
      await claims(uidA, "civilian");
      await assert.rejects(preview(), /ADMIN_REQUIRED/);
      await db.exec("RESET ROLE; SET ROLE anon");
      await assert.rejects(preview(), /permission denied/);
    });
  } finally { await db.close(); }
});
