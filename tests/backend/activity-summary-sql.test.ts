import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

test("daily summaries count all retained Activity Stream events within exact Philippine-day boundaries", async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE public.alerts(kind text, severity text, created_at timestamptz, retention_until timestamptz DEFAULT now()+interval '1 day');
      ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON public.alerts TO service_role;
      INSERT INTO public.alerts(kind,severity,created_at) SELECT 'checkin','info','2026-11-07T16:00:00Z'::timestamptz+g*interval '1 second' FROM generate_series(0,100) g;
      INSERT INTO public.alerts(kind,severity,created_at) VALUES
        ('exit','info','2026-11-08T01:00:00Z'),('checkout','warning','2026-11-08T02:00:00Z'),
        ('geofence','info','2026-11-08T03:00:00Z'),('restricted','warning','2026-11-08T04:00:00Z'),
        ('system','warning','2026-11-08T05:00:00Z'),('session_expired','warning','2026-11-08T06:00:00Z'),
        ('system','info','2026-11-08T07:00:00Z'),(NULL,'warning','2026-11-08T08:00:00Z'),
        ('checkin','info','2026-11-07T15:59:59.999Z'),('checkin','info','2026-11-08T16:00:00Z');
      INSERT INTO public.alerts VALUES('checkin','info','2026-11-08T01:00:00Z',now()-interval '1 second');`);
    const directory = new URL("../../supabase/migrations/", import.meta.url);
    const filename = readdirSync(directory).find(name => name.endsWith("_activity_reporting_summary.sql"));
    assert.ok(filename);
    await db.exec(readFileSync(new URL(filename, directory), "utf8"));
    await db.exec("SET ROLE service_role");
    const summary = (await db.query<{ data: unknown }>("SELECT public.get_admin_activity_summary_v1('2026-11-08') AS data")).rows[0].data;
    assert.deepEqual(summary, { day: "2026-11-08", total: 109, checkins: 101, checkouts: 2, safety: 4 });
    assert.deepEqual((await db.query<{ data: unknown }>("SELECT public.get_admin_activity_summary_v1('2026-10-01') AS data")).rows[0].data, { day: "2026-10-01", total: 0, checkins: 0, checkouts: 0, safety: 0 });
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`RESET ROLE; SET ROLE ${role}`);
      await assert.rejects(db.query("SELECT public.get_admin_activity_summary_v1('2026-11-08')"), /permission denied/);
    }
  } finally { await db.close(); }
});
