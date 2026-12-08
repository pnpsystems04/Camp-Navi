import type { Json } from "./database.types";

export const LIVE_OPERATIONS_CONTRACT_VERSION = 1 as const;

export type LiveSessionStatus = "active" | "checked_out" | "expired";
export type LiveAlertStatus =
  | "open"
  | "acknowledged"
  | "assistance_requested"
  | "resolved";
export type LiveAlertAction =
  | "acknowledged"
  | "assigned"
  | "assistance_requested"
  | "resolved";

export interface LiveSafetyV1 {
  is_within_geofence: boolean;
  is_in_restricted_zone: boolean;
  zone_id: string | null;
  map_canvas_id: string;
  map_version: number;
}

export interface LiveSessionOperationV1 {
  contract_version: typeof LIVE_OPERATIONS_CONTRACT_VERSION;
  kind: "campnavi.live-session";
  session: {
    session_id: string;
    user_id: string;
    user_name: string;
    user_type: "civilian";
    gate_id: string;
    gate_code: string;
    checked_in_at: string;
    expires_at: string;
    status: "active";
    map_canvas_id: string;
    map_version: number;
  };
  safety: LiveSafetyV1;
  alert_id: string;
}

export interface LiveLocationOperationV1 {
  contract_version: typeof LIVE_OPERATIONS_CONTRACT_VERSION;
  kind: "campnavi.live-location";
  session_id: string;
  status: LiveSessionStatus;
  error_code?: "SESSION_NOT_ACTIVE" | "SESSION_EXPIRED";
  latitude?: number;
  longitude?: number;
  is_within_geofence?: boolean;
  is_in_restricted_zone?: boolean;
  zone_id?: string | null;
  map_canvas_id?: string;
  map_version?: number;
  captured_at?: string;
  stored_location?: boolean;
  alerts?: Json[];
}

export interface LiveHeartbeatOperationV1 {
  contract_version: typeof LIVE_OPERATIONS_CONTRACT_VERSION;
  kind: "campnavi.live-session-heartbeat";
  session_id: string;
  status: LiveSessionStatus;
  last_active?: string;
}

export interface LiveCheckoutOperationV1 {
  contract_version: typeof LIVE_OPERATIONS_CONTRACT_VERSION;
  kind: "campnavi.live-session-checkout";
  session_id: string;
  status: LiveSessionStatus;
  checked_out_at?: string;
  alert_id?: string;
  idempotent?: boolean;
}

export interface LiveSessionTakeoverOperationV1 {
  contract_version: typeof LIVE_OPERATIONS_CONTRACT_VERSION;
  kind: "campnavi.live-session-takeover";
  ended_session_ids: string[];
}

export interface LiveAlertActionOperationV1 {
  contract_version: typeof LIVE_OPERATIONS_CONTRACT_VERSION;
  kind: "campnavi.alert-action";
  action: LiveAlertAction;
  alert: {
    id: string;
    status: LiveAlertStatus;
    acknowledged_by: string | null;
    acknowledged_at: string | null;
    assigned_admin_id: string | null;
    assistance_action: string | null;
    assistance_at: string | null;
    assistance_notes: string | null;
    resolved_by: string | null;
    resolved_at: string | null;
    operator_notes: string | null;
    updated_at: string;
  };
}

type JsonRecord = { [key: string]: Json | undefined };

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

export function parseLiveSessionOperation(value: Json): LiveSessionOperationV1 {
  if (
    !isRecord(value)
    || value.contract_version !== LIVE_OPERATIONS_CONTRACT_VERSION
    || value.kind !== "campnavi.live-session"
    || !isRecord(value.session)
    || !isRecord(value.safety)
    || !isString(value.alert_id)
    || !isString(value.session.session_id)
    || !isString(value.session.user_id)
    || !isString(value.session.gate_code)
    || !isPositiveInteger(value.session.map_version)
    || !isString(value.safety.map_canvas_id)
    || !isPositiveInteger(value.safety.map_version)
    || typeof value.safety.is_within_geofence !== "boolean"
    || typeof value.safety.is_in_restricted_zone !== "boolean"
  ) {
    throw new Error("Live session response does not match contract version 1.");
  }
  return value as unknown as LiveSessionOperationV1;
}

export function parseLiveLocationOperation(value: Json): LiveLocationOperationV1 {
  if (
    !isRecord(value)
    || value.contract_version !== LIVE_OPERATIONS_CONTRACT_VERSION
    || value.kind !== "campnavi.live-location"
    || !isString(value.session_id)
    || !["active", "checked_out", "expired"].includes(String(value.status))
  ) {
    throw new Error("Live location response does not match contract version 1.");
  }
  return value as unknown as LiveLocationOperationV1;
}

export function parseLiveHeartbeatOperation(value: Json): LiveHeartbeatOperationV1 {
  if (
    !isRecord(value)
    || value.contract_version !== LIVE_OPERATIONS_CONTRACT_VERSION
    || value.kind !== "campnavi.live-session-heartbeat"
    || !isString(value.session_id)
    || !["active", "checked_out", "expired"].includes(String(value.status))
  ) {
    throw new Error("Live heartbeat response does not match contract version 1.");
  }
  return value as unknown as LiveHeartbeatOperationV1;
}

export function parseLiveCheckoutOperation(value: Json): LiveCheckoutOperationV1 {
  if (
    !isRecord(value)
    || value.contract_version !== LIVE_OPERATIONS_CONTRACT_VERSION
    || value.kind !== "campnavi.live-session-checkout"
    || !isString(value.session_id)
    || !["active", "checked_out", "expired"].includes(String(value.status))
  ) {
    throw new Error("Live checkout response does not match contract version 1.");
  }
  return value as unknown as LiveCheckoutOperationV1;
}

export function parseLiveSessionTakeoverOperation(value: Json): LiveSessionTakeoverOperationV1 {
  if (
    !isRecord(value)
    || value.contract_version !== LIVE_OPERATIONS_CONTRACT_VERSION
    || value.kind !== "campnavi.live-session-takeover"
    || !Array.isArray(value.ended_session_ids)
    || !value.ended_session_ids.every(isString)
    || new Set(value.ended_session_ids).size !== value.ended_session_ids.length
  ) {
    throw new Error("Live session takeover response does not match contract version 1.");
  }
  return value as unknown as LiveSessionTakeoverOperationV1;
}

export function parseLiveAlertActionOperation(value: Json): LiveAlertActionOperationV1 {
  if (
    !isRecord(value)
    || value.contract_version !== LIVE_OPERATIONS_CONTRACT_VERSION
    || value.kind !== "campnavi.alert-action"
    || !["acknowledged", "assigned", "assistance_requested", "resolved"]
      .includes(String(value.action))
    || !isRecord(value.alert)
    || !isString(value.alert.id)
    || !["open", "acknowledged", "assistance_requested", "resolved"]
      .includes(String(value.alert.status))
  ) {
    throw new Error("Alert action response does not match contract version 1.");
  }
  return value as unknown as LiveAlertActionOperationV1;
}
