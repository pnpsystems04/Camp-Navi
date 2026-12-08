import WebSocket from "ws";

export interface PilotLoadTestConfig {
  baseUrl: URL;
  gateCode: string;
  adminToken: string;
  civilianTokens: string[];
  concurrency: number;
  adminMonitorRequests: number;
  timeoutMs: number;
}

export interface PilotLoadTestSummary {
  target: "staging";
  concurrentNavigations: number;
  adminMonitorRequests: number;
  adminWebSocketUpdates: number;
  durationMs: number;
  latencyMs: Record<string, { count: number; p50: number; p95: number; max: number }>;
}

type FetchLike = typeof globalThis.fetch;

interface TimedValue<T> {
  value: T;
  durationMs: number;
}

class LoadTestFailure extends Error {
  constructor(readonly operation: string, readonly statusCode?: number) {
    super(operation);
  }
}

export class PilotLoadTestConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PilotLoadTestConfigurationError";
  }
}

export function loadPilotLoadTestConfig(environment: NodeJS.ProcessEnv = process.env): PilotLoadTestConfig {
  if (environment.CAMP_NAVI_LOAD_TARGET !== "staging") {
    throw new PilotLoadTestConfigurationError("CAMP_NAVI_LOAD_TARGET must be staging.");
  }
  if (environment.CAMP_NAVI_LOAD_CONFIRM !== "STAGING_ONLY") {
    throw new PilotLoadTestConfigurationError("Set CAMP_NAVI_LOAD_CONFIRM=STAGING_ONLY before running a load test.");
  }
  const baseUrlValue = environment.CAMP_NAVI_LOAD_BASE_URL;
  if (!baseUrlValue) throw new PilotLoadTestConfigurationError("CAMP_NAVI_LOAD_BASE_URL is required.");
  let baseUrl: URL;
  try {
    baseUrl = new URL(baseUrlValue);
  } catch {
    throw new PilotLoadTestConfigurationError("CAMP_NAVI_LOAD_BASE_URL must be a valid HTTPS URL.");
  }
  if (baseUrl.protocol !== "https:" || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
    throw new PilotLoadTestConfigurationError("CAMP_NAVI_LOAD_BASE_URL must be a clean HTTPS origin URL.");
  }
  const adminToken = environment.CAMP_NAVI_LOAD_ADMIN_TOKEN;
  if (!adminToken || adminToken.length > 4_096) {
    throw new PilotLoadTestConfigurationError("CAMP_NAVI_LOAD_ADMIN_TOKEN is required.");
  }
  const civilianTokens = parseCivilianTokens(environment.CAMP_NAVI_LOAD_CIVILIAN_TOKENS);
  const concurrency = boundedInteger(environment, "CAMP_NAVI_LOAD_CONCURRENCY", 5, 1, 50);
  if (civilianTokens.length < concurrency) {
    throw new PilotLoadTestConfigurationError(
      "CAMP_NAVI_LOAD_CIVILIAN_TOKENS must provide one token per concurrent navigation.",
    );
  }
  return {
    baseUrl,
    gateCode: environment.CAMP_NAVI_LOAD_GATE_CODE || "GATE_BONI_2",
    adminToken,
    civilianTokens,
    concurrency,
    adminMonitorRequests: boundedInteger(environment, "CAMP_NAVI_LOAD_ADMIN_MONITOR_REQUESTS", 5, 1, 50),
    timeoutMs: boundedInteger(environment, "CAMP_NAVI_LOAD_TIMEOUT_MS", 15_000, 1_000, 60_000),
  };
}

export async function runPilotLoadTest(
  config: PilotLoadTestConfig,
  fetch: FetchLike = globalThis.fetch,
): Promise<PilotLoadTestSummary> {
  const startedAt = performance.now();
  const latency: Record<string, number[]> = {
    qr: [],
    checkIn: [],
    location: [],
    adminRead: [],
    checkOut: [],
  };
  const monitor = await connectAdminMonitor(config);
  const checkedIn: Array<{ sessionId: string; token: string }> = [];
  let adminWebSocketUpdates = 0;

  try {
    await monitor.waitForInitial(config.timeoutMs);
    const adminReads = Array.from({ length: config.adminMonitorRequests }, () => timed(async () => {
      const response = await fetchWithTimeout(
        new URL("/api/live/sessions?limit=50", config.baseUrl),
        { headers: { Authorization: `Bearer ${config.adminToken}` } },
        fetch,
        config.timeoutMs,
      );
      if (!response.ok) throw new LoadTestFailure("admin_read", response.status);
      return undefined;
    }));

    const navigationResults = await Promise.allSettled(config.civilianTokens.slice(0, config.concurrency).map(async (token, index) => {
      const qr = await timed(async () => {
        const response = await fetchWithTimeout(
          new URL(`/api/qr-payload/${encodeURIComponent(config.gateCode)}`, config.baseUrl),
          undefined,
          fetch,
          config.timeoutMs,
        );
        if (!response.ok) throw new LoadTestFailure("qr", response.status);
        const data = await response.json() as { payload?: unknown };
        if (typeof data.payload !== "string") throw new LoadTestFailure("qr_contract");
        return data.payload;
      });
      latency.qr.push(qr.durationMs);

      const checkIn = await timed(async () => {
        const response = await fetchWithTimeout(
          new URL("/api/live/sessions/check-in", config.baseUrl),
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              qrPayload: qr.value,
              userName: `Pilot Load Worker ${index + 1}`,
              latitude: 14.610426,
              longitude: 121.053093,
            }),
          },
          fetch,
          config.timeoutMs,
        );
        if (response.status !== 201) throw new LoadTestFailure("check_in", response.status);
        const data = await response.json() as { session?: { session_id?: unknown } };
        if (typeof data.session?.session_id !== "string") throw new LoadTestFailure("check_in_contract");
        return data.session.session_id;
      });
      latency.checkIn.push(checkIn.durationMs);
      checkedIn.push({ sessionId: checkIn.value, token });

      const location = await timed(async () => {
        const response = await fetchWithTimeout(
          new URL(`/api/live/sessions/${encodeURIComponent(checkIn.value)}/location`, config.baseUrl),
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ latitude: 14.610426, longitude: 121.053093 }),
          },
          fetch,
          config.timeoutMs,
        );
        if (!response.ok) throw new LoadTestFailure("location", response.status);
      });
      latency.location.push(location.durationMs);
    }));
    const adminReadResults = await Promise.allSettled(adminReads);
    const navigationFailure = navigationResults.find((result): result is PromiseRejectedResult => result.status === "rejected");
    const adminReadFailure = adminReadResults.find((result): result is PromiseRejectedResult => result.status === "rejected");
    if (navigationFailure) throw navigationFailure.reason;
    if (adminReadFailure) throw adminReadFailure.reason;
    for (const result of adminReadResults) {
      if (result.status === "fulfilled") latency.adminRead.push(result.value.durationMs);
    }
    adminWebSocketUpdates = await monitor.waitForUpdates(2, config.timeoutMs);
  } finally {
    await Promise.allSettled(checkedIn.map(async ({ sessionId, token }) => {
      const checkOut = await timed(async () => {
        const response = await fetchWithTimeout(
          new URL(`/api/live/sessions/${encodeURIComponent(sessionId)}/check-out`, config.baseUrl),
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ reason: "pilot_load_test" }),
          },
          fetch,
          config.timeoutMs,
        );
        if (!response.ok) throw new LoadTestFailure("check_out", response.status);
      });
      latency.checkOut.push(checkOut.durationMs);
    }));
    monitor.close();
  }

  return {
    target: "staging",
    concurrentNavigations: config.concurrency,
    adminMonitorRequests: config.adminMonitorRequests,
    adminWebSocketUpdates,
    durationMs: Math.round(performance.now() - startedAt),
    latencyMs: Object.fromEntries(Object.entries(latency).map(([operation, measurements]) => [
      operation,
      summarizeLatency(measurements),
    ])),
  };
}

export function toSafeLoadTestFailure(error: unknown): { success: false; operation: string; statusCode?: number } {
  if (error instanceof PilotLoadTestConfigurationError) {
    return { success: false, operation: "configuration_error" };
  }
  if (error instanceof LoadTestFailure) {
    return { success: false, operation: error.operation, statusCode: error.statusCode };
  }
  return { success: false, operation: "unexpected_failure" };
}

function parseCivilianTokens(value: string | undefined): string[] {
  if (!value) throw new PilotLoadTestConfigurationError("CAMP_NAVI_LOAD_CIVILIAN_TOKENS is required.");
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length === 0 || parsed.some((token) => typeof token !== "string" || token.length === 0 || token.length > 4_096)) {
      throw new Error();
    }
    return parsed;
  } catch {
    throw new PilotLoadTestConfigurationError(
      "CAMP_NAVI_LOAD_CIVILIAN_TOKENS must be a JSON array of access tokens.",
    );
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
    throw new PilotLoadTestConfigurationError(
      `${name} must be an integer between ${minimum} and ${maximum}.`,
    );
  }
  return parsed;
}

async function timed<T>(operation: () => Promise<T>): Promise<TimedValue<T>> {
  const startedAt = performance.now();
  const value = await operation();
  return { value, durationMs: performance.now() - startedAt };
}

async function fetchWithTimeout(
  input: URL,
  init: RequestInit | undefined,
  fetch: FetchLike,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

function summarizeLatency(values: number[]): { count: number; p50: number; p95: number; max: number } {
  const ordered = [...values].sort((left, right) => left - right);
  if (ordered.length === 0) return { count: 0, p50: 0, p95: 0, max: 0 };
  return {
    count: ordered.length,
    p50: Math.round(percentile(ordered, 0.5)),
    p95: Math.round(percentile(ordered, 0.95)),
    max: Math.round(ordered[ordered.length - 1]),
  };
}

function percentile(values: number[], percent: number): number {
  return values[Math.min(values.length - 1, Math.ceil(values.length * percent) - 1)];
}

function connectAdminMonitor(config: PilotLoadTestConfig) {
  const websocketUrl = new URL(config.baseUrl);
  websocketUrl.protocol = websocketUrl.protocol === "https:" ? "wss:" : "ws:";
  websocketUrl.pathname = "/ws";
  websocketUrl.search = "";
  const socket = new WebSocket(websocketUrl, ["campnavi", config.adminToken]);
  let liveFeedUpdates = 0;
  let initialResolved = false;
  let initialResolve: (() => void) | undefined;
  let initialReject: (() => void) | undefined;
  const initial = new Promise<void>((resolve, reject) => {
    initialResolve = resolve;
    initialReject = () => reject(new LoadTestFailure("admin_websocket"));
  });

  socket.on("message", (raw) => {
    try {
      const value = JSON.parse(raw.toString()) as { type?: unknown };
      if (value.type !== "live_feed_update") return;
      liveFeedUpdates += 1;
      if (!initialResolved) {
        initialResolved = true;
        initialResolve?.();
      }
    } catch {
      // Unrecognized monitor messages are not load-test payload evidence.
    }
  });
  socket.on("error", () => initialReject?.());
  socket.on("close", () => {
    if (!initialResolved) initialReject?.();
  });

  return {
    waitForInitial: (timeoutMs: number) => withTimeout(initial, timeoutMs, "admin_websocket_timeout"),
    waitForUpdates: async (minimum: number, timeoutMs: number) => {
      const startedAt = Date.now();
      while (liveFeedUpdates < minimum) {
        if (Date.now() - startedAt >= timeoutMs) throw new LoadTestFailure("admin_websocket_updates");
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      return liveFeedUpdates;
    },
    close: () => socket.close(),
  };
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, operation: string): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new LoadTestFailure(operation)), timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
