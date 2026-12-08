import http from "node:http";
import path from "node:path";
import express, { type ErrorRequestHandler } from "express";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import { requireAdmin, requireAuth, requireStaff } from "./server/auth";
import { loadServerConfig } from "./server/config";
import { createLogger, getCorrelationContext, requestCorrelationMiddleware } from "./server/logging";
import { createOperationalAlerter } from "./server/operationalAlerts";
import { startOperationalReadinessMonitor } from "./server/operationalMonitor";
import { createOperationalReadinessService, createSupabaseReadinessProbe } from "./server/readiness";
import { registerReadinessRoutes } from "./server/readinessRoutes";
import { startRetentionJob } from "./server/retentionJob";
import { createRuntimeRepository } from "./server/runtimeRepository";
import {
  applySecurityHeaders,
  createRateLimitGate,
  developmentOperationsGuard,
  originGuard,
  rateLimit,
  requestClientKey,
} from "./server/security";
import { registerOperationalRoutes } from "./server/routes";
import { registerAdminAccountRoutes } from "./server/adminAccounts";
import { registerAdminPasswordRecoveryRoutes } from "./server/adminPasswordRecovery";
import { registerProductionSpa } from "./server/spa";
import { attachWebSocketGateway } from "./server/websocket";
import { attachLiveAnalyticsRealtime } from "./server/liveAnalyticsRealtime";
import { registerTileRoutes } from "./server/tileRoutes";
import { createRoadblockStore } from "./server/roadblocks";
import type { Database } from "./src/contracts/database.types";

// Vite-style environment files remain supported for the Node process.
dotenv.config({ path: [".env.local", ".env"] });

const logger = createLogger();
const config = loadServerConfig();
const app = express();
const server = http.createServer(app);
const db: SupabaseClient<Database> = createClient<Database>(config.supabaseUrl, config.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const repository = createRuntimeRepository(db, logger);
const roadblocks = createRoadblockStore(db);
const adminOnly = requireAdmin(db);
const authenticatedOnly = requireAuth(db);
const readiness = createOperationalReadinessService({
  databaseProbe: createSupabaseReadinessProbe(db),
  cacheTtlMs: config.readinessCacheTtlMs,
});
const operationalAlerter = createOperationalAlerter({
  logger,
  webhookUrl: config.operationalAlertWebhookUrl,
  webhookToken: config.operationalAlertWebhookToken,
  minimumIntervalMs: config.operationalAlertMinimumIntervalMs,
});

app.set("trust proxy", config.trustedProxy);
app.disable("x-powered-by");
app.use(requestCorrelationMiddleware(logger));
app.use(applySecurityHeaders(config.supabaseUrl));
app.use(originGuard(config.allowedOrigins, config.trustedProxy));
app.use(express.json({ limit: "32kb", strict: true }));
app.use(
  "/api",
  rateLimit(createRateLimitGate({ max: 120, windowMs: 60_000 }), request => requestClientKey(request, config.trustedProxy)),
);
app.use(
  "/tiles",
  rateLimit(createRateLimitGate({ max: 300, windowMs: 60_000 }), request => requestClientKey(request, config.trustedProxy)),
);

const websocketGateway = attachWebSocketGateway({
  server,
  db,
  repository,
  roadblocks,
  config,
  logger,
});

registerReadinessRoutes({
  app,
  readiness,
  logger,
  onReadinessFailure: async (requestId) => {
    await operationalAlerter.notify({
      code: "READINESS_FAILED",
      severity: "critical",
      requestId,
    });
  },
});

registerOperationalRoutes({
  app,
  repository,
  roadblocks,
  logger,
  liveQrSigningSecret: config.liveQrSigningSecret,
  adminOnly,
  staffOnly: requireStaff(db),
  authenticatedOnly,
  requireDevelopmentOperations: developmentOperationsGuard(config.devOperationsEnabled),
  onLiveFeedChanged: () => websocketGateway.broadcastLiveFeedUpdate(),
  onRoadblocksChanged: (roadblocks) => websocketGateway.broadcastRoadblockUpdate(roadblocks),
});

registerAdminAccountRoutes(app, db, logger);
registerAdminPasswordRecoveryRoutes(app, {
  admin: db,
  createAuthClient: () => createClient(config.supabaseUrl, process.env.VITE_SUPABASE_ANON_KEY || config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: "implicit" },
  }),
  logger,
  secureCookies: config.nodeEnv === "production",
  clientKey: request => requestClientKey(request, config.trustedProxy),
  trustedProxy: config.trustedProxy,
});
registerTileRoutes(app);

const safeErrorHandler: ErrorRequestHandler = (error, request, response, next) => {
  if (response.headersSent) return next(error);
  if (error?.type === "entity.too.large") {
    return response.status(413).json({ code: "INVALID_REQUEST", message: "Request body is too large." });
  }
  if (error instanceof SyntaxError) {
    return response.status(400).json({ code: "INVALID_REQUEST", message: "Malformed JSON request." });
  }
  logger.error("unhandled_http_error", { ...getCorrelationContext(request), error });
  return response.status(500).json({ code: "INTERNAL_ERROR", message: "An internal server error occurred." });
};

async function initializeRuntimeData(): Promise<void> {
  await repository.verifyDatabase();
}

function initializeRuntimeDataInBackground(): void {
  void initializeRuntimeData()
    .then(() => logger.info("background_runtime_initialization_completed"))
    .catch((error) => logger.error("background_runtime_initialization_failed", { error }));
}

export async function startServer(): Promise<void> {
  if (config.nodeEnv !== "production") {
    logger.info("vite_development_middleware_configuring");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    await initializeRuntimeData();
    const distPath = path.join(process.cwd(), "dist");
    registerProductionSpa(app, distPath);
  }

  app.use(safeErrorHandler);
  server.listen(config.port, "0.0.0.0", () => {
    logger.info("server_listening", {
      port: config.port,
      websocketPath: "/ws",
      persistence: "supabase",
    });
    attachLiveAnalyticsRealtime({
      db,
      logger,
      onLiveFeedChanged: () => websocketGateway.broadcastLiveFeedUpdate(),
    });
    if (config.readinessMonitorEnabled) {
      startOperationalReadinessMonitor({
        readiness,
        alerter: operationalAlerter,
        logger,
        intervalMs: config.readinessMonitorIntervalMs,
      });
      logger.info("operational_readiness_monitor_started", {
        intervalMs: config.readinessMonitorIntervalMs,
      });
    }
    if (config.retentionJobEnabled) {
      startRetentionJob({
        cleanupLiveData: repository.cleanupLiveData,
        logger,
        alerter: operationalAlerter,
        batchSize: config.retentionJobBatchSize,
        intervalMs: config.retentionJobIntervalMs,
      });
      logger.info("retention_job_started", {
        intervalMs: config.retentionJobIntervalMs,
        batchSize: config.retentionJobBatchSize,
      });
    }
    if (config.nodeEnv !== "production") {
      logger.info("database_startup_check_deferred", { nodeEnv: config.nodeEnv });
      initializeRuntimeDataInBackground();
    }
  });
}

startServer().catch((error) => {
  logger.error("server_startup_failed", { error });
  process.exit(1);
});
