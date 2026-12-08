import assert from "node:assert/strict";
import test from "node:test";
import { createOperationalAlerter } from "../../server/operationalAlerts";
import type { ServerLogger } from "../../server/logging";

function loggerMock() {
  const events: Array<{ level: string; event: string; fields?: Record<string, unknown> }> = [];
  const logger: ServerLogger = {
    debug: (event, fields) => events.push({ level: "debug", event, fields }),
    info: (event, fields) => events.push({ level: "info", event, fields }),
    warn: (event, fields) => events.push({ level: "warn", event, fields }),
    error: (event, fields) => events.push({ level: "error", event, fields }),
  };
  return { logger, events };
}

test("operational alerts send a minimal webhook envelope and never log its credentials", async () => {
  const { logger, events } = loggerMock();
  const requests: Array<{ input: string; init: { headers: Record<string, string>; body: string } }> = [];
  const alerter = createOperationalAlerter({
    logger,
    webhookUrl: "https://monitoring.example.invalid/camp-navi",
    webhookToken: "webhook-secret-token",
    minimumIntervalMs: 60_000,
    now: () => new Date("2026-08-20T00:00:00.000Z"),
    fetch: async (input, init) => {
      requests.push({ input, init });
      return { ok: true, status: 202 };
    },
  });

  assert.equal(
    await alerter.notify({ code: "READINESS_FAILED", severity: "critical", requestId: "req_123" }),
    "delivered",
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0].init.headers.Authorization, "Bearer webhook-secret-token");
  assert.deepEqual(JSON.parse(requests[0].init.body), {
    contractVersion: 1,
    service: "camp-navi",
    code: "READINESS_FAILED",
    severity: "critical",
    observedAt: "2026-08-20T00:00:00.000Z",
    correlationId: "req_123",
  });
  assert.equal(JSON.stringify(events).includes("webhook-secret-token"), false);
  assert.equal(JSON.stringify(events).includes("monitoring.example.invalid"), false);
});

test("operational alerts coalesce repeats and retain only generic delivery failures", async () => {
  const { logger, events } = loggerMock();
  let now = Date.parse("2026-08-20T00:00:00.000Z");
  const alerter = createOperationalAlerter({
    logger,
    webhookUrl: "https://monitoring.example.invalid/camp-navi",
    webhookToken: null,
    minimumIntervalMs: 60_000,
    now: () => new Date(now),
    fetch: async () => {
      throw new Error("provider response includes token abc123");
    },
  });

  assert.equal(
    await alerter.notify({ code: "RETENTION_JOB_FAILED", severity: "warning" }),
    "delivery_failed",
  );
  assert.equal(
    await alerter.notify({ code: "RETENTION_JOB_FAILED", severity: "warning" }),
    "suppressed",
  );
  now += 60_001;
  assert.equal(
    await alerter.notify({ code: "RETENTION_JOB_FAILED", severity: "warning" }),
    "delivery_failed",
  );
  assert.equal(events.filter((entry) => entry.event === "operational_alert_suppressed").length, 1);
  assert.equal(JSON.stringify(events).includes("abc123"), false);
});

