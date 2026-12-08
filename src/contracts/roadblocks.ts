import type { CampRoadblock } from "./runtimeOperations";
import { edgeLength, withinCamp } from "../features/network/graph";
import type { Coordinate } from "../features/network/types";

export type RoadblockInput = Omit<CampRoadblock, "id" | "revision" | "createdBy" | "createdByName" | "createdAt" | "updatedByName" | "updatedAt">;
const reasons = new Set(["ceremony", "motorcade", "tactical", "maintenance"]);

/** New path closures are explicit; old circular records remain readable. */
export function parseRoadblockPath(body: Record<string, unknown>): Pick<RoadblockInput, "edgeId" | "path"> {
  if (body.edgeId === undefined && body.path === undefined) return {};
  if (typeof body.edgeId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(body.edgeId)
    || !Array.isArray(body.path) || body.path.length < 2 || body.path.length > 1000
    || !body.path.every(point => Array.isArray(point) && point.length === 2 && point.every(n => typeof n === "number" && Number.isFinite(n)) && withinCamp(point as Coordinate))
    || edgeLength(body.path as Coordinate[]) < 0.05) throw new Error("Select a mapped road or pedestrian path for this roadblock.");
  return { edgeId: body.edgeId, path: (body.path as Coordinate[]).map(point => [...point]) };
}

/** The editor and HTTP boundary share geographic and expiry limits. */
export function parseRoadblockInput(value: unknown, now = Date.now()): RoadblockInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Enter the roadblock details.");
  const body = value as Record<string, unknown>;
  const text = (key: string, max: number, required = true) => {
    const value = body[key];
    if (typeof value !== "string" || value.length > max || (required && !value.trim())) throw new Error(`Enter a valid ${key}.`);
    return value.trim();
  };
  const title = text("title", 120), locationName = text("locationName", 160), description = text("description", 1000, false);
  if (typeof body.reason !== "string" || !reasons.has(body.reason)) throw new Error("Choose a roadblock reason.");
  const center = body.center;
  if (!Array.isArray(center) || center.length !== 2 || !center.every(n => typeof n === "number" && Number.isFinite(n)) || !withinCamp([center[1], center[0]])) throw new Error("Place the roadblock inside Camp Crame.");
  if (typeof body.radiusMeters !== "number" || !Number.isFinite(body.radiusMeters) || body.radiusMeters < 5 || body.radiusMeters > 200) throw new Error("Use a radius between 5 and 200 metres.");
  if (typeof body.isActive !== "boolean") throw new Error("Choose whether the roadblock is active.");
  const start = typeof body.startsAt === "string" ? Date.parse(body.startsAt) : NaN;
  const end = typeof body.expiresAt === "string" ? Date.parse(body.expiresAt) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 7 * 86400_000 || (body.isActive && (end <= now || start > now + 7 * 86400_000))) throw new Error("Set an expiry after the start, within seven days. Active roadblocks cannot already be expired.");
  return { title, locationName, description, reason: body.reason as CampRoadblock["reason"], center: [center[0], center[1]], radiusMeters: body.radiusMeters, isActive: body.isActive, startsAt: new Date(start).toISOString(), expiresAt: new Date(end).toISOString(), ...parseRoadblockPath(body) };
}
