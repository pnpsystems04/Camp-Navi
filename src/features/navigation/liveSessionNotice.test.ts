import assert from "node:assert/strict";
import test from "node:test";
import { describeLiveSessionError, liveSessionErrorCode } from "./liveSessionNotice";

test("duplicate session code becomes a retryable human notice", () => {
  const notice = describeLiveSessionError("DUPLICATE_ACTIVE_SESSION");
  assert.equal(notice.code, "DUPLICATE_ACTIVE_SESSION");
  assert.equal(notice.title, "Live visit already active");
  assert.equal(notice.actionLabel, "Use here");
  assert.match(notice.detail, /ends this account's previous live session/);
  assert.doesNotMatch(`${notice.title} ${notice.detail}`, /DUPLICATE_ACTIVE_SESSION/);
});

test("codes wrapped in database prose are still recognized", () => {
  assert.equal(liveSessionErrorCode("ERROR: DUPLICATE_ACTIVE_SESSION (23505)"), "DUPLICATE_ACTIVE_SESSION");
  assert.equal(describeLiveSessionError("pass rejected: QR_TOKEN_USED").actionLabel, null);
});

test("unknown raw codes are hidden while readable server prose is kept", () => {
  const raw = describeLiveSessionError("INTERNAL_ERROR");
  assert.equal(raw.code, null);
  assert.doesNotMatch(raw.detail, /INTERNAL_ERROR/);
  assert.equal(describeLiveSessionError("Network request failed").detail, "Network request failed");
  assert.equal(describeLiveSessionError(null).title, "Live tracking paused");
  assert.doesNotMatch(describeLiveSessionError("ERROR: INTERNAL_ERROR (500)").detail, /INTERNAL_ERROR/);
});

test("an ended session asks for a new check-in instead of retrying the ended visit", () => {
  const notice = describeLiveSessionError("SESSION_ENDED");
  assert.equal(notice.title, "Live visit ended");
  assert.equal(notice.actionLabel, null);
  assert.match(notice.detail, /Check in again/);
});
