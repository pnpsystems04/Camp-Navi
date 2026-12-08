import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import express from "express";
import { createClient, type User } from "@supabase/supabase-js";
import { registerAdminPasswordRecoveryRoutes } from "../../server/adminPasswordRecovery";
import { createLogger } from "../../server/logging";

const PASSWORD = "New-private-password-123";
const ADMIN = "11111111-1111-4111-8111-111111111111";
const SUPER = "22222222-2222-4222-8222-222222222222";
const CIVILIAN = "33333333-3333-4333-8333-333333333333";

async function fixture(secureCookies = false) {
  let clock = Date.now();
  let failDelivery = false;
  let failVerify = false;
  let rejectPassword = false;
  let failRevocation = false;
  let holdUpdate: Promise<void> | undefined;
  let updateStarted = () => {};
  const updating = new Promise<void>(resolve => { updateStarted = resolve; });
  const users = new Map<string, User>([
    [ADMIN, { id: ADMIN, email: "admin@example.test", app_metadata: { role: "admin" }, user_metadata: {}, aud: "authenticated", created_at: "2026-11-08T00:00:00Z" }],
    [SUPER, { id: SUPER, email: "super@example.test", app_metadata: { role: "admin", superadmin: true }, user_metadata: {}, aud: "authenticated", created_at: "2026-11-08T00:00:00Z" }],
    [CIVILIAN, { id: CIVILIAN, email: "visitor@example.test", app_metadata: { role: "civilian" }, user_metadata: { role: "admin" }, aud: "authenticated", created_at: "2026-11-08T00:00:00Z" }],
  ]);
  const sent: string[] = [];
  const updates: { id: string; password: string }[] = [];
  const revocations: string[] = [];
  const consumed = new Set<string>();
  const logs: string[] = [];
  const createAuthClient = () => createClient("https://recovery.example.test", "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: "implicit" },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      const details = init?.body ? JSON.parse(String(init.body)) as Record<string, string> : {};
      const id = new Headers(init?.headers).get("authorization")?.replace("Bearer recovery-", "");
      const failure = (status: number, code = "validation_failed") => Response.json({ code, msg: "fixture error" }, { status, headers: { "x-supabase-api-version": "2024-01-01" } });
      if (url.pathname === "/auth/v1/admin/users") return Response.json({ users: [...users.values()] });
      if (url.pathname === "/auth/v1/recover") {
        sent.push(details.email);
        return failDelivery ? failure(400) : Response.json({});
      }
      if (url.pathname === "/auth/v1/verify") {
        assert.equal(details.type, "recovery");
        if (failVerify) return failure(503);
        const user = [...users.values()].find(user => user.email === details.email);
        if (!user || details.token !== "123456" || consumed.has(details.email)) return failure(403, "otp_expired");
        consumed.add(details.email);
        return Response.json({ access_token: `recovery-${user.id}`, refresh_token: `private-refresh-${user.id}`, token_type: "bearer", expires_in: 3600, user });
      }
      if (url.pathname === "/auth/v1/user") {
        const user = id ? users.get(id) : undefined;
        if (!user) return failure(401);
        if (init?.method === "PUT") {
          updateStarted();
          if (holdUpdate) await holdUpdate;
          if (rejectPassword) return failure(422, "weak_password");
          assert.deepEqual(details, { password: details.password, code_challenge: null, code_challenge_method: null });
          updates.push({ id: user.id, password: details.password });
        }
        return Response.json(user);
      }
      if (url.pathname === "/auth/v1/logout") {
        revocations.push(url.searchParams.get("scope") || "");
        return failRevocation ? failure(403) : new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected fixture endpoint: ${url.pathname}`);
    } },
  });
  const app = express(); app.use(express.json());
  registerAdminPasswordRecoveryRoutes(app, { admin: createAuthClient(), createAuthClient, logger: createLogger(line => logs.push(line)), secureCookies, clientKey: () => "fixture-ip", now: () => clock });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const request = (action: string, body: unknown, cookie = "", extraHeaders: Record<string, string> = {}) => fetch(`${origin}/api/admin/password-recovery/${action}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...extraHeaders }, body: JSON.stringify(body) });
  const cookie = (response: Response) => response.headers.get("set-cookie")?.split(";")[0] || "";
  const start = async (email = "admin@example.test") => { const response = await request("request", { email }); assert.equal(response.status, 202); return cookie(response); };
  const verify = async (initial: string) => { const response = await request("verify", { code: "123456" }, initial); assert.equal(response.status, 200); return cookie(response); };
  return {
    request, cookie, start, verify, users, sent, updates, revocations, logs, updating,
    advance: (ms: number) => { clock += ms; },
    failDelivery: () => { failDelivery = true; },
    failVerify: () => { failVerify = true; },
    rejectPassword: (value: boolean) => { rejectPassword = value; },
    failRevocation: () => { failRevocation = true; },
    holdUpdate: (value: Promise<void>) => { holdUpdate = value; },
    close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())),
  };
}

test("admin recovery sends identical safe responses for eligible, unknown, civilian and failed-delivery accounts", async () => {
  const f = await fixture(true);
  try {
    const replies: unknown[] = [];
    for (const email of [" ADMIN@example.test ", "super@example.test", "visitor@example.test", "unknown@example.test"]) {
      const response = await f.request("request", { email });
      assert.equal(response.status, 202);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.match(response.headers.get("set-cookie")!, /HttpOnly/);
      assert.match(response.headers.get("set-cookie")!, /Secure/);
      assert.match(response.headers.get("set-cookie")!, /SameSite=Strict/);
      replies.push(await response.json());
    }
    assert.deepEqual(f.sent, ["admin@example.test", "super@example.test"]);
    assert.ok(replies.every(reply => JSON.stringify(reply) === JSON.stringify(replies[0])));
    f.failDelivery();
    f.users.set("other", { ...f.users.get(ADMIN)!, id: "other", email: "other@example.test" });
    const failed = await f.request("request", { email: "other@example.test" });
    assert.equal(failed.status, 202);
    assert.deepEqual(await failed.json(), replies[0]);
    assert.ok(f.logs.join().includes("admin_recovery_delivery_failed"));
  } finally { await f.close(); }
});

test("verification binds the correct account, rotates the cookie, resets once, and never returns provider sessions", async () => {
  const f = await fixture();
  try {
    const original = await f.start();
    assert.equal((await f.request("reset", { password: PASSWORD }, original)).status, 403);
    assert.equal((await f.request("verify", { code: "123456" })).status, 400);
    assert.equal((await f.request("verify", { code: "123456", email: "super@example.test" }, original)).status, 400);
    const verified = await f.request("verify", { code: "123456" }, original);
    assert.equal(verified.status, 200);
    const proof = f.cookie(verified);
    assert.notEqual(proof, original);
    assert.equal((await f.request("reset", { password: PASSWORD }, original)).status, 400);
    assert.equal((await f.request("reset", { password: PASSWORD, userId: SUPER }, proof)).status, 400);
    for (const password of ["new-private-password-123", "New-private-password-only"]) {
      const rejected = await f.request("reset", { password }, proof);
      assert.equal(rejected.status, 400);
      assert.match((await rejected.json()).message, /uppercase letter.*number/);
    }
    assert.deepEqual(f.updates, []);
    const changed = await f.request("reset", { password: PASSWORD }, proof);
    assert.equal(changed.status, 200);
    assert.deepEqual(f.updates, [{ id: ADMIN, password: PASSWORD }]);
    assert.deepEqual(f.revocations, ["global"]);
    const output = JSON.stringify(await verified.json()) + await changed.text() + f.logs.join();
    for (const secret of [PASSWORD, "123456", "access_token", "refresh_token", "recovery-1111", "private-refresh"]) assert.equal(output.includes(secret), false);
    assert.equal((await f.request("reset", { password: PASSWORD }, proof)).status, 400);
    assert.equal((await f.request("verify", { code: "123456" }, proof)).status, 400);
  } finally { await f.close(); }
});

test("Superadmin can recover its own password and spoofed civilian metadata grants no recovery permission", async () => {
  const f = await fixture();
  try {
    const proof = await f.verify(await f.start("super@example.test"));
    assert.equal((await f.request("reset", { password: PASSWORD }, proof)).status, 200);
    assert.equal(f.updates[0].id, SUPER);
    const civilian = await f.start("visitor@example.test");
    assert.equal((await f.request("verify", { code: "123456" }, civilian)).status, 400);
    assert.equal((await f.request("reset", { password: PASSWORD }, civilian)).status, 400);
    assert.equal(f.updates.length, 1);
    assert.ok(f.revocations.includes("local"));
  } finally { await f.close(); }
});

test("recovery rechecks current role and email before password updates", async () => {
  for (const mutation of ["role", "email"]) {
    const f = await fixture();
    try {
      const proof = await f.verify(await f.start());
      const user = f.users.get(ADMIN)!;
      if (mutation === "role") user.app_metadata = { role: "civilian" };
      else user.email = "changed@example.test";
      assert.equal((await f.request("reset", { password: PASSWORD }, proof)).status, 400);
      assert.equal(f.updates.length, 0);
    } finally { await f.close(); }
  }
});

test("pending codes and verified reset authorizations expire independently", async () => {
  const f = await fixture();
  try {
    const pending = await f.start();
    f.advance(10 * 60_000 + 1);
    assert.equal((await f.request("verify", { code: "123456" }, pending)).status, 400);
    const proof = await f.verify(await f.start("super@example.test"));
    f.advance(5 * 60_000 + 1);
    assert.equal((await f.request("reset", { password: PASSWORD }, proof)).status, 400);
    assert.equal(f.updates.length, 0);
  } finally { await f.close(); }
});

test("five failed codes consume the challenge and resend requests are throttled", async () => {
  const f = await fixture();
  try {
    const pending = await f.start();
    const resend = await f.request("request", { email: "admin@example.test" }, pending);
    assert.equal(resend.status, 429);
    assert.ok(Number(resend.headers.get("retry-after")) > 0);
    for (let attempt = 0; attempt < 5; attempt++) assert.equal((await f.request("verify", { code: "000000" }, pending)).status, 400);
    assert.equal((await f.request("verify", { code: "123456" }, pending)).status, 400);
    assert.equal(f.updates.length, 0);
    for (let i = 0; i < 3; i++) await f.start(`unknown${i}@example.test`);
    assert.equal((await f.request("request", { email: "extra@example.test" })).status, 429);
  } finally { await f.close(); }
});

test("cancellation destroys authorization and a new email request invalidates the previous cookie", async () => {
  const f = await fixture();
  try {
    const pending = await f.start();
    const replacement = await f.request("request", { email: "super@example.test" }, pending);
    assert.equal(replacement.status, 202);
    assert.equal((await f.request("verify", { code: "123456" }, pending)).status, 400);
    const proof = await f.verify(f.cookie(replacement));
    assert.equal((await f.request("cancel", {}, proof)).status, 200);
    assert.equal((await f.request("reset", { password: PASSWORD }, proof)).status, 400);
    assert.equal(f.updates.length, 0);
  } finally { await f.close(); }
});

test("recovery rejects cross-site requests, malformed inputs and permission injection", async () => {
  const f = await fixture();
  try {
    assert.equal((await f.request("request", { email: "bad" })).status, 400);
    assert.equal((await f.request("request", { email: "admin@example.test", role: "admin" })).status, 400);
    assert.equal((await f.request("request", { email: "admin@example.test" }, "", { Origin: "https://attacker.example" })).status, 403);
    assert.equal((await f.request("request", { email: "admin@example.test" }, "", { "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await f.request("request", { email: "admin@example.test" }, "", { "Content-Type": "text/plain" })).status, 415);
    const pending = await f.start();
    for (const code of ["12345", "1234567", 123456, "abcdef"]) assert.equal((await f.request("verify", { code }, pending)).status, 400);
    const proof = await f.verify(pending);
    assert.equal((await f.request("reset", { password: "short" }, proof)).status, 400);
    f.rejectPassword(true);
    assert.equal((await f.request("reset", { password: PASSWORD }, proof)).status, 400);
    f.rejectPassword(false);
    assert.equal((await f.request("reset", { password: PASSWORD }, proof)).status, 200);
  } finally { await f.close(); }
});

test("parallel password submissions update only once and revocation failure does not hide a successful change", async () => {
  const f = await fixture();
  let release = () => {};
  try {
    const proof = await f.verify(await f.start());
    f.holdUpdate(new Promise<void>(resolve => { release = resolve; }));
    f.failRevocation();
    const first = f.request("reset", { password: PASSWORD }, proof);
    await f.updating;
    assert.equal((await f.request("reset", { password: PASSWORD }, proof)).status, 409);
    assert.equal((await f.request("cancel", {}, proof)).status, 409);
    release();
    assert.equal((await first).status, 200);
    assert.equal(f.updates.length, 1);
    assert.ok(f.logs.join().includes("admin_recovery_session_revocation_failed"));
  } finally { release(); await f.close(); }
});

test("provider verification outages report unavailable without granting a reset authorization", async () => {
  const f = await fixture();
  try {
    const pending = await f.start();
    f.failVerify();
    assert.equal((await f.request("verify", { code: "123456" }, pending)).status, 503);
    assert.equal((await f.request("reset", { password: PASSWORD }, pending)).status, 403);
    assert.equal(f.updates.length, 0);
  } finally { await f.close(); }
});
