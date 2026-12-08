import assert from "node:assert/strict";
import test from "node:test";
import http from "node:http";
import express from "express";
import { createClient, type User } from "@supabase/supabase-js";
import { registerAdminAccountRoutes } from "../../server/adminAccounts";
import { createLogger } from "../../server/logging";
import { isAdminUser } from "../../server/auth";
import { adminSignInEmail, parseAdminAccountInput } from "../../src/contracts/adminAccounts";

const SUPER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const CIVILIAN = "33333333-3333-4333-8333-333333333333";
const GATE = "55555555-5555-4555-8555-555555555555";
const LOBBY = "66666666-6666-4666-8666-666666666666";
function user(id: string, metadata: Record<string, unknown>): User {
  return { id, app_metadata: metadata, user_metadata: { full_name: "Test account" }, aud: "authenticated", email: `${id.slice(0, 4)}@example.test`, created_at: "2026-11-08T00:00:00Z" };
}

test("the trusted Admin role grants account access regardless of the legacy flag", () => {
  assert.equal(isAdminUser(user(SUPER, { role: "admin", superadmin: true })), true);
  assert.equal(isAdminUser(user(ADMIN, { role: "admin" })), true);
  assert.equal(isAdminUser(user(CIVILIAN, { role: "civilian", superadmin: true })), false);
  const spoofed = { ...user(CIVILIAN, { role: "civilian" }), user_metadata: { role: "admin" } };
  assert.equal(isAdminUser(spoofed), false);
  assert.equal(adminSignInEmail(" SuperAdminDemo "), "superadmindemo@campnavi.local");
  assert.equal(adminSignInEmail(" Demolobby "), "demolobby@campnavi.local");
  assert.equal(adminSignInEmail(" Demogate "), "demogate@campnavi.local");
  assert.equal(adminSignInEmail(" Demoeditor "), "demoeditor@campnavi.local");
  assert.equal(adminSignInEmail(" admin@example.test "), "admin@example.test");
  assert.throws(() => parseAdminAccountInput({ email: "admin@example.test", name: "Admin", password: "Fixture-password-123" }), /Unsupported account fields/);
  assert.throws(() => parseAdminAccountInput({ email: "admin@campnavi.local", name: "Admin" }), /real email address/);
});

test("account management enforces server authorization, protected targets, validation and safe responses", async () => {
  let privilegedCalls = 0;
  let adminRole = "admin";
  let failList = false;
  const users = new Map<string, User>([
    [SUPER, user(SUPER, { role: "admin", superadmin: true })],
    [ADMIN, { ...user(ADMIN, { role: "admin" }), user_metadata: { full_name: "Test account", department: " ITMS Headquarters ", work_email: " desk@example.test ", work_phone: "02 8723-0401 local 123", private_phone: "private-value" } }],
    [CIVILIAN, user(CIVILIAN, { role: "civilian" })],
    [GATE, user(GATE, { role: "gate_officer" })],
    [LOBBY, user(LOBBY, { role: "lobby_officer", facility_ids: ["hospital"] })],
  ]);
  const writes: Record<string, unknown>[] = [];
  const logLines: string[] = [];
  const client = createClient("https://accounts.example.test", "fixture-key", { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/auth/v1/user") {
      const token = new Headers(init?.headers).get("authorization");
      if (token === "Bearer super") return Response.json(users.get(SUPER));
      if (token === "Bearer admin") return Response.json({ ...users.get(ADMIN), app_metadata: { ...users.get(ADMIN)?.app_metadata, role: adminRole } });
      if (token === "Bearer civilian") return Response.json(users.get(CIVILIAN));
      if (token === "Bearer gate") return Response.json(users.get(GATE));
      if (token === "Bearer lobby") return Response.json(users.get(LOBBY));
      return Response.json({ message: "invalid JWT" }, { status: 401 });
    }
    if (url.pathname === "/rest/v1/rpc/staff_facilities_v1") return Response.json([{id:"hospital",name:"Hospital"}]);
    privilegedCalls++;
    if (init?.method === "GET" && url.pathname === "/auth/v1/admin/users") {
      if (failList) return Response.json({ message: "fixture outage" }, { status: 500 });
      return Response.json({ users: [...users.values()] });
    }
    if (init?.method === "POST" && url.pathname === "/auth/v1/invite") {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      writes.push(body);
      if (body.email === "duplicate@example.test") return Response.json({ code: "email_exists", msg: "Already exists" }, { status: 422, headers: { "x-supabase-api-version": "2024-01-01" } });
      const invitedUser: User = { ...user("44444444-4444-4444-8444-444444444444", {}), email: String(body.email), user_metadata: (body.data as Record<string, unknown>) ?? {} };
      users.set(invitedUser.id, invitedUser);
      return Response.json({ user: invitedUser });
    }
    const id = url.pathname.split("/").at(-1)!;
    if (init?.method === "GET") return users.has(id) ? Response.json(users.get(id)) : Response.json({ message: "not found" }, { status: 404 });
    if (init?.method === "DELETE") {
      const deleted = users.get(id);
      if (!deleted) return Response.json({ message: "not found" }, { status: 404 });
      writes.push({ deletedId: id });
      users.delete(id);
      return Response.json({ user: deleted });
    }
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    writes.push(body);
    const saved = users.get(id)!;
    const bannedUntil =
      body.ban_duration === "876000h"
        ? "2126-01-01T00:00:00Z"
        : body.ban_duration === "none"
          ? undefined
          : saved.banned_until;
    const updated = {
      ...saved,
      app_metadata: body.app_metadata as Record<string, unknown> ?? saved.app_metadata,
      email: typeof body.email === "string" ? body.email : saved.email,
      user_metadata: body.user_metadata as Record<string, unknown> ?? saved.user_metadata,
      banned_until: bannedUntil,
    };
    users.set(updated.id, updated);
    return Response.json({ user: updated });
  } } });
  const app = express(); app.use(express.json());
  registerAdminAccountRoutes(app, client, createLogger(line => logLines.push(line)));
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const url = `${origin}/api/admin/staff-accounts`;
  const request = (token: string, method = "GET", body?: unknown, id = "") => fetch(url + id, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const details = { name: "New Admin", email: "new@example.test" };
  const edit = { role: "lobby_officer", facilityIds: ["hospital"] };
  try {
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await request("invalid")).status, 401);
    for (const token of ["civilian", "gate", "lobby"]) {
      assert.equal((await request(token)).status, 403);
      assert.equal((await request(token, "POST", details)).status, 403);
      assert.equal((await request(token, "PATCH", edit, `/${GATE}`)).status, 403);
      assert.equal((await request(token, "PATCH", { archived: true }, `/${GATE}/archive`)).status, 403);
      assert.equal((await request(token, "DELETE", { confirmEmail: "5555@example.test" }, `/${GATE}`)).status, 403);
    }
    assert.equal(privilegedCalls, 0);
    const list = await request("admin");
    assert.equal(list.status, 200);
    assert.equal(list.headers.get("cache-control"), "no-store");
    const { accounts, facilities } = await list.json();
    assert.deepEqual(facilities, [{ id: "hospital", name: "Hospital" }]);
    assert.deepEqual(accounts.map((item: { id: string; role: string }) => [item.id, item.role]), [[SUPER, "admin"], [ADMIN, "admin"], [GATE, "gate_officer"], [LOBBY, "lobby_officer"]]);
    for (const item of accounts) assert.deepEqual(Object.keys(item).sort(), ["archived", "createdAt", "department", "email", "facilityIds", "id", "lastSignInAt", "name", "role", "workPhone"]);
    assert.equal(accounts[1].email, "2222@example.test");
    assert.doesNotMatch(JSON.stringify(accounts), /desk@example\.test/);
    assert.equal(accounts[1].workPhone, "02 8723-0401 local 123");
    assert.equal(accounts[0].workPhone, "");
    assert.equal(accounts[1].department, "ITMS Headquarters");
    assert.equal(accounts[0].department, "");
    assert.doesNotMatch(JSON.stringify(accounts), /private-value/);
    assert.equal((await request("super")).status, 200);
    assert.doesNotMatch(JSON.stringify(accounts), /app_metadata|superadmin/);
    assert.equal((await request("super", "POST", { ...details, superadmin: true })).status, 400);
    assert.equal((await request("super", "POST", { ...details, role: "superadmin" })).status, 400);
    assert.equal((await request("super", "POST", { ...details, email: "bad" })).status, 400);
    const writesBeforeCreate = writes.length;
    assert.equal((await request("super", "POST", { ...details, password: "Fixture-password-123" })).status, 400);
    const rejectedLocal = await request("super", "POST", { ...details, email: "demo@campnavi.local" });
    assert.equal(rejectedLocal.status, 400);
    assert.match((await rejectedLocal.json()).message, /real email address/);
    assert.equal(writes.length, writesBeforeCreate);
    const created = await request("admin", "POST", details);
    assert.equal(created.status, 201); assert.equal((await created.json()).account.role, "admin");
    assert.deepEqual(writes.at(-2), { email: details.email, data: { full_name: details.name } });
    assert.deepEqual(writes.at(-1)?.app_metadata, { role: "admin", facility_ids: [] });
    assert.deepEqual(writes.at(-1)?.user_metadata, { full_name: details.name });
    assert.equal((await request("super", "POST", { ...details, email: "duplicate@example.test" })).status, 409);
    const writesBeforeEdit = writes.length;
    for (const id of [ADMIN, SUPER, CIVILIAN]) assert.equal((await request("admin", "PATCH", edit, `/${id}`)).status, 403);
    for (const [field, value] of Object.entries({ ...details, department: "ITMS Headquarters" })) {
      const denied = await request("admin", "PATCH", { ...edit, [field]: value }, `/${GATE}`);
      assert.equal(denied.status, 400);
    }
    assert.equal((await request("admin", "PATCH", { role: "admin" }, `/${GATE}`)).status, 400);
    assert.equal((await request("admin", "PATCH", { ...edit, facilityIds: ["unknown"] }, `/${GATE}`)).status, 400);
    assert.equal(writes.length, writesBeforeEdit);
    assert.equal((await request("super", "PATCH", details, "/bad-id")).status, 400);
    const edited = await request("admin", "PATCH", edit, `/${GATE}`);
    assert.equal(edited.status, 200);
    const editedAccount = (await edited.json()).account;
    assert.equal(editedAccount.name, "Test account");
    assert.equal(editedAccount.email, "5555@example.test");
    assert.equal(editedAccount.role, "lobby_officer");
    assert.deepEqual(editedAccount.facilityIds, ["hospital"]);
    assert.equal(editedAccount.department, "Hospital");
    assert.deepEqual(writes.at(-1), { app_metadata: { role: "lobby_officer", facility_ids: ["hospital"] }, user_metadata: { full_name: "Test account", department: "Hospital" } });
    const reassigned = await request("admin", "PATCH", { role: "gate_officer", facilityIds: [] }, `/${LOBBY}`);
    assert.equal(reassigned.status, 200);
    assert.deepEqual((await reassigned.json()).account.facilityIds, []);
    assert.equal(logLines.join(" ").includes("Fixture-password-123"), false);
    const gate = await request("super", "POST", {...details,role:"gate_officer",department:" ITMS Headquarters "});
    assert.equal(gate.status,201);assert.equal((await gate.json()).account.role,"gate_officer");
    assert.deepEqual(writes.at(-1)?.user_metadata, { full_name: details.name, department: "ITMS Headquarters" });
    assert.deepEqual(writes.at(-1)?.app_metadata, { role: "gate_officer", facility_ids: [] });

    // Editor account lifecycle: create, edit role to editor, archive, restore, and remove with email confirmation
    const createdEditor = await request("super", "POST", {
      name: "Map Editor",
      email: "editor@example.test",
      role: "editor",
      department: "Engineering",
    });
    assert.equal(createdEditor.status, 201);
    const editorAccount = (await createdEditor.json()).account as { id: string; role: string; email: string };
    assert.equal(editorAccount.role, "editor");
    assert.equal((await request("admin", "PATCH", { role: "editor", facilityIds: [] }, `/${LOBBY}`)).status, 200);
    assert.equal((await request("admin", "PATCH", { archived: true }, `/${editorAccount.id}/archive`)).status, 200);
    assert.equal((await request("admin", "PATCH", { archived: false }, `/${editorAccount.id}/archive`)).status, 200);
    assert.equal((await request("admin", "DELETE", { confirmEmail: "editor@example.test" }, `/${editorAccount.id}`)).status, 200);
    const lobby = await request("super", "POST", {...details,role:"lobby_officer",department:"A different department",facilityIds:["hospital"]});
    assert.equal(lobby.status,201);
    const lobbyAccount = (await lobby.json()).account;
    assert.deepEqual(lobbyAccount.facilityIds,["hospital"]);
    assert.equal(lobbyAccount.department, "Hospital");
    assert.deepEqual(writes.at(-1)?.user_metadata, { full_name: details.name, department: "Hospital" });
    const writesBeforeInvalidAssignment = writes.length;
    assert.equal((await request("super", "POST", {...details,role:"lobby_officer",facilityIds:[]})).status,400);
    assert.equal((await request("super", "POST", {...details,role:"lobby_officer",department:"Hospital"})).status,400);
    assert.equal((await request("super", "POST", {...details,role:"lobby_officer",department:"Hospital",facilityIds:["unknown"]})).status,400);
    assert.equal(writes.length, writesBeforeInvalidAssignment);

    // Self-archive blocked, archiving another admin allowed, archived admin token rejected until restored
    assert.equal((await request("admin", "PATCH", { archived: true }, `/${ADMIN}/archive`)).status, 403);
    assert.equal((await request("super", "PATCH", { archived: "yes" }, `/${ADMIN}/archive`)).status, 400);
    const archivedAdmin = await request("super", "PATCH", { archived: true }, `/${ADMIN}/archive`);
    assert.equal(archivedAdmin.status, 200);
    assert.equal((await archivedAdmin.json()).account.archived, true);
    assert.equal((await request("admin")).status, 401);
    const restoredAdmin = await request("super", "PATCH", { archived: false }, `/${ADMIN}/archive`);
    assert.equal(restoredAdmin.status, 200);
    assert.equal((await restoredAdmin.json()).account.archived, false);
    assert.equal((await request("admin")).status, 200);

    // Archiving an officer blocks editing until restored
    const archivedGate = await request("admin", "PATCH", { archived: true }, `/${GATE}/archive`);
    assert.equal(archivedGate.status, 200);
    assert.equal((await request("admin", "PATCH", edit, `/${GATE}`)).status, 409);
    const restoredGate = await request("admin", "PATCH", { archived: false }, `/${GATE}/archive`);
    assert.equal(restoredGate.status, 200);

    // Removal: admins and self are protected; officers require exact confirmEmail
    assert.equal((await request("admin", "DELETE", { confirmEmail: "2222@example.test" }, `/${ADMIN}`)).status, 403);
    assert.equal((await request("super", "DELETE", { confirmEmail: "2222@example.test" }, `/${ADMIN}`)).status, 403);
    assert.equal((await request("admin", "DELETE", { confirmEmail: "5555@example.test" }, `/${CIVILIAN}`)).status, 404);
    assert.equal((await request("admin", "DELETE", { confirmEmail: "wrong@example.test" }, `/${GATE}`)).status, 400);
    const removedGate = await request("admin", "DELETE", { confirmEmail: " 5555@EXAMPLE.test " }, `/${GATE}`);
    assert.equal(removedGate.status, 200);
    assert.equal((await removedGate.json()).removedId, GATE);
    const afterRemoveList = await (await request("admin")).json();
    assert.equal(afterRemoveList.accounts.some((item: { id: string }) => item.id === GATE), false);

    adminRole = "gate_officer";
    assert.equal((await request("admin")).status, 403);
    adminRole = "admin"; failList = true;
    assert.equal((await request("super")).status, 503);
    assert.equal((await request("admin")).status, 503);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
