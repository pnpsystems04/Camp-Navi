import { randomUUID } from "node:crypto";
import type { RawData } from "ws";
import type { ActiveSession, WSClientMessage } from "../src/contracts/runtimeOperations";
import { isCoordinate } from "./geofence";

const WS_MESSAGE_TYPES = new Set(["register", "location_ping", "session_close"]);
const USER_TYPES = new Set(["civilian"]);

function rawMessageToText(raw: RawData): string {
  if (Buffer.isBuffer(raw)) return raw.toString("utf8");
  if (raw instanceof ArrayBuffer) return Buffer.from(raw).toString("utf8");
  return Buffer.concat(raw).toString("utf8");
}

export { isCoordinate } from "./geofence";

export function isSafeIdentifier(value: unknown, maxLength = 120): value is string {
  return (
    typeof value === "string"
    && value.length > 0
    && value.length <= maxLength
    && /^[A-Za-z0-9_.:-]+$/.test(value)
  );
}

export function sanitizeDisplayName(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const sanitized = value
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[<>"']/g, "")
    .trim()
    .slice(0, 80);
  return sanitized || fallback;
}

export function parseWebSocketMessage(raw: RawData): WSClientMessage | null {
  try {
    const value = JSON.parse(rawMessageToText(raw)) as Partial<WSClientMessage>;
    if (!value || typeof value !== "object" || !WS_MESSAGE_TYPES.has(String(value.type))) {
      return null;
    }
    if (value.sessionId !== undefined && !isSafeIdentifier(value.sessionId)) return null;
    if (value.userId !== undefined && !isSafeIdentifier(value.userId)) return null;
    if (value.userName !== undefined && typeof value.userName !== "string") return null;
    if (
      value.userType !== undefined
      && (typeof value.userType !== "string" || !USER_TYPES.has(value.userType))
    ) {
      return null;
    }
    if (
      value.gateCode !== undefined
      && (typeof value.gateCode !== "string" || value.gateCode.length > 80)
    ) {
      return null;
    }
    if (value.latitude !== undefined && !isCoordinate(value.latitude, -90, 90)) return null;
    if (value.longitude !== undefined && !isCoordinate(value.longitude, -180, 180)) return null;
    return value as WSClientMessage;
  } catch {
    return null;
  }
}

export function createNavigationSessionId(): string {
  return `sess_${randomUUID()}`;
}

export function ownsBoundSession(
  boundSessionId: string | null,
  requestedSessionId: string | undefined,
  session: Pick<ActiveSession, "sessionId" | "userId"> | null,
  authenticatedUserId: string,
): boolean {
  if (!boundSessionId || !session) return false;
  if (requestedSessionId !== undefined && requestedSessionId !== boundSessionId) return false;
  return session.sessionId === boundSessionId && session.userId === authenticatedUserId;
}
