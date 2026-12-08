import type { Response } from "express";
import type { ServerLogger } from "./logging";

const OPERATIONAL_ERROR_CODES = new Set([
  "ADMIN_REQUIRED",
  "ALERT_ALREADY_RESOLVED",
  "ALERT_NOT_FOUND",
  "AUTH_REQUIRED",
  "CIVILIAN_REQUIRED",
  "DUPLICATE_ACTIVE_SESSION",
  "INVALID_ALERT_ACTION",
  "INVALID_ASSISTANCE_ACTION",
  "INVALID_CAPTURE_TIME",
  "INVALID_END_REASON",
  "INVALID_GATE_CODE",
  "INVALID_LATITUDE",
  "INVALID_LONGITUDE",
  "INVALID_CURSOR",
  "INVALID_REQUEST",
  "INVALID_SESSION_EXPIRY",
  "INVALID_SESSION_ID",
  "INVALID_USER_ID",
  "INVALID_USER_NAME",
  "INVALID_USER_TYPE",
  "NO_ACTIVE_MAP",
  "QR_GATE_MISMATCH",
  "QR_TOKEN_EXPIRED",
  "QR_TOKEN_INVALID",
  "QR_TOKEN_REQUIRED",
  "QR_TOKEN_USED",
  "SESSION_EXPIRED",
  "SESSION_NOT_ACTIVE",
  "SESSION_NOT_FOUND",
  "SESSION_OWNER_REQUIRED",
  "VISITOR_VISIT_INCOMPLETE",
  "VISITOR_MEDIA_OBJECT_REQUIRED",
]);

export function isJsonRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function getOperationalErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (isJsonRecord(error) && typeof error.message === "string") return error.message;
  return "INTERNAL_ERROR";
}

export function operationalErrorCode(error: unknown): string {
  const rawCode = getOperationalErrorMessage(error).split(/[:\s]/, 1)[0];
  return OPERATIONAL_ERROR_CODES.has(rawCode) ? rawCode : "INTERNAL_ERROR";
}

export function sendOperationalError(
  response: Response,
  error: unknown,
  logger?: ServerLogger,
  context: Record<string, unknown> = {},
) {
  const rawMessage = getOperationalErrorMessage(error);
  const code = operationalErrorCode(error);
  const status = code === "ADMIN_REQUIRED" || code === "CIVILIAN_REQUIRED" || code === "SESSION_OWNER_REQUIRED"
    ? 403
    : code === "DUPLICATE_ACTIVE_SESSION" || code === "QR_TOKEN_USED"
      ? 409
      : code === "SESSION_EXPIRED" || code === "SESSION_NOT_ACTIVE"
        ? 410
        : code === "ALERT_NOT_FOUND" || code === "SESSION_NOT_FOUND"
          ? 404
          : code === "INTERNAL_ERROR" ? 500 : 400;

  if (code === "INTERNAL_ERROR") {
    logger?.error("operational_request_failed", { ...context, error });
  } else {
    logger?.warn("operational_request_rejected", { ...context, code });
  }

  return response.status(status).json({
    code,
    message: code === "INTERNAL_ERROR" ? "Unable to complete the live operation." : rawMessage,
  });
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
