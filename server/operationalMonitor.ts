import type { OperationalAlerter } from "./operationalAlerts";
import type { OperationalReadinessService } from "./readiness";
import type { ServerLogger } from "./logging";

export interface OperationalReadinessMonitor {
  checkNow(): Promise<void>;
  stop(): void;
}

export interface OperationalReadinessMonitorOptions {
  readiness: OperationalReadinessService;
  alerter: OperationalAlerter;
  logger: ServerLogger;
  intervalMs: number;
  runOnStart?: boolean;
  setInterval?: typeof globalThis.setInterval;
  clearInterval?: typeof globalThis.clearInterval;
}

export function startOperationalReadinessMonitor({
  readiness,
  alerter,
  logger,
  intervalMs,
  runOnStart = true,
  setInterval = globalThis.setInterval,
  clearInterval = globalThis.clearInterval,
}: OperationalReadinessMonitorOptions): OperationalReadinessMonitor {
  let checking = false;

  async function checkNow(): Promise<void> {
    if (checking) return;
    checking = true;
    try {
      const report = await readiness.readiness();
      if (report.status === "ready") {
        logger.debug("operational_readiness_monitor_ok");
        return;
      }
      logger.warn("operational_readiness_monitor_not_ready");
      await alerter.notify({ code: "READINESS_FAILED", severity: "critical" });
    } catch {
      logger.error("operational_readiness_monitor_failed");
      await alerter.notify({ code: "READINESS_FAILED", severity: "critical" });
    } finally {
      checking = false;
    }
  }

  const timer = setInterval(() => { void checkNow(); }, intervalMs);
  timer.unref?.();
  if (runOnStart) void checkNow();

  return {
    checkNow,
    stop: () => clearInterval(timer),
  };
}
