import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import http from "node:http";
import { once } from "node:events";
import express from "express";
import { WebSocket } from "ws";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../src/contracts/database.types";
import { actorClaims, hardeningMigration, prelaunchSchema, productionFunction, QR, seedVisit, VISIT } from "../tests/fixtures/prelaunchDatabase";
import { findRecoverableVisitorSession } from "../server/visitorRecovery";
import { requireAdmin, requireAuth } from "../server/auth";
import { createLogger } from "../server/logging";
import { createRuntimeRepository } from "../server/runtimeRepository";
import { registerOperationalRoutes } from "../server/routes";
import { attachWebSocketGateway } from "../server/websocket";
import { CAMP_NAVI_WS_PROTOCOL } from "../src/contracts/operationalAuth";

// This runner deliberately accepts only the separately initialized disposable stack.
const configuration = JSON.parse(readFileSync(".system_generated/prelaunch-local/status.json", "utf8").replace(/^\uFEFF/, "")) as Record<string, string>;
const origin = new URL(configuration.API_URL);
assert.ok(["127.0.0.1", "localhost"].includes(origin.hostname) && origin.port === "54321", "Local test stack required");
const container = "supabase_db_campnavi-prelaunch-20261104";
function sql(source: string): string {
  return execFileSync("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-Atq"], { input: source, encoding: "utf8", maxBuffer: 4_000_000 });
}
const clientOptions = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient<Database>(origin.href, configuration.SERVICE_ROLE_KEY, clientOptions);
const civilian = createClient<Database>(origin.href, configuration.ANON_KEY, clientOptions);
const other = createClient<Database>(origin.href, configuration.ANON_KEY, clientOptions);
const signedIn = await civilian.auth.signInAnonymously();
assert.equal(signedIn.error, null);
assert.ok(signedIn.data.user?.is_anonymous);
const owner = signedIn.data.user.id;
assert.equal((await other.auth.signInAnonymously()).error, null);

// The application tables are disposable fixtures; Auth, Storage, RLS and PostGIS are real services.
if (sql("SELECT to_regclass('public.visitor_visits') IS NOT NULL").trim() !== "t") {
  sql(prelaunchSchema(true));
  sql(productionFunction("20260826010109_cycle_8_two_app_roles.sql", "private.campnavi_is_session_actor"));
  sql(productionFunction("20260820100000_cycle_6_live_operations_privacy.sql", "public.check_out_live_session_v1"));
  sql(productionFunction("20260825100000_cycle_8_civilian_visitor_access.sql", "public.close_visitor_visit_v1"));
  sql(productionFunction("20260825100000_cycle_8_civilian_visitor_access.sql", "public.sync_visitor_visit_session_status_v1"));
  sql(`CREATE TRIGGER fixture_sync_visit AFTER UPDATE OF status ON public.active_sessions FOR EACH ROW EXECUTE FUNCTION public.sync_visitor_visit_session_status_v1();`);
  sql(`GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
    REVOKE ALL ON FUNCTION public.check_out_live_session_v1(TEXT,TEXT,TEXT),public.close_visitor_visit_v1(UUID,TEXT,TEXT) FROM PUBLIC,anon;
    GRANT EXECUTE ON FUNCTION public.check_out_live_session_v1(TEXT,TEXT,TEXT),public.close_visitor_visit_v1(UUID,TEXT,TEXT) TO authenticated,service_role;`);
}
sql(hardeningMigration);
sql(productionFunction("20260820100000_cycle_6_live_operations_privacy.sql", "public.expire_live_sessions_v1"));
// Repeated runs discard only this runner's named fixtures in the disposable stack.
await admin.storage.from("visitor-verification").remove(["id_front", "id_back", "current_photo"].map(kind => `${owner}/${VISIT}/${kind}.jpg`));
sql(`DELETE FROM public.visitor_media WHERE visitor_visit_id='${VISIT}'; DELETE FROM public.active_sessions WHERE session_id='live_native_fixture'; DELETE FROM public.visitor_visits WHERE id='${VISIT}'; DELETE FROM public.live_qr_challenges WHERE token_id='${QR}';`);
sql(seedVisit(owner));
sql("NOTIFY pgrst,'reload schema'");
const bucket = await admin.storage.createBucket("visitor-verification", { public: false, fileSizeLimit: 5_242_880, allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"] });
assert.ok(!bucket.error || bucket.error.message.includes("already exists"), bucket.error?.message);
const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jp1sAAAAASUVORK5CYII=", "base64");
const filePath = (kind: string) => `${owner}/${VISIT}/${kind}.jpg`;
const record = (kind: string, size = bytes.length) => civilian.rpc("record_visitor_media_v1", {
  p_visit_id: VISIT, p_kind: kind, p_storage_path: filePath(kind), p_mime_type: "image/png", p_byte_size: size,
});
const upload = (kind: string) => civilian.storage.from("visitor-verification").upload(filePath(kind), bytes, { contentType: "image/png", upsert: false });
assert.match((await record("id_front")).error?.message || "", /VISITOR_MEDIA_OBJECT_REQUIRED/);
for (const kind of ["id_front", "id_back", "current_photo"]) {
  const result = await upload(kind);
  assert.equal(result.error, null, result.error?.message);
  assert.equal((await record(kind)).error, null);
}
assert.match((await record("id_front", 1)).error?.message || "", /VISITOR_MEDIA_OBJECT_REQUIRED/);
assert.ok((await other.storage.from("visitor-verification").upload(filePath("id_front"), bytes, { contentType: "image/png" })).error);
assert.ok((await civilian.storage.from("visitor-verification").upload(filePath("id_front") + "/extra", bytes, { contentType: "image/png" })).error);
const removed = await civilian.storage.from("visitor-verification").remove([filePath("id_front")]);
assert.equal(removed.error, null);
assert.equal(removed.data?.length, 1);
assert.equal((await upload("id_front")).error, null);
assert.equal((await record("id_front")).error, null);

// Real missing-object submission check after valid metadata already exists.
assert.equal((await civilian.storage.from("visitor-verification").remove([filePath("current_photo")])).error, null);
assert.match((await civilian.rpc("submit_visitor_visit_v1", { p_visit_id: VISIT })).error?.message || "", /VISITOR_VISIT_INCOMPLETE/);
assert.equal((await upload("current_photo")).error, null);
assert.equal((await record("current_photo")).error, null);
assert.equal((await civilian.rpc("submit_visitor_visit_v1", { p_visit_id: VISIT })).error, null);
const deniedDelete = await civilian.storage.from("visitor-verification").remove([filePath("id_front")]);
assert.ok(deniedDelete.error || deniedDelete.data?.length === 0);
assert.equal((await civilian.storage.from("visitor-verification").download(filePath("id_front"))).error, null);
assert.ok((await civilian.storage.from("visitor-verification").upload(filePath("id_front"), bytes, { contentType: "image/png", upsert: true })).error);
const startOptions = { p_session_id: "live_native_fixture", p_user_id: owner, p_user_name: "Fixture visitor", p_user_type: "civilian", p_gate_code: "GATE_BONI_2", p_lat: 14.61, p_lng: 121.05, p_qr_token_hash: "a".repeat(64) };
assert.match((await civilian.rpc("start_live_session_v1", startOptions)).error?.message || "", /QR_TOKEN_REQUIRED/);
assert.equal((await civilian.rpc("start_live_session_v1", { ...startOptions, p_qr_token_id: QR })).error, null);
assert.equal((await civilian.rpc("activate_visitor_visit_v1", { p_visit_id: VISIT, p_session_id: "live_native_fixture", p_destination_facility_id: 10, p_destination_name: "Fixture office" })).error, null);
assert.equal((await findRecoverableVisitorSession(admin, owner))?.sessionId, "live_native_fixture");
assert.equal(await findRecoverableVisitorSession(admin, (await other.auth.getUser()).data.user!.id), null);

// Real HTTP authorization and an already-connected administrator demoted through Auth.
const logger = createLogger(() => undefined);
const repository = createRuntimeRepository(admin, logger);
repository.getLiveFeed = async () => ({ sessions: [], alerts: [], analytics: { totalUsersToday: 0, currentActiveUsers: 0, civilianCount: 0, asOf: new Date().toISOString(), businessTimezone: "Asia/Manila", activeMapCanvasId: null, activeMapVersion: null, outsideBoundaryCount: 0, routeNoticeCount: 0, gateTraffic: [], facilityAreas: [], geofenceViolations: 0, restrictedIntrusions: 0 } });
const app = express();
app.get("/fixture/admin", requireAdmin(admin), (_request, response) => { response.json({ allowed: true }); });
registerOperationalRoutes({ app, repository, logger, liveQrSigningSecret: "disposable-fixture-signing-secret", adminOnly: requireAdmin(admin), authenticatedOnly: requireAuth(admin), requireDevelopmentOperations: (_request, response) => { response.sendStatus(404); }, onLiveFeedChanged: async () => undefined });
const server = http.createServer(app);
const gateway = attachWebSocketGateway({ server, db: admin, repository, config: { allowedOrigins: new Set(), allowWebSocketQueryToken: false }, logger });
await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
assert.ok(address && typeof address !== "string");
let socket: WebSocket | undefined;
try {
  const url = `http://127.0.0.1:${address.port}`;
  const civilianHeaders = { Authorization: `Bearer ${signedIn.data.session!.access_token}` };
  assert.equal((await fetch(url + "/api/live/visitor-session")).status, 401);
  const recovered = await fetch(url + "/api/live/visitor-session", { headers: civilianHeaders });
  assert.equal(recovered.status, 200);
  assert.equal((await recovered.json()).activation.sessionId, "live_native_fixture");
  const password = randomBytes(24).toString("hex");
  const email = `fixture-admin-${Date.now()}@example.invalid`;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { role: "admin" } });
  assert.equal(created.error, null);
  const administrator = createClient(origin.href, configuration.ANON_KEY, clientOptions);
  const login = await administrator.auth.signInWithPassword({ email, password });
  assert.equal(login.error, null);
  const token = login.data.session!.access_token;
  assert.equal((await fetch(url + "/fixture/admin", { headers: { Authorization: `Bearer ${token}` } })).status, 200);
  socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws`, [CAMP_NAVI_WS_PROTOCOL, token]);
  const messages: Array<{ type: string }> = [];
  socket.on("message", raw => { messages.push(JSON.parse(String(raw))); });
  while (!messages.some(message => message.type === "live_feed_update")) await once(socket, "message", { signal: AbortSignal.timeout(5_000) });
  const count = messages.filter(message => message.type === "live_feed_update").length;
  assert.equal((await admin.auth.admin.updateUserById(created.data.user!.id, { app_metadata: { role: "civilian" } })).error, null);
  const closed = once(socket, "close", { signal: AbortSignal.timeout(5_000) });
  await gateway.broadcastLiveFeedUpdate();
  assert.equal((await closed)[0], 4403);
  assert.equal(messages.filter(message => message.type === "live_feed_update").length, count);
  assert.equal((await fetch(url + "/fixture/admin", { headers: { Authorization: `Bearer ${token}` } })).status, 403);
} finally {
  socket?.terminate();
  await new Promise<void>(resolve => server.close(() => resolve()));
}

// Real PostGIS distance plus the authoritative RPC ordering guard.
sql("UPDATE public.active_sessions SET last_location_at=now()-interval '1 minute' WHERE session_id='live_native_fixture'");
const freshTime = new Date(Date.now() - 1_000).toISOString();
assert.equal((await civilian.rpc("record_live_location_v1", { p_session_id: "live_native_fixture", p_user_id: owner, p_lat: 14.61001, p_lng: 121.05, p_captured_at: freshTime })).error, null);
const before = sql("SELECT row_to_json(s) FROM public.active_sessions s WHERE session_id='live_native_fixture'");
const stale = await civilian.rpc("record_live_location_v1", { p_session_id: "live_native_fixture", p_user_id: owner, p_lat: 14.63, p_lng: 121.05, p_captured_at: new Date(Date.now() - 20_000).toISOString() });
assert.equal(stale.error, null);
assert.equal(sql("SELECT row_to_json(s) FROM public.active_sessions s WHERE session_id='live_native_fixture'"), before);

// Two real PostgreSQL sessions: a delayed older update waits for the newer transaction's lock.
const newerSql = `BEGIN; SELECT set_config('request.jwt.claims','${actorClaims(owner)}',true); SELECT public.record_live_location_v1('live_native_fixture','${owner}',14.61002,121.05,now()); SELECT 'FIXTURE_NEWER_LOCKED'; SELECT pg_sleep(0.75); COMMIT;`;
const { spawn } = await import("node:child_process");
const concurrent = spawn("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-Atq"], { stdio: ["pipe", "pipe", "pipe"] });
concurrent.stdin.end(newerSql);
let concurrencyErrors = "";
concurrent.stderr.on("data", data => { concurrencyErrors += String(data); });
const completed = new Promise<void>((resolve, reject) => concurrent.on("close", code => code === 0 ? resolve() : reject(new Error(concurrencyErrors))));
await new Promise<void>((resolve, reject) => {
  let output = "";
  concurrent.stdout.on("data", data => { output += String(data); if (output.includes("FIXTURE_NEWER_LOCKED")) resolve(); });
  concurrent.on("error", reject);
});
const olderConcurrent = civilian.rpc("record_live_location_v1", { p_session_id: "live_native_fixture", p_user_id: owner, p_lat: 14.63, p_lng: 121.05, p_captured_at: freshTime });
const [olderResult] = await Promise.all([olderConcurrent, completed]);
assert.equal(olderResult.error, null);
assert.equal(sql("SELECT current_latitude FROM public.active_sessions WHERE session_id='live_native_fixture'").trim(), "14.61002");
const otherSession = (await other.auth.getSession()).data.session!;
for (const rpc of ["record_live_location_v1", "check_out_live_session_v1"]) {
  const result = await fetch(`${origin.href}rest/v1/rpc/${rpc}`, { method: "POST", headers: { apikey: configuration.ANON_KEY, Authorization: `Bearer ${otherSession.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_session_id: "live_native_fixture", p_user_id: null, ...(rpc === "record_live_location_v1" ? { p_lat: 14.63, p_lng: 121.05 } : { p_reason: "client_exit" }) }) });
  assert.equal(result.status, 403);
  assert.match((await result.json()).message, /SESSION_OWNER_REQUIRED/);
}

// Hold the same QR lock used by draft reservation while cleanup examines an expired challenge.
const raceQr = "66666666-6666-4666-8666-666666666666";
const raceVisit = "77777777-7777-4777-8777-777777777777";
sql(`DELETE FROM public.visitor_visits WHERE id='${raceVisit}'; DELETE FROM public.live_qr_challenges WHERE token_id='${raceQr}';
  INSERT INTO public.live_qr_challenges(token_id,gate_code,token_hash,expires_at,retention_until) VALUES('${raceQr}','GATE_BONI_2','${"b".repeat(64)}',now()-interval '1 second',now()-interval '1 day');
  INSERT INTO public.location_logs(id,retention_until) VALUES('race-independent-log',now()-interval '1 day');`);
const reservation = spawn("docker", ["exec", "-i", container, "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-Atq"], { stdio: ["pipe", "pipe", "pipe"] });
reservation.stdin.end(`BEGIN; SELECT token_id FROM public.live_qr_challenges WHERE token_id='${raceQr}' FOR UPDATE;
  INSERT INTO public.visitor_visits(id,anonymous_user_id,qr_token_id,status,draft_expires_at) VALUES('${raceVisit}','${owner}','${raceQr}','draft',now()+interval '15 minutes');
  SELECT 'FIXTURE_RESERVATION_LOCKED'; SELECT pg_sleep(1); COMMIT;`);
let reservationErrors = "";
reservation.stderr.on("data", data => { reservationErrors += String(data); });
const reservationDone = new Promise<void>((resolve, reject) => reservation.on("close", code => code === 0 ? resolve() : reject(new Error(reservationErrors))));
await new Promise<void>(resolve => {
  let output = "";
  reservation.stdout.on("data", data => { output += String(data); if (output.includes("FIXTURE_RESERVATION_LOCKED")) resolve(); });
});
assert.equal((await admin.rpc("cleanup_live_data_v1", { p_batch_size: 100 })).error, null);
assert.equal(sql("SELECT count(*) FROM public.location_logs WHERE id='race-independent-log'").trim(), "0");
await reservationDone;
assert.equal(sql(`SELECT count(*) FROM public.live_qr_challenges WHERE token_id='${raceQr}'`).trim(), "1");

assert.equal((await civilian.rpc("check_out_live_session_v1", { p_session_id: "live_native_fixture", p_user_id: owner, p_reason: "client_exit" })).error, null);
assert.equal((await civilian.rpc("close_visitor_visit_v1", { p_visit_id: VISIT, p_session_id: "live_native_fixture" })).error, null);
assert.equal(await findRecoverableVisitorSession(admin, owner), null);
sql(`UPDATE public.live_qr_challenges SET retention_until=now()-interval '1 day' WHERE token_id='${QR}'; INSERT INTO public.location_logs(id,retention_until) VALUES('native-expired-log',now()-interval '1 day');`);
assert.equal((await admin.rpc("cleanup_live_data_v1", { p_batch_size: 100 })).error, null);
assert.equal(sql("SELECT count(*) FROM public.location_logs WHERE id='native-expired-log'").trim(), "0");
assert.equal(sql(`SELECT count(*) FROM public.live_qr_challenges WHERE token_id='${QR}'`).trim(), "1");
await civilian.auth.signOut({ scope: "local" });
assert.equal((await civilian.auth.getSession()).data.session, null);
console.log("PASS: real local anonymous/admin Auth, HTTP authorization, connected-admin demotion, private Storage upload/retake/denial, missing-object submission, QR admission, owned recovery, concurrent PostGIS ordering, referenced-QR cleanup, checkout and sign-out.");
