import assert from "node:assert/strict";
import test from "node:test";
import {
  createOperationalReadinessService,
} from "../../server/readiness";
import { OPERATIONAL_READINESS_CONTRACT_VERSION } from "../../src/contracts/operationalReadinessV1";

test("liveness is public and readiness reports only a generic datastore state", async () => {
  let calls = 0;
  const service = createOperationalReadinessService({
    cacheTtlMs: 5_000,
    now: () => new Date("2026-08-20T00:00:00.000Z"),
    databaseProbe: async () => {
      calls += 1;
      return true;
    },
  });

  assert.deepEqual(service.liveness(), {
    contractVersion: OPERATIONAL_READINESS_CONTRACT_VERSION,
    status: "ok",
    checkedAt: "2026-08-20T00:00:00.000Z",
  });
  assert.deepEqual(await service.readiness(), {
    contractVersion: OPERATIONAL_READINESS_CONTRACT_VERSION,
    status: "ready",
    checkedAt: "2026-08-20T00:00:00.000Z",
    checks: { database: "ok" },
  });
  assert.equal(calls, 1);
});

test("readiness caches checks and keeps failure output secret- and schema-free", async () => {
  let now = Date.parse("2026-08-20T00:00:00.000Z");
  let calls = 0;
  const service = createOperationalReadinessService({
    cacheTtlMs: 1_000,
    now: () => new Date(now),
    databaseProbe: async () => {
      calls += 1;
      throw new Error("relation public.gates is unavailable for token sb_secret_value");
    },
  });

  const [first, second] = await Promise.all([service.readiness(), service.readiness()]);
  assert.deepEqual(first, second);
  assert.equal(first.status, "not_ready");
  assert.deepEqual(first.checks, { database: "unavailable" });
  assert.equal(JSON.stringify(first).includes("gates"), false);
  assert.equal(JSON.stringify(first).includes("sb_secret_value"), false);
  assert.equal(calls, 1);

  await service.readiness();
  assert.equal(calls, 1);
  now += 1_001;
  await service.readiness();
  assert.equal(calls, 2);
});

