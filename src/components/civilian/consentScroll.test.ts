import assert from "node:assert/strict";
import test from "node:test";
import { hasReachedConsentEnd } from "./consentScroll";

test("consent reading requires a visible panel at the end of its content", () => {
  assert.equal(hasReachedConsentEnd({ clientHeight: 0, scrollHeight: 0, scrollTop: 0 }), false);
  assert.equal(hasReachedConsentEnd({ clientHeight: 300, scrollHeight: 300, scrollTop: 0 }), true);
  assert.equal(hasReachedConsentEnd({ clientHeight: 300, scrollHeight: 1200, scrollTop: 100 }), false);
  assert.equal(hasReachedConsentEnd({ clientHeight: 300, scrollHeight: 1200, scrollTop: 898 }), true);
});
