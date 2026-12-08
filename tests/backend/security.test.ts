import assert from "node:assert/strict";
import test from "node:test";
import { getAppRole, getBearerToken, getWebSocketAccessToken, isAdminUser, requireAdmin } from "../../server/auth";
import { applySecurityHeaders, configuredOrigins, createRateLimitGate, isAllowedOrigin, requestOrigin } from "../../server/security";
import { compileTrustedProxies } from "../../server/proxy";

test("admin authorization uses app_metadata only", () => {
  assert.equal(isAdminUser({ app_metadata: { role: "admin" } }), true);
  assert.equal(isAdminUser({ app_metadata: { role: "civilian" } }), false);
  assert.equal(isAdminUser({ app_metadata: {}, user_metadata: { role: "admin" } } as never), false);
  assert.equal(getAppRole({ app_metadata: { role: "admin" } }), "admin");
  assert.equal(getAppRole({ app_metadata: { role: "civilian" } }), "civilian");
  assert.equal(getAppRole({ app_metadata: {} }), "civilian");
  assert.equal(getAppRole({ app_metadata: { role: "security_personnel" } }), null);
});

function responseMock() {
  const response = {
    statusCode: 200,
    headers: new Map<string, string>(),
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      response.headers.set(name, value);
      return response;
    },
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(body: unknown) {
      response.body = body;
      return response;
    },
  };
  return response;
}

test("admin middleware returns 401 for missing/invalid access tokens", async () => {
  const client = { auth: { getUser: async () => ({ data: { user: null }, error: new Error("invalid") }) } };
  const response = responseMock();
  let nextCalled = false;
  await requireAdmin(client as never)({ headers: {} } as never, response as never, () => { nextCalled = true; });
  assert.equal(response.statusCode, 401);
  assert.equal((response.body as { code: string }).code, "AUTH_REQUIRED");
  assert.equal(nextCalled, false);
});

test("admin middleware returns 403 for an authenticated non-admin", async () => {
  const client = {
    auth: {
      getUser: async () => ({
        data: { user: { id: "user-1", app_metadata: { role: "civilian" } } },
        error: null,
      }),
    },
  };
  const response = responseMock();
  let nextCalled = false;
  await requireAdmin(client as never)({ headers: { authorization: "Bearer valid" } } as never, response as never, () => { nextCalled = true; });
  assert.equal(response.statusCode, 403);
  assert.equal((response.body as { code: string }).code, "ADMIN_REQUIRED");
  assert.equal(nextCalled, false);
});

test("bearer tokens require the Authorization scheme", () => {
  assert.equal(getBearerToken("Bearer access-token"), "access-token");
  assert.equal(getBearerToken("Basic access-token"), null);
  assert.equal(getBearerToken(undefined), null);
});

test("websocket tokens can use the negotiated campnavi subprotocol", () => {
  const request = {
    url: "/ws",
    headers: { "sec-websocket-protocol": "campnavi, access-token" },
  } as never;
  assert.equal(getWebSocketAccessToken(request), "access-token");
  assert.equal(getWebSocketAccessToken({ url: "/ws?access_token=query-token", headers: {} } as never), null);
  assert.equal(
    getWebSocketAccessToken({ url: "/ws?access_token=query-token", headers: {} } as never, { allowQueryToken: true }),
    "query-token",
  );
});

test("rate-limit gate blocks after its configured budget", () => {
  const gate = createRateLimitGate({ max: 2, windowMs: 60_000 });
  assert.equal(gate.check("client").allowed, true);
  assert.equal(gate.check("client").allowed, true);
  assert.equal(gate.check("client").allowed, false);
  assert.equal(gate.check("other-client").allowed, true);
});

test("same-origin and explicitly configured origins are allowed", () => {
  const allowed = new Set(["https://admin.example.test"]);
  assert.equal(isAllowedOrigin("https://camp.example.test", "https://camp.example.test", allowed), true);
  assert.equal(isAllowedOrigin("https://admin.example.test", "https://camp.example.test", allowed), true);
  assert.equal(isAllowedOrigin("https://evil.example.test", "https://camp.example.test", allowed), false);
  assert.equal(isAllowedOrigin("null", "https://camp.example.test", allowed), false);
});

test("configuredOrigins adapts to custom port in development", () => {
  const origins = configuredOrigins("development", 5174);
  assert.equal(origins.has("http://localhost:5174"), true);
  assert.equal(origins.has("http://127.0.0.1:5174"), true);
  assert.equal(origins.has("http://localhost:5173"), false);
});

test("requestOrigin respects x-forwarded-proto behind SSL-terminating reverse proxies", () => {
  const mockReq = {
    protocol: "http",
    socket: { remoteAddress: "127.0.0.1" },
    headers: { host: "campnavi.pnp.gov.ph", "x-forwarded-proto": "https, http" },
    get(header: string) {
      if (header.toLowerCase() === "host") return "campnavi.pnp.gov.ph";
      if (header.toLowerCase() === "x-forwarded-proto") return "https, http";
      return undefined;
    },
  };
  assert.equal(requestOrigin(mockReq as never, compileTrustedProxies("127.0.0.1")), "https://campnavi.pnp.gov.ph");
  assert.equal(requestOrigin(mockReq as never), "http://campnavi.pnp.gov.ph");
});

test("applySecurityHeaders sets Content-Security-Policy and anti-framing headers", () => {
  const middleware = applySecurityHeaders();
  const res = responseMock();
  let nextCalled = false;
  middleware({} as never, res as never, () => { nextCalled = true; });

  assert.equal(nextCalled, true);
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(res.headers.get("X-Frame-Options"), "DENY");
  assert.match(res.headers.get("Content-Security-Policy") || "", /default-src 'self'/);
  assert.match(res.headers.get("Content-Security-Policy") || "", /frame-ancestors 'none'/);
  assert.ok((res.headers.get("Content-Security-Policy") || "").split("; ").includes("frame-src https://www.google.com/maps/embed"));
});

test("canvas image policy permits only the configured Storage object source", () => {
  const res = responseMock();
  applySecurityHeaders("https://configured.supabase.co")({} as never, res as never, () => {});
  const directives = (res.headers.get("Content-Security-Policy") ?? "").split("; ");
  const images = directives.find((directive) => directive.startsWith("img-src "))!;
  assert.ok(images.includes("https://configured.supabase.co/storage/v1/object/"));
  assert.ok(!images.includes("https://*.supabase.co"));
  assert.ok(!images.includes("https://other.supabase.co"));
  assert.ok(directives.includes("default-src 'self'"));
  assert.ok(directives.includes("frame-ancestors 'none'"));
});

