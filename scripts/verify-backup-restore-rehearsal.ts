import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  REQUIRED_BACKUP_ARTIFACTS,
  type BackupRehearsalManifest,
  validateBackupRehearsalManifest,
} from "./backupRehearsal";

function argumentValue(name: string): string | null {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] || null : null;
}

async function sha256(filePath: string): Promise<string> {
  const content = await fs.readFile(filePath);
  return createHash("sha256").update(content).digest("hex");
}

async function main(): Promise<void> {
  const manifestPath = argumentValue("--manifest");
  const artifactDirectory = argumentValue("--artifact-directory");
  if (!manifestPath || !artifactDirectory) {
    throw new Error("Usage: tsx scripts/verify-backup-restore-rehearsal.ts --manifest <file> --artifact-directory <directory>");
  }

  const raw = await fs.readFile(path.resolve(manifestPath), "utf8");
  const manifest = JSON.parse(raw) as BackupRehearsalManifest;
  const failures = validateBackupRehearsalManifest(manifest);
  if (failures.length > 0) {
    process.stdout.write(JSON.stringify({ valid: false, failures }, null, 2));
    process.exitCode = 1;
    return;
  }

  for (const artifactName of REQUIRED_BACKUP_ARTIFACTS) {
    const artifact = manifest.artifacts[artifactName];
    const expectedPath = path.resolve(artifactDirectory, artifact.file);
    const artifactRoot = path.resolve(artifactDirectory);
    if (!expectedPath.startsWith(`${artifactRoot}${path.sep}`)) {
      process.stdout.write(JSON.stringify({ valid: false, failures: ["INVALID_ARTIFACT"] }, null, 2));
      process.exitCode = 1;
      return;
    }
    const actualHash = await sha256(expectedPath);
    if (actualHash !== artifact.sha256.toLowerCase()) {
      process.stdout.write(JSON.stringify({ valid: false, failures: ["INVALID_ARTIFACT"] }, null, 2));
      process.exitCode = 1;
      return;
    }
  }

  process.stdout.write(JSON.stringify({
    valid: true,
    contractVersion: manifest.contractVersion,
    artifactCount: REQUIRED_BACKUP_ARTIFACTS.length,
    migrationCount: manifest.migrationVersions.length,
    restoreTargetEnvironment: manifest.restoreTarget.environment,
  }, null, 2));
}

main().catch(() => {
  process.stdout.write(JSON.stringify({ valid: false, failures: ["INVALID_MANIFEST"] }, null, 2));
  process.exitCode = 1;
});

