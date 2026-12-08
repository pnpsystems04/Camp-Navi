import type { SupabaseClient } from "@supabase/supabase-js";
import { isStaffUser } from "../contracts/staffAccess";

export type CurrentSessionAuth = Pick<SupabaseClient["auth"], "getUser">;
export type RecoveryOtpAuth = Pick<
  SupabaseClient["auth"],
  "resetPasswordForEmail" | "verifyOtp" | "updateUser" | "signOut"
>;

async function currentStaffEmail(currentAuth: CurrentSessionAuth, userId: string): Promise<string> {
  const { data, error } = await currentAuth.getUser();
  if (error || !data.user || data.user.id !== userId || !isStaffUser(data.user) || !data.user.email) {
    throw new Error("Sign in again to change your password.");
  }
  const email = data.user.email.trim().toLowerCase();
  if (email.endsWith(".local")) {
    throw new Error("Demo .local addresses cannot receive verification codes. Update your email to a real mailbox first.");
  }
  return email;
}

export async function sendStaffPasswordChangeCode(
  currentAuth: CurrentSessionAuth,
  createRecoveryAuth: () => RecoveryOtpAuth,
  userId: string,
): Promise<void> {
  const email = await currentStaffEmail(currentAuth, userId);
  const { error: sendError } = await createRecoveryAuth().resetPasswordForEmail(email);
  if (sendError) {
    if (sendError.status === 429) {
      throw new Error("Too many requests. Wait a moment before requesting another code.");
    }
    throw new Error("The verification code could not be sent. Wait a moment and try again.");
  }
}

export async function verifyAndUpdateStaffPassword(
  currentAuth: CurrentSessionAuth,
  createRecoveryAuth: () => RecoveryOtpAuth,
  userId: string,
  password: string,
  code?: string,
): Promise<"updated" | "verification-required"> {
  if (!code) return "verification-required";
  if (!/^\d{6}$/.test(code)) {
    throw new Error("Enter the six-digit verification code.");
  }
  const email = await currentStaffEmail(currentAuth, userId);
  const recoveryAuth = createRecoveryAuth();
  const { data: verified, error: verifyError } = await recoveryAuth.verifyOtp({
    email,
    token: code,
    type: "recovery",
  });
  if (
    verifyError ||
    !verified.session ||
    !verified.user ||
    verified.user.id !== userId ||
    !isStaffUser(verified.user)
  ) {
    if (verified?.session) {
      await recoveryAuth.signOut({ scope: "local" }).catch(() => {});
    }
    throw new Error("The 6-digit verification code is invalid or has expired. Check it or send another code.");
  }
  try {
    const { error: updateError } = await recoveryAuth.updateUser({ password });
    if (updateError) {
      if (updateError.code === "same_password") {
        throw new Error("Choose a password different from your current one.");
      }
      if (updateError.code === "weak_password") {
        throw new Error("Choose a stronger password and try again.");
      }
      throw new Error("Your password could not be updated. Try again.");
    }
    return "updated";
  } finally {
    await recoveryAuth.signOut({ scope: "local" }).catch(() => {});
  }
}
