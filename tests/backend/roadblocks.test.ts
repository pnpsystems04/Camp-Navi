import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { once } from "node:events";
import http from "node:http";
import express from "express";
import { createRoadblockStore } from "../../server/roadblocks";
import { registerRoadblockRoutes } from "../../server/roadblockRoutes";
import { requireAdmin, requireStaff } from "../../server/auth";
import { createLogger } from "../../server/logging";
import { parseRoadblockInput } from "../../src/contracts/roadblocks";
import { roadblockDatabase, ROADBLOCK_ADMIN } from "../fixtures/roadblockDatabase";

const input = () => ({ title: "Fixture closure", locationName: "Fixture walkway", reason: "maintenance" as const, description: "Synthetic test only", center: [14.60785,121.0533] as [number,number], radiusMeters: 15,
  isActive: true, startsAt: new Date(Date.now() - 1000).toISOString(), expiresAt: new Date(Date.now() + 3600_000).toISOString() });

test("roadblock boundaries reject outside positions, unsafe radii, invalid reasons and expiry", () => {
  const valid = input(); assert.deepEqual(parseRoadblockInput(valid), valid);
  for (const body of [{ ...valid, center: [0, 0] }, { ...valid, radiusMeters: NaN }, { ...valid, radiusMeters: 201 }, { ...valid, title: "" }, { ...valid, reason: "unsupported" }, { ...valid, expiresAt: valid.startsAt }, { ...valid, expiresAt: new Date(Date.now() - 1).toISOString() }, { ...valid, expiresAt: new Date(Date.now() + 8 * 86400_000).toISOString() }]) assert.throws(() => parseRoadblockInput(body));
});

test("path closures persist their selected segment and removal preserves history while reopening it", async () => {
  const fixture = await roadblockDatabase();
  try {
    const store = createRoadblockStore(fixture.client);
    const draft = { ...input(), edgeId: "fixture-path", path: [[121.0533,14.60785],[121.0534,14.60785]] as [number,number][] };
    const saved = await store.save(parseRoadblockInput(draft), ROADBLOCK_ADMIN);
    assert.equal(saved.edgeId, draft.edgeId); assert.deepEqual(saved.path, draft.path);
    const removed = await store.toggle(saved.id, false, ROADBLOCK_ADMIN);
    assert.equal(removed.isActive, false); assert.deepEqual(removed.path, draft.path);
    assert.equal((await store.list()).length, 1);
    for (const invalid of [{ ...draft, edgeId: undefined }, { ...draft, path: [] }, { ...draft, path: [[0,0],[1,1]] }, { ...draft, path: [[121.0533,14.60785]] }]) assert.throws(() => parseRoadblockInput(invalid), /mapped road or pedestrian path/);
  } finally { await fixture.db.close(); }
});

test("saved roadblocks survive database reopening, reject stale edits and prohibit browser table access", async () => {
  await mkdir(resolve(".system_generated/tests"), { recursive: true });
  const directory = await mkdtemp(resolve(".system_generated/tests/roadblock-database-"));
  let fixture: Awaited<ReturnType<typeof roadblockDatabase>> | undefined;
  try {
    fixture = await roadblockDatabase(directory);
    const store = createRoadblockStore(fixture.client), draft = input();
    const saved = await store.save(draft, ROADBLOCK_ADMIN);
    assert.equal(saved.revision, 1);
    const moved = await store.save({ ...draft, center: [14.608,121.05285] }, ROADBLOCK_ADMIN, saved.id, saved.revision);
    assert.equal(moved.revision, 2);
    await assert.rejects(store.save(draft, ROADBLOCK_ADMIN, saved.id, 1), /changed in another window/);
    for (const role of ["anon", "authenticated"]) {
      await fixture.db.exec(`SET ROLE ${role}`);
      try { await assert.rejects(fixture.db.query("SELECT * FROM public.camp_roadblocks"), /permission denied/); }
      finally { await fixture.db.exec("RESET ROLE"); }
    }
    await assert.rejects(fixture.db.query("UPDATE public.camp_roadblocks SET radius_meters = 201"), /check constraint/);
    await fixture.db.close();
    fixture = await roadblockDatabase(directory);
    const reloaded = await createRoadblockStore(fixture.client).list();
    assert.equal(reloaded.length, 1); assert.deepEqual(reloaded[0].center, moved.center); assert.equal(reloaded[0].revision, 2);
    assert.equal((await createRoadblockStore(fixture.client).toggle(saved.id, false, ROADBLOCK_ADMIN)).isActive, false);
  } finally {
    await fixture?.db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("HTTP roadblock editing is admin-only, validates writes, projects public closures and fails explicitly without storage", { timeout: 20000 }, async () => {
  const { db, client } = await roadblockDatabase();
  const app = express(); app.use(express.json());
  const store = createRoadblockStore(client), broadcasts: unknown[] = [];
  registerRoadblockRoutes(app, store, requireAdmin(client), createLogger(() => undefined), blocks => broadcasts.push(blocks));
  const server = http.createServer(app); server.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const post = (path: string, body: unknown, token = "fixture-admin", method = "POST") => fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  try {
    assert.equal((await post("/api/admin/roadblocks", input(), "fixture-civilian")).status, 403);
    assert.equal((await post("/api/admin/roadblocks", { ...input(), center: [0,0] })).status, 400);
    assert.deepEqual(await store.list(), []);
    const created = await post("/api/admin/roadblocks", input()); assert.equal(created.status, 201);
    const { roadblock } = await created.json(); assert.equal(roadblock.revision, 1);
    assert.equal((await post(`/api/admin/roadblocks/${roadblock.id}`, { ...input(), revision: 0 }, "fixture-admin", "PUT")).status, 400);
    assert.equal((await post(`/api/admin/roadblocks/${roadblock.id}`, { ...input(), revision: 1 }, "fixture-admin", "PUT")).status, 200);
    assert.equal((await post(`/api/admin/roadblocks/${roadblock.id}`, { ...input(), revision: 1 }, "fixture-admin", "PUT")).status, 409);
    const response = await fetch(base + "/api/public/roadblocks");
    assert.equal(response.headers.get("cache-control"), "no-store");
    const publicData = await response.json(); assert.equal(publicData.roadblocks.length, 1); assert.ok(!("updated_by" in publicData.roadblocks[0]));
    assert.equal((await post(`/api/admin/roadblocks/${roadblock.id}/toggle`, { active: false })).status, 200);
    assert.deepEqual((await (await fetch(base + "/api/public/roadblocks")).json()).roadblocks, []);
    assert.ok(broadcasts.length > 0);
    const broken = express(); registerRoadblockRoutes(broken, undefined, requireAdmin(client), createLogger(() => undefined));
    const failing = http.createServer(broken); failing.listen(0, "127.0.0.1"); await once(failing, "listening");
    try { const a = failing.address(); assert.ok(a && typeof a === "object"); assert.equal((await fetch(`http://127.0.0.1:${a.port}/api/public/roadblocks`)).status, 503); }
    finally { failing.closeAllConnections(); await new Promise<void>(resolve => failing.close(() => resolve())); }
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); await db.close(); }
});


test("officers can create and change their own roadblocks, with server attribution and no cross-owner writes", async () => {
  const {db,client}=await roadblockDatabase();
  const app=express();app.use(express.json());
  const store=createRoadblockStore(client);
  registerRoadblockRoutes(app,store,requireStaff(client),createLogger(()=>undefined));
  const server=http.createServer(app);server.listen(0,"127.0.0.1");await once(server,"listening");
  const address=server.address();assert.ok(address && typeof address==="object");
  const base=`http://127.0.0.1:${address.port}`;
  const send=(path:string,body:unknown,token="fixture-officer",method="POST")=>fetch(base+path,{method,headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},body:JSON.stringify(body)});
  try {
    const created=await send("/api/admin/roadblocks",{...input(),createdBy:ROADBLOCK_ADMIN,createdByName:"Forged creator"});
    assert.equal(created.status,201);const own=(await created.json()).roadblock;
    assert.equal(own.createdBy,"22222222-2222-4222-8222-222222222222");assert.notEqual(own.createdByName,"Forged creator");
    const saved=await send(`/api/admin/roadblocks/${own.id}`,{...input(),revision:own.revision},"fixture-officer","PUT");
    assert.equal(saved.status,200);
    const admin=await store.save(input(),ROADBLOCK_ADMIN,undefined,undefined,{name:"Officer Admin"});
    assert.equal((await send(`/api/admin/roadblocks/${admin.id}`,{...input(),revision:admin.revision},"fixture-officer","PUT")).status,403);
    assert.equal((await send(`/api/admin/roadblocks/${admin.id}/toggle`,{active:false})).status,403);
    assert.equal((await send(`/api/admin/roadblocks/${own.id}/toggle`,{active:false})).status,200);
    assert.equal((await send(`/api/admin/roadblocks/${admin.id}/toggle`,{active:false},"fixture-admin")).status,200);
    const rows=(await (await fetch(base+"/api/admin/roadblocks",{headers:{Authorization:"Bearer fixture-officer"}})).json()).roadblocks;
    assert.equal(rows.find((row:{id:string})=>row.id===admin.id).createdByName,"Officer Admin");
  } finally {server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await db.close();}
});
