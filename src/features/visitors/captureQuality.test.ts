import assert from "node:assert/strict";
import test from "node:test";
import {
  faceChallengeMet,
  imageQuality,
  qualityAdvice,
} from "./captureQuality";

test("face checks require one framed face and actual face features, regardless of image motion", () => {
  const face = {
    faces: 1,
    width: 0.35,
    height: 0.45,
    centerX: 0.5,
    centerY: 0.5,
    yaw: 0,
    blink: 0,
  };
  assert.equal(faceChallengeMet(face, "center"), true);
  assert.equal(faceChallengeMet({ ...face, yaw: 0.2 }, "left"), true);
  assert.equal(faceChallengeMet({ ...face, yaw: -0.2 }, "right"), true);
  assert.equal(faceChallengeMet({ ...face, blink: 0.8 }, "blink"), true);
  for (const change of [
    { faces: 0 },
    { faces: 2 },
    { width: 0.05 },
    { height: 0.05 },
    { centerX: 0.1 },
    { centerY: 0.95 },
  ])
    for (const phase of ["center", "left", "right", "blink"] as const)
      assert.equal(faceChallengeMet({ ...face, ...change }, phase), false);
  // Translation of a centered face cannot satisfy head-turn or blink prompts.
  for (const centerX of [0.3, 0.5, 0.7])
    for (const phase of ["left", "right", "blink"] as const)
      assert.equal(faceChallengeMet({ ...face, centerX }, phase), false);
});
test("readability feedback catches darkness, glare and an unfocused image", () => {
  const pixels = new Uint8ClampedArray(16 * 16 * 4);
  pixels.fill(10);
  assert.match(qualityAdvice(imageQuality(pixels, 16, 16))!, /lighting/);
  pixels.fill(255);
  assert.match(qualityAdvice(imageQuality(pixels, 16, 16))!, /glare/);
  pixels.fill(140);
  assert.match(qualityAdvice(imageQuality(pixels, 16, 16))!, /focus/);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++)
      for (let c = 0; c < 3; c++)
        pixels[(y * 16 + x) * 4 + c] = (x + y) % 2 ? 200 : 60;
  assert.equal(qualityAdvice(imageQuality(pixels, 16, 16)), null);
});
