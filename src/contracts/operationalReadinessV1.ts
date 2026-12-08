/**
 * Public, secret-free operational probe contract.
 *
 * These payloads intentionally reveal only whether the process and its
 * required datastore are available. They never return configuration, schema,
 * table names, credentials, or provider error details.
 */
export const OPERATIONAL_READINESS_CONTRACT_VERSION = 1 as const;

export interface LivenessReportV1 {
  contractVersion: typeof OPERATIONAL_READINESS_CONTRACT_VERSION;
  status: "ok";
  checkedAt: string;
}

export interface ReadinessReportV1 {
  contractVersion: typeof OPERATIONAL_READINESS_CONTRACT_VERSION;
  status: "ready" | "not_ready";
  checkedAt: string;
  checks: {
    database: "ok" | "unavailable";
  };
}

