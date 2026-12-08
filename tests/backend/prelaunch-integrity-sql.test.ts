import assert from "node:assert/strict";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { actorClaims, hardeningMigration, HASH, OTHER, OWNER, prelaunchSchema, productionFunction, QR, seedVisit, VISIT } from "../fixtures/prelaunchDatabase";

test("production hardening preserves verified admission, photo retakes, monotonic GPS and cleanup progress", async t => {
  const db = new PGlite();
  try {
    await db.exec(prelaunchSchema());
    await db.exec(productionFunction("20260826010109_cycle_8_two_app_roles.sql", "private.campnavi_is_session_actor"));
    await db.exec(productionFunction("20260820100000_cycle_6_live_operations_privacy.sql", "public.check_out_live_session_v1"));
    await db.exec(hardeningMigration);
    await db.exec(seedVisit());
    const asOwner = async (id = OWNER) => {
      await db.exec("SET SESSION AUTHORIZATION postgres");
      await db.query("SELECT set_config('request.jwt.claims',$1,false)", [actorClaims(id)]);
      await db.exec("SET SESSION AUTHORIZATION authenticated");
    };
    const start = (qr: string | null = QR) => db.query("SELECT public.start_live_session_v1('live_fixture',$1,'Fixture visitor','civilian','GATE_BONI_2',14.61,121.05,7200,$2::uuid,$3)", [OWNER, qr, HASH]);
    const record = (kind: string | null, size = 3) => db.query("SELECT public.record_visitor_media_v1($1::uuid,$2,$3,'image/jpeg',$4)", [VISIT, kind, `${OWNER}/${VISIT}/${kind}.jpg`, size]);
    const upload = (kind: string, id = OWNER, suffix = "") => db.query("INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('visitor-verification',$1,'{\"mimetype\":\"image/jpeg\",\"size\":3}')", [`${id}/${VISIT}/${kind}.jpg${suffix}`]);

    await t.test("direct RPC callers cannot skip QR, submission, real objects or object metadata checks", async () => {
      await asOwner();
      await assert.rejects(start(null), /QR_TOKEN_REQUIRED/);
      await assert.rejects(start(), /VISITOR_VISIT_INCOMPLETE/);
      await assert.rejects(record("id_front"), /VISITOR_MEDIA_OBJECT_REQUIRED/);
      await assert.rejects(record(null), /INVALID_VISITOR_MEDIA_KIND/);
      await upload("id_front");
      await assert.rejects(record("id_front", 5), /VISITOR_MEDIA_OBJECT_REQUIRED/);
      await record("id_front");
      await assert.rejects(db.query("SELECT public.submit_visitor_visit_v1($1)", [VISIT]), /VISITOR_VISIT_INCOMPLETE/);
      await assert.rejects(upload("id_back", OWNER, "/extra"), /row-level security/);
      await assert.rejects(upload("id_back", OTHER), /row-level security/);
      await asOwner(OTHER);
      await assert.rejects(db.query("SELECT public.submit_visitor_visit_v1($1)", [VISIT]), /VISITOR_VISIT_OWNER_REQUIRED/);
      await asOwner();
    });

    await t.test("draft-only retakes work; submitted evidence cannot be deleted or overwritten", async () => {
      await db.query("DELETE FROM storage.objects WHERE name=$1", [`${OWNER}/${VISIT}/id_front.jpg`]);
      await upload("id_front");
      await record("id_front");
      for (const kind of ["id_back", "current_photo"]) { await upload(kind); await record(kind); }
      await db.query("SELECT public.submit_visitor_visit_v1($1)", [VISIT]);
      assert.equal((await db.query("DELETE FROM storage.objects RETURNING name")).rows.length, 0);
      await assert.rejects(upload("id_front"), /row-level security|duplicate key/);
      await start();
      await db.query("SELECT public.activate_visitor_visit_v1($1,'live_fixture',10,'Fixture office',NULL)", [VISIT]);
      await db.exec("SET SESSION AUTHORIZATION postgres");
      const row = (await db.query<{ visitor_visit_id: string }>("SELECT visitor_visit_id FROM public.active_sessions")).rows[0];
      assert.equal(row.visitor_visit_id, VISIT);
    });

    await t.test("stationary newer fixes advance ordering without history; stale/equal fixes mutate nothing", async () => {
      await asOwner(OTHER);
      await assert.rejects(db.query("SELECT public.record_live_location_v1('live_fixture',NULL,14.63,121.05,now())"), /SESSION_OWNER_REQUIRED/);
      await assert.rejects(db.query("SELECT public.check_out_live_session_v1('live_fixture',NULL,'client_exit')"), /SESSION_OWNER_REQUIRED/);
      await db.exec("SET SESSION AUTHORIZATION postgres");
      await db.exec("UPDATE public.active_sessions SET last_location_at=now()-interval '1 minute'");
      await asOwner();
      const send = (lat: number, seconds: number) => db.query<{ result: { stored_location: boolean; alerts: unknown[] } }>(
        "SELECT public.record_live_location_v1('live_fixture',$1,$2,121.05,now()+($3||' seconds')::interval) AS result", [OWNER, lat, seconds]);
      const first = (await send(14.61, -10)).rows[0].result;
      assert.equal(first.stored_location, false);
      await db.exec("SET SESSION AUTHORIZATION postgres");
      const before = (await db.query<{ last_location_at: string }>("SELECT * FROM public.active_sessions")).rows[0];
      const logs = (await db.query("SELECT * FROM public.location_logs")).rows;
      const alerts = (await db.query("SELECT * FROM public.alerts")).rows;
      await asOwner();
      for (const seconds of [-20, -10]) {
        // Reuse the exact accepted timestamp for equality; query now() is transaction-local otherwise.
        const captured = seconds === -10 ? before.last_location_at : new Date(Date.now() - 20_000).toISOString();
        const result = await db.query<{ result: { stored_location: boolean; alerts: unknown[] } }>(
          "SELECT public.record_live_location_v1('live_fixture',$1,14.63,121.05,$2) AS result", [OWNER, captured]);
        assert.equal(result.rows[0].result.stored_location, false);
        assert.deepEqual(result.rows[0].result.alerts, []);
      }
      await db.exec("SET SESSION AUTHORIZATION postgres");
      assert.deepEqual((await db.query("SELECT * FROM public.active_sessions")).rows[0], before);
      assert.deepEqual((await db.query("SELECT * FROM public.location_logs")).rows, logs);
      assert.deepEqual((await db.query("SELECT * FROM public.alerts")).rows, alerts);
      await asOwner();
      assert.equal((await send(14.6102, 0)).rows[0].result.stored_location, true);
    });

    await t.test("a referenced expired QR no longer rolls back independent cleanup", async () => {
      await db.exec("SET SESSION AUTHORIZATION postgres");
      await db.exec("UPDATE public.live_qr_challenges SET retention_until=now()-interval '1 day',expires_at=now()-interval '1 hour'; INSERT INTO public.location_logs(id,retention_until) VALUES('expired-independent',now()-interval '1 day')");
      await db.query("SELECT public.cleanup_live_data_v1(NULL,100)");
      assert.equal((await db.query("SELECT id FROM public.location_logs WHERE id='expired-independent'")).rows.length, 0);
      assert.equal((await db.query("SELECT token_id FROM public.live_qr_challenges")).rows.length, 1);
      await db.exec("DELETE FROM public.visitor_media; DELETE FROM public.visitor_visits");
      await db.query("SELECT public.cleanup_live_data_v1(NULL,100)");
      assert.equal((await db.query("SELECT token_id FROM public.live_qr_challenges")).rows.length, 0);
    });
  } finally { await db.close(); }
});
