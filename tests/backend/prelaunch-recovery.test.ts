import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import test from "node:test";
import express from "express";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/contracts/database.types";
import { requireAdmin, requireAuth } from "../../server/auth";
import { createLogger } from "../../server/logging";
import { registerOperationalRoutes } from "../../server/routes";
import { createRuntimeRepository } from "../../server/runtimeRepository";
import { registerProductionSpa } from "../../server/spa";
import { findRecoverableVisitorSession } from "../../server/visitorRecovery";

const owner = "11111111-1111-4111-8111-111111111111";
const visit = { id: "22222222-2222-4222-8222-222222222222", anonymous_user_id: owner,
  full_name: "Fixture visitor", session_id: "live_fixture", gate_code: "GATE_BONI_2", status: "active",
  destination_facility_id: 10, destination_name: "Fixture office" };
const active = { session_id: "live_fixture", user_id: owner, visitor_visit_id: visit.id, status: "active",
  expires_at: new Date(Date.now() + 3_600_000).toISOString(), is_geofenced: true, is_in_restricted_zone: false,
  current_zone_id: null, map_canvas_id: "fixture-map", map_version: 1 };

function database(visitRow = visit, sessionRow = active) {
  const queries: URL[] = [];
  const db = createClient<Database>("https://fixture.invalid", "fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === "/auth/v1/user") {
        const token = new Headers(init?.headers).get("authorization");
        return Response.json({ id: token === "Bearer other" ? "other-user" : owner,
          app_metadata: { role: token === "Bearer admin" ? "admin" : "civilian" }, aud: "authenticated" });
      }
      queries.push(url);
      const row = url.pathname.endsWith("/visitor_visits") ? visitRow : sessionRow;
      const matches = [...url.searchParams.entries()].every(([key, condition]) => {
        if (condition.startsWith("eq.")) return String(row[key as keyof typeof row]) === condition.slice(3);
        if (condition.startsWith("gt.")) return String(row[key as keyof typeof row]) > condition.slice(3);
        return true;
      });
      return Response.json(matches ? row : null);
    } },
  });
  return { db, queries };
}

async function withServer(app: express.Express, run: (base: string) => Promise<void>) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try { await run(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test("production SPA supports direct routes while unknown service endpoints stay 404", async () => {
  await mkdir(path.resolve(".system_generated"), { recursive: true });
  const directory = await mkdtemp(path.join(process.cwd(), ".system_generated", "spa-test-"));
  try {
    await writeFile(path.join(directory, "index.html"), "<!doctype html><title>Fixture SPA</title>");
    const app = express();
    registerProductionSpa(app, directory);
    await withServer(app, async base => {
      for (const route of ["/", "/scan", "/camp-map", "/navigate"]) {
        const response = await fetch(base + route);
        assert.equal(response.status, 200, route);
        assert.match(await response.text(), /Fixture SPA/);
      }
      for (const route of ["/api/missing", "/tiles/missing", "/ws", "/healthz", "/readyz"]) {
        const response = await fetch(base + route);
        assert.equal(response.status, 404, route);
        assert.doesNotMatch(await response.text(), /Fixture SPA/);
      }
    });
  } finally {
    assert.ok(directory.startsWith(path.resolve(".system_generated") + path.sep));
    await rm(directory, { recursive: true, force: true });
  }
});

test("recovery requires an owned active visit linked to the same unexpired owned session", async () => {
  const { db, queries } = database();
  const recovered = await findRecoverableVisitorSession(db, owner);
  assert.equal(recovered?.sessionId, active.session_id);
  assert.equal(recovered?.destinationKey, "facility:10");
  assert.equal(recovered?.gateCode, visit.gate_code);
  assert.equal(recovered?.safety.is_within_geofence, true);
  assert.equal(queries.length, 2);
  assert.equal(queries[1].searchParams.get("user_id"), `eq.${owner}`);
  assert.equal(queries[1].searchParams.get("visitor_visit_id"), `eq.${visit.id}`);
  assert.match(queries[1].searchParams.get("expires_at") || "", /^gt\./);
  assert.equal(await findRecoverableVisitorSession(db, "other-user"), null);
  for (const patch of [
    { status: "checked_out" }, { status: "expired" }, { user_id: "other-user" },
    { visitor_visit_id: "other-visit" }, { expires_at: "2000-01-01T00:00:00Z" },
  ]) {
    assert.equal(await findRecoverableVisitorSession(database(visit, { ...active, ...patch }).db, owner), null);
  }
  assert.equal(await findRecoverableVisitorSession(database({ ...visit, status: "checked_out" }).db, owner), null);
});

test("visitor recovery endpoint authenticates, ignores caller identity parameters and never caches", async () => {
  const { db } = database();
  const logger = createLogger(() => undefined);
  const app = express();
  registerOperationalRoutes({ app, repository: createRuntimeRepository(db, logger), logger,
    liveQrSigningSecret: "fixture-signing-secret", adminOnly: requireAdmin(db), authenticatedOnly: requireAuth(db),
    requireDevelopmentOperations: (_request, response) => { response.sendStatus(404); }, onLiveFeedChanged: async () => undefined });
  await withServer(app, async base => {
    const url = `${base}/api/live/visitor-session`;
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { Authorization: "Bearer admin" } })).status, 403);
    const other = await fetch(`${url}?userId=${owner}&sessionId=live_fixture`, { headers: { Authorization: "Bearer other" } });
    assert.deepEqual(await other.json(), { activation: null });
    const response = await fetch(url, { headers: { Authorization: "Bearer owner" } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await response.json()).activation.sessionId, "live_fixture");
  });
});
