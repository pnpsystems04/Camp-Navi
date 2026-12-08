import type { Express, RequestHandler, Response } from "express";
import type { AuthenticatedRequest } from "./auth";
import { parseRoadblockInput } from "../src/contracts/roadblocks";
import type { CampRoadblock } from "../src/contracts/runtimeOperations";
import { isRoadblockActiveAt } from "../src/features/navigation/civilianOperations";
import { RoadblockFailure, type RoadblockStore } from "./roadblocks";
import type { ServerLogger } from "./logging";

export function registerRoadblockRoutes(app: Express, store: RoadblockStore | undefined, adminOnly: RequestHandler, logger: ServerLogger, onChanged?: (roadblocks: CampRoadblock[]) => void) {
  function actorOptions(request: AuthenticatedRequest) {
    return { ownOnly: !request.auth!.isAdmin, name: String(request.auth!.user.user_metadata?.full_name || "Staff member").slice(0,100) };
  }
  function storage() { if (!store) throw new RoadblockFailure(503, "ROADBLOCKS_UNAVAILABLE", "Saved roadblocks are unavailable. Ask the administrator to check the database setup."); return store; }
  function fail(response: Response, error: unknown) {
    if (error instanceof RoadblockFailure) return response.status(error.status).json({ code: error.code, message: error.message });
    logger.error("roadblock_operation_failed", { error });
    return response.status(503).json({ code: "ROADBLOCKS_UNAVAILABLE", message: "Unable to confirm the roadblock operation. Reload before retrying." });
  }
  app.get("/api/public/roadblocks", async (_request, response) => {
    response.setHeader("Cache-Control", "no-store");
    try { return response.json({ asOf: new Date().toISOString(), roadblocks: (await storage().list()).filter(block => isRoadblockActiveAt(block, Date.now())).map(({ createdBy: _id, createdByName: _name, updatedByName: _editor, ...block }) => block) }); }
    catch (error) { return fail(response, error); }
  });
  app.get("/api/admin/roadblocks", adminOnly, async (_request, response) => {
    response.setHeader("Cache-Control", "no-store");
    try { return response.json({ roadblocks: await storage().list() }); } catch (error) { return fail(response, error); }
  });
  const save: RequestHandler = async (request: AuthenticatedRequest, response) => {
    response.setHeader("Cache-Control", "no-store");
    try {
      let input;
      try { input = parseRoadblockInput(request.body); } catch (error) { throw new RoadblockFailure(400, "INVALID_REQUEST", (error as Error).message); }
      const id = request.params.id;
      if (id && (!/^roadblock-[a-zA-Z0-9-]{1,100}$/.test(id) || !Number.isSafeInteger(request.body.revision) || request.body.revision < 1)) throw new RoadblockFailure(400, "INVALID_REQUEST", "Reload the roadblock before editing it.");
      if (id && !request.auth!.isAdmin) {
        const existing = (await storage().list()).find(block => block.id === id);
        if (!existing || existing.createdBy !== request.auth!.user.id) throw new RoadblockFailure(403, "ROADBLOCK_OWNER_REQUIRED", "You can change only roadblocks you created.");
      }
      const saved = await storage().save(input, request.auth!.user.id, id, id ? request.body.revision : undefined, actorOptions(request));
      logger.info("admin_roadblock_saved", { id: saved.id, active: saved.isActive, revision: saved.revision });
      void storage().list().then(all => onChanged?.(all)).catch(error => logger.error("roadblock_broadcast_failed", { error }));
      return response.status(id ? 200 : 201).json({ roadblock: saved });
    } catch (error) { return fail(response, error); }
  };
  app.post("/api/admin/roadblocks", adminOnly, save);
  app.put("/api/admin/roadblocks/:id", adminOnly, save);
  app.post("/api/admin/roadblocks/:id/toggle", adminOnly, async (request: AuthenticatedRequest, response) => {
    response.setHeader("Cache-Control", "no-store");
    try {
      if (typeof request.body?.active !== "boolean") throw new RoadblockFailure(400, "INVALID_REQUEST", "Specify whether the roadblock is active.");
      await storage().toggle(request.params.id, request.body.active, request.auth!.user.id, actorOptions(request));
      const roadblocks = await storage().list(); onChanged?.(roadblocks);
      return response.json({ success: true, roadblocks });
    } catch (error) { return fail(response, error); }
  });
}
