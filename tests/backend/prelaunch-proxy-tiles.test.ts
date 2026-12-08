import assert from "node:assert/strict";
import http from "node:http";
import { Socket } from "node:net";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { clientAddress, compileTrustedProxies, connectionProtocol } from "../../server/proxy";
import { createRateLimitGate, requestClientKey, socketClientKey } from "../../server/security";
import { loadServerConfig } from "../../server/config";
import { registerTileRoutes } from "../../server/tileRoutes";
import { latToTileY, lonToTileX, parseTileCoordinates } from "../../server/tileSecurity";
import { createServer as createViteServer } from "vite";

test("proxy trust defaults to none and resolves forwarded chains from the nearest trusted peer", () => {
  const request = new http.IncomingMessage(new Socket());
  Object.defineProperty(request.socket, "remoteAddress", { value: "192.0.2.10" });
  request.headers["x-forwarded-for"] = "198.51.100.99, 203.0.113.1";
  request.headers["x-forwarded-proto"] = "https";
  assert.equal(clientAddress(request), "192.0.2.10");
  assert.equal(connectionProtocol(request), "http");
  const trusted = compileTrustedProxies("192.0.2.10,203.0.113.0/24");
  assert.equal(clientAddress(request, trusted), "198.51.100.99");
  assert.equal(connectionProtocol(request, trusted), "https");
  assert.equal(clientAddress(request, compileTrustedProxies("192.0.2.10")), "203.0.113.1");
  request.headers["x-forwarded-for"] = "spoofed, 198.51.100.99";
  assert.equal(clientAddress(request, trusted), "198.51.100.99");
  for (const invalid of ["true", "1", "0.0.0.0/0", "127.0.0.1/99", "::/0", "invalid/24"]) assert.throws(() => compileTrustedProxies(invalid));
  const config = loadServerConfig({ NODE_ENV: "test", SUPABASE_URL: "https://fixture.invalid", SUPABASE_SERVICE_ROLE_KEY: "fixture" });
  assert.equal(config.trustedProxy("192.0.2.10"), false);
});

test("HTTP and WebSocket keys distinguish 31 forwarded visitors but ignore untrusted spoofed headers", async () => {
  const app = express();
  const trusted = compileTrustedProxies("127.0.0.1,::1");
  const gate = createRateLimitGate({ max: 30, windowMs: 60_000 });
  app.get("/fixture", (request, response) => response.json({ http: requestClientKey(request, trusted), ws: socketClientKey(request, trusted), direct: socketClientKey(request), allowed: gate.check(socketClientKey(request, trusted)).allowed }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    for (let i = 1; i <= 31; i++) {
      const row = await (await fetch(`http://127.0.0.1:${address.port}/fixture`, { headers: { "X-Forwarded-For": `198.51.100.${i}` } })).json();
      assert.equal(row.http, `198.51.100.${i}`);
      assert.equal(row.http, row.ws);
      assert.equal(row.direct, "127.0.0.1");
      assert.equal(row.allowed, true);
    }
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test("rate buckets reject new identities at capacity instead of growing without bound", () => {
  const gate = createRateLimitGate({ max: 2, windowMs: 60_000 });
  for (let i = 0; i < 10_000; i++) assert.equal(gate.check(String(i)).allowed, true);
  assert.equal(gate.check("new-key").allowed, false);
  assert.equal(gate.check("1").allowed, true);
  assert.equal(gate.check("1").allowed, false);
});

test("tile aliases fetch only canonical in-bounds addresses and never forward malformed inputs", async () => {
  const zoom = 17, x = lonToTileX(121.056, zoom), y = latToTileY(14.6064, zoom);
  for (const input of ["17junk", "+17", "017", "1.7e1", "17.0", "17/other", "17?x", "17#x", "9999999999999999999999"]) {
    assert.equal(parseTileCoordinates(input, String(x), String(y)), null, input);
  }
  const upstream: string[] = [];
  const app = express();
  registerTileRoutes(app, async input => { upstream.push(String(input)); return new Response(new Uint8Array([1, 2, 3]), { status: 200 }); });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  try {
    for (const route of [`/tiles/${zoom}/${x}/${y}.png`, ...[".png", ".jpg", ""].map(suffix => `/tiles/satellite/${zoom}/${x}/${y}${suffix}`)]) assert.equal((await fetch(base + route)).status, 200);
    assert.deepEqual(upstream, [`https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`, `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${y}/${x}`]);
    for (const bad of ["17junk", "17%2Fextra", "17%3Fextra", "17%23extra", "17%252Fextra", "017", "+17", "17.0"]) {
      for (const prefix of ["/tiles/", "/tiles/satellite/"]) assert.ok([400, 404].includes((await fetch(`${base}${prefix}${bad}/${x}/${y}.png`)).status));
    }
    assert.equal((await fetch(`${base}/tiles/17/0/0.png`)).status, 404);
    assert.equal(upstream.length, 2);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test("standalone Vite uses the same bounded tile routes instead of an unrestricted upstream proxy", { timeout: 60_000 }, async t => {
  let forwarded = 0;
  t.mock.method(globalThis, "fetch", async () => { forwarded++; return new Response(new Uint8Array([1])); });
  const vite = await createViteServer({ server: { host: "127.0.0.1", port: 0, hmr: false }, logLevel: "silent" });
  try {
    await vite.listen();
    const address = vite.httpServer?.address();
    assert.ok(address && typeof address !== "string");
    const get = (route: string) => new Promise<number>(resolve => {
      http.get(`http://127.0.0.1:${address.port}${route}`, response => { response.resume(); resolve(response.statusCode || 0); });
    });
    assert.equal(await get("/tiles/17/0/0.png"), 404);
    assert.equal(await get("/tiles/satellite/17junk/0/0.png"), 400);
    assert.equal(forwarded, 0);
    const x = lonToTileX(121.056, 17), y = latToTileY(14.6064, 17);
    assert.equal(await get(`/tiles/17/${x}/${y}.png`), 200);
    assert.equal(forwarded, 1);
  } finally { await vite.close(); }
});
