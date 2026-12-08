import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useNetworkNavigation, type NetworkNavigationOptions } from "./useNetworkNavigation";
import { GPS_SIMULATION_NETWORK } from "../features/navigation/gpsSimulationFixture";
import { classifyGeolocationError } from "../features/location/geolocationState";

// Render the real hook before browser effects run: an internal map anchor must
// never be exposed as a device fix or a ready Gate 2 route on the first paint.
function initialNavigation(options: Partial<NetworkNavigationOptions> = {}) {
  let navigation: ReturnType<typeof useNetworkNavigation> | undefined;
  function Probe() {
    navigation = useNetworkNavigation({ draft: GPS_SIMULATION_NETWORK, positionManaged: true, ...options });
    return null;
  }
  renderToStaticMarkup(createElement(Probe));
  assert.ok(navigation);
  return navigation;
}

test("civilian navigation defaults to device GPS while the first location is pending", () => {
  const navigation = initialNavigation();
  assert.equal(navigation.view, "satellite");
  assert.equal(navigation.gpsMode, true);
  assert.equal(navigation.fix, null);
  assert.equal(navigation.quality, "waiting");
  assert.equal(navigation.route, null);
  assert.equal(navigation.routeCurrent, false);
  assert.equal("confirmMapOrigin" in navigation, false);
  assert.equal("startAtGate" in navigation, false);
});

test("only explicit simulator composition selects simulation policy", () => {
  const position = { point: [121.053,14.608] as [number,number], accuracy: 5, updatedAt: Date.now(), source: "simulated" as const };
  assert.equal(initialNavigation({ position }).guidanceMode, "operational");
  assert.equal(initialNavigation({ position, guidanceMode: "simulation" }).guidanceMode, "simulation");
});

test("an existing device observation is the default location rather than the gate anchor", () => {
  const point: [number, number] = [121.0533, 14.60785];
  const position = { point, accuracy: 5, updatedAt: Date.now(), source: "device" as const };
  const navigation = initialNavigation({ position });
  assert.equal(navigation.gpsMode, true);
  assert.deepEqual(navigation.fix, position);
  assert.notDeepEqual(navigation.fix?.point, GPS_SIMULATION_NETWORK.nodes[0].point);
  assert.equal(navigation.quality, "fresh");
});

test("denied, timed-out and unavailable GPS never switch the origin to Gate 2", () => {
  for (const code of [1, 2, 3]) {
    const { message } = classifyGeolocationError(code);
    const navigation = initialNavigation({ positionError: message });
    assert.equal(navigation.gpsMode, true);
    assert.equal(navigation.fix, null);
    assert.equal(navigation.locationError, message);
    assert.equal(navigation.route, null);
    assert.equal(navigation.routeCurrent, false);
    assert.doesNotMatch(message, /using.*gate|starting point/i);
  }
});

test("weak or stale device observations keep GPS selected without a ready fallback route", () => {
  for (const position of [
    { point: [121.0533, 14.60785] as [number, number], accuracy: 80, updatedAt: Date.now() },
    { point: [121.0533, 14.60785] as [number, number], accuracy: 5, updatedAt: Date.now() - 20_000 },
  ]) {
    const navigation = initialNavigation({ position });
    assert.equal(navigation.gpsMode, true);
    assert.deepEqual(navigation.fix, position);
    assert.ok(["weak", "stale"].includes(navigation.quality));
    assert.equal(navigation.route, null);
    assert.equal(navigation.routeCurrent, false);
  }
});


test("waiting for a travel-mode choice keeps the real GPS observation without a ready route", () => {
  const position = {point:[121.0533,14.60785] as [number,number],accuracy:5,updatedAt:Date.now(),source:"device" as const};
  const navigation = initialNavigation({position,routePlanningEnabled:false,initialDestinationKey:"test-clinic"});
  assert.deepEqual(navigation.fix,position);
  assert.equal(navigation.gpsMode,true);
  assert.equal(navigation.route,null);
  assert.equal(navigation.routeCurrent,false);
  assert.equal(navigation.busy,false);
});
