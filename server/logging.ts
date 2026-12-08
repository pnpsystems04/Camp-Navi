import { randomUUID } from "node:crypto";
import type { Request, RequestHandler } from "express";

export interface CorrelationContext extends Record<string, unknown> {
  requestId: string;
  sessionId?: string;
}

export type LogFields = Record<string, unknown>;
export type LogLevel = "debug" | "info" | "warn" | "error";

export interface ServerLogger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

export type CorrelatedRequest = Request & {
  correlation?: CorrelationContext;
};

const SENSITIVE_KEY = /(?:authorization|token|secret|password|credential|api[_-]?key|service[_-]?role)/i;
const LOCATION_KEY = /(?:latitude|longitude|coordinates|location|\blat\b|\blng\b|accuracy)/i;
const SENSITIVE_VALUE = /(?:\bBearer\s+\S+|\beyJ[A-Za-z0-9_-]*\.|\bsb_[A-Za-z0-9_-]+)/i;
const MAX_REDACTION_DEPTH = 8;

function redactString(value: string): string {
  return SENSITIVE_VALUE.test(value) ? "[REDACTED]" : value;
}

export function redactLogValue(value: unknown, depth = 0): unknown {
  if (depth > MAX_REDACTION_DEPTH) return "[TRUNCATED]";
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean" || value === null || value === undefined) {
    return value;
  }
  if (value instanceof Error) return { name: value.name, message: redactString(value.message) };
  if (Array.isArray(value)) return value.map((item) => redactLogValue(item, depth + 1));
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [
      key,
      SENSITIVE_KEY.test(key) || LOCATION_KEY.test(key)
        ? "[REDACTED]"
        : redactLogValue(item, depth + 1),
    ]));
  }
  return String(value);
}

export function createCorrelationId(prefix = "req"): string {
  return `${prefix}_${randomUUID()}`;
}

export function getCorrelationContext(request: Request): CorrelationContext {
  const correlated = request as CorrelatedRequest;
  if (!correlated.correlation) {
    correlated.correlation = { requestId: createCorrelationId() };
  }
  return correlated.correlation;
}

export function withSessionCorrelation(
  request: Request,
  sessionId: string | undefined,
): CorrelationContext {
  const context = getCorrelationContext(request);
  if (sessionId) context.sessionId = sessionId;
  return context;
}

export function createLogger(
  write: (line: string) => void = (line) => console.log(line),
): ServerLogger {
  function log(level: LogLevel, event: string, fields: LogFields = {}) {
    write(JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      event,
      ...redactLogValue(fields) as LogFields,
    }));
  }

  return {
    debug: (event, fields) => log("debug", event, fields),
    info: (event, fields) => log("info", event, fields),
    warn: (event, fields) => log("warn", event, fields),
    error: (event, fields) => log("error", event, fields),
  };
}

export function requestCorrelationMiddleware(logger: ServerLogger): RequestHandler {
  return (request, response, next) => {
    const supplied = request.get("x-request-id");
    const requestId = supplied && /^[A-Za-z0-9_.:-]{1,120}$/.test(supplied)
      ? supplied
      : createCorrelationId();
    const context = getCorrelationContext(request);
    context.requestId = requestId;
    response.setHeader("X-Request-Id", requestId);

    const startedAt = Date.now();
    response.on("finish", () => {
      logger.info("http_request_completed", {
        requestId,
        sessionId: context.sessionId,
        method: request.method,
        statusCode: response.statusCode,
        durationMs: Date.now() - startedAt,
      });
    });
    next();
  };
}
