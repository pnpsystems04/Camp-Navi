import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeLivePageCursor,
  encodeLivePageCursor,
  getLiveConnectionStatus,
  hashLiveQrPayload,
  issueLiveQrPayload,
  LIVE_LOCATION_MIN_INTERVAL_SECONDS,
  LIVE_QR_CONTRACT_VERSION,
  LIVE_QR_TTL_SECONDS,
  parseLivePageLimit,
  verifyLiveQrPayload,
} from "../../server/liveOperations";
import {
  LIVE_CONNECTION_FRESH_SECONDS,
  LIVE_CONNECTION_STALE_SECONDS,
  LIVE_HEARTBEAT_INTERVAL_SECONDS,
  LIVE_LOCATION_MIN_MOVEMENT_METERS,
  LIVE_SESSION_DEFAULT_TTL_SECONDS,
} from "../../src/contracts/liveTiming";
import {
  parseLiveAlertActionOperation,
  parseLiveCheckoutOperation,
} from "../../src/contracts/liveOperationsV1";

const secret = "cycle-6-test-secret-with-at-least-32-characters";
const nowMs = Date.parse("2026-08-20T00:00:00.000Z");

test("signed QR payloads verify, expose only bounded claims, and hash consistently", () => {
  const issued = issueLiveQrPayload(secret, "GATE_BONI_2", nowMs);
  const claims = verifyLiveQrPayload(secret, issued.token, nowMs);

  assert.equal(LIVE_QR_CONTRACT_VERSION, 1);
  assert.equal(LIVE_QR_TTL_SECONDS, 300);
  assert.ok(claims);
  assert.equal(claims?.v, LIVE_QR_CONTRACT_VERSION);
  assert.equal(claims?.gate, "GATE_BONI_2");
  assert.equal(claims?.exp - claims?.iat, LIVE_QR_TTL_SECONDS);
  assert.equal(issued.tokenId, claims?.jti);
  assert.equal(issued.tokenHash, hashLiveQrPayload(issued.token));
  assert.equal(verifyLiveQrPayload(secret, `${issued.token}x`, nowMs), null);
  assert.equal(verifyLiveQrPayload(secret, issued.token, nowMs + 301_000), null);
});

test("QR issuance rejects unsafe gates and unbounded expiry windows", () => {
  assert.throws(
    () => issueLiveQrPayload(secret, "Gate 2", nowMs),
    /Invalid gate code/,
  );
  assert.throws(
    () => issueLiveQrPayload(secret, "GATE_BONI_2", nowMs, 16 * 60),
    /between 30 seconds and 15 minutes/,
  );
});

test("live pagination cursors round-trip and reject malformed input", () => {
  const cursor = {
    timestamp: "2026-08-20T00:00:00.000Z",
    id: "alert_123",
  };

  assert.deepEqual(decodeLivePageCursor(encodeLivePageCursor(cursor)), cursor);
  assert.equal(decodeLivePageCursor("not-a-cursor"), null);
  assert.equal(
    decodeLivePageCursor(encodeLivePageCursor({ timestamp: "invalid", id: "x" })),
    null,
  );
  assert.equal(parseLivePageLimit(undefined), 50);
  assert.equal(parseLivePageLimit("100"), 100);
  assert.throws(() => parseLivePageLimit("101"), /between 1 and 100/);
});

test("connection freshness distinguishes fresh, stale, offline, and expired sessions", () => {
  const now = Date.parse("2026-08-20T00:00:00.000Z");
  const expiry = new Date(now + 60_000).toISOString();

  assert.equal(
    getLiveConnectionStatus(new Date(now - LIVE_CONNECTION_FRESH_SECONDS * 1_000).toISOString(), expiry, now),
    "fresh",
  );
  assert.equal(
    getLiveConnectionStatus(new Date(now - (LIVE_CONNECTION_FRESH_SECONDS + 1) * 1_000).toISOString(), expiry, now),
    "stale",
  );
  assert.equal(
    getLiveConnectionStatus(new Date(now - (LIVE_CONNECTION_STALE_SECONDS + 1) * 1_000).toISOString(), expiry, now),
    "offline",
  );
  assert.equal(
    getLiveConnectionStatus(new Date(now - 1_000).toISOString(), new Date(now).toISOString(), now),
    "expired",
  );
  assert.equal(LIVE_LOCATION_MIN_INTERVAL_SECONDS, 5);
  assert.equal(LIVE_SESSION_DEFAULT_TTL_SECONDS, 8 * 60 * 60);
  assert.equal(LIVE_LOCATION_MIN_MOVEMENT_METERS, 10);
  assert.equal(LIVE_HEARTBEAT_INTERVAL_SECONDS, 90);
});

test("live operation parsers reject invalid terminal and alert-action envelopes", () => {
  assert.deepEqual(
    parseLiveCheckoutOperation({
      contract_version: 1,
      kind: "campnavi.live-session-checkout",
      session_id: "sess_1",
      status: "checked_out",
    }),
    {
      contract_version: 1,
      kind: "campnavi.live-session-checkout",
      session_id: "sess_1",
      status: "checked_out",
    },
  );
  assert.throws(
    () => parseLiveCheckoutOperation({
      contract_version: 1,
      kind: "campnavi.live-session-checkout",
      session_id: "sess_1",
      status: "unknown",
    }),
    /does not match contract/,
  );
  assert.throws(
    () => parseLiveAlertActionOperation({
      contract_version: 1,
      kind: "campnavi.alert-action",
      action: "ignored",
      alert: { id: "alert_1", status: "open" },
    }),
    /does not match contract/,
  );
});
