import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { createCrameCampusNetwork } from "../../src/features/network/crameCampusNetwork";

test("PostgreSQL travel permissions preserve walking legacy data and exclude vehicles from both monument crossings", async () => {
  const db = new PGlite();
  try {
    // Exercise the new permission validator and filter independently of the existing PostGIS geometry validator.
    await db.exec("CREATE SCHEMA camp_navigation; CREATE FUNCTION camp_navigation.assert_network(jsonb) RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN; END $$;");
    const sql = readFileSync(new URL("../../supabase/migrations/20261107073000_navigation_travel_modes.sql", import.meta.url), "utf8");
    await db.exec(sql.slice(0, sql.indexOf("CREATE FUNCTION public.calculate_navigation_route_v2(")));
    const campus = createCrameCampusNetwork();
    await db.query("SELECT camp_navigation.assert_network($1::jsonb)", [JSON.stringify(campus)]);
    const result = await db.query<{ graph: typeof campus }>("SELECT camp_navigation.for_travel_mode($1::jsonb,'vehicle') AS graph", [JSON.stringify(campus)]);
    assert.ok(result.rows[0].graph.edges.length > 0);
    assert.ok(result.rows[0].graph.edges.every(edge => edge.pathType === "road" && edge.modes?.includes("vehicle")));
    assert.ok(!result.rows[0].graph.edges.some(edge => edge.name?.includes("Monument ·")));
    const legacy = { ...campus, edges: [{ ...campus.edges[0], modes: undefined, pathType: undefined }] };
    const filtered = await db.query<{ graph: typeof campus }>("SELECT camp_navigation.for_travel_mode($1::jsonb,'vehicle') AS graph", [JSON.stringify(legacy)]);
    assert.deepEqual(filtered.rows[0].graph.edges, []);
    for (const modes of [[], ["fly"], ["walk", "walk"], null, "walk", ["vehicle"]]) {
      const invalid = { ...campus, edges: [{ ...campus.edges[0], pathType: "crossing", modes }] };
      await assert.rejects(db.query("SELECT camp_navigation.assert_network($1::jsonb)", [JSON.stringify(invalid)]), /INVALID_TRAVEL_PERMISSIONS/);
    }
  } finally { await db.close(); }
});
