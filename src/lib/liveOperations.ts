import type { Json } from "../contracts/database.types";
import type { CampNaviSupabaseClient } from "./supabase";
import {
  parseLiveAlertActionOperation,
  parseLiveCheckoutOperation,
  parseLiveHeartbeatOperation,
  parseLiveLocationOperation,
  parseLiveSessionOperation,
  parseLiveSessionTakeoverOperation,
  type LiveHeartbeatOperationV1,
  type LiveAlertActionOperationV1,
  type LiveCheckoutOperationV1,
  type LiveLocationOperationV1,
  type LiveSessionOperationV1,
  type LiveSessionTakeoverOperationV1,
} from "../contracts/liveOperationsV1";
import { toServiceError } from "../contracts/serviceErrors";
import { LIVE_SESSION_DEFAULT_TTL_SECONDS } from "../contracts/liveTiming";

async function getDatabaseClient(client?: CampNaviSupabaseClient) {
  if (client) return client;
  const { typedSupabase } = await import("./supabase");
  return typedSupabase;
}
function asJson(value: unknown): Json {
  return value as Json;
}

export interface StartLiveSessionOptions {
  sessionId: string;
  userId: string;
  userName: string;
  userType: "civilian";
  gateCode: string;
  latitude?: number;
  longitude?: number;
  expiresInSeconds?: number;
  qrTokenId?: string;
  qrTokenHash?: string;
}

export async function startLiveSession(
  options: StartLiveSessionOptions,
  client?: CampNaviSupabaseClient,
): Promise<LiveSessionOperationV1> {
  const supabase = await getDatabaseClient(client);
  const { data, error } = await supabase.rpc("start_live_session_v1", {
    p_session_id: options.sessionId,
    p_user_id: options.userId,
    p_user_name: options.userName,
    p_user_type: options.userType,
    p_gate_code: options.gateCode,
    p_lat: options.latitude ?? null,
    p_lng: options.longitude ?? null,
    p_expires_in_seconds: options.expiresInSeconds ?? LIVE_SESSION_DEFAULT_TTL_SECONDS,
    p_qr_token_id: options.qrTokenId ?? null,
    p_qr_token_hash: options.qrTokenHash ?? null,
  });
  if (error) throw toServiceError(error) ?? new Error(error.message);
  return parseLiveSessionOperation(asJson(data));
}

export async function touchLiveSession(
  sessionId: string,
  userId: string,
): Promise<LiveHeartbeatOperationV1> {
  const supabase = await getDatabaseClient();
  const { data, error } = await supabase.rpc("touch_live_session_v1", {
    p_session_id: sessionId,
    p_user_id: userId,
  });
  if (error) throw toServiceError(error) ?? new Error(error.message);
  return parseLiveHeartbeatOperation(asJson(data));
}

export async function recordLiveLocation(
  sessionId: string,
  userId: string,
  latitude: number,
  longitude: number,
  capturedAt?: string,
  client?: CampNaviSupabaseClient,
): Promise<LiveLocationOperationV1> {
  const supabase = await getDatabaseClient(client);
  const { data, error } = await supabase.rpc("record_live_location_v1", {
    p_session_id: sessionId,
    p_user_id: userId,
    p_lat: latitude,
    p_lng: longitude,
    p_captured_at: capturedAt ?? null,
  });
  if (error) throw toServiceError(error) ?? new Error(error.message);
  return parseLiveLocationOperation(asJson(data));
}

export async function checkOutLiveSession(
  sessionId: string,
  userId: string,
  reason = "client",
  client?: CampNaviSupabaseClient,
): Promise<LiveCheckoutOperationV1> {
  const supabase = await getDatabaseClient(client);
  const { data, error } = await supabase.rpc("check_out_live_session_v1", {
    p_session_id: sessionId,
    p_user_id: userId,
    p_reason: reason,
  });
  if (error) throw toServiceError(error) ?? new Error(error.message);
  return parseLiveCheckoutOperation(asJson(data));
}

/** Explicit recovery: end this actor's prior sessions before retrying registration. */
export async function takeOverLiveSession(
  userId: string,
  client?: CampNaviSupabaseClient,
): Promise<LiveSessionTakeoverOperationV1> {
  const supabase = await getDatabaseClient(client);
  const { data, error } = await supabase.rpc("take_over_live_session_v1", { p_user_id: userId });
  if (error?.code === "PGRST202") {
    throw new Error("Continuing here is unavailable on this deployment. Ask gate personnel for help.");
  }
  if (error) throw toServiceError(error) ?? new Error(error.message);
  return parseLiveSessionTakeoverOperation(asJson(data));
}

export async function assignLiveAlert(
  alertId: string,
  adminId: string,
  note?: string,
): Promise<LiveAlertActionOperationV1> {
  const supabase = await getDatabaseClient();
  const { data, error } = await supabase.rpc("assign_alert_v1", {
    p_alert_id: alertId,
    p_assigned_admin_id: adminId,
    p_note: note ?? null,
    p_admin_id: null,
  });
  if (error) throw toServiceError(error) ?? new Error(error.message);
  return parseLiveAlertActionOperation(asJson(data));
}
