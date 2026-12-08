import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import test from "node:test";
import { WebSocket } from "ws";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/contracts/database.types";
import type { AnalyticsSummary, WSServerMessage } from "../../src/contracts/runtimeOperations";
import { CAMP_NAVI_WS_PROTOCOL } from "../../src/contracts/operationalAuth";
import { createLogger } from "../../server/logging";
import { createRuntimeRepository } from "../../server/runtimeRepository";
import { attachWebSocketGateway } from "../../server/websocket";

const analytics: AnalyticsSummary = { totalUsersToday: 0, currentActiveUsers: 0, civilianCount: 0, asOf: "2026-11-04T00:00:00Z", businessTimezone: "Asia/Manila", activeMapCanvasId: null, activeMapVersion: null, outsideBoundaryCount: 0, routeNoticeCount: 0, gateTraffic: [], facilityAreas: [], geofenceViolations: 0, restrictedIntrusions: 0 };

test("gateway revalidates every protected delivery and only binds an admitted owned visitor session", { timeout: 10_000 }, async () => {
  let adminRole = "admin";
  let sessionStarts = 0;
  const logger = createLogger(() => undefined);
  const db = createClient<Database>("https://fixture.invalid", "fixture-key", { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async (_input, init) => {
    if (String(_input).includes('/rpc/start_live_session_v1')) { sessionStarts++; throw new Error('Unexpected session creation'); }
    const token = new Headers(init?.headers).get("authorization");
    return Response.json({ id: token === "Bearer fixture-admin" ? "admin-user" : token === "Bearer fixture-officer" ? "officer-user" : "visitor-user", app_metadata: { role: token === "Bearer fixture-admin" ? adminRole : token === "Bearer fixture-officer" ? "gate_officer" : "civilian" } });
  } } });
  const repository = createRuntimeRepository(db, logger);
  repository.getLiveFeed = async () => ({ sessions: [], alerts: [], analytics });
  repository.touchSession = async () => undefined;
  const activation = { userName: "Fixture visitor", userId: "visitor-user", visitorVisitId: "fixture-visit", sessionId: "fixture-session", destinationKey: "facility:10", safety: { is_within_geofence: true, is_in_restricted_zone: false, zone_id: null, map_canvas_id: "fixture-map", map_version: 1 } };
  repository.recoverVisitorSession = async () => activation;
  repository.findSession = async id => id === activation.sessionId ? { sessionId: id, userId: activation.userId, visitorVisitId: activation.visitorVisitId, userName: activation.userName, userType: "civilian", gateId: "gate_2", gateCode: "GATE_BONI_2", createdAt: "2026-11-04T00:00:00Z", lastActive: "2026-11-04T00:00:00Z", isGeofenced: true, isInRestrictedZone: false } : null;
  const server = http.createServer();
  const gateway = attachWebSocketGateway({ server, db, repository, config: { allowedOrigins: new Set(), allowWebSocketQueryToken: false }, logger });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const sockets: WebSocket[] = [];
  function connect(token: string) {
    const socket = new WebSocket(`ws://127.0.0.1:${typeof address === "object" ? address!.port : 0}/ws`, [CAMP_NAVI_WS_PROTOCOL, token]);
    sockets.push(socket);
    const messages: WSServerMessage[] = [];
    socket.on("message", raw => { messages.push(JSON.parse(String(raw))); });
    const next = async (type: string, minimum = 1): Promise<WSServerMessage> => {
      for (;;) {
        const matched = messages.filter(message => message.type === type);
        if (matched.length >= minimum) return matched[matched.length - 1];
        await once(socket, "message", { signal: AbortSignal.timeout(3_000) });
      }
    };
    return { socket, messages, next };
  }
  try {
    const administrator = connect("fixture-admin");
    await administrator.next("live_feed_update");
    await gateway.broadcastLiveFeedUpdate();
    await administrator.next("live_feed_update", 2);
    assert.equal(administrator.socket.readyState, WebSocket.OPEN);
    const count = administrator.messages.filter(message => message.type === "live_feed_update").length;
    const closed = once(administrator.socket, "close");
    adminRole = "civilian";
    await gateway.broadcastLiveFeedUpdate();
    const [code] = await closed;
    assert.equal(code, 4403);
    assert.equal(administrator.messages.filter(message => message.type === "live_feed_update").length, count);

    const officer = connect("fixture-officer");
    await officer.next("live_feed_update");
    await gateway.broadcastLiveFeedUpdate();
    await officer.next("live_feed_update",2);
    assert.equal(officer.socket.readyState,WebSocket.OPEN);

    const visitor = connect("fixture-visitor");
    await once(visitor.socket, "open");
    visitor.socket.send(JSON.stringify({ type: "register" }));
    const rejected = await visitor.next("unauthorized");
    assert.deepEqual(rejected.payload, { code: "QR_TOKEN_REQUIRED", message: "Complete QR visitor onboarding before connecting this session." });
    visitor.socket.send(JSON.stringify({ type: "register", sessionId: activation.sessionId }));
    const admitted = await visitor.next("session_authorized");
    assert.equal((admitted.payload as { session: { sessionId: string } }).session.sessionId, activation.sessionId);
    assert.equal(sessionStarts, 0);
  } finally {
    for (const socket of sockets) socket.terminate();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
