import assert from "node:assert/strict";
import test from "node:test";
import {
  createRateLimitGate,
  developmentOperationsEnabled,
  developmentOperationsGuard,
  rateLimit,
} from "../../server/security";

function responseMock() {
  const response = {
    statusCode: 200,
    headers: new Map<string, string>(),
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      response.headers.set(name, value);
      return response;
    },
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(body: unknown) {
      response.body = body;
      return response;
    },
  };
  return response;
}

test("production always disables database debug and reset operations", () => {
  assert.equal(
    developmentOperationsEnabled({
      NODE_ENV: "production",
      ENABLE_DEV_OPERATIONS: "true",
    }),
    false,
  );
  assert.equal(
    developmentOperationsEnabled({
      NODE_ENV: "development",
      ENABLE_DEV_OPERATIONS: "true",
    }),
    true,
  );
  assert.equal(
    developmentOperationsEnabled({
      NODE_ENV: "development",
      ENABLE_DEV_OPERATIONS: "false",
    }),
    false,
  );
});

test("disabled development-operation routes return a non-disclosing 404", () => {
  const response = responseMock();
  let nextCalled = false;

  developmentOperationsGuard(false)(
    {} as never,
    response as never,
    () => { nextCalled = true; },
  );

  assert.equal(response.statusCode, 404);
  assert.deepEqual(response.body, {
    code: "DEV_OPERATIONS_DISABLED",
    message: "Development operations are disabled.",
  });
  assert.equal(nextCalled, false);
});

test("development-operation guard passes only when explicitly enabled", () => {
  const response = responseMock();
  let nextCalled = false;

  developmentOperationsGuard(true)(
    {} as never,
    response as never,
    () => { nextCalled = true; },
  );

  assert.equal(response.statusCode, 200);
  assert.equal(nextCalled, true);
});

test("API rate-limit middleware emits 429 and Retry-After", () => {
  const gate = createRateLimitGate({ max: 1, windowMs: 60_000 });
  const middleware = rateLimit(gate, () => "test-client");
  const firstResponse = responseMock();
  const limitedResponse = responseMock();
  let firstNextCalled = false;
  let limitedNextCalled = false;

  middleware({} as never, firstResponse as never, () => { firstNextCalled = true; });
  middleware({} as never, limitedResponse as never, () => { limitedNextCalled = true; });

  assert.equal(firstNextCalled, true);
  assert.equal(limitedNextCalled, false);
  assert.equal(limitedResponse.statusCode, 429);
  assert.equal(limitedResponse.headers.has("Retry-After"), true);
  assert.equal((limitedResponse.body as { code: string }).code, "RATE_LIMITED");
});
