import assert from "node:assert/strict";
import test from "node:test";
import {
  createNavigationSessionId,
  ownsBoundSession,
  parseWebSocketMessage,
  sanitizeDisplayName,
} from "../../server/websocketProtocol";

test("WebSocket parser accepts a bounded navigation update", () => {
  const message = parseWebSocketMessage(Buffer.from(JSON.stringify({
    type: "location_ping",
    sessionId: "sess_owned",
    latitude: 14.608,
    longitude: 121.045,
  })));

  assert.deepEqual(message, {
    type: "location_ping",
    sessionId: "sess_owned",
    latitude: 14.608,
    longitude: 121.045,
  });
});

test("WebSocket parser rejects malformed, unknown, and out-of-range payloads", () => {
  assert.equal(parseWebSocketMessage(Buffer.from("{")), null);
  assert.equal(
    parseWebSocketMessage(Buffer.from(JSON.stringify({ type: "become_admin" }))),
    null,
  );
  assert.equal(
    parseWebSocketMessage(Buffer.from(JSON.stringify({
      type: "location_ping",
      latitude: 91,
      longitude: 121.045,
    }))),
    null,
  );
  assert.equal(
    parseWebSocketMessage(Buffer.from(JSON.stringify({
      type: "session_close",
      sessionId: "../another-session",
    }))),
    null,
  );
  assert.equal(
    parseWebSocketMessage(Buffer.from(JSON.stringify({
      type: "register",
      userType: "security_personnel",
    }))),
    null,
  );
});

test("session IDs are server-generated and names are control-character and XSS safe", () => {
  assert.match(
    createNavigationSessionId(),
    /^sess_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  );
  assert.equal(sanitizeDisplayName("  Alice\u0000 Admin  ", "Visitor"), "Alice Admin");
  assert.equal(sanitizeDisplayName("\u0000", "Visitor"), "Visitor");
  assert.equal(sanitizeDisplayName("<script>alert('xss')</script>", "Visitor"), "scriptalert(xss)/script");
  assert.equal(sanitizeDisplayName('Alice "Danger" <Admin>', "Visitor"), "Alice Danger Admin");
});

test("session actions require the socket binding, requested ID, row owner, and token user", () => {
  const ownedSession = { sessionId: "sess_owned", userId: "user-1" };

  assert.equal(
    ownsBoundSession("sess_owned", undefined, ownedSession, "user-1"),
    true,
  );
  assert.equal(
    ownsBoundSession("sess_owned", "sess_other", ownedSession, "user-1"),
    false,
  );
  assert.equal(
    ownsBoundSession("sess_owned", "sess_owned", ownedSession, "user-2"),
    false,
  );
  assert.equal(
    ownsBoundSession("sess_owned", "sess_owned", {
      sessionId: "sess_other",
      userId: "user-1",
    }, "user-1"),
    false,
  );
  assert.equal(
    ownsBoundSession(null, "sess_owned", ownedSession, "user-1"),
    false,
  );
});
