import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../src/contracts/database.types";
import {
  OPERATIONAL_READINESS_CONTRACT_VERSION,
  type LivenessReportV1,
  type ReadinessReportV1,
} from "../src/contracts/operationalReadinessV1";

export type DatabaseReadinessProbe = () => Promise<boolean>;

export interface OperationalReadinessService {
  liveness(): LivenessReportV1;
  readiness(): Promise<ReadinessReportV1>;
}

export interface ReadinessServiceOptions {
  databaseProbe: DatabaseReadinessProbe;
  cacheTtlMs: number;
  now?: () => Date;
}

function livenessReport(now: Date): LivenessReportV1 {
  return {
    contractVersion: OPERATIONAL_READINESS_CONTRACT_VERSION,
    status: "ok",
    checkedAt: now.toISOString(),
  };
}

function readinessReport(databaseAvailable: boolean, now: Date): ReadinessReportV1 {
  return {
    contractVersion: OPERATIONAL_READINESS_CONTRACT_VERSION,
    status: databaseAvailable ? "ready" : "not_ready",
    checkedAt: now.toISOString(),
    checks: { database: databaseAvailable ? "ok" : "unavailable" },
  };
}

/**
 * Uses a HEAD request with no result body. The public readiness response never
 * exposes the table used to verify the database connection or the provider's
 * error details.
 */
export function createSupabaseReadinessProbe(
  db: SupabaseClient<Database>,
): DatabaseReadinessProbe {
  return async () => {
    try {
      const { error } = await db.from("gates").select("id", { count: "exact", head: true });
      return !error;
    } catch {
      return false;
    }
  };
}

export function createOperationalReadinessService({
  databaseProbe,
  cacheTtlMs,
  now = () => new Date(),
}: ReadinessServiceOptions): OperationalReadinessService {
  let cached: { createdAtMs: number; report: ReadinessReportV1 } | null = null;
  let inFlight: Promise<ReadinessReportV1> | null = null;

  async function readiness(): Promise<ReadinessReportV1> {
    const checkStartedAt = now();
    if (cached && checkStartedAt.getTime() - cached.createdAtMs < cacheTtlMs) {
      return cached.report;
    }
    if (inFlight) return inFlight;

    inFlight = (async () => {
      let databaseAvailable = false;
      try {
        databaseAvailable = await databaseProbe();
      } catch {
        databaseAvailable = false;
      }
      const report = readinessReport(databaseAvailable, now());
      cached = { createdAtMs: checkStartedAt.getTime(), report };
      return report;
    })();

    try {
      return await inFlight;
    } finally {
      inFlight = null;
    }
  }

  return {
    liveness: () => livenessReport(now()),
    readiness,
  };
}
