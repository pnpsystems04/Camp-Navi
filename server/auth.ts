import type { IncomingMessage } from "node:http";
import type { Request, RequestHandler, Response } from "express";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { WebSocket } from "ws";
import { isStaffUser, isStaffUserArchived, staffRole, type StaffRole } from "../src/contracts/staffAccess";

export interface AuthContext {
  accessToken: string;
  user: User;
  role: AppRole;
  isAdmin: boolean;
}

export type AppRole = "civilian" | StaffRole;

export type AuthenticatedRequest = Request & {
  auth?: AuthContext;
};

type AuthClient = Pick<SupabaseClient, "auth">;

type AuthFailure = {
  code: "AUTH_REQUIRED" | "AUTH_INVALID" | "ADMIN_REQUIRED";
  message: string;
};

const MAX_ACCESS_TOKEN_LENGTH = 4096;
const WS_PROTOCOL_NAME = "campnavi";

function failureResponse(res: Response, status: number, failure: AuthFailure) {
  if (status === 401) {
    res.setHeader("WWW-Authenticate", "Bearer");
  }
  return res.status(status).json(failure);
}

export function getBearerToken(value: string | string[] | undefined): string | null {
  if (typeof value !== "string") return null;
  const match = /^Bearer\s+(\S+)$/i.exec(value.trim());
  if (!match || match[1].length > MAX_ACCESS_TOKEN_LENGTH) return null;
  return match[1];
}

export function getAppRole(
  user: Pick<User, "app_metadata"> & { banned_until?: string | null },
): AppRole | null {
  // Authorization must use immutable app_metadata, never user_metadata.
  // Existing civilian accounts may not have a role claim yet; treat an absent
  // claim as civilian while rejecting any unsupported explicit role.
  if (isStaffUserArchived(user)) return null;
  const role = user.app_metadata?.role;
  const staff = staffRole(user);
  if (staff) return staff;
  if (role === undefined || role === null || role === "" || role === "civilian") return "civilian";
  return null;
}

export function isAdminUser(
  user: Pick<User, "app_metadata"> & { banned_until?: string | null },
): boolean {
  return getAppRole(user) === "admin";
}

export async function authenticateAccessToken(
  client: AuthClient,
  accessToken: string,
): Promise<AuthContext | null> {
  if (!accessToken || accessToken.length > MAX_ACCESS_TOKEN_LENGTH) return null;

  try {
    // getUser(jwt) verifies the presented token with Supabase Auth instead of
    // trusting a decoded client-supplied JWT payload.
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data.user) return null;
    const role = getAppRole(data.user);
    if (!role) return null;
    return {
      accessToken,
      user: data.user,
      role,
      isAdmin: role === "admin",
    };
  } catch {
    return null;
  }
}

async function authenticateRequest(
  client: AuthClient,
  req: AuthenticatedRequest,
): Promise<{ auth: AuthContext | null; tokenProvided: boolean }> {
  const accessToken = getBearerToken(req.headers.authorization);
  if (!accessToken) return { auth: null, tokenProvided: false };

  const auth = await authenticateAccessToken(client, accessToken);
  if (auth) req.auth = auth;
  return { auth, tokenProvided: true };
}

export function requireAuth(client: AuthClient): RequestHandler {
  return async (req, res, next) => {
    const result = await authenticateRequest(client, req as AuthenticatedRequest);
    const auth = result.auth;
    if (!auth) {
      return failureResponse(res, 401, {
        code: result.tokenProvided ? "AUTH_INVALID" : "AUTH_REQUIRED",
        message: result.tokenProvided ? "The access token is invalid or expired." : "A valid access token is required.",
      });
    }
    return next();
  };
}

export function requireAdmin(client: AuthClient): RequestHandler {
  return requireStaff(client, true);
}

export function requireStaff(client: AuthClient, adminOnly = false): RequestHandler {
  return async (req, res, next) => {
    const result = await authenticateRequest(client, req as AuthenticatedRequest);
    const auth = result.auth;
    if (!auth) {
      return failureResponse(res, 401, {
        code: result.tokenProvided ? "AUTH_INVALID" : "AUTH_REQUIRED",
        message: result.tokenProvided ? "The access token is invalid or expired." : "A valid access token is required.",
      });
    }
    if (adminOnly ? !auth.isAdmin : !isStaffUser(auth.user)) {
      return failureResponse(res, 403, {
        code: "ADMIN_REQUIRED",
        message: "Administrator access is required.",
      });
    }
    return next();
  };
}

function splitWebSocketProtocols(value: string | string[] | undefined): string[] {
  const header = Array.isArray(value) ? value.join(",") : value;
  if (!header) return [];
  return header
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function getWebSocketAccessToken(
  request: IncomingMessage,
  options: { allowQueryToken?: boolean } = {},
): string | null {
  const headerToken = getBearerToken(request.headers.authorization);
  if (headerToken) return headerToken;

  const protocols = splitWebSocketProtocols(request.headers["sec-websocket-protocol"]);
  const protocolTokenIndex = protocols.findIndex((protocol) => protocol === WS_PROTOCOL_NAME);
  if (protocolTokenIndex >= 0 && protocols[protocolTokenIndex + 1]) {
    const token = protocols[protocolTokenIndex + 1];
    if (token.length <= MAX_ACCESS_TOKEN_LENGTH) return token;
  }

  // Query-string tokens are disabled by default because URLs may be logged by
  // proxies. This is an explicit compatibility escape hatch for clients that
  // cannot send a WebSocket subprotocol or Authorization header.
  if (options.allowQueryToken) {
    try {
      const url = new URL(request.url || "/", "http://localhost");
      const token = url.searchParams.get("access_token");
      if (token && token.length <= MAX_ACCESS_TOKEN_LENGTH) return token;
    } catch {
      return null;
    }
  }

  return null;
}

export function startWebSocketAuthMonitor(
  socket: WebSocket,
  client: AuthClient,
  auth: AuthContext,
  intervalMs = 60_000,
  onInvalid?: () => void,
): () => void {
  let checking = false;
  const timer = setInterval(async () => {
    if (checking || socket.readyState !== 1) return;
    checking = true;
    try {
      const refreshed = await authenticateAccessToken(client, auth.accessToken);
      if (!refreshed || refreshed.user.id !== auth.user.id || refreshed.role !== auth.role) {
        onInvalid?.();
        socket.close(refreshed ? 4403 : 4401, refreshed ? "Authorization changed" : "Authentication expired");
      }
    } finally {
      checking = false;
    }
  }, intervalMs);

  timer.unref?.();
  return () => clearInterval(timer);
}

export function isWebSocketProtocolHeader(value: string | string[] | undefined): boolean {
  return splitWebSocketProtocols(value).includes(WS_PROTOCOL_NAME);
}
