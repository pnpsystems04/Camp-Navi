import { randomBytes } from "node:crypto";
import { configuredOrigins, developmentOperationsEnabled } from "./security";
import { compileTrustedProxies, type TrustedProxy } from "./proxy";

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  supabaseUrl: string;
  serviceRoleKey: string;
  liveQrSigningSecret: string;
  allowedOrigins: Set<string>;
  devOperationsEnabled: boolean;
  allowWebSocketQueryToken: boolean;
  trustedProxy: TrustedProxy;
  readinessCacheTtlMs: number;
  readinessMonitorEnabled: boolean;
  readinessMonitorIntervalMs: number;
  retentionJobEnabled: boolean;
  retentionJobIntervalMs: number;
  retentionJobBatchSize: number;
  operationalAlertWebhookUrl: string | null;
  operationalAlertWebhookToken: string | null;
  operationalAlertMinimumIntervalMs: number;
}

export class ServerConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ServerConfigurationError";
  }
}

function boundedInteger(
  environment: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const value = environment[name];
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new ServerConfigurationError(`${name} must be an integer between ${minimum} and ${maximum}.`);
  }
  return parsed;
}

function optionalHttpsWebhookUrl(environment: NodeJS.ProcessEnv): string | null {
  const configured = environment.OPERATIONAL_ALERT_WEBHOOK_URL?.trim();
  if (!configured) return null;
  try {
    const parsed = new URL(configured);
    if (parsed.protocol !== "https:") throw new Error("HTTPS is required.");
    return parsed.toString();
  } catch {
    throw new ServerConfigurationError("OPERATIONAL_ALERT_WEBHOOK_URL must be a valid HTTPS URL.");
  }
}

export function loadServerConfig(environment: NodeJS.ProcessEnv = process.env): ServerConfig {
  const nodeEnv = environment.NODE_ENV || "development";
  const supabaseUrl = environment.VITE_SUPABASE_URL || environment.SUPABASE_URL || "";
  const serviceRoleKey = environment.SUPABASE_SERVICE_ROLE_KEY || "";
  const liveQrSigningSecret = environment.LIVE_QR_SIGNING_SECRET
    || (nodeEnv === "production" ? "" : randomBytes(32).toString("hex"));

  if (!supabaseUrl) {
    throw new ServerConfigurationError("SUPABASE_URL is required. Add VITE_SUPABASE_URL to .env.local.");
  }
  if (!serviceRoleKey) {
    throw new ServerConfigurationError("SUPABASE_SERVICE_ROLE_KEY is required. Add it to .env.local.");
  }
  if (!liveQrSigningSecret) {
    throw new ServerConfigurationError("LIVE_QR_SIGNING_SECRET is required in production.");
  }

  const parsedPort = Number(environment.PORT);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 5173;
  let trustedProxy: TrustedProxy;
  try { trustedProxy = compileTrustedProxies(environment.TRUSTED_PROXY_CIDRS || ""); }
  catch { throw new ServerConfigurationError("TRUSTED_PROXY_CIDRS must contain explicit IP addresses or CIDRs with nonzero prefixes."); }
  return {
    port,
    nodeEnv,
    supabaseUrl,
    serviceRoleKey,
    liveQrSigningSecret,
    allowedOrigins: configuredOrigins(nodeEnv, port),
    devOperationsEnabled: developmentOperationsEnabled(environment),
    allowWebSocketQueryToken: environment.ALLOW_WS_QUERY_TOKEN === "true",
    trustedProxy,
    readinessCacheTtlMs: boundedInteger(environment, "READINESS_CACHE_TTL_MS", 5_000, 1_000, 60_000),
    readinessMonitorEnabled: environment.ENABLE_OPERATIONAL_MONITOR === "true",
    readinessMonitorIntervalMs: boundedInteger(
      environment,
      "READINESS_MONITOR_INTERVAL_MS",
      60_000,
      10_000,
      3_600_000,
    ),
    retentionJobEnabled: environment.ENABLE_RETENTION_JOB === "true",
    retentionJobIntervalMs: boundedInteger(
      environment,
      "RETENTION_JOB_INTERVAL_MS",
      86_400_000,
      900_000,
      604_800_000,
    ),
    retentionJobBatchSize: boundedInteger(
      environment,
      "RETENTION_JOB_BATCH_SIZE",
      1_000,
      1,
      10_000,
    ),
    operationalAlertWebhookUrl: optionalHttpsWebhookUrl(environment),
    operationalAlertWebhookToken: environment.OPERATIONAL_ALERT_WEBHOOK_TOKEN || null,
    operationalAlertMinimumIntervalMs: boundedInteger(
      environment,
      "OPERATIONAL_ALERT_MIN_INTERVAL_MS",
      900_000,
      60_000,
      86_400_000,
    ),
  };
}
