import type { OperationalAlerter } from "./operationalAlerts";
import type { ServerLogger } from "./logging";

export interface RetentionJob {
  runNow(): Promise<"completed" | "already_running" | "failed">;
  stop(): void;
}

export interface RetentionJobOptions {
  cleanupLiveData: (batchSize: number) => Promise<unknown>;
  logger: ServerLogger;
  alerter: OperationalAlerter;
  batchSize: number;
  intervalMs: number;
  runOnStart?: boolean;
  now?: () => number;
  setInterval?: typeof globalThis.setInterval;
  clearInterval?: typeof globalThis.clearInterval;
}

/**
 * A process-local fallback retention scheduler for a single pilot server.
 * Production replicas must designate exactly one scheduler instance or migrate
 * the same cleanup to a database-native Supabase Cron job.
 */
export function startRetentionJob({
  cleanupLiveData,
  logger,
  alerter,
  batchSize,
  intervalMs,
  runOnStart = true,
  now = () => Date.now(),
  setInterval = globalThis.setInterval,
  clearInterval = globalThis.clearInterval,
}: RetentionJobOptions): RetentionJob {
  let running = false;

  async function runNow(): Promise<"completed" | "already_running" | "failed"> {
    if (running) {
      logger.warn("retention_job_skipped_overlap");
      return "already_running";
    }
    running = true;
    const startedAt = now();
    try {
      await cleanupLiveData(batchSize);
      logger.info("retention_job_completed", { durationMs: now() - startedAt, batchSize });
      return "completed";
    } catch {
      logger.error("retention_job_failed", { batchSize });
      await alerter.notify({ code: "RETENTION_JOB_FAILED", severity: "warning" });
      return "failed";
    } finally {
      running = false;
    }
  }

  const timer = setInterval(() => { void runNow(); }, intervalMs);
  timer.unref?.();
  if (runOnStart) void runNow();

  return {
    runNow,
    stop: () => clearInterval(timer),
  };
}
