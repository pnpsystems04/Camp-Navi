import assert from "node:assert/strict";
import test from "node:test";
import { ServerConfigurationError, loadServerConfig } from "../../server/config";

function environment(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    VITE_SUPABASE_URL: "https://camp-navi.example.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder",
    LIVE_QR_SIGNING_SECRET: "a-32-character-live-qr-signing-secret",
    ...overrides,
  };
}

test("operational controls default to safe opt-in scheduling and secret-free monitoring", () => {
  const config = loadServerConfig(environment());
  assert.equal(config.readinessCacheTtlMs, 5_000);
  assert.equal(config.readinessMonitorEnabled, false);
  assert.equal(config.retentionJobEnabled, false);
  assert.equal(config.operationalAlertWebhookUrl, null);
  assert.equal(config.operationalAlertWebhookToken, null);
});

test("operational alert webhook and scheduler limits are validated without echoing supplied values", () => {
  const configured = loadServerConfig(environment({
    ENABLE_OPERATIONAL_MONITOR: "true",
    ENABLE_RETENTION_JOB: "true",
    OPERATIONAL_ALERT_WEBHOOK_URL: "https://monitoring.example.invalid/hook",
    OPERATIONAL_ALERT_WEBHOOK_TOKEN: "secret-not-in-error",
    RETENTION_JOB_BATCH_SIZE: "250",
  }));
  assert.equal(configured.readinessMonitorEnabled, true);
  assert.equal(configured.retentionJobEnabled, true);
  assert.equal(configured.retentionJobBatchSize, 250);
  assert.equal(configured.operationalAlertWebhookUrl, "https://monitoring.example.invalid/hook");

  assert.throws(
    () => loadServerConfig(environment({ OPERATIONAL_ALERT_WEBHOOK_URL: "http://not-secure.invalid" })),
    (error: unknown) => error instanceof ServerConfigurationError
      && error.message === "OPERATIONAL_ALERT_WEBHOOK_URL must be a valid HTTPS URL.",
  );
  assert.throws(
    () => loadServerConfig(environment({ RETENTION_JOB_BATCH_SIZE: "10001" })),
    /RETENTION_JOB_BATCH_SIZE must be an integer between 1 and 10000/,
  );
});

