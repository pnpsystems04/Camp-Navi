import assert from "node:assert/strict";
import test from "node:test";
import {
  BACKUP_REHEARSAL_CONTRACT_VERSION,
  validateBackupRehearsalManifest,
} from "../../scripts/backupRehearsal";
import {
  loadPilotLoadTestConfig,
  PilotLoadTestConfigurationError,
  toSafeLoadTestFailure,
} from "../../scripts/liveOperationsLoadTest";

const sha256 = "a".repeat(64);

test("backup rehearsal manifest requires an isolated non-production restore with complete evidence", () => {
  const manifest = {
    contractVersion: BACKUP_REHEARSAL_CONTRACT_VERSION,
    createdAt: "2026-08-20T00:00:00.000Z",
    source: { environment: "production", projectReference: "camp-navi-production" },
    restoreTarget: { environment: "staging", projectReference: "camp-navi-restore-rehearsal" },
    migrationVersions: ["20260809110101", "20260820100000"],
    artifacts: {
      roles: { file: "roles.sql", sha256 },
      schema: { file: "schema.sql", sha256 },
      data: { file: "data.sql", sha256 },
      storageInventory: { file: "storage-inventory.json", sha256 },
    },
    verification: {
      schemaCheck: "passed",
      dataRestore: "passed",
      storageInventory: "passed",
      applicationSmoke: "passed",
    },
  };

  assert.deepEqual(validateBackupRehearsalManifest(manifest), []);
  assert.deepEqual(validateBackupRehearsalManifest({
    ...manifest,
    restoreTarget: { environment: "staging", projectReference: "camp-navi-production" },
  }), ["RESTORE_TARGET_MUST_BE_ISOLATED"]);
});

test("staging load-test configuration requires explicit confirmation and never exposes token values in failures", () => {
  const config = loadPilotLoadTestConfig({
    CAMP_NAVI_LOAD_TARGET: "staging",
    CAMP_NAVI_LOAD_CONFIRM: "STAGING_ONLY",
    CAMP_NAVI_LOAD_BASE_URL: "https://staging.camp-navi.example.invalid",
    CAMP_NAVI_LOAD_ADMIN_TOKEN: "admin-token-do-not-display",
    CAMP_NAVI_LOAD_CIVILIAN_TOKENS: JSON.stringify([
      "civilian-token-1",
      "civilian-token-2",
    ]),
    CAMP_NAVI_LOAD_CONCURRENCY: "2",
  });
  assert.equal(config.baseUrl.origin, "https://staging.camp-navi.example.invalid");
  assert.equal(config.concurrency, 2);
  assert.equal(config.civilianTokens.length, 2);

  assert.throws(
    () => loadPilotLoadTestConfig({
      CAMP_NAVI_LOAD_TARGET: "staging",
      CAMP_NAVI_LOAD_CONFIRM: "no",
      CAMP_NAVI_LOAD_BASE_URL: "https://staging.camp-navi.example.invalid",
      CAMP_NAVI_LOAD_ADMIN_TOKEN: "admin-token-do-not-display",
      CAMP_NAVI_LOAD_CIVILIAN_TOKENS: "[]",
    }),
    /STAGING_ONLY/,
  );
  assert.deepEqual(toSafeLoadTestFailure(new PilotLoadTestConfigurationError("token=admin-token-do-not-display")), {
    success: false,
    operation: "configuration_error",
  });
});
