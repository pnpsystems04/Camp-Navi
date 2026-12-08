import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../src/contracts/database.types";
import type { CampRoadblock } from "../src/contracts/runtimeOperations";
import type { RoadblockInput } from "../src/contracts/roadblocks";

export interface RoadblockActorOptions { ownOnly?: boolean; name?: string }
export interface RoadblockStore {
  list(): Promise<CampRoadblock[]>;
  save(input: RoadblockInput, actor: string, id?: string, revision?: number, options?: RoadblockActorOptions): Promise<CampRoadblock>;
  toggle(id: string, active: boolean, actor: string, options?: RoadblockActorOptions): Promise<CampRoadblock>;
}
export class RoadblockFailure extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
type Row = Database["public"]["Tables"]["camp_roadblocks"]["Row"];
function project(row: Row): CampRoadblock {
  return { createdBy: row.created_by, createdByName: row.created_by_name || "Staff member", createdAt: row.created_at, updatedByName: row.updated_by_name || "Staff member", updatedAt: row.updated_at, id: row.id, revision: row.revision, title: row.title, reason: row.reason as CampRoadblock["reason"], locationName: row.location_name, description: row.description,
    ...(row.path_edge_id && row.path_coordinates ? { edgeId: row.path_edge_id, path: row.path_coordinates as [number, number][] } : {}),
    center: [row.latitude, row.longitude], radiusMeters: row.radius_meters, isActive: row.is_active, startsAt: row.starts_at, expiresAt: row.expires_at };
}
function unavailable(): never { throw new RoadblockFailure(503, "ROADBLOCKS_UNAVAILABLE", "Saved roadblocks are unavailable. Check the database migration and connection, then reload."); }

/** No memory fallback: a successful save must have a confirmed database row. */
export function createRoadblockStore(db: SupabaseClient<Database>): RoadblockStore {
  const list = async () => {
    const { data, error } = await db.from("camp_roadblocks").select("*").order("updated_at", { ascending: false });
    if (error || !data) return unavailable();
    return data.map(project);
  };
  const save: RoadblockStore["save"] = async (input, actor, id, revision, options = {}) => {
    const values = { path_edge_id: input.edgeId ?? null, path_coordinates: input.path ?? null, title: input.title, reason: input.reason, location_name: input.locationName, description: input.description, latitude: input.center[0], longitude: input.center[1],
      radius_meters: input.radiusMeters, is_active: input.isActive, starts_at: input.startsAt, expires_at: input.expiresAt, updated_by: actor, updated_by_name: options.name || "Staff member", updated_at: new Date().toISOString() };
    let update = db.from("camp_roadblocks").update({ ...values, revision: revision! + 1 }).eq("id", id ?? "").eq("revision", revision ?? 0);
    if (options.ownOnly) update = update.eq("created_by", actor);
    const result = id ? await update.select("*").maybeSingle()
      : await db.from("camp_roadblocks").insert({ ...values, id: `roadblock-${randomUUID()}`, created_by: actor, created_by_name: options.name || "Staff member" }).select("*").single();
    if (result.error) return unavailable();
    if (!result.data) throw new RoadblockFailure(409, "ROADBLOCK_CHANGED", "This roadblock changed in another window. Reload before saving again.");
    return project(result.data);
  };
  return { list, save, async toggle(id, active, actor, options = {}) {
    const { data, error } = await db.from("camp_roadblocks").select("*").eq("id", id).maybeSingle();
    if (error) return unavailable();
    if (!data) throw new RoadblockFailure(404, "NOT_FOUND", "Roadblock not found.");
    if (options.ownOnly && data.created_by !== actor) throw new RoadblockFailure(403, "ROADBLOCK_OWNER_REQUIRED", "You can change only roadblocks you created.");
    const input = project(data);
    if (active && Date.parse(input.expiresAt) <= Date.now()) throw new RoadblockFailure(400, "INVALID_REQUEST", "Edit the expiry before activating this roadblock.");
    return save({ ...input, isActive: active }, actor, id, data.revision, options);
  } };
}
