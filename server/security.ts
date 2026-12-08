import type { IncomingMessage } from "node:http";
import type { Request, RequestHandler } from "express";
import { clientAddress, connectionProtocol, type TrustedProxy } from "./proxy";

export interface RateLimitGate {
  check(key: string): { allowed: boolean; retryAfterSeconds: number };
}

interface RateLimitOptions {
  max: number;
  windowMs: number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export function createRateLimitGate(options: RateLimitOptions): RateLimitGate {
  const buckets = new Map<string, RateLimitBucket>();

  function prune(now: number) {
    if (buckets.size < 10_000) return;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
      if (buckets.size < 8_000) break;
    }
  }

  return {
    check(key) {
      const now = Date.now();
      prune(now);
      const current = buckets.get(key);
      if (!current || current.resetAt <= now) {
        if (!current && buckets.size >= 10_000) {
          return { allowed: false, retryAfterSeconds: Math.ceil(options.windowMs / 1000) };
        }
        buckets.set(key, { count: 1, resetAt: now + options.windowMs });
        return { allowed: true, retryAfterSeconds: 0 };
      }

      current.count += 1;
      if (current.count <= options.max) {
        return { allowed: true, retryAfterSeconds: 0 };
      }

      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
      };
    },
  };
}

export function developmentOperationsEnabled(
  environment: NodeJS.ProcessEnv = process.env,
): boolean {
  return (
    environment.NODE_ENV === "development"
    && environment.ENABLE_DEV_OPERATIONS === "true"
  );
}

export function developmentOperationsGuard(enabled: boolean): RequestHandler {
  return (_req, res, next) => {
    if (!enabled) {
      return res.status(404).json({
        code: "DEV_OPERATIONS_DISABLED",
        message: "Development operations are disabled.",
      });
    }
    return next();
  };
}

export function rateLimit(gate: RateLimitGate, key: (req: Request) => string): RequestHandler {
  return (req, res, next) => {
    const result = gate.check(key(req));
    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfterSeconds));
      return res.status(429).json({
        code: "RATE_LIMITED",
        message: "Too many requests. Try again later.",
      });
    }
    return next();
  };
}

export function requestClientKey(req: Request, trusted?: TrustedProxy): string {
  return clientAddress(req, trusted);
}

export function socketClientKey(request: IncomingMessage, trusted?: TrustedProxy): string {
  return clientAddress(request, trusted);
}

export function configuredOrigins(
  environment = process.env.NODE_ENV,
  port: number = 5173,
): Set<string> {
  const origins = new Set(
    (process.env.CORS_ORIGINS || "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  );

  if (environment !== "production" && origins.size === 0) {
    origins.add(`http://localhost:${port}`);
    origins.add(`http://127.0.0.1:${port}`);
  }
  return origins;
}

export function isAllowedOrigin(
  origin: string | undefined,
  requestOrigin: string | undefined,
  allowedOrigins: Set<string>,
): boolean {
  if (!origin) return true;
  if (origin === "null") return false;
  return origin === requestOrigin || allowedOrigins.has(origin);
}

export function requestOrigin(req: Request, trusted?: TrustedProxy): string | undefined {
  const host = req.get("host");
  if (!host) return undefined;
  const protocol = connectionProtocol(req, trusted);
  return `${protocol}://${host}`;
}

export function incomingRequestOrigin(request: IncomingMessage, trusted?: TrustedProxy): string | undefined {
  const host = request.headers.host;
  if (!host) return undefined;
  const protocol = connectionProtocol(request, trusted);
  return `${protocol}://${host}`;
}

export function applySecurityHeaders(supabaseUrl?: string): RequestHandler {
  // Only the configured provider's object endpoint may serve stored canvases/media.
  // Do not broaden img-src to every Supabase project or arbitrary HTTPS sites.
  const storageSource = supabaseUrl ? new URL("/storage/v1/object/", supabaseUrl).href : "";
  return (_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "geolocation=(self), camera=(self), microphone=()");
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline' https://unpkg.com",
        `img-src 'self' data: blob: https://*.openstreetmap.org https://server.arcgisonline.com${storageSource ? ` ${storageSource}` : ""}`,
        "connect-src 'self' data: blob: https://*.supabase.co wss: ws:",
        "worker-src 'self' blob:",
        "font-src 'self' data:",
        "frame-src https://www.google.com/maps/embed",
        "frame-ancestors 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join("; "),
    );
    next();
  };
}

export function originGuard(allowedOrigins: Set<string>, trusted?: TrustedProxy): RequestHandler {
  return (req, res, next) => {
    const origin = req.get("origin");
    if (!isAllowedOrigin(origin, requestOrigin(req, trusted), allowedOrigins)) {
      return res.status(403).json({
        code: "ORIGIN_NOT_ALLOWED",
        message: "Request origin is not allowed.",
      });
    }

    if (origin) {
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    }

    if (req.method === "OPTIONS") {
      return res.status(204).end();
    }
    return next();
  };
}
