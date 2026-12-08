import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Session, User } from "@supabase/supabase-js";
import AdminPasswordChange from "../../src/components/admin/AdminPasswordChange";
import {
  sendStaffPasswordChangeCode,
  verifyAndUpdateStaffPassword,
  type CurrentSessionAuth,
  type RecoveryOtpAuth,
} from "../../src/lib/staffPasswordChange";

function makeStaffUser(overrides: Partial<User> = {}): User {
  return {
    id: "admin-1",
    aud: "authenticated",
    email: "pnpsystems04@gmail.com",
    created_at: "2026-11-22T00:00:00Z",
    app_metadata: { role: "admin" },
    user_metadata: {},
    ...overrides,
  };
}

test("AdminPasswordChange renders eye visibility toggles for both password fields and starts in Send Verification Code step", () => {
  const html = renderToStaticMarkup(
    createElement(AdminPasswordChange, {
      actions: {
        update: async () => "updated" as const,
        sendCode: async () => {},
      },
    }),
  );
  assert.match(html, /aria-label="Show new password"/);
  assert.match(html, /aria-label="Show confirm password"/);
  assert.match(html, /Send Verification Code/);
  assert.doesNotMatch(html, /Verify &amp; Update Password/);
});

test("sendStaffPasswordChangeCode sends a 6-digit recovery OTP to verified staff mailboxes and rejects .local or mismatched sessions", async () => {
  const sentEmails: string[] = [];
  let activeUser = makeStaffUser();

  const currentAuth: CurrentSessionAuth = {
    getUser: async () => ({ data: { user: activeUser }, error: null }),
  };

  const createRecoveryAuth = (): RecoveryOtpAuth => ({
    resetPasswordForEmail: async (email) => {
      sentEmails.push(email);
      return { data: {}, error: null };
    },
    verifyOtp: async () => {
      throw new Error("verifyOtp not expected during sendCode");
    },
    updateUser: async () => {
      throw new Error("updateUser not expected during sendCode");
    },
    signOut: async () => ({ error: null }),
  });

  await sendStaffPasswordChangeCode(currentAuth, createRecoveryAuth, "admin-1");
  assert.deepEqual(sentEmails, ["pnpsystems04@gmail.com"]);

  await assert.rejects(
    sendStaffPasswordChangeCode(currentAuth, createRecoveryAuth, "other-admin"),
    /Sign in again/,
  );

  activeUser = makeStaffUser({ email: "admin@campnavi.local" });
  await assert.rejects(
    sendStaffPasswordChangeCode(currentAuth, createRecoveryAuth, "admin-1"),
    /\.local addresses cannot receive verification codes/,
  );
});

test("verifyAndUpdateStaffPassword enforces a valid 6-digit email OTP before updating password and cleans up the ephemeral session", async () => {
  const user = makeStaffUser();
  const calls: string[] = [];
  const signOutScopes: Array<string | undefined> = [];
  const updatedPasswords: string[] = [];

  const currentAuth: CurrentSessionAuth = {
    getUser: async () => ({ data: { user }, error: null }),
  };

  const createRecoveryAuth = (): RecoveryOtpAuth => ({
    resetPasswordForEmail: async () => ({ data: {}, error: null }),
    verifyOtp: async (params) => {
      const token = "token" in params ? params.token : "";
      const email = "email" in params ? params.email : "";
      calls.push(`verify:${params.type}:${email}:${token}`);
      if (token !== "654321") {
        return {
          data: { user: null, session: null },
          error: Object.assign(new Error("Token expired or invalid"), {
            name: "AuthApiError",
            status: 403,
            code: "otp_expired",
          }) as never,
        };
      }
      const session = { access_token: "ephemeral-token", user } as unknown as Session;
      return { data: { user, session }, error: null };
    },
    updateUser: async (attributes) => {
      calls.push("updateUser");
      if (attributes.password) updatedPasswords.push(attributes.password);
      return { data: { user }, error: null };
    },
    signOut: async (options) => {
      calls.push(`signOut:${options?.scope ?? "default"}`);
      signOutScopes.push(options?.scope);
      return { error: null };
    },
  });

  assert.equal(
    await verifyAndUpdateStaffPassword(currentAuth, createRecoveryAuth, "admin-1", "NewSecurePass123"),
    "verification-required",
  );

  await assert.rejects(
    verifyAndUpdateStaffPassword(currentAuth, createRecoveryAuth, "admin-1", "NewSecurePass123", "12345"),
    /six-digit verification code/,
  );

  await assert.rejects(
    verifyAndUpdateStaffPassword(currentAuth, createRecoveryAuth, "admin-1", "NewSecurePass123", "000000"),
    /invalid or has expired/,
  );
  assert.deepEqual(updatedPasswords, []);

  const result = await verifyAndUpdateStaffPassword(
    currentAuth,
    createRecoveryAuth,
    "admin-1",
    "NewSecurePass123",
    "654321",
  );
  assert.equal(result, "updated");
  assert.deepEqual(updatedPasswords, ["NewSecurePass123"]);
  assert.deepEqual(signOutScopes, ["local"]);
  assert.deepEqual(calls, [
    "verify:recovery:pnpsystems04@gmail.com:000000",
    "verify:recovery:pnpsystems04@gmail.com:654321",
    "updateUser",
    "signOut:local",
  ]);
});
