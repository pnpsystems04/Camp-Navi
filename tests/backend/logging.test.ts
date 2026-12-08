import assert from "node:assert/strict";
import test from "node:test";
import {
  createLogger,
  getCorrelationContext,
  redactLogValue,
  requestCorrelationMiddleware,
  withSessionCorrelation,
} from "../../server/logging";

test("structured logger redacts location, credentials, and token-shaped values", () => {
  const lines: string[] = [];
  const logger = createLogger((line) => lines.push(line));
  logger.info("live_operation", {
    requestId: "req_test",
    sessionId: "sess_test",
    latitude: 14.610426,
    longitude: 121.053093,
    authorization: "Bearer very-secret-token",
    nested: {
      accessToken: "eyJ.not-a-real-token.signature",
      coordinates: [14.6, 121.0],
      publicValue: "retained",
    },
    error: new Error("provider rejected Bearer another-secret-token"),
  });

  assert.equal(lines.length, 1);
  const line = lines[0];
  assert.equal(line.includes("14.610426"), false);
  assert.equal(line.includes("121.053093"), false);
  assert.equal(line.includes("very-secret-token"), false);
  assert.equal(line.includes("eyJ.not-a-real-token.signature"), false);
  assert.equal(line.includes("another-secret-token"), false);
  assert.equal(line.includes("[REDACTED]"), true);

  assert.deepEqual(redactLogValue({ locationAccuracy: 3, ordinary: "ok" }), {
    locationAccuracy: "[REDACTED]",
    ordinary: "ok",
  });
});

test("request middleware emits and preserves a correlation ID without logging request bodies", () => {
  const lines: string[] = [];
  const logger = createLogger((line) => lines.push(line));
  const finishCallbacks: Array<() => void> = [];
  const request = {
    method: "POST",
    get(name: string) {
      return name === "x-request-id" ? "caller-request-7" : undefined;
    },
  };
  const response = {
    statusCode: 201,
    headers: new Map<string, string>(),
    setHeader(name: string, value: string) {
      response.headers.set(name, value);
    },
    on(event: string, callback: () => void) {
      if (event === "finish") finishCallbacks.push(callback);
    },
  };
  let nextCalled = false;

  requestCorrelationMiddleware(logger)(
    request as never,
    response as never,
    () => { nextCalled = true; },
  );
  withSessionCorrelation(request as never, "sess_correlation_7");
  for (const callback of finishCallbacks) callback();

  assert.equal(nextCalled, true);
  assert.equal(response.headers.get("X-Request-Id"), "caller-request-7");
  assert.deepEqual(getCorrelationContext(request as never), {
    requestId: "caller-request-7",
    sessionId: "sess_correlation_7",
  });
  assert.equal(lines[0].includes("caller-request-7"), true);
  assert.equal(lines[0].includes("sess_correlation_7"), true);
});
