import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/contracts/database.types";

export const ROADBLOCK_ADMIN = "11111111-1111-4111-8111-111111111111";
export const roadblockMigration = readFileSync(new URL("../../supabase/migrations/20261105045152_saved_tactical_roadblocks.sql", import.meta.url), "utf8");
const pathColumns = readFileSync(new URL("../../supabase/migrations/20261107090000_roadblock_path_detours.sql", import.meta.url), "utf8").split("-- Routing uses persisted")[0];

/** A real isolated PostgreSQL engine behind a minimal PostgREST transport fixture. */
export async function roadblockDatabase(dataDir?: string) {
  const db = new PGlite(dataDir);
  await db.waitReady;
  const existing = await db.query("SELECT to_regclass('public.camp_roadblocks') AS name");
  if (!(existing.rows[0] as { name: string | null }).name) await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; ${roadblockMigration} ${pathColumns}`);
  const columns = await db.query("SELECT column_name FROM information_schema.columns WHERE table_name='camp_roadblocks' AND column_name='created_by_name'");
  if (!columns.rows.length) await db.exec("ALTER TABLE public.camp_roadblocks ADD COLUMN created_by_name text NOT NULL DEFAULT 'Staff member', ADD COLUMN updated_by_name text NOT NULL DEFAULT 'Staff member'");
  const client = createClient<Database>("https://fixture.invalid", "fixture-service", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") return Response.json({ id: new Headers(init?.headers).get("authorization")?.includes("officer") ? "22222222-2222-4222-8222-222222222222" : ROADBLOCK_ADMIN, aud: "authenticated", role: "authenticated", app_metadata: { role: new Headers(init?.headers).get("authorization") === "Bearer fixture-admin" ? "admin" : new Headers(init?.headers).get("authorization")?.includes("officer") ? "gate_officer" : "civilian" }, user_metadata: {}, created_at: new Date().toISOString() });
    if (url.pathname !== "/rest/v1/camp_roadblocks") throw new Error("Unexpected fixture request");
    const method = init?.method ?? "GET", values = init?.body ? JSON.parse(String(init.body)) : {};
    const keys = Object.keys(values);
    if (keys.some(key => !["created_by_name", "updated_by_name", "path_edge_id", "path_coordinates", "id", "title", "reason", "location_name", "description", "latitude", "longitude", "radius_meters", "is_active", "starts_at", "expires_at", "revision", "created_by", "updated_by", "updated_at"].includes(key))) throw new Error("Unexpected roadblock column");
    const params: unknown[] = [], filters: string[] = [];
    for (const column of ["id", "revision", "created_by"]) { const value = url.searchParams.get(column); if (value?.startsWith("eq.")) { params.push(value.slice(3)); filters.push(`${column}=$${params.length}`); } }
    try {
      let result;
      const columns = keys.map(key => key === "path_coordinates" && values[key] !== null ? JSON.stringify(values[key]) : values[key]);
      if (method === "POST") result = await db.query(`INSERT INTO public.camp_roadblocks (${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")}) RETURNING *`, columns);
      else if (method === "PATCH") result = await db.query(`UPDATE public.camp_roadblocks SET ${keys.map((key, i) => `${key}=$${params.length + i + 1}`).join(",")} ${filters.length ? `WHERE ${filters.join(" AND ")}` : ""} RETURNING *`, [...params, ...columns]);
      else result = await db.query(`SELECT * FROM public.camp_roadblocks ${filters.length ? `WHERE ${filters.join(" AND ")}` : ""} ORDER BY updated_at DESC`, params);
      const single = new Headers(init?.headers).get("accept")?.includes("vnd.pgrst.object");
      return Response.json(single ? result.rows[0] ?? null : result.rows);
    } catch { return Response.json({ code: "23514", message: "Fixture database constraint rejected the write." }, { status: 400 }); }
  } } });
  return { db, client };
}
