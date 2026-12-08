/**
 * Cycle 1 operational-channel contract.
 *
 * These values are shared with the frontend integration branch but are owned
 * by DEV-2 because they define the server's authentication boundary.
 */
export const OPERATIONAL_AUTH_CONTRACT_VERSION = "1.0" as const;
export const CAMP_NAVI_WS_PROTOCOL = "campnavi" as const;

export type OperationalErrorCode =
  | "AUTH_REQUIRED"
  | "AUTH_INVALID"
  | "ADMIN_REQUIRED"
  | "CIVILIAN_REQUIRED"
  | "ORIGIN_NOT_ALLOWED"
  | "RATE_LIMITED"
  | "DEV_OPERATIONS_DISABLED"
  | "INVALID_REQUEST"
  | "INTERNAL_ERROR";

export interface OperationalErrorResponse {
  code: OperationalErrorCode;
  message: string;
}

export interface ProtectedOperationalRequest {
  authorization: "Bearer <Supabase access token>";
  role: "admin" | "editor" | "gate_officer" | "lobby_officer";
  success: "JSON response for the requested operational resource";
  errors: {
    "401": "AUTH_REQUIRED for missing credentials or AUTH_INVALID for invalid/expired credentials";
    "403": "ADMIN_REQUIRED — authenticated user lacks app_metadata.role=admin";
    "429": "RATE_LIMITED — retry after the Retry-After header";
  };
}

export interface WebSocketAuthentication {
  url: "/ws";
  protocols: [typeof CAMP_NAVI_WS_PROTOCOL, "<Supabase access token>"];
  authentication: "Supabase access token verified with auth.getUser(token)";
  adminRole: "admin, gate_officer, and lobby_officer receive live_feed_update";
  civilianRole: "authenticated civilian receives only its server-issued session";
  sessionIdentity: "server-generated session ID; client-supplied sessionId/userId never controls identity";
}
