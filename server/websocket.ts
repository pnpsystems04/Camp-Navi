import type http from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  authenticateAccessToken,
  getWebSocketAccessToken,
  startWebSocketAuthMonitor,
  type AuthContext,
} from "./auth";
import type { ServerConfig } from "./config";
import { isLatitude, isLongitude } from "./geofence";
import { createCorrelationId, type CorrelationContext, type ServerLogger } from "./logging";
import { isJsonRecord } from "./operationErrors";
import type { RuntimeRepository } from "./runtimeRepository";
import {
  createRateLimitGate,
  incomingRequestOrigin,
  isAllowedOrigin,
  socketClientKey,
} from "./security";
import {
  isSafeIdentifier,
  ownsBoundSession,
  parseWebSocketMessage,
} from "./websocketProtocol";
import { CAMP_NAVI_WS_PROTOCOL } from "../src/contracts/operationalAuth";
import type { Database } from "../src/contracts/database.types";
import type {
  AlertNotification,
  CampRoadblock,
  WSServerMessage,
} from "../src/contracts/runtimeOperations";
import type { RoadblockStore } from "./roadblocks";

export interface WebSocketGateway {
  broadcastLiveFeedUpdate(): Promise<void>;
  broadcastRoadblockUpdate(roadblocks: CampRoadblock[]): void;
}

export interface WebSocketGatewayDependencies {
  roadblocks?: Pick<RoadblockStore, "list">;
  server: http.Server;
  db: SupabaseClient<Database>;
  repository: RuntimeRepository;
  config: Pick<ServerConfig, "allowedOrigins" | "allowWebSocketQueryToken"> & Partial<Pick<ServerConfig, "trustedProxy">>;
  logger: ServerLogger;
}

function sendWebSocketMessage(socket: WebSocket, message: WSServerMessage): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function rejectWebSocketUpgrade(
  socket: Duplex,
  status: number,
  reason: string,
  retryAfterSeconds?: number,
): void {
  const body = JSON.stringify({ code: reason, message: "WebSocket authentication failed." });
  const statusText = status === 401
    ? "Unauthorized"
    : status === 403
      ? "Forbidden"
      : status === 429
        ? "Too Many Requests"
        : "Bad Request";
  const headers = [
    `HTTP/1.1 ${status} ${statusText}`,
    "Connection: close",
    "Content-Type: application/json",
    `Content-Length: ${Buffer.byteLength(body)}`,
  ];
  if (retryAfterSeconds !== undefined) headers.push(`Retry-After: ${retryAfterSeconds}`);
  socket.write(`${headers.join("\r\n")}\r\n\r\n${body}`);
  socket.destroy();
}

/** Attaches the authenticated, rate-limited live-operations WebSocket gateway. */
export function attachWebSocketGateway({
  server,
  db,
  repository,
  roadblocks,
  config,
  logger,
}: WebSocketGatewayDependencies): WebSocketGateway {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 16 * 1024,
    handleProtocols: (protocols) => protocols.has(CAMP_NAVI_WS_PROTOCOL) ? CAMP_NAVI_WS_PROTOCOL : false,
  });
  const websocketAuth = new WeakMap<WebSocket, AuthContext>();
  const websocketCorrelation = new WeakMap<WebSocket, CorrelationContext>();
  const websocketUpgradeLimiter = createRateLimitGate({ max: 30, windowMs: 60_000 });
  const adminSockets = new Set<WebSocket>();
  const clientSessionSockets = new Map<string, WebSocket>();
  const clientUserSockets = new Map<string, WebSocket>();
  let liveFeedRefreshInFlight: Promise<void> | null = null;
  let liveFeedRefreshRequested = false;

  function contextFor(socket: WebSocket, sessionId?: string): CorrelationContext {
    const context = websocketCorrelation.get(socket) || { requestId: createCorrelationId("ws") };
    if (sessionId) context.sessionId = sessionId;
    websocketCorrelation.set(socket, context);
    return context;
  }

  async function sendAdminMessage(socket: WebSocket, message: WSServerMessage): Promise<void> {
    const original = websocketAuth.get(socket);
    if (!original || !adminSockets.has(socket)) return;
    const refreshed = await authenticateAccessToken(db, original.accessToken);
    if (!(refreshed && refreshed.role !== "civilian") || refreshed.user.id !== original.user.id) {
      adminSockets.delete(socket);
      socket.close(4403, "Administrator access revoked");
      return;
    }
    if (adminSockets.has(socket)) sendWebSocketMessage(socket, message);
  }

  async function broadcastToAdmins(message: WSServerMessage): Promise<void> {
    await Promise.all([...adminSockets].map(socket => sendAdminMessage(socket, message)));
  }

  function broadcastAlert(alert: AlertNotification): void {
    void broadcastToAdmins({ type: "alert_broadcast", payload: alert });
    const socket = clientSessionSockets.get(alert.sessionId);
    if (socket && socket.readyState === WebSocket.OPEN) {
      sendWebSocketMessage(socket, { type: "alert_broadcast", payload: alert });
    }
  }

  function broadcastRoadblockUpdate(roadblocks: CampRoadblock[]): void {
    const message: WSServerMessage = {
      type: "roadblock_update",
      payload: { roadblocks },
    };
    void broadcastToAdmins(message);
    const data = JSON.stringify({ ...message, payload: { roadblocks: roadblocks.map(({ createdBy: _id, createdByName: _name, updatedByName: _editor, ...block }) => block) } });
    for (const socket of clientSessionSockets.values()) {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(data);
      }
    }
    for (const socket of clientUserSockets.values()) {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(data);
      }
    }
  }

  async function broadcastLiveFeedUpdate(): Promise<void> {
    if (adminSockets.size === 0) return;
    liveFeedRefreshRequested = true;
    if (liveFeedRefreshInFlight) return liveFeedRefreshInFlight;

    const refresh = (async () => {
      while (liveFeedRefreshRequested && adminSockets.size > 0) {
        liveFeedRefreshRequested = false;
        try {
          const payload = await repository.getLiveFeed();
          await broadcastToAdmins({ type: "live_feed_update", payload });
        } catch (error) {
          logger.error("websocket_live_feed_broadcast_failed", { error });
        }
      }
    })();

    liveFeedRefreshInFlight = refresh;
    try {
      await refresh;
    } finally {
      if (liveFeedRefreshInFlight === refresh) {
        liveFeedRefreshInFlight = null;
        if (liveFeedRefreshRequested && adminSockets.size > 0) {
          void broadcastLiveFeedUpdate();
        }
      }
    }
  }

  async function handleSessionDisconnect(sessionId: string): Promise<void> {
    try {
      const session = await repository.findSession(sessionId);
      if (!session) return;
      await repository.closeWebSocketSession(sessionId);
      clientSessionSockets.delete(sessionId);
      clientUserSockets.delete(session.userId);
      await broadcastLiveFeedUpdate();
    } catch (error) {
      logger.error("websocket_session_close_failed", { sessionId, error });
    }
  }

  wss.on("connection", (socket: WebSocket) => {
    const auth = websocketAuth.get(socket);
    if (!auth) {
      socket.close(4401, "Authentication required");
      return;
    }

    let boundSessionId: string | null = null;
    const isAdminConnection = auth.role !== "civilian";
    const stopAuthMonitor = startWebSocketAuthMonitor(socket, db, auth, 60_000, () => adminSockets.delete(socket));
    const connectionContext = contextFor(socket);

    if (isAdminConnection) {
      adminSockets.add(socket);
      logger.info("websocket_admin_connected", connectionContext);
      void repository.getLiveFeed()
        .then((payload) => sendAdminMessage(socket, { type: "live_feed_update", payload }))
        .catch((error) => logger.error("websocket_initial_feed_failed", { ...connectionContext, error }));
    } else {
      logger.info("websocket_client_connected", connectionContext);
    }
    if (roadblocks) void roadblocks.list().then(blocks => {
      const message: WSServerMessage = { type: "roadblock_update", payload: { roadblocks: blocks } };
      if (isAdminConnection) return sendAdminMessage(socket, message);
      sendWebSocketMessage(socket, message);
    }).catch(error => logger.error("websocket_roadblocks_unavailable", { ...connectionContext, error }));

    socket.on("message", async (rawMessage) => {
      try {
        const message = parseWebSocketMessage(rawMessage);
        if (!message) {
          sendWebSocketMessage(socket, {
            type: "unauthorized",
            payload: { code: "INVALID_REQUEST", message: "Invalid WebSocket message." },
          });
          return;
        }

        if (message.type === "register") {
          if (isAdminConnection) return;
          if (boundSessionId) {
            sendWebSocketMessage(socket, {
              type: "unauthorized",
              payload: { code: "INVALID_REQUEST", message: "Session is already registered." },
            });
            return;
          }
          const existingUserSocket = clientUserSockets.get(auth.user.id);
          if (existingUserSocket && existingUserSocket.readyState === WebSocket.OPEN) {
            sendWebSocketMessage(socket, {
              type: "unauthorized",
              payload: {
                code: "DUPLICATE_ACTIVE_SESSION",
                message: "This account already has a live navigation connection.",
              },
            });
            return;
          }

          const activation = await repository.recoverVisitorSession(auth.user.id);
          const session = message.sessionId ? await repository.findSession(message.sessionId) : null;
          if (!activation || !session || session.userId !== auth.user.id
            || activation.sessionId !== session.sessionId || activation.visitorVisitId !== session.visitorVisitId) {
            sendWebSocketMessage(socket, {
              type: "unauthorized", payload: { code: "QR_TOKEN_REQUIRED", message: "Complete QR visitor onboarding before connecting this session." },
            });
            return;
          }
          const sessionId = session.sessionId;
          // Recheck after the asynchronous lookup so concurrent registrations cannot both bind.
          if (boundSessionId || clientUserSockets.get(auth.user.id)?.readyState === WebSocket.OPEN) {
            sendWebSocketMessage(socket, { type: "unauthorized", payload: { code: "DUPLICATE_ACTIVE_SESSION", message: "This account already has a live navigation connection." } });
            return;
          }
          boundSessionId = sessionId;
          clientSessionSockets.set(sessionId, socket);
          clientUserSockets.set(auth.user.id, socket);
          logger.info("websocket_session_registered", contextFor(socket, sessionId));

          let campConfig;
          try {
            campConfig = await repository.getConfig();
          } catch (error) {
            logger.warn("websocket_runtime_config_fallback", { ...contextFor(socket, sessionId), error });
            campConfig = repository.getFallbackConfig();
          }
          sendWebSocketMessage(socket, {
            type: "session_authorized",
            payload: {
              session,
              liveSession: { session_id: sessionId, user_id: session.userId, status: "active" },
              safety: activation.safety,
              gates: campConfig.gates,
              departments: campConfig.departments,
              restrictedZones: campConfig.restrictedZones,
            },
          });
          await broadcastLiveFeedUpdate();
          return;
        }

        if (message.type === "location_ping") {
          const sessionId = boundSessionId;
          if (!sessionId || isAdminConnection) {
            sendWebSocketMessage(socket, {
              type: "unauthorized",
              payload: { code: "CIVILIAN_REQUIRED", message: "A civilian session is required for location updates." },
            });
            return;
          }
          const session = await repository.findSession(sessionId);
          if (!ownsBoundSession(sessionId, message.sessionId, session, auth.user.id)) {
            sendWebSocketMessage(socket, {
              type: "unauthorized",
              payload: { code: "AUTH_INVALID", message: "Session expired or invalid." },
            });
            return;
          }
          if (!isLatitude(message.latitude) || !isLongitude(message.longitude)) {
            sendWebSocketMessage(socket, {
              type: "unauthorized",
              payload: { code: "INVALID_REQUEST", message: "Valid latitude and longitude are required." },
            });
            return;
          }

          const liveLocation = await repository.recordLiveLocationUpdate(
            sessionId,
            auth.user.id,
            message.latitude,
            message.longitude,
          );
          if (liveLocation.status !== "active") {
            sendWebSocketMessage(socket, {
              type: "unauthorized",
              payload: {
                code: liveLocation.error_code || "SESSION_NOT_ACTIVE",
                message: "This navigation session is no longer active.",
              },
            });
            return;
          }

          for (const alert of liveLocation.alerts ?? []) {
            if (!isJsonRecord(alert)) continue;
            const notification: AlertNotification = {
              id: typeof alert.id === "string" ? alert.id : `alert_${Date.now()}`,
              sessionId,
              userName: session.userName,
              userType: session.userType,
              message: typeof alert.message === "string" ? alert.message : "Live safety alert.",
              timestamp: typeof alert.created_at === "string" ? alert.created_at : new Date().toISOString(),
              severity: alert.severity === "critical" || alert.severity === "info"
                ? alert.severity
                : "warning",
            };
            broadcastAlert(notification);
          }
          logger.info("websocket_live_location_recorded", contextFor(socket, sessionId));
          await broadcastLiveFeedUpdate();
          return;
        }

        if (message.type === "session_close" && boundSessionId) {
          const sessionId = boundSessionId;
          const session = await repository.findSession(sessionId);
          if (!ownsBoundSession(sessionId, message.sessionId, session, auth.user.id)) {
            sendWebSocketMessage(socket, {
              type: "unauthorized",
              payload: { code: "AUTH_INVALID", message: "Session expired or invalid." },
            });
            return;
          }
          await handleSessionDisconnect(sessionId);
          boundSessionId = null;
        }
      } catch (error) {
        logger.error("websocket_message_processing_failed", {
          ...contextFor(socket, boundSessionId ?? undefined),
          error,
        });
        sendWebSocketMessage(socket, {
          type: "unauthorized",
          payload: { code: "INTERNAL_ERROR", message: "Unable to process the request." },
        });
      }
    });

    socket.on("close", () => {
      stopAuthMonitor();
      if (isAdminConnection) {
        adminSockets.delete(socket);
        logger.info("websocket_admin_disconnected", connectionContext);
        return;
      }
      const sessionId = boundSessionId;
      if (!sessionId) return;
      logger.info("websocket_client_disconnected", contextFor(socket, sessionId));
      void repository.touchSession(sessionId)
        .catch((error) => logger.error("websocket_last_active_update_failed", { sessionId, error }));
      if (clientSessionSockets.get(sessionId) === socket) clientSessionSockets.delete(sessionId);
      if (clientUserSockets.get(auth.user.id) === socket) clientUserSockets.delete(auth.user.id);
    });
  });

  server.on("upgrade", async (request, socket, head) => {
    const requestId = createCorrelationId("ws");
    try {
      const pathname = new URL(
        request.url || "",
        `http://${request.headers.host || "localhost"}`,
      ).pathname;
      if (pathname !== "/ws") {
        socket.destroy();
        return;
      }
      if (!isAllowedOrigin(request.headers.origin, incomingRequestOrigin(request, config.trustedProxy), config.allowedOrigins)) {
        logger.warn("websocket_upgrade_rejected", { requestId, code: "ORIGIN_NOT_ALLOWED" });
        rejectWebSocketUpgrade(socket, 403, "ORIGIN_NOT_ALLOWED");
        return;
      }
      const rateLimit = websocketUpgradeLimiter.check(socketClientKey(request, config.trustedProxy));
      if (!rateLimit.allowed) {
        logger.warn("websocket_upgrade_rejected", { requestId, code: "RATE_LIMITED" });
        rejectWebSocketUpgrade(socket, 429, "RATE_LIMITED", rateLimit.retryAfterSeconds);
        return;
      }
      const accessToken = getWebSocketAccessToken(request, {
        allowQueryToken: config.allowWebSocketQueryToken,
      });
      if (!accessToken) {
        logger.warn("websocket_upgrade_rejected", { requestId, code: "AUTH_REQUIRED" });
        rejectWebSocketUpgrade(socket, 401, "AUTH_REQUIRED");
        return;
      }
      const auth = await authenticateAccessToken(db, accessToken);
      if (!auth) {
        logger.warn("websocket_upgrade_rejected", { requestId, code: "AUTH_INVALID" });
        rejectWebSocketUpgrade(socket, 401, "AUTH_INVALID");
        return;
      }
      wss.handleUpgrade(request, socket, head, (websocket) => {
        websocketAuth.set(websocket, auth);
        websocketCorrelation.set(websocket, { requestId });
        wss.emit("connection", websocket, request);
      });
    } catch (error) {
      logger.error("websocket_upgrade_failed", { requestId, error });
      rejectWebSocketUpgrade(socket, 400, "INVALID_REQUEST");
    }
  });

  return { broadcastLiveFeedUpdate, broadcastRoadblockUpdate };
}
