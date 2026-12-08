import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import express from "express";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/contracts/database.types";
import { createRuntimeRepository } from "../../server/runtimeRepository";
import { createLogger } from "../../server/logging";
import { requireAdmin, requireAuth } from "../../server/auth";
import { registerOperationalRoutes } from "../../server/routes";

test("shared activity totals enforce admin access, day validation, and uncached database summaries", async () => {
  const queries: unknown[] = [];
  const db = createClient<Database>("https://test.invalid", "fixture-key", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.includes("/auth/v1/user")) return Response.json({ id: "admin", aud: "authenticated", created_at: "2026-10-22T00:00:00Z", app_metadata: { role: new Headers(init?.headers).get("authorization") === "Bearer admin" ? "admin" : "civilian" } });
    assert.equal(url.pathname, "/rest/v1/rpc/get_admin_activity_summary_v1");
    const body = JSON.parse(String(init?.body)); queries.push(body);
    return Response.json({ day: body.p_day, total: 109, checkins: 101, checkouts: 2, safety: 4 });
  } } });
  const logger = createLogger(() => undefined), app = express();
  registerOperationalRoutes({ app, repository: createRuntimeRepository(db, logger), logger, liveQrSigningSecret: "fixture-secret", adminOnly: requireAdmin(db), authenticatedOnly: requireAuth(db), requireDevelopmentOperations: (_request, response) => { response.sendStatus(404); }, onLiveFeedChanged: async () => {} });
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const get = (day: string, token?: string) => fetch(`http://127.0.0.1:${address.port}/api/live/activity-summary?day=${day}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  try {
    assert.equal((await get("2026-10-22")).status, 401);
    assert.equal((await get("2026-10-22", "civilian")).status, 403);
    assert.equal((await get("2026-02-30", "admin")).status, 400);
    assert.equal(queries.length, 0);
    const response = await get("2026-10-22", "admin");
    assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { day: "2026-10-22", total: 109, checkins: 101, checkouts: 2, safety: 4 });
    assert.deepEqual(queries, [{ p_day: "2026-10-22" }]);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test("history query bounds the Philippine day, excludes expired records, and keeps cursor paging", async () => {
  let requested: URL | undefined;
  const db = createClient<Database>("https://test.invalid", "unit-test-key", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async (input) => {
    requested = new URL(String(input));
    return Response.json([]);
  } } });
  const repository = createRuntimeRepository(db, createLogger(() => undefined));
  const page = await repository.getAdminAlertsPage({ day: "2026-10-22", limit: 100, cursor: { timestamp: "2026-10-22T01:00:00.000Z", id: "alert_123" } });
  assert.ok(requested);
  assert.deepEqual(requested.searchParams.getAll("created_at"), ["gte.2026-10-21T16:00:00.000Z", "lt.2026-10-22T16:00:00.000Z"]);
  assert.match(requested.searchParams.get("retention_until") ?? "", /^gt\./);
  assert.equal(requested.searchParams.get("order"), "created_at.desc,id.desc");
  assert.equal(requested.searchParams.get("limit"), "101");
  assert.match(requested.searchParams.get("or") ?? "", /alert_123/);
  assert.deepEqual(page, { items: [], hasMore: false, nextCursor: null });
  await assert.rejects(repository.getAdminAlertsPage({ day: "2026-02-30", limit: 100, cursor: null }), /INVALID_REQUEST/);
  await repository.getAdminAlertsPage({ sessionId:"session-archived",limit:100,cursor:null });
  assert.equal(requested.searchParams.get("session_id"),"eq.session-archived");
  assert.match(requested.searchParams.get("retention_until") || "",/^gt\./);
  assert.equal(requested.searchParams.has("created_at"),false);
});

test("dated activity remains admin-only and rejects malformed days before querying event rows", async () => {
  const queriedDays: string[][] = [];
  const db = createClient<Database>("https://test.invalid", "unit-test-key", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.includes("/auth/v1/user")) return Response.json({ id: "test-user", aud: "authenticated", created_at: "2026-10-22T00:00:00Z", user_metadata: {}, app_metadata: { role: new Headers(init?.headers).get("authorization") === "Bearer admin-unit-token" ? "admin" : "civilian" } });
    queriedDays.push(url.searchParams.getAll("created_at"));
    return Response.json([]);
  } } });
  const logger = createLogger(() => undefined);
  const app = express();
  registerOperationalRoutes({ app, repository: createRuntimeRepository(db, logger), logger,
    liveQrSigningSecret: "unit-test-secret-not-a-production-key", adminOnly: requireAdmin(db), authenticatedOnly: requireAuth(db),
    requireDevelopmentOperations: (_request, response) => { response.sendStatus(404); }, onLiveFeedChanged: async () => undefined });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/live/alerts`;
  const headers = { Authorization: "Bearer admin-unit-token" };
  try {
    assert.equal((await fetch(`${url}?day=2026-10-22`)).status, 401);
    assert.equal((await fetch(`${url}?day=2026-10-22`, { headers: { Authorization: "Bearer civilian-unit-token" } })).status, 403);
    assert.equal((await fetch(`${url}?day=2026-02-30`, { headers })).status, 400);
    assert.equal((await fetch(`${url}?day=2026-10-22&day=2026-10-21`, { headers })).status, 400);
    assert.equal(queriedDays.length, 0);
    const response = await fetch(`${url}?day=2026-10-22`, { headers });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { items: [], hasMore: false, nextCursor: null });
    assert.deepEqual(queriedDays, [["gte.2026-10-21T16:00:00.000Z", "lt.2026-10-22T16:00:00.000Z"]]);
    assert.equal((await fetch(`${url}?sessionId=session-a`)).status,401);
    assert.equal((await fetch(`${url}?sessionId=session-a`,{headers:{Authorization:"Bearer civilian-unit-token"}})).status,403);
    for (const query of ["sessionId=", "sessionId=session-a&sessionId=session-b", "sessionId=bad%20id"]) {
      assert.equal((await fetch(`${url}?${query}`,{headers})).status,400);
    }
    assert.equal(queriedDays.length,1);
    assert.equal((await fetch(`${url}?sessionId=session-a`,{headers})).status,200);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
