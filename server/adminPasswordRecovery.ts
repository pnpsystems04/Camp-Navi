import { createHash, randomBytes } from "node:crypto";
import type { Express, Request, Response } from "express";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isStaffUser } from "../src/contracts/staffAccess";
import { isValidStaffPassword, staffPasswordRequirements } from "../src/contracts/staffPassword";
import type { ServerLogger } from "./logging";
import { createRateLimitGate, requestOrigin } from "./security";
import type { TrustedProxy } from "./proxy";

const PATH = "/api/admin/password-recovery";
const COOKIE = "campnavi_admin_recovery";
const CODE_LIFETIME_MS = 10 * 60_000;
const RESET_LIFETIME_MS = 5 * 60_000;
const MAX_ATTEMPTS = 5;
const GENERIC_MESSAGE = "If this email belongs to an eligible admin account, a recovery code will arrive in its inbox. Check your spam folder too.";
type AuthClient = Pick<SupabaseClient, "auth">;
type Recovery = {
  email: string;
  expiresAt: number;
  attempts: number;
  busy: boolean;
  verified?: { client: AuthClient; accessToken: string; userId: string };
};

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function body(request: Request, keys: string[]): Record<string, unknown> | null {
  const value: unknown = request.body;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  return Object.keys(record).every(key => keys.includes(key)) ? record : null;
}

export function registerAdminPasswordRecoveryRoutes(app: Express, options: {
  admin: AuthClient;
  createAuthClient: () => AuthClient;
  logger: ServerLogger;
  secureCookies: boolean;
  clientKey: (request: Request) => string;
  trustedProxy?: TrustedProxy;
  now?: () => number;
}): void {
  // Like the existing rate limiter, this store belongs to one long-lived server.
  // Restarting it expires recovery attempts; replicas require a shared store.
  const recoveries = new Map<string, Recovery>();
  const now = options.now ?? Date.now;
  const sendsByIp = createRateLimitGate({ max: 5, windowMs: 15 * 60_000 });
  const sendsByEmail = createRateLimitGate({ max: 1, windowMs: 60_000 });
  const verifiesByIp = createRateLimitGate({ max: 20, windowMs: 15 * 60_000 });
  const cookieOptions = { httpOnly: true, secure: options.secureCookies, sameSite: "strict" as const, path: PATH };
  const clearCookie = (response: Response) => response.clearCookie(COOKIE, cookieOptions);
  const cookieKey = (request: Request): string | null => {
    const value = request.headers.cookie?.split(";").map(item => item.trim()).find(item => item.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? digest(value) : null;
  };
  const limited = (response: Response, seconds: number) => response.set("Retry-After", String(seconds)).status(429).json({ message: "Too many requests. Wait before trying again." });
  const expired = (response: Response) => {
    clearCookie(response);
    return response.status(400).json({ code: "RECOVERY_EXPIRED", message: "This recovery attempt has expired. Request a new code." });
  };

  async function eligible(email: string): Promise<boolean> {
    for (let page = 1; ; page++) {
      const { data, error } = await options.admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      const users: User[] = data.users;
      const user = users.find(user => user.email?.toLowerCase() === email);
      if (user) return isStaffUser(user);
      if (data.users.length < 1000) return false;
    }
  }

  async function deliverCode(email: string): Promise<void> {
    try {
      if (await eligible(email)) {
        const { error } = await options.createAuthClient().auth.resetPasswordForEmail(email);
        if (error) options.logger.error("admin_recovery_delivery_failed");
      }
    } catch {
      options.logger.error("admin_recovery_delivery_failed");
    }
  }

  app.use(PATH, (request, response, next) => {
    response.set("Cache-Control", "no-store");
    if (request.method === "POST") {
      const origin = request.get("origin");
      if ((origin && origin !== requestOrigin(request, options.trustedProxy)) || request.get("sec-fetch-site") === "cross-site") {
        return response.status(403).json({ message: "Recovery requests must come from this application." });
      }
      if (!request.is("application/json")) return response.status(415).json({ message: "Send a JSON request." });
    }
    for (const [key, recovery] of recoveries) if (recovery.expiresAt <= now() && !recovery.busy) recoveries.delete(key);
    next();
  });

  app.post(`${PATH}/request`, async (request, response) => {
    const input = body(request, ["email"]);
    const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return response.status(400).json({ message: "Enter your registered email address." });
    for (const [gate, key] of [[sendsByIp, options.clientKey(request)], [sendsByEmail, digest(email)]] as const) {
      const limit = gate.check(key);
      if (!limit.allowed) return limited(response, limit.retryAfterSeconds);
    }
    const previous = cookieKey(request);
    if (previous && recoveries.get(previous)?.busy) return response.status(409).json({ message: "A recovery request is still being processed." });
    if (recoveries.size >= 10_000) return response.status(503).json({ message: "Recovery is temporarily unavailable. Try again later." });
    if (previous) recoveries.delete(previous);
    const token = randomBytes(32).toString("base64url");
    recoveries.set(digest(token), { email, expiresAt: now() + CODE_LIFETIME_MS, attempts: 0, busy: false });
    response.cookie(COOKIE, token, { ...cookieOptions, maxAge: CODE_LIFETIME_MS });
    response.status(202).json({ message: GENERIC_MESSAGE, resendAfterSeconds: 60 });
    // Respond before checking membership/sending mail so provider latency does
    // not reveal whether the address belongs to an administrator.
    void deliverCode(email);
  });

  app.post(`${PATH}/verify`, async (request, response) => {
    const input = body(request, ["code"]);
    if (typeof input?.code !== "string" || !/^\d{6}$/.test(input.code)) return response.status(400).json({ message: "Enter the six-digit recovery code." });
    const limit = verifiesByIp.check(options.clientKey(request));
    if (!limit.allowed) return limited(response, limit.retryAfterSeconds);
    const key = cookieKey(request);
    const recovery = key ? recoveries.get(key) : undefined;
    if (!key || !recovery || recovery.expiresAt <= now()) return expired(response);
    if (recovery.busy || recovery.verified) return response.status(409).json({ message: "This recovery attempt is already being processed. Continue to set your password." });
    if (recovery.attempts >= MAX_ATTEMPTS) { recoveries.delete(key); return expired(response); }
    recovery.busy = true;
    recovery.attempts++;
    try {
      // A fresh client prevents verification from changing the shared service
      // client's identity. Its session and JWTs never leave this server.
      const client = options.createAuthClient();
      const { data, error } = await client.auth.verifyOtp({ email: recovery.email, token: input.code, type: "recovery" });
      if (error && (!error.status || error.status >= 500)) throw error;
      if (error || !data.session || !data.user) {
        if (recovery.attempts >= MAX_ATTEMPTS) { recoveries.delete(key); return expired(response); }
        return response.status(400).json({ message: "The code is invalid or has expired. Check it or request a new one." });
      }
      const { data: current, error: userError } = await client.auth.getUser(data.session.access_token);
      if (userError || !current.user || !isStaffUser(current.user) || current.user.id !== data.user.id || current.user.email?.toLowerCase() !== recovery.email) {
        await options.admin.auth.admin.signOut(data.session.access_token, "local");
        recoveries.delete(key);
        return expired(response);
      }
      if (recovery.expiresAt <= now()) { recoveries.delete(key); return expired(response); }
      recoveries.delete(key);
      const token = randomBytes(32).toString("base64url");
      recoveries.set(digest(token), { ...recovery, busy: false, expiresAt: now() + RESET_LIFETIME_MS, verified: { client, accessToken: data.session.access_token, userId: current.user.id } });
      response.cookie(COOKIE, token, { ...cookieOptions, maxAge: RESET_LIFETIME_MS });
      return response.json({ message: "Code verified. Choose a new password." });
    } catch {
      options.logger.error("admin_recovery_verification_failed");
      return response.status(503).json({ message: "The code could not be verified. Try again." });
    } finally {
      recovery.busy = false;
    }
  });

  app.post(`${PATH}/reset`, async (request, response) => {
    const input = body(request, ["password"]);
    const password = input?.password;
    if (!isValidStaffPassword(password)) return response.status(400).json({ message: staffPasswordRequirements });
    const key = cookieKey(request);
    const recovery = key ? recoveries.get(key) : undefined;
    if (!key || !recovery || recovery.expiresAt <= now()) return expired(response);
    if (!recovery.verified) return response.status(403).json({ message: "Verify your recovery code before setting a password." });
    if (recovery.busy) return response.status(409).json({ message: "Your password is already being updated." });
    recovery.busy = true;
    const { client, accessToken, userId } = recovery.verified;
    try {
      const { data: current, error: userError } = await client.auth.getUser(accessToken);
      if (userError || !current.user || !isStaffUser(current.user) || current.user.id !== userId || current.user.email?.toLowerCase() !== recovery.email) {
        recoveries.delete(key);
        return expired(response);
      }
      if (recovery.expiresAt <= now()) { recoveries.delete(key); return expired(response); }
      const { error } = await client.auth.updateUser({ password });
      if (error) {
        if (error.status && error.status < 500) return response.status(400).json({ message: "The password was not accepted. Use a different password that meets the account policy." });
        throw error;
      }
      recoveries.delete(key);
      clearCookie(response);
      // Supabase revokes refresh sessions here. Already-issued access JWTs may
      // remain valid until expiry; do not promise immediate JWT invalidation.
      const { error: signOutError } = await options.admin.auth.admin.signOut(accessToken, "global");
      if (signOutError) options.logger.error("admin_recovery_session_revocation_failed", { accountId: userId });
      options.logger.info("admin_password_recovered", { accountId: userId });
      return response.json({ message: "Password updated. Sign in with your new password." });
    } catch {
      options.logger.error("admin_recovery_reset_failed");
      return response.status(503).json({ message: "The password update could not be confirmed. Try signing in with your new password before requesting another code." });
    } finally {
      recovery.busy = false;
    }
  });

  app.post(`${PATH}/cancel`, (request, response) => {
    const key = cookieKey(request);
    if (key && recoveries.get(key)?.busy) return response.status(409).json({ message: "A recovery request is still being processed." });
    if (key) recoveries.delete(key);
    clearCookie(response);
    return response.json({ message: "Recovery cancelled." });
  });
}
