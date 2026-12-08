import type { Express } from "express";
import { getCorrelationContext, type ServerLogger } from "./logging";
import type { OperationalReadinessService } from "./readiness";

export interface ReadinessRoutesDependencies {
  app: Express;
  readiness: OperationalReadinessService;
  logger: ServerLogger;
  onReadinessFailure: (requestId: string) => Promise<void>;
}

/** Registers public operational probes with intentionally minimal responses. */
export function registerReadinessRoutes({
  app,
  readiness,
  logger,
  onReadinessFailure,
}: ReadinessRoutesDependencies): void {
  app.get("/healthz", (_request, response) => {
    response.setHeader("Cache-Control", "no-store");
    return response.status(200).json(readiness.liveness());
  });

  app.get("/readyz", async (request, response) => {
    const report = await readiness.readiness();
    response.setHeader("Cache-Control", "no-store");
    if (report.status === "not_ready") {
      const { requestId } = getCorrelationContext(request);
      void onReadinessFailure(requestId).catch(() => {
        logger.error("readiness_failure_alert_trigger_failed", { requestId });
      });
    }
    return response.status(report.status === "ready" ? 200 : 503).json(report);
  });
}
