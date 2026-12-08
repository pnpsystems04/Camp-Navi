import assert from "node:assert/strict";
import test from "node:test";
import type { ActiveSession } from "../../types";
import { visitorMapMarkers } from "./visitorMarkers";

const now = Date.parse("2026-11-08T14:10:00Z");
const session: ActiveSession = {
  sessionId: "visitor", userId: "user", userName: "Visitor", userType: "civilian", gateId: "gate", gateCode: "GATE_BONI_2",
  createdAt: new Date(now - 600_000).toISOString(), lastActive: new Date(now).toISOString(),
  latitude: 14.607, longitude: 121.054, isGeofenced: true, isInRestrictedZone: false,
  lastLocationAt: new Date(now).toISOString(), stationarySince: new Date(now - 300_000).toISOString(),
};

test("map markers expose a confirmed five-minute stationary window separately from GPS age", () => {
  const marker = visitorMapMarkers([session], now)[0];
  assert.equal(marker.stationarySince, session.stationarySince);
  assert.equal(marker.freshness, "fresh");
  assert.equal(visitorMapMarkers([{ ...session, stationarySince: new Date(now - 299_000).toISOString() }], now)[0].stationarySince, null);
});

test("old, missing and future reports suppress a previous stationary confirmation", () => {
  for (const lastLocationAt of [null, "invalid", new Date(now - 151_000).toISOString(), new Date(now + 5_000).toISOString()]) {
    assert.equal(visitorMapMarkers([{ ...session, lastLocationAt }], now)[0].stationarySince, null);
  }
  for (const stationarySince of [undefined, "invalid", new Date(now + 1000).toISOString()]) {
    assert.equal(visitorMapMarkers([{ ...session, stationarySince }], now)[0].stationarySince, null);
  }
});
