import { isStaffUser } from "../contracts/staffAccess";
import type { CivilianVisitorActivation } from "../contracts/visitorSession";
import type { Json } from "../contracts/database.types";
import type { CampNaviSupabaseClient } from "./supabase";

async function getDatabaseClient(client?: CampNaviSupabaseClient) {
  if (client) return client;
  const { typedSupabase } = await import("./supabase");
  return typedSupabase;
}

export const VISITOR_TERMS_VERSION = "visitor-terms-v1";
export const VISITOR_PRIVACY_NOTICE_VERSION = "visitor-privacy-v1";
export const VISITOR_MEDIA_BUCKET = "visitor-verification";

export type VisitorMediaKind = "id_front" | "id_back" | "current_photo";

export interface VisitorQrClaims {
  v: 1;
  jti: string;
  gate: string;
  iat: number;
  exp: number;
}

export interface VisitorDraft {
  visitId: string;
  gateCode: string;
  status: string;
  draftExpiresAt: string;
}

export interface VisitorActivation {
  visitId: string;
  sessionId: string;
  status: "active";
  destinationName: string;
}

export interface VisitorProfile {
  id: string;
  fullName: string;
  purpose: string;
  gateCode: string;
  status: string;
  destinationName: string | null;
  destinationFacilityId: number | null;
  destinationEntranceLocationId: number | null;
  sessionId: string | null;
  termsVersion: string | null;
  privacyNoticeVersion: string | null;
  termsAcceptedAt: string | null;
  privacyNoticeAcknowledgedAt: string | null;
  submittedAt: string | null;
  activatedAt: string | null;
  checkedOutAt: string | null;
  createdAt: string;
  media: Array<{
    id: string;
    kind: VisitorMediaKind;
    storagePath: string;
    mimeType: string;
    byteSize: number;
    capturedAt: string;
    retentionUntil: string;
    signedUrl?: string;
  }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asJsonRecord(value: Json): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function readBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  return atob(normalized);
}

export function getVisitorQrPayload(locationLike: Pick<Location, "search" | "hash"> = window.location): string | null {
  const query = new URLSearchParams(locationLike.search).get("token")
    ?? new URLSearchParams(locationLike.search).get("qrPayload");
  if (query) return query;
  const hash = locationLike.hash.replace(/^#/, "");
  return new URLSearchParams(hash).get("token") ?? (hash.startsWith("campnavi.qr.") ? hash : null);
}

export function parseVisitorQrPayload(token: string): VisitorQrClaims {
  const parts = token.split(".");
  if (parts.length !== 5 || parts[0] !== "campnavi" || parts[1] !== "qr" || parts[2] !== "v1") {
    throw new Error("The civilian access QR code is invalid.");
  }
  const parsed = JSON.parse(readBase64Url(parts[3])) as Partial<VisitorQrClaims>;
  if (
    parsed.v !== 1
    || typeof parsed.jti !== "string"
    || typeof parsed.gate !== "string"
    || typeof parsed.iat !== "number"
    || typeof parsed.exp !== "number"
    || parsed.exp * 1_000 <= Date.now()
  ) {
    throw new Error("The civilian access QR code is expired or invalid.");
  }
  return parsed as VisitorQrClaims;
}

async function sha256Hex(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error("This browser cannot validate the civilian access QR code.");
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function hashVisitorQrPayload(token: string): Promise<string> {
  return sha256Hex(token);
}

async function getAnonymousUserId(): Promise<string> {
  const typedSupabase = await getDatabaseClient();
  const { data, error } = await typedSupabase.auth.getUser();
  if (error || !data.user || isStaffUser(data.user) || data.user.is_anonymous !== true) {
    throw new Error("A temporary civilian session is required.");
  }
  return data.user.id;
}

export async function startTemporaryVisitorSession(): Promise<string> {
  const typedSupabase = await getDatabaseClient();
  const { data: current } = await typedSupabase.auth.getUser();
  if (current.user && isStaffUser(current.user)) {
    throw new Error("Administrator sessions cannot be used for civilian entry.");
  }
  if (current.user) await typedSupabase.auth.signOut();
  const { data, error } = await typedSupabase.auth.signInAnonymously();
  if (error || !data.user) throw new Error(error?.message || "Unable to start a temporary civilian session.");
  return data.user.id;
}

export async function createVisitorDraft(token: string): Promise<VisitorDraft> {
  const typedSupabase = await getDatabaseClient();
  const claims = parseVisitorQrPayload(token);
  const tokenHash = await sha256Hex(token);
  const { data, error } = await typedSupabase.rpc("create_visitor_draft_v1", {
    p_qr_token_id: claims.jti,
    p_qr_token_hash: tokenHash,
    p_gate_code: claims.gate,
    p_terms_version: VISITOR_TERMS_VERSION,
    p_privacy_notice_version: VISITOR_PRIVACY_NOTICE_VERSION,
  });
  if (error) throw new Error(error.message || "Unable to reserve the civilian visitor draft.");
  const result = asJsonRecord(data);
  const visitId = asString(result.visit_id);
  if (!visitId) throw new Error("The visitor draft response was invalid.");
  return {
    visitId,
    gateCode: asString(result.gate_code, claims.gate),
    status: asString(result.status, "draft"),
    draftExpiresAt: asString(result.draft_expires_at),
  };
}

export async function updateVisitorDetails(visitId: string, fullName: string, purpose: string): Promise<void> {
  const typedSupabase = await getDatabaseClient();
  const { error } = await typedSupabase.rpc("update_visitor_draft_v1", {
    p_visit_id: visitId,
    p_full_name: fullName,
    p_purpose: purpose,
  });
  if (error) throw new Error(error.message || "Unable to save visitor information.");
}

export async function activateVisitorNavigation(visitId: string, placeId: string, latitude: number, longitude: number, fullName: string, purpose: string): Promise<CivilianVisitorActivation> {
  const typedSupabase = await getDatabaseClient();
  const { data, error } = await typedSupabase.rpc("activate_visitor_navigation_v1", {
    p_visit_id: visitId, p_place_id: placeId, p_lat: latitude, p_lng: longitude, p_full_name: fullName.trim(), p_purpose: purpose.trim(),
  });
  if (error) {
    const messages: Record<string,string> = {
      NO_PUBLISHED_VISITOR_MAP: "The visitor map is unavailable. Ask the gate officer for assistance.",
      INVALID_VISITOR_DESTINATION: "This facility is no longer available on the published map. Go back and choose another facility.",
      QR_TOKEN_EXPIRED_OR_USED: "The visitor QR code expired or was used. Ask the gate officer for a new QR code.",
      VISITOR_VISIT_INCOMPLETE: "Your sign-in expired or photos are incomplete. Restart sign-in with the gate officer.",
    };
    throw new Error(messages[error.message] || "Your visit could not be confirmed. Check your connection and retry; the same visit will be reused.");
  }
  const value = data as unknown as CivilianVisitorActivation;
  if (!value || value.visitorVisitId !== visitId || typeof value.sessionId !== "string" || typeof value.userId !== "string" || typeof value.userName !== "string" || typeof value.destinationKey !== "string" || !value.safety || typeof value.safety.is_within_geofence !== "boolean") throw new Error("The visit confirmation was incomplete. Retry before starting another visit.");
  return value;
}

async function compressImage(file: File): Promise<Blob> {
  if (typeof document === "undefined") return file;
  const sourceUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = sourceUrl;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("The captured image could not be read."));
    });
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("The captured image could not be compressed.")), "image/jpeg", 0.78);
    });
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

export async function uploadVisitorMedia(visitId: string, kind: VisitorMediaKind, file: File): Promise<void> {
  const typedSupabase = await getDatabaseClient();
  const userId = await getAnonymousUserId();
  const path = `${userId}/${visitId}/${kind}.jpg`;
  const blob = await compressImage(file);
  if (blob.size > 5 * 1024 * 1024) throw new Error("The captured image is too large. Please retake it.");

  // Retakes use a deterministic path. Remove the prior object explicitly;
  // Storage upsert is intentionally disabled for sensitive visitor media.
  const { error: deleteError } = await typedSupabase.storage.from(VISITOR_MEDIA_BUCKET).remove([path]);
  if (deleteError) throw new Error("Unable to replace this photo. Check your connection or restart the unsubmitted visit.");
  const { error: uploadError } = await typedSupabase.storage.from(VISITOR_MEDIA_BUCKET).upload(path, blob, {
    contentType: "image/jpeg",
    cacheControl: "3600",
    upsert: false,
  });
  if (uploadError) throw new Error(uploadError.message || "Unable to upload the captured image.");

  const { error: recordError } = await typedSupabase.rpc("record_visitor_media_v1", {
    p_visit_id: visitId,
    p_kind: kind,
    p_storage_path: path,
    p_mime_type: "image/jpeg",
    p_byte_size: blob.size,
    p_captured_at: new Date().toISOString(),
  });
  if (recordError) {
    await typedSupabase.storage.from(VISITOR_MEDIA_BUCKET).remove([path]);
    throw new Error(recordError.message || "Unable to record the captured image.");
  }
}

export async function submitVisitorVisit(visitId: string): Promise<void> {
  const typedSupabase = await getDatabaseClient();
  const { error } = await typedSupabase.rpc("submit_visitor_visit_v1", { p_visit_id: visitId });
  if (error) throw new Error(error.message || "The visitor information is incomplete.");
}

export async function activateVisitorVisit(input: {
  visitId: string;
  sessionId: string;
  destinationFacilityId: number;
  destinationName: string;
  destinationEntranceLocationId: number | null;
}): Promise<VisitorActivation> {
  const typedSupabase = await getDatabaseClient();
  const { data, error } = await typedSupabase.rpc("activate_visitor_visit_v1", {
    p_visit_id: input.visitId,
    p_session_id: input.sessionId,
    p_destination_facility_id: input.destinationFacilityId,
    p_destination_name: input.destinationName,
    p_destination_entrance_location_id: input.destinationEntranceLocationId,
  });
  if (error) throw new Error(error.message || "Unable to activate the visitor session.");
  const result = asJsonRecord(data);
  return {
    visitId: asString(result.visit_id, input.visitId),
    sessionId: asString(result.session_id, input.sessionId),
    status: "active",
    destinationName: asString(result.destination_name, input.destinationName),
  };
}

export async function closeVisitorVisit(
  visitId: string,
  sessionId: string,
  reason = "client_exit",
  client?: CampNaviSupabaseClient,
): Promise<void> {
  const supabase = await getDatabaseClient(client);
  const { error } = await supabase.rpc("close_visitor_visit_v1", {
    p_visit_id: visitId,
    p_session_id: sessionId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message || "Unable to close the visitor record.");
}

export async function touchLiveSession(sessionId: string, userId: string): Promise<void> {
  const typedSupabase = await getDatabaseClient();
  const { error } = await typedSupabase.rpc("touch_live_session_v1", {
    p_session_id: sessionId,
    p_user_id: userId,
  });
  if (error) throw new Error(error.message || "Visitor connection heartbeat failed.");
}

export async function recordVisitorProfileAccess(visitId: string, action: "profile_opened" | "media_viewed" | "record_opened", mediaKind?: VisitorMediaKind): Promise<void> {
  const typedSupabase = await getDatabaseClient();
  const { error } = await typedSupabase.rpc("record_visitor_profile_access_v1", {
    p_visit_id: visitId,
    p_action: action,
    p_media_kind: mediaKind ?? null,
  });
  if (error) throw new Error(error.message || "Unable to record profile access.");
}

export async function fetchVisitorProfile(visitId: string): Promise<VisitorProfile> {
  const typedSupabase = await getDatabaseClient();
  await recordVisitorProfileAccess(visitId, "profile_opened");
  const [{ data: visit, error: visitError }, { data: media, error: mediaError }] = await Promise.all([
    typedSupabase.from("visitor_visits").select("id, full_name, purpose, gate_code, status, destination_name, destination_facility_id, destination_entrance_location_id, session_id, terms_version, privacy_notice_version, terms_accepted_at, privacy_notice_acknowledged_at, submitted_at, activated_at, checked_out_at, created_at").eq("id", visitId).maybeSingle(),
    typedSupabase.from("visitor_media").select("id, kind, storage_path, mime_type, byte_size, captured_at, retention_until").eq("visitor_visit_id", visitId).is("deleted_at", null).order("kind"),
  ]);
  if (visitError || mediaError || !visit) throw new Error("Unable to load the visitor profile.");

  const profileMedia = await Promise.all((media ?? []).map(async (item) => {
    const kind = item.kind as VisitorMediaKind;
    const { data: signed } = await typedSupabase.storage.from(VISITOR_MEDIA_BUCKET).createSignedUrl(item.storage_path, 60);
    return {
      id: item.id,
      kind,
      storagePath: item.storage_path,
      mimeType: item.mime_type,
      byteSize: item.byte_size,
      capturedAt: item.captured_at,
      retentionUntil: item.retention_until,
      signedUrl: signed?.signedUrl,
    };
  }));

  return {
    id: visit.id,
    fullName: visit.full_name ?? "Unnamed visitor",
    purpose: visit.purpose ?? "Not provided",
    gateCode: visit.gate_code,
    status: visit.status,
    destinationName: visit.destination_name,
    destinationFacilityId: visit.destination_facility_id,
    destinationEntranceLocationId: visit.destination_entrance_location_id,
    sessionId: visit.session_id,
    termsVersion: visit.terms_version,
    privacyNoticeVersion: visit.privacy_notice_version,
    termsAcceptedAt: visit.terms_accepted_at,
    privacyNoticeAcknowledgedAt: visit.privacy_notice_acknowledged_at,
    submittedAt: visit.submitted_at,
    activatedAt: visit.activated_at,
    checkedOutAt: visit.checked_out_at,
    createdAt: visit.created_at,
    media: profileMedia,
  };
}
