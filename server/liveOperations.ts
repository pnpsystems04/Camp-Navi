import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import {
  LIVE_CONNECTION_FRESH_SECONDS,
  LIVE_CONNECTION_STALE_SECONDS,
  LIVE_SESSION_DEFAULT_TTL_SECONDS,
  LIVE_SESSION_MAX_TTL_SECONDS,
  LIVE_LOCATION_MIN_INTERVAL_SECONDS,
} from "../src/contracts/liveTiming";

export const LIVE_QR_CONTRACT_VERSION = 1 as const;
export const LIVE_QR_TTL_SECONDS = 5 * 60;
export {
  LIVE_CONNECTION_FRESH_SECONDS,
  LIVE_CONNECTION_STALE_SECONDS,
  LIVE_SESSION_DEFAULT_TTL_SECONDS,
  LIVE_SESSION_MAX_TTL_SECONDS,
  LIVE_LOCATION_MIN_INTERVAL_SECONDS,
};

export type LiveConnectionStatus = "fresh" | "stale" | "offline" | "expired";

export interface LiveQrClaims {
  v: typeof LIVE_QR_CONTRACT_VERSION;
  jti: string;
  gate: string;
  iat: number;
  exp: number;
}

export interface IssuedLiveQrPayload {
  token: string;
  tokenId: string;
  tokenHash: string;
  gateCode: string;
  issuedAt: string;
  expiresAt: string;
}

export interface LivePageCursor {
  timestamp: string;
  id: string;
}

function encodeBase64Url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function decodeBase64Url(value: string): string | null {
  try {
    return Buffer.from(value, "base64url").toString("utf8");
  } catch {
    return null;
  }
}

function signBody(secret: string, body: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

function hasSafeTokenId(value: unknown): value is string {
  return typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function hasSafeGateCode(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= 80
    && /^[A-Za-z0-9_.:-]+$/.test(value);
}

export function issueLiveQrPayload(
  secret: string,
  gateCode: string,
  nowMs = Date.now(),
  ttlSeconds = LIVE_QR_TTL_SECONDS,
): IssuedLiveQrPayload {
  if (secret.length < 32) {
    throw new Error("LIVE_QR_SIGNING_SECRET must contain at least 32 characters.");
  }
  if (!hasSafeGateCode(gateCode)) {
    throw new RangeError("Invalid gate code.");
  }
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 30 || ttlSeconds > 15 * 60) {
    throw new RangeError("QR expiry must be between 30 seconds and 15 minutes.");
  }

  const issuedAtSeconds = Math.floor(nowMs / 1000);
  const expiresAtSeconds = issuedAtSeconds + ttlSeconds;
  const claims: LiveQrClaims = {
    v: LIVE_QR_CONTRACT_VERSION,
    jti: randomUUID(),
    gate: gateCode,
    iat: issuedAtSeconds,
    exp: expiresAtSeconds,
  };
  const body = encodeBase64Url(JSON.stringify(claims));
  const token = `campnavi.qr.v1.${body}.${signBody(secret, body)}`;

  return {
    token,
    tokenId: claims.jti,
    tokenHash: createHash("sha256").update(token).digest("hex"),
    gateCode,
    issuedAt: new Date(issuedAtSeconds * 1000).toISOString(),
    expiresAt: new Date(expiresAtSeconds * 1000).toISOString(),
  };
}

export function verifyLiveQrPayload(
  secret: string,
  token: string,
  nowMs = Date.now(),
): LiveQrClaims | null {
  if (secret.length < 32 || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 5 || parts[0] !== "campnavi" || parts[1] !== "qr" || parts[2] !== "v1") {
    return null;
  }

  const body = parts[3];
  const presentedSignature = parts[4];
  const expectedSignature = signBody(secret, body);
  const presentedBuffer = Buffer.from(presentedSignature, "utf8");
  const expectedBuffer = Buffer.from(expectedSignature, "utf8");
  if (
    presentedBuffer.length !== expectedBuffer.length
    || !timingSafeEqual(presentedBuffer, expectedBuffer)
  ) {
    return null;
  }

  const decoded = decodeBase64Url(body);
  if (!decoded) return null;

  try {
    const claims = JSON.parse(decoded) as Partial<LiveQrClaims>;
    const nowSeconds = Math.floor(nowMs / 1000);
    if (
      claims.v !== LIVE_QR_CONTRACT_VERSION
      || !hasSafeTokenId(claims.jti)
      || !hasSafeGateCode(claims.gate)
      || !Number.isInteger(claims.iat)
      || !Number.isInteger(claims.exp)
      || (claims.exp as number) <= nowSeconds
      || (claims.exp as number) - (claims.iat as number) > 15 * 60
      || (claims.iat as number) > nowSeconds + 60
    ) {
      return null;
    }
    return claims as LiveQrClaims;
  } catch {
    return null;
  }
}

export function hashLiveQrPayload(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function encodeLivePageCursor(cursor: LivePageCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

export function decodeLivePageCursor(value: string | null | undefined): LivePageCursor | null {
  if (!value || value.length > 512) return null;
  try {
    const decoded = Buffer.from(value, "base64url").toString("utf8");
    const parsed = JSON.parse(decoded) as Partial<LivePageCursor>;
    if (
      typeof parsed.timestamp !== "string"
      || Number.isNaN(Date.parse(parsed.timestamp))
      || typeof parsed.id !== "string"
      || parsed.id.length === 0
      || parsed.id.length > 160
    ) {
      return null;
    }
    return { timestamp: new Date(parsed.timestamp).toISOString(), id: parsed.id };
  } catch {
    return null;
  }
}

export function parseLivePageLimit(value: string | null | undefined, defaultLimit = 50): number {
  if (value === null || value === undefined || value === "") return defaultLimit;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
    throw new RangeError("INVALID_REQUEST: limit must be an integer between 1 and 100.");
  }
  return parsed;
}

export function getLiveConnectionStatus(
  lastActive: string,
  expiresAt: string,
  nowMs = Date.now(),
): LiveConnectionStatus {
  if (Date.parse(expiresAt) <= nowMs) return "expired";
  const ageSeconds = Math.max(0, (nowMs - Date.parse(lastActive)) / 1000);
  if (ageSeconds <= LIVE_CONNECTION_FRESH_SECONDS) return "fresh";
  if (ageSeconds <= LIVE_CONNECTION_STALE_SECONDS) return "stale";
  return "offline";
}
