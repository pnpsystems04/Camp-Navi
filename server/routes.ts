import fs from "node:fs";
import path from "node:path";
import type { Express, Request, RequestHandler, Response } from "express";
import type { AuthContext, AuthenticatedRequest } from "./auth";
import { isLatitude, isLongitude } from "./geofence";
import {
  getCorrelationContext,
  withSessionCorrelation,
  type ServerLogger,
} from "./logging";
import { isJsonRecord, isUuid, sendOperationalError } from "./operationErrors";
import type { RuntimeRepository } from "./runtimeRepository";
import {
  hashLiveQrPayload,
  issueLiveQrPayload,
  parseLivePageLimit,
  verifyLiveQrPayload,
} from "./liveOperations";
import { createNavigationSessionId, isSafeIdentifier, sanitizeDisplayName } from "./websocketProtocol";
import type { CampRoadblock } from "../src/contracts/runtimeOperations";
import type { RoadblockStore } from "./roadblocks";
import { registerRoadblockRoutes } from "./roadblockRoutes";
import { activityDayBounds } from "../src/contracts/activityHistory";

export interface OperationalRoutesDependencies {
  app: Express;
  repository: RuntimeRepository;
  logger: ServerLogger;
  liveQrSigningSecret: string;
  adminOnly: RequestHandler;
  staffOnly?: RequestHandler;
  authenticatedOnly: RequestHandler;
  requireDevelopmentOperations: RequestHandler;
  onLiveFeedChanged: () => Promise<void>;
  onRoadblocksChanged?: (roadblocks: CampRoadblock[]) => void;
  roadblocks?: RoadblockStore;
  schemaPath?: string;
}

function requestAuth(request: AuthenticatedRequest): AuthContext {
  if (!request.auth) throw new Error("AUTH_REQUIRED");
  return request.auth;
}

function operationalFailure(
  response: Response,
  error: unknown,
  request: Request,
  logger: ServerLogger,
) {
  return sendOperationalError(response, error, logger, getCorrelationContext(request));
}

async function applyAlertAction(
  repository: RuntimeRepository,
  response: Response,
  action: "acknowledge" | "assign" | "assistance" | "resolve",
  alertId: string,
  body: Record<string, unknown>,
  onLiveFeedChanged: () => Promise<void>,
) {
  if (!isSafeIdentifier(alertId, 160)) {
    return response.status(400).json({ code: "INVALID_REQUEST", message: "Invalid alert ID." });
  }
  const result = await repository.applyAlertAction(action, alertId, body);
  void onLiveFeedChanged();
  return response.json(result);
}

/** Registers the versioned live-operation and compatibility HTTP endpoints. */
export function registerOperationalRoutes({
  app,
  repository,
  logger,
  liveQrSigningSecret,
  adminOnly,
  staffOnly = adminOnly,
  authenticatedOnly,
  requireDevelopmentOperations,
  onLiveFeedChanged,
  onRoadblocksChanged,
  roadblocks,
  schemaPath = path.join(process.cwd(), "supabase", "schema.sql"),
}: OperationalRoutesDependencies): void {
  app.get("/api/live/visitor-session", authenticatedOnly, async (request: AuthenticatedRequest, response) => {
    response.setHeader("Cache-Control", "no-store");
    const auth = requestAuth(request);
    if (auth.role !== "civilian") {
      return response.status(403).json({ code: "CIVILIAN_REQUIRED", message: "A civilian session is required." });
    }
    try {
      return response.json({ activation: await repository.recoverVisitorSession(auth.user.id) });
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });

  app.get("/api/db-schema", adminOnly, requireDevelopmentOperations, (_request, response) => {
    response.header("Content-Type", "text/plain");
    try {
      response.send(fs.readFileSync(schemaPath, "utf8"));
    } catch {
      response.status(404).send("Schema documentation is unavailable.");
    }
  });

  app.get("/api/public/facility-congestion", async (request, response) => {
    try {
      const congestion = await repository.getFacilityCongestion();
      return response.json(congestion);
    } catch (error) {
      logger.error("facility_congestion_failed", { ...getCorrelationContext(request), error });
      return response.status(500).json({ code: "INTERNAL_ERROR", message: "Unable to load facility congestion." });
    }
  });

  registerRoadblockRoutes(app, roadblocks, staffOnly, logger, onRoadblocksChanged);

  app.get("/api/config", async (request, response) => {
    try {
      return response.json(await repository.getConfig());
    } catch (error) {
      logger.warn("runtime_config_fallback", { ...getCorrelationContext(request), error });
      return response.json(repository.getFallbackConfig());
    }
  });

  app.get("/api/sessions", staffOnly, async (request, response) => {
    try {
      return response.json(await repository.getActiveSessions());
    } catch (error) {
      logger.error("legacy_sessions_load_failed", { ...getCorrelationContext(request), error });
      return response.status(500).json({ code: "INTERNAL_ERROR", message: "Unable to load sessions." });
    }
  });

  app.get("/api/logs", staffOnly, async (request, response) => {
    try {
      return response.json(await repository.getLocationLogs(200));
    } catch (error) {
      logger.error("legacy_location_logs_load_failed", { ...getCorrelationContext(request), error });
      return response.status(500).json({ code: "INTERNAL_ERROR", message: "Unable to load location logs." });
    }
  });

  app.get("/api/alerts", staffOnly, async (request, response) => {
    try {
      return response.json(await repository.getRecentAlerts(200));
    } catch (error) {
      logger.error("legacy_alerts_load_failed", { ...getCorrelationContext(request), error });
      return response.status(500).json({ code: "INTERNAL_ERROR", message: "Unable to load alerts." });
    }
  });

  app.get("/api/analytics", staffOnly, async (request, response) => {
    try {
      return response.json(await repository.getAnalytics());
    } catch (error) {
      logger.error("legacy_analytics_load_failed", { ...getCorrelationContext(request), error });
      return response.status(500).json({ code: "INTERNAL_ERROR", message: "Unable to load analytics." });
    }
  });

  // The generic civilian-access QR is issued to an authenticated administrator.
  // The resolved entrance stays inside the signed payload for routing and audit
  // integrity; the user-facing QR does not require a gate-specific label.
  app.get("/api/qr-payload", staffOnly, async (request, response) => {
    try {
      const gate = await repository.getDefaultGate();
      const issued = issueLiveQrPayload(liveQrSigningSecret, gate.code);
      await repository.storeQrChallenge(issued);
      logger.info("live_qr_issued", { ...getCorrelationContext(request), gateCode: gate.code });
      return response.json({
        contractVersion: 1,
        accessType: "civilian",
        tokenId: issued.tokenId,
        issuedAt: issued.issuedAt,
        expiresAt: issued.expiresAt,
        // The signed payload is carried in the fragment so ordinary proxy
        // request logs do not receive the raw QR token.
        scanUrl: `/scan#token=${encodeURIComponent(issued.token)}`,
      });
    } catch (error) {
      logger.error("live_qr_issue_failed", { ...getCorrelationContext(request), error });
      return response.status(500).json({ code: "INTERNAL_ERROR", message: "Unable to issue a civilian access QR code." });
    }
  });

  // Legacy gate-specific endpoint retained for existing gate-terminal clients.
  // New clients should use /api/qr-payload so civilian access stays general.
  app.get("/api/qr-payload/:gateCode", staffOnly, async (request, response) => {
    const gateCode = request.params.gateCode;
    if (!isSafeIdentifier(gateCode, 80)) {
      return response.status(400).json({ code: "INVALID_REQUEST", message: "Invalid gate code." });
    }
    try {
      const gate = await repository.findGateByCode(gateCode);
      if (!gate) return response.status(404).json({ error: "Invalid Gate Code" });
      const issued = issueLiveQrPayload(liveQrSigningSecret, gate.code);
      await repository.storeQrChallenge(issued);
      logger.info("live_qr_issued", { ...getCorrelationContext(request), gateCode: gate.code });
      return response.json({
        contractVersion: 1,
        payload: issued.token,
        tokenId: issued.tokenId,
        gate,
        issuedAt: issued.issuedAt,
        expiresAt: issued.expiresAt,
        // The signed payload is carried in the fragment so ordinary proxy
        // request logs do not receive the raw QR token.
        scanUrl: `/scan#token=${encodeURIComponent(issued.token)}`,
      });
    } catch (error) {
      logger.error("live_qr_issue_failed", { ...getCorrelationContext(request), gateCode, error });
      return response.status(500).json({ code: "INTERNAL_ERROR", message: "Unable to issue a check-in challenge." });
    }
  });

  app.post("/api/live/sessions/check-in", authenticatedOnly, async (request, response) => {
    try {
      const auth = requestAuth(request as AuthenticatedRequest);
      if (auth.role !== "civilian") {
        return response.status(403).json({ code: "CIVILIAN_REQUIRED", message: "Administrator accounts cannot create civilian visits." });
      }
      const body = isJsonRecord(request.body) ? request.body : {};
      const qrPayload = body.qrPayload;
      if (typeof qrPayload !== "string") {
        return response.status(400).json({ code: "QR_TOKEN_REQUIRED", message: "A signed QR payload is required." });
      }
      const claims = verifyLiveQrPayload(liveQrSigningSecret, qrPayload);
      if (!claims) {
        return response.status(400).json({ code: "QR_TOKEN_INVALID", message: "The QR payload is invalid or expired." });
      }
      if (body.userType !== undefined && body.userType !== "civilian") {
        return response.status(400).json({ code: "INVALID_USER_TYPE", message: "Only civilian visits are supported." });
      }
      const userType = "civilian" as const;
      const fallbackName = auth.user.email?.split("@", 1)[0] || `Visitor ${auth.user.id.slice(0, 8)}`;
      const latitude = body.latitude;
      const longitude = body.longitude;
      let checkInLatitude: number | null = null;
      let checkInLongitude: number | null = null;
      if (latitude !== undefined) {
        if (!isLatitude(latitude)) {
          return response.status(400).json({ code: "INVALID_LATITUDE", message: "Valid latitude is required." });
        }
        checkInLatitude = latitude;
      }
      if (longitude !== undefined) {
        if (!isLongitude(longitude)) {
          return response.status(400).json({ code: "INVALID_LONGITUDE", message: "Valid longitude is required." });
        }
        checkInLongitude = longitude;
      }
      const sessionId = createNavigationSessionId();
      withSessionCorrelation(request, sessionId);
      const result = await repository.startAuthenticatedLiveSession({
        sessionId,
        userId: auth.user.id,
        userName: sanitizeDisplayName(body.userName, fallbackName),
        userType,
        gateCode: claims.gate,
        latitude: checkInLatitude,
        longitude: checkInLongitude,
        qrTokenId: claims.jti,
        qrTokenHash: hashLiveQrPayload(qrPayload),
      });
      void onLiveFeedChanged();
      logger.info("live_session_checked_in", { ...getCorrelationContext(request), gateCode: claims.gate });
      return response.status(201).json(result);
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });

  app.post("/api/live/sessions/:sessionId/location", authenticatedOnly, async (request, response) => {
    const sessionId = request.params.sessionId;
    withSessionCorrelation(request, sessionId);
    try {
      const auth = requestAuth(request as AuthenticatedRequest);
      if (!isSafeIdentifier(sessionId, 120)) {
        return response.status(400).json({ code: "INVALID_SESSION_ID", message: "Invalid session ID." });
      }
      const body = isJsonRecord(request.body) ? request.body : {};
      if (!isLatitude(body.latitude)) {
        return response.status(400).json({ code: "INVALID_LATITUDE", message: "Valid latitude is required." });
      }
      if (!isLongitude(body.longitude)) {
        return response.status(400).json({ code: "INVALID_LONGITUDE", message: "Valid longitude is required." });
      }
      const result = await repository.recordLiveLocationUpdate(sessionId, auth.user.id, body.latitude, body.longitude);
      void onLiveFeedChanged();
      logger.info("live_location_recorded", getCorrelationContext(request));
      return response.json(result);
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });

  app.post("/api/live/sessions/:sessionId/check-out", authenticatedOnly, async (request, response) => {
    const sessionId = request.params.sessionId;
    withSessionCorrelation(request, sessionId);
    try {
      const auth = requestAuth(request as AuthenticatedRequest);
      if (!isSafeIdentifier(sessionId, 120)) {
        return response.status(400).json({ code: "INVALID_SESSION_ID", message: "Invalid session ID." });
      }
      const body = isJsonRecord(request.body) ? request.body : {};
      const reason = typeof body.reason === "string" ? body.reason : "client";
      const result = await repository.checkOutLiveSession(sessionId, auth.user.id, reason);
      void onLiveFeedChanged();
      logger.info("live_session_checked_out", getCorrelationContext(request));
      return response.json(result);
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });

  app.get("/api/live/sessions", staffOnly, async (request, response) => {
    try {
      const status = typeof request.query.status === "string" ? request.query.status : "active";
      const userType = typeof request.query.userType === "string" ? request.query.userType : undefined;
      const connection = typeof request.query.connection === "string" ? request.query.connection : undefined;
      if (!["active", "checked_out", "expired"].includes(status)) {
        return response.status(400).json({ code: "INVALID_REQUEST", message: "Invalid session status filter." });
      }
      if (userType && userType !== "civilian") {
        return response.status(400).json({ code: "INVALID_REQUEST", message: "Invalid user type filter." });
      }
      if (connection && !["fresh", "stale", "offline", "expired"].includes(connection)) {
        return response.status(400).json({ code: "INVALID_REQUEST", message: "Invalid connection filter." });
      }
      const limit = parseLivePageLimit(typeof request.query.limit === "string" ? request.query.limit : undefined);
      return response.json(await repository.getAdminSessionsPage({
        limit,
        cursor: repository.parseCursor(typeof request.query.cursor === "string" ? request.query.cursor : undefined),
        status,
        userType,
        connection,
      }));
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });

  app.get("/api/live/alerts", staffOnly, async (request, response) => {
    try {
      const sessionId = typeof request.query.sessionId === "string" ? request.query.sessionId : undefined;
      if (request.query.sessionId !== undefined && (!sessionId || !isSafeIdentifier(sessionId,120))) {
        return response.status(400).json({code:"INVALID_SESSION_ID",message:"Invalid session ID."});
      }
      const day = typeof request.query.day === "string" ? request.query.day : undefined;
      if (request.query.day !== undefined && day === undefined) throw new Error("INVALID_REQUEST: Choose a valid activity date.");
      if (day !== undefined) activityDayBounds(day);
      const status = typeof request.query.status === "string" ? request.query.status : undefined;
      const kind = typeof request.query.kind === "string" ? request.query.kind : undefined;
      const severity = typeof request.query.severity === "string" ? request.query.severity : undefined;
      if (status && !["open", "acknowledged", "assistance_requested", "resolved"].includes(status)) {
        return response.status(400).json({ code: "INVALID_REQUEST", message: "Invalid alert status filter." });
      }
      if (severity && !["info", "warning", "critical"].includes(severity)) {
        return response.status(400).json({ code: "INVALID_REQUEST", message: "Invalid alert severity filter." });
      }
      const limit = parseLivePageLimit(typeof request.query.limit === "string" ? request.query.limit : undefined);
      response.setHeader("Cache-Control", "no-store");
      return response.json(await repository.getAdminAlertsPage({
        limit,
        cursor: repository.parseCursor(typeof request.query.cursor === "string" ? request.query.cursor : undefined),
        status,
        kind,
        severity,
        day,
        sessionId,
      }));
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });
  app.get("/api/live/activity-summary", staffOnly, async (request, response) => {
    try {
      const day = typeof request.query.day === "string" ? request.query.day : "";
      activityDayBounds(day);
      response.setHeader("Cache-Control", "no-store");
      return response.json(await repository.getActivitySummary(day));
    } catch (error) { return operationalFailure(response, error, request, logger); }
  });

  app.get("/api/live/location-history", staffOnly, async (request, response) => {
    try {
      const sessionId = typeof request.query.sessionId === "string" ? request.query.sessionId : undefined;
      if (sessionId && !isSafeIdentifier(sessionId, 120)) {
        return response.status(400).json({ code: "INVALID_SESSION_ID", message: "Invalid session ID." });
      }
      const limit = parseLivePageLimit(typeof request.query.limit === "string" ? request.query.limit : undefined);
      return response.json(await repository.getAdminLocationPage({
        limit,
        cursor: repository.parseCursor(typeof request.query.cursor === "string" ? request.query.cursor : undefined),
        sessionId,
      }));
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });

  app.post("/api/live/alerts/:alertId/acknowledge", staffOnly, async (request, response) => {
    try {
      return await applyAlertAction(
        repository,
        response,
        "acknowledge",
        request.params.alertId,
        isJsonRecord(request.body) ? request.body : {},
        onLiveFeedChanged,
      );
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });

  app.post("/api/live/alerts/:alertId/assign", staffOnly, async (request, response) => {
    try {
      const body = isJsonRecord(request.body) ? request.body : {};
      if (!isUuid(body.assignedAdminId)) {
        return response.status(400).json({ code: "INVALID_REQUEST", message: "A valid assigned admin ID is required." });
      }
      return await applyAlertAction(repository, response, "assign", request.params.alertId, body, onLiveFeedChanged);
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });

  app.post("/api/live/alerts/:alertId/assistance", staffOnly, async (request, response) => {
    try {
      const body = isJsonRecord(request.body) ? request.body : {};
      if (typeof body.assistanceAction !== "string") {
        return response.status(400).json({ code: "INVALID_ASSISTANCE_ACTION", message: "An assistance action is required." });
      }
      return await applyAlertAction(repository, response, "assistance", request.params.alertId, body, onLiveFeedChanged);
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });

  app.post("/api/live/alerts/:alertId/resolve", staffOnly, async (request, response) => {
    try {
      return await applyAlertAction(
        repository,
        response,
        "resolve",
        request.params.alertId,
        isJsonRecord(request.body) ? request.body : {},
        onLiveFeedChanged,
      );
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });

  app.post("/api/live/cleanup", adminOnly, async (request, response) => {
    try {
      const body = isJsonRecord(request.body) ? request.body : {};
      const batchSizeValue = body.batchSize === undefined ? 1000 : body.batchSize;
      if (
        typeof batchSizeValue !== "number"
        || !Number.isInteger(batchSizeValue)
        || batchSizeValue < 1
        || batchSizeValue > 10_000
      ) {
        return response.status(400).json({ code: "INVALID_REQUEST", message: "batchSize must be between 1 and 10000." });
      }
      return response.json(await repository.cleanupLiveData(batchSizeValue));
    } catch (error) {
      return operationalFailure(response, error, request, logger);
    }
  });

}
