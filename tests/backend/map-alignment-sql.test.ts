import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { CampusAlignmentV1 } from "../../src/contracts/campusAlignmentV1";
import { campusAlignmentBounds, parseCampusAlignment } from "../../src/features/map/campusGeoreference";
import { DEFAULT_MAP_PRESENTATION_V1, type MapPresentationV1 } from "../../src/contracts/mapPresentationV1";
import type { Json } from "../../src/contracts/database.types";

const sql = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const base: CampusAlignmentV1 = { version: 1, canvasW: 900, canvasH: 680,
  georef: { anchor: { lat: 14.61, lng: 121.05 }, metersPerUnit: 0.5, bearingDeg: 30 } };
const adminClaims = JSON.stringify({ app_metadata: { role: "admin" } });

test("Cycle 11 executes in PostgreSQL with calibrated draft and version invariants", async (t) => {
  const db = new PGlite();
  try {
    await db.exec(sql("../fixtures/alignment-schema.sql"));
    await db.exec(sql("../../supabase/migrations/20261012000000_cycle_9_map_presentation.sql"));
    await db.exec(sql("../../supabase/migrations/20261013000000_cycle_10_admin_builder_presentation.sql"));
    // Reuse the production immutability function rather than recreating its behavior.
    const safety = sql("../../supabase/migrations/20260817231448_cycle_4_map_publication_safety.sql");
    const start = safety.indexOf("CREATE OR REPLACE FUNCTION private.enforce_map_canvas_immutability()");
    const end = safety.indexOf("REVOKE ALL ON FUNCTION private.enforce_map_canvas_immutability()", start);
    assert.ok(start >= 0 && end > start, "production immutability dependency must exist");
    await db.exec(safety.slice(start, end));
    await db.exec(`CREATE TRIGGER fixture_immutable BEFORE INSERT OR UPDATE OR DELETE
      ON public.map_canvases FOR EACH ROW EXECUTE FUNCTION private.enforce_map_canvas_immutability();`);
    const migration = sql("../../supabase/migrations/20261014000000_cycle_11_campus_alignment.sql");
    await db.exec(migration);
    const operation = async (alignment = base, sourceId: string | null = null, presentation: MapPresentationV1 | null = null) => {
      const bounds = campusAlignmentBounds(alignment);
      const result = await db.query<{ operation: { ok: boolean; canvas_id: string; error?: { code: string } } }>(
        `SELECT public.create_map_draft_with_alignment_v1(
          'Calibration fixture', 'test/base.png', 'base.png', 'image/png',
          $1, $2, $3, $4, '[]', '[{"type":"Feature"}]', '[]', '[]', $5::UUID, $6::JSONB, $7::JSONB
        ) AS operation`,
        [...bounds.south_west, ...bounds.north_east, sourceId, JSON.stringify(alignment), presentation ? JSON.stringify(presentation) : null],
      );
      return result.rows[0].operation;
    };
    let sourceId: string;

    await t.test("front-end and SQL validators agree on supported canvas envelopes", async () => {
      for (const alignment of [base,
        { ...base, georef: { ...base.georef, anchor: { lat: 85, lng: 0 } } },
        { ...base, georef: { ...base.georef, metersPerUnit: 0 } },
        { ...base, georef: { ...base.georef, bearingDeg: 360 } },
        { ...base, private_floor_plan: {} },
      ]) {
        let accepted = true;
        try { parseCampusAlignment(alignment); } catch { accepted = false; }
        const result = await db.query<{ valid: boolean }>(
          "SELECT public.is_valid_campus_alignment_v1($1::JSONB) AS valid", [JSON.stringify(alignment)],
        );
        assert.equal(result.rows[0].valid, accepted, "SQL and front-end acceptance must match");
      }
    });

    await t.test("administrator saves geometry and alignment, then reads calibration back", async () => {
      await db.exec("SET ROLE authenticated");
      await db.query("SELECT set_config('request.jwt.claims', $1, false)", [adminClaims]);
      const saved = await operation();
      assert.equal(saved.ok, true);
      sourceId = saved.canvas_id;
      const read = await db.query<{ layout: { alignment: CampusAlignmentV1 } }>(
        "SELECT public.get_admin_map_layout_with_presentation_v1($1::UUID) AS layout", [sourceId],
      );
      assert.deepEqual(read.rows[0].layout.alignment, base);
      await db.exec("RESET ROLE");
    });

    await t.test("legacy clone retains calibration and recalibrated clone accepts its new envelope", async () => {
      const bounds = campusAlignmentBounds(base);
      const legacy = await db.query<{ operation: { ok: boolean; canvas_id: string } }>(
        `SELECT public.create_map_draft_with_presentation_v1('Legacy clone', 'test/base.png', 'base.png',
          'image/png', $1, $2, $3, $4, '[]','[]','[]','[]',$5::UUID) AS operation`,
        [...bounds.south_west, ...bounds.north_east, sourceId],
      );
      assert.equal(legacy.rows[0].operation.ok, true);
      const read = await db.query<{ alignment: CampusAlignmentV1 }>(
        "SELECT alignment FROM public.map_canvases WHERE id = $1::UUID", [legacy.rows[0].operation.canvas_id],
      );
      assert.deepEqual(read.rows[0].alignment, base);
      const next = { ...base, georef: { ...base.georef, bearingDeg: 90 } };
      const moved = await operation(next, sourceId);
      assert.equal(moved.ok, true);
      const row = await db.query<{ alignment: CampusAlignmentV1; source_canvas_id: string }>(
        "SELECT alignment, source_canvas_id FROM public.map_canvases WHERE id = $1::UUID", [moved.canvas_id],
      );
      assert.deepEqual(row.rows[0].alignment, next);
      assert.equal(row.rows[0].source_canvas_id, sourceId);
    });

    await t.test("failed calibration update rolls back the nested canvas and geometry inserts", async () => {
      await db.exec(`CREATE FUNCTION private.fixture_reject_alignment() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'forced test failure'; END $$;
        CREATE TRIGGER fixture_reject_alignment BEFORE UPDATE OF alignment ON public.map_canvases
        FOR EACH ROW EXECUTE FUNCTION private.fixture_reject_alignment();`);
      const before = await db.query<{ canvases: number; features: number }>(
        "SELECT (SELECT count(*)::INTEGER FROM public.map_canvases) AS canvases, (SELECT count(*)::INTEGER FROM public.alignment_fixture_features) AS features",
      );
      const failed = await operation();
      assert.equal(failed.ok, false);
      assert.equal(failed.error?.code, "DRAFT_CREATE_FAILED");
      const after = await db.query(
        "SELECT (SELECT count(*)::INTEGER FROM public.map_canvases) AS canvases, (SELECT count(*)::INTEGER FROM public.alignment_fixture_features) AS features",
      );
      assert.deepEqual(after.rows, before.rows);
      await db.exec("DROP TRIGGER fixture_reject_alignment ON public.map_canvases; DROP FUNCTION private.fixture_reject_alignment();");
    });

    await t.test("anonymous and non-admin calls cannot create calibrated drafts", async () => {
      await db.exec("SET ROLE anon");
      await assert.rejects(operation(), (error: { code?: string }) => error.code === "42501");
      await db.exec("RESET ROLE; SET ROLE authenticated");
      await db.query("SELECT set_config('request.jwt.claims', $1, false)", [JSON.stringify({ app_metadata: { role: "civilian" } })]);
      await assert.rejects(operation(), (error: { code?: string }) => error.code === "42501");
      await db.exec("RESET ROLE");
    });

    await t.test("published calibration is immutable and public reads only follow the active version", async () => {
      await db.exec("SELECT set_config('campnavi.audit_context', 'publication_rpc', false)");
      await db.query("UPDATE public.map_canvases SET status = 'published', is_active = true WHERE id = $1::UUID", [sourceId]);
      await assert.rejects(db.query("UPDATE public.map_canvases SET alignment = NULL WHERE id = $1::UUID", [sourceId]),
        (error: { code?: string }) => error.code === "55000");
      await db.exec("SET ROLE anon");
      const publicRead = await db.query<{ layout: { alignment: CampusAlignmentV1 } }>(
        "SELECT public.get_active_map_layout_with_presentation_v1() AS layout",
      );
      assert.deepEqual(publicRead.rows[0].layout.alignment, base);
      await db.exec("RESET ROLE");
    });

    await t.test("presentation readback stays version-bound across clones and fixture active-version switches", async () => {
      const original = await db.query<{ presentation: Json }>(
        "SELECT presentation FROM public.map_canvases WHERE id = $1::UUID", [sourceId],
      );
      const presentation: MapPresentationV1 = {
        version: 1,
        public: {
          style_token: "high-contrast",
          layers: { ...DEFAULT_MAP_PRESENTATION_V1.public.layers, buildings: false, facility_labels: false },
          layer_order: [...DEFAULT_MAP_PRESENTATION_V1.public.layer_order].reverse(),
        },
      };
      const saved = await operation(base, sourceId, presentation);
      assert.equal(saved.ok, true);
      const clone = await operation(base, saved.canvas_id);
      assert.equal(clone.ok, true);
      const adminRead = await db.query<{ layout: { presentation: MapPresentationV1; alignment: CampusAlignmentV1 } }>(
        "SELECT public.get_admin_map_layout_with_presentation_v1($1::UUID) AS layout", [clone.canvas_id],
      );
      assert.deepEqual(adminRead.rows[0].layout.presentation, presentation);
      assert.deepEqual(adminRead.rows[0].layout.alignment, base);

      // Fixture state transitions are not the deployed publish/activate/rollback RPCs.
      await db.query("UPDATE public.map_canvases SET is_active = false WHERE id = $1::UUID", [sourceId]);
      await db.query("UPDATE public.map_canvases SET status = 'published', is_active = true WHERE id = $1::UUID", [clone.canvas_id]);
      await assert.rejects(db.query("UPDATE public.map_canvases SET presentation = $2::JSONB WHERE id = $1::UUID",
        [clone.canvas_id, JSON.stringify(DEFAULT_MAP_PRESENTATION_V1)]), (error: { code?: string }) => error.code === "55000");
      await db.exec("SET ROLE anon");
      try {
        const active = await db.query<{ layout: { id: string; presentation: MapPresentationV1 } }>(
          "SELECT public.get_active_map_layout_with_presentation_v1() AS layout",
        );
        assert.equal(active.rows[0].layout.id, clone.canvas_id);
        assert.deepEqual(active.rows[0].layout.presentation, presentation);
        assert.deepEqual(Object.keys(active.rows[0].layout.presentation).sort(), ["public", "version"]);
      } finally { await db.exec("RESET ROLE"); }

      await db.query("UPDATE public.map_canvases SET is_active = false WHERE id = $1::UUID", [clone.canvas_id]);
      await db.query("UPDATE public.map_canvases SET is_active = true WHERE id = $1::UUID", [sourceId]);
      await db.exec("SET ROLE anon");
      try {
        const previous = await db.query<{ layout: { id: string; presentation: MapPresentationV1; alignment: CampusAlignmentV1 } }>(
          "SELECT public.get_active_map_layout_with_presentation_v1() AS layout",
        );
        assert.equal(previous.rows[0].layout.id, sourceId);
        // Legacy stored defaults may omit layer_order; restore the original payload exactly.
        assert.deepEqual(previous.rows[0].layout.presentation, original.rows[0].presentation);
        assert.deepEqual(previous.rows[0].layout.alignment, base);
      } finally { await db.exec("RESET ROLE"); }
    });

    await t.test("Cycle 11 can be safely replayed without replacing stored alignment", async () => {
      await db.exec(migration);
      const read = await db.query<{ alignment: CampusAlignmentV1 }>(
        "SELECT alignment FROM public.map_canvases WHERE id = $1::UUID", [sourceId],
      );
      assert.deepEqual(read.rows[0].alignment, base);
    });
  } finally {
    await db.close();
  }
});
