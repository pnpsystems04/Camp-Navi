import assert from "node:assert/strict";
import test from "node:test";
import type { User, VerifyOtpParams } from "@supabase/supabase-js";
import { requestStaffEmailChange, verifyStaffEmailChange } from "../../src/lib/staffEmailChange";

test("staff email verification stays pending after one code and confirms the same account after the second", async () => {
  let user: User = {
    id: "staff", aud: "authenticated", email: "old@example.test", created_at: "2026-11-11T00:00:00Z",
    app_metadata: { role: "admin" }, user_metadata: {},
  };
  const calls: VerifyOtpParams[] = [];
  const auth: Parameters<typeof requestStaffEmailChange>[0] = {
    getUser: async () => ({ data: { user }, error: null }),
    updateUser: async ({ email }) => {
      user = { ...user, new_email: email };
      return { data: { user }, error: null };
    },
    verifyOtp: async params => {
      calls.push(params);
      if (calls.length === 1) return { data: { user: null, session: null }, error: null };
      user = { ...user, email: user.new_email, new_email: undefined };
      return { data: { user, session: null }, error: null };
    },
  };
  const pending = await requestStaffEmailChange(auth, user.id, " NEW@example.test ");
  assert.equal(pending, "new@example.test");
  await assert.rejects(verifyStaffEmailChange(auth, "other", pending, "current", "012345"), /Sign in again/);
  await assert.rejects(verifyStaffEmailChange(auth, user.id, "other@example.test", "new", "012345"), /no longer pending/);
  await assert.rejects(verifyStaffEmailChange(auth, user.id, pending, "current", "12345"), /six-digit/);
  assert.equal(await verifyStaffEmailChange(auth, user.id, pending, "current", "012345"), false);
  assert.equal(user.email, "old@example.test");
  assert.equal(await verifyStaffEmailChange(auth, user.id, pending, "new", "678901"), true);
  assert.deepEqual(calls, [
    { type: "email_change", email: "old@example.test", token: "012345" },
    { type: "email_change", email: pending, token: "678901" },
  ]);
});
