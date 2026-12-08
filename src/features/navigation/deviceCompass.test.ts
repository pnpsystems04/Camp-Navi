import assert from "node:assert/strict";
import test from "node:test";
import { compassReadingFromEvent, deviceCompassHeading, needsCompassPermissionGesture, requestCompassPermission, smoothCompassHeading, type CompassReading } from "./deviceCompass";

const reading = (alpha: number | null, values: Partial<CompassReading> = {}): CompassReading => ({ alpha, beta: 0, gamma: 0, absolute: true, ...values });

test("absolute compass headings point north, east, south and west in portrait and landscape", () => {
  for (const [alpha, heading] of [[0, 0], [270, 90], [180, 180], [90, 270]]) assert.equal(deviceCompassHeading(reading(alpha)), heading);
  assert.equal(deviceCompassHeading(reading(90), 90), 0);
  assert.equal(deviceCompassHeading(reading(270), 270), 0);
  assert.equal(deviceCompassHeading(reading(0), 180), 180);
});

test("upright phones use the W3C screen-back projection, including roll in landscape", () => {
  assert.ok(Math.abs(deviceCompassHeading(reading(270, { beta: 90 }))! - 90) < 1e-8);
  assert.ok(Math.abs(deviceCompassHeading(reading(0, { beta: 90, gamma: -30 }))! - 30) < 1e-8);
  assert.ok(Math.abs(deviceCompassHeading(reading(90, { beta: 0, gamma: -90 }), 90)!) < 1e-8);
});

test("relative, empty and invalid sensor readings cannot claim a compass direction", () => {
  for (const sample of [reading(90, { absolute: false }), reading(null), reading(NaN), reading(Infinity), reading(90, { webkitCompassHeading: -1 }), reading(90, { webkitCompassHeading: 360 })]) assert.equal(deviceCompassHeading(sample), null);
  assert.equal(deviceCompassHeading(reading(90), NaN), null);
});

test("Safari compass data takes precedence while uncalibrated and inaccurate readings are ignored", () => {
  assert.equal(deviceCompassHeading(reading(200, { absolute: false, webkitCompassHeading: 90, webkitCompassAccuracy: 10 })), 90);
  assert.equal(deviceCompassHeading(reading(null, { webkitCompassHeading: 270 }), 90), 0);
  for (const accuracy of [-1, 90, Infinity]) assert.equal(deviceCompassHeading(reading(null, { webkitCompassHeading: 0, webkitCompassAccuracy: accuracy })), null);
});

test("heading smoothing crosses north along the short arc instead of swinging through south", () => {
  assert.equal(smoothCompassHeading(null, 359), 359);
  assert.equal(smoothCompassHeading(359, 1), 359.5);
  assert.equal(smoothCompassHeading(1, 359), 0.5);
  assert.equal(smoothCompassHeading(0, 90), 22.5);
});

test("compass permission requests absolute access and handles unsupported, denied and rejected requests", async () => {
  let requestedAbsolute: boolean | undefined;
  assert.equal(await requestCompassPermission({ async requestPermission(absolute) { requestedAbsolute = absolute; return "granted"; } }), true);
  assert.equal(requestedAbsolute, true);
  assert.equal(await requestCompassPermission({}), true);
  assert.equal(await requestCompassPermission(undefined), false);
  assert.equal(await requestCompassPermission({ async requestPermission() { return "denied"; } }), false);
  assert.equal(await requestCompassPermission({ async requestPermission() { throw new Error("Blocked"); } }), false);
});

test("needsCompassPermissionGesture detects iOS-style permission APIs and compassReadingFromEvent normalizes deviceorientationabsolute", () => {
  assert.equal(needsCompassPermissionGesture(undefined), false);
  assert.equal(needsCompassPermissionGesture({}), false);
  assert.equal(needsCompassPermissionGesture({ async requestPermission() { return "granted"; } }), true);

  const implicitAbsolute = compassReadingFromEvent({ alpha: 270, beta: 0, gamma: 0 }, true);
  assert.equal(implicitAbsolute.absolute, true);
  assert.equal(deviceCompassHeading(implicitAbsolute), 90);

  const explicitFalse = compassReadingFromEvent({ alpha: 270, beta: 0, gamma: 0, absolute: false }, true);
  assert.equal(explicitFalse.absolute, false);
  assert.equal(deviceCompassHeading(explicitFalse), null);

  const regularEvent = compassReadingFromEvent({ alpha: 270, beta: 0, gamma: 0 }, false);
  assert.equal(regularEvent.absolute, undefined);
  assert.equal(deviceCompassHeading(regularEvent), null);
});
