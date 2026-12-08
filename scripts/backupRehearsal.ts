export const BACKUP_REHEARSAL_CONTRACT_VERSION = 1 as const;

export const REQUIRED_BACKUP_ARTIFACTS = [
  "roles",
  "schema",
  "data",
  "storageInventory",
] as const;

type BackupArtifactName = typeof REQUIRED_BACKUP_ARTIFACTS[number];
type RehearsalEnvironment = "development" | "staging" | "production";

export interface BackupRehearsalManifest {
  contractVersion: typeof BACKUP_REHEARSAL_CONTRACT_VERSION;
  createdAt: string;
  source: {
    environment: RehearsalEnvironment;
    projectReference: string;
  };
  restoreTarget: {
    environment: "development" | "staging";
    projectReference: string;
  };
  migrationVersions: string[];
  artifacts: Record<BackupArtifactName, {
    file: string;
    sha256: string;
  }>;
  verification: {
    schemaCheck: "passed";
    dataRestore: "passed";
    storageInventory: "passed";
    applicationSmoke: "passed";
  };
}

export type BackupRehearsalValidationCode =
  | "INVALID_MANIFEST"
  | "INVALID_CREATED_AT"
  | "INVALID_SOURCE"
  | "INVALID_RESTORE_TARGET"
  | "RESTORE_TARGET_MUST_BE_ISOLATED"
  | "MISSING_MIGRATION_EVIDENCE"
  | "INVALID_ARTIFACT"
  | "INCOMPLETE_VERIFICATION";

export function validateBackupRehearsalManifest(value: unknown): BackupRehearsalValidationCode[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return ["INVALID_MANIFEST"];
  const manifest = value as Partial<BackupRehearsalManifest>;
  const failures: BackupRehearsalValidationCode[] = [];
  if (manifest.contractVersion !== BACKUP_REHEARSAL_CONTRACT_VERSION) failures.push("INVALID_MANIFEST");
  if (typeof manifest.createdAt !== "string" || Number.isNaN(Date.parse(manifest.createdAt))) {
    failures.push("INVALID_CREATED_AT");
  }
  if (!manifest.source || !isSafeReference(manifest.source.projectReference) || !isEnvironment(manifest.source.environment)) {
    failures.push("INVALID_SOURCE");
  }
  if (
    !manifest.restoreTarget
    || !isSafeReference(manifest.restoreTarget.projectReference)
    || !["development", "staging"].includes(manifest.restoreTarget.environment)
  ) {
    failures.push("INVALID_RESTORE_TARGET");
  }
  if (
    manifest.source
    && manifest.restoreTarget
    && manifest.source.projectReference === manifest.restoreTarget.projectReference
  ) {
    failures.push("RESTORE_TARGET_MUST_BE_ISOLATED");
  }
  if (
    !Array.isArray(manifest.migrationVersions)
    || manifest.migrationVersions.length === 0
    || manifest.migrationVersions.some((version) => !/^\d{14}$/.test(version))
  ) {
    failures.push("MISSING_MIGRATION_EVIDENCE");
  }
  for (const name of REQUIRED_BACKUP_ARTIFACTS) {
    const artifact = manifest.artifacts?.[name];
    if (!artifact || !isSafeFileName(artifact.file) || !/^[a-f0-9]{64}$/i.test(artifact.sha256)) {
      failures.push("INVALID_ARTIFACT");
      break;
    }
  }
  if (
    manifest.verification?.schemaCheck !== "passed"
    || manifest.verification.dataRestore !== "passed"
    || manifest.verification.storageInventory !== "passed"
    || manifest.verification.applicationSmoke !== "passed"
  ) {
    failures.push("INCOMPLETE_VERIFICATION");
  }
  return [...new Set(failures)];
}

function isSafeReference(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{3,120}$/.test(value);
}

function isSafeFileName(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,180}$/.test(value);
}

function isEnvironment(value: unknown): value is RehearsalEnvironment {
  return value === "development" || value === "staging" || value === "production";
}

