import assert from "node:assert/strict";
import test from "node:test";
import { startOperationalReadinessMonitor } from "../../server/operationalMonitor";
import { startRetentionJob } from "../../server/retentionJob";
import type { OperationalAlerter } from "../../server/operationalAlerts";
import type { ServerLogger } from "../../server/logging";
import type { OperationalReadinessService } from "../../server/readiness";

function loggerMock(): ServerLogger {
  return {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
}

test("retention job serializes cleanup work and alerts on a generic failure", async () => {
  let releaseCleanup: (() => void) | undefined;
  let cleanupCalls = 0;
  let alerts = 0;
  const alerter: OperationalAlerter = {
    notify: async (event) => {
      assert.equal(event.code, "RETENTION_JOB_FAILED");
      alerts += 1;
      return "logged";
    },
  };
  const job = startRetentionJob({
    cleanupLiveData: async () => {
      cleanupCalls += 1;
      await new Promise<void>((resolve) => { releaseCleanup = resolve; });
    },
    logger: loggerMock(),
    alerter,
    batchSize: 100,
    intervalMs: 60_000,
    runOnStart: false,
  });

  const firstRun = job.runNow();
  assert.equal(await job.runNow(), "already_running");
  releaseCleanup?.();
  assert.equal(await firstRun, "completed");
  assert.equal(cleanupCalls, 1);
  assert.equal(alerts, 0);
  job.stop();
});

test("readiness monitor emits an alert only for an unavailable dependency", async () => {
  let alerts = 0;
  const readiness: OperationalReadinessService = {
    liveness: () => ({ contractVersion: 1, status: "ok", checkedAt: "2026-08-20T00:00:00.000Z" }),
    readiness: async () => ({
      contractVersion: 1,
      status: "not_ready",
      checkedAt: "2026-08-20T00:00:00.000Z",
      checks: { database: "unavailable" },
    }),
  };
  const monitor = startOperationalReadinessMonitor({
    readiness,
    alerter: {
      notify: async (event) => {
        assert.equal(event.code, "READINESS_FAILED");
        alerts += 1;
        return "logged";
      },
    },
    logger: loggerMock(),
    intervalMs: 60_000,
    runOnStart: false,
  });

  await monitor.checkNow();
  assert.equal(alerts, 1);
  monitor.stop();
});

