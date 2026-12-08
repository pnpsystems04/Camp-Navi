import assert from "node:assert/strict";
import test from "node:test";
import { placeBuildingLabel, placeReferenceLabel, type ScreenRect } from "./referenceLabelPlacement";

const viewport: ScreenRect = { left: 0, top: 0, right: 500, bottom: 400 };
const pin: ScreenRect = { left: 238, top: 188, right: 262, bottom: 212 };
const size = { width: 140, height: 40 };

test("building text stays centered on its geographic anchor and hides instead of floating beside it", () => {
  const anchor = { x: 250, y: 200 };
  const centered = { left: 180, top: 180, right: 320, bottom: 220 };
  assert.deepEqual(placeBuildingLabel(anchor, size, viewport, []), centered);
  assert.equal(placeBuildingLabel(anchor, size, viewport, [centered]), null);
  assert.equal(placeBuildingLabel({ x: 20, y: 200 }, size, viewport, []), null);
  assert.equal(placeBuildingLabel(anchor, { width: 0, height: 40 }, viewport, []), null);
});

test("facility names move beside a fixed pin instead of disappearing at the first collision", () => {
  const right = placeReferenceLabel(pin, size, viewport, [pin]);
  assert.equal(right?.side, "right");
  assert.deepEqual(right?.bounds, { left: 268, top: 180, right: 408, bottom: 220 });
  const occupied = [pin, { left: 300, top: 192, right: 312, bottom: 208 }];
  const before = structuredClone(occupied);
  const left = placeReferenceLabel(pin, size, viewport, occupied);
  assert.equal(left?.side, "left");
  assert.deepEqual(occupied, before);
  const leftBlocker = { left: 188, top: 192, right: 200, bottom: 208 };
  const bottom = placeReferenceLabel(pin, size, viewport, [...occupied, leftBlocker]);
  assert.equal(bottom?.side, "bottom");
  const top = placeReferenceLabel(pin, size, viewport, [...occupied, leftBlocker, bottom!.bounds]);
  assert.equal(top?.side, "top");
  assert.equal(placeReferenceLabel(pin, size, viewport, [...occupied, leftBlocker, bottom!.bounds, top!.bounds]), null);
});

test("long facility names stay inside narrow and offset map viewports", () => {
  const narrow = { left: 80, top: 180, right: 400, bottom: 700 };
  const edgePin = { left: 360, top: 360, right: 384, bottom: 384 };
  const result = placeReferenceLabel(edgePin, { width: 168, height: 58 }, narrow, []);
  assert.equal(result?.side, "left");
  assert.ok(result!.bounds.left >= narrow.left + 8);
  assert.ok(result!.bounds.right <= narrow.right - 8);
  assert.equal(placeReferenceLabel(pin, { width: 600, height: 40 }, viewport, []), null);
});

test("facility names avoid editing instructions, other pins, and authored labels", () => {
  const instructions = { left: 0, top: 0, right: 500, bottom: 176 };
  const authored = { left: 260, top: 175, right: 450, bottom: 230 };
  assert.equal(placeReferenceLabel(pin, size, viewport, [instructions, authored])?.side, "left");
  assert.equal(placeReferenceLabel(pin, size, viewport, [viewport]), null);
  assert.equal(placeReferenceLabel(pin, { width: 0, height: 40 }, viewport, []), null);
});
