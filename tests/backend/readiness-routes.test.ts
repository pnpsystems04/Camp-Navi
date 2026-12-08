import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import express from "express";
import { createLogger, requestCorrelationMiddleware } from "../../server/logging";
import { registerReadinessRoutes } from "../../server/readinessRoutes";
import type { OperationalReadinessService } from "../../server/readiness";

async function withServer(
  readiness: OperationalReadinessService,
  onReadinessFailure: (requestId: string) => Promise<void>,
  callback: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(requestCorrelationMiddleware(createLogger(() => undefined)));
  registerReadinessRoutes({
    app,
    readiness,
    logger: createLogger(() => undefined),
    onReadinessFailure,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("liveness route returns a no-store, secret-free public report", async () => {
  await withServer({
    liveness: () => ({ contractVersion: 1, status: "ok", checkedAt: "2026-08-20T00:00:00.000Z" }),
    readiness: async () => ({
      contractVersion: 1,
      status: "ready",
      checkedAt: "2026-08-20T00:00:00.000Z",
      checks: { database: "ok" },
    }),
  }, async () => undefined, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/healthz`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("x-request-id") || "", /^req_/);
    assert.deepEqual(await response.json(), {
      contractVersion: 1,
      status: "ok",
      checkedAt: "2026-08-20T00:00:00.000Z",
    });
  });
});

test("readiness route maps unavailable dependencies to 503 without exposing provider details", async () => {
  const alertRequests: string[] = [];
  await withServer({
    liveness: () => ({ contractVersion: 1, status: "ok", checkedAt: "2026-08-20T00:00:00.000Z" }),
    readiness: async () => ({
      contractVersion: 1,
      status: "not_ready",
      checkedAt: "2026-08-20T00:00:00.000Z",
      checks: { database: "unavailable" },
    }),
  }, async (requestId) => { alertRequests.push(requestId); }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/readyz`, { headers: { "x-request-id": "probe-123" } });
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json() as Record<string, unknown>;
    assert.deepEqual(body, {
      contractVersion: 1,
      status: "not_ready",
      checkedAt: "2026-08-20T00:00:00.000Z",
      checks: { database: "unavailable" },
    });
    assert.equal(JSON.stringify(body).includes("gates"), false);
    assert.equal(JSON.stringify(body).includes("token"), false);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(alertRequests, ["probe-123"]);
  });
});

