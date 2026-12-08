import type { SupabaseClient } from "@supabase/supabase-js";
import { isStaffUser } from "../contracts/staffAccess";

type EmailChangeAuth = Pick<SupabaseClient["auth"], "getUser" | "updateUser" | "verifyOtp">;

async function currentStaffAccount(auth: EmailChangeAuth, userId: string) {
  const { data, error } = await auth.getUser();
  if (error || !data.user || data.user.id !== userId || !isStaffUser(data.user) || !data.user.email) {
    throw new Error("Sign in again to change your email.");
  }
  return data.user;
}

export async function requestStaffEmailChange(auth: EmailChangeAuth, userId: string, address: string) {
  const email = address.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid new email address.");
  }
  const user = await currentStaffAccount(auth, userId);
  if (user.email?.toLowerCase() === email) throw new Error("Enter a different email address.");
  const { data, error } = await auth.updateUser({ email });
  if (error || data.user?.id !== userId || data.user.new_email !== email) {
    throw new Error("Verification codes could not be requested. Check the address or try again later.");
  }
  return email;
}

export async function verifyStaffEmailChange(auth: EmailChangeAuth, userId: string, pendingEmail: string, inbox: "current" | "new", code: string) {
  if (!/^\d{6}$/.test(code)) throw new Error("Enter the six-digit code.");
  const user = await currentStaffAccount(auth, userId);
  if (user.email === pendingEmail) return true;
  if (user.new_email !== pendingEmail) throw new Error("This email change is no longer pending. Request new codes.");
  const email = inbox === "new" ? pendingEmail : user.email!;
  const { data, error } = await auth.verifyOtp({ type: "email_change", email, token: code });
  if (error) throw new Error("The code could not be verified. Check the inbox and code or request new codes.");
  // Secure Email Change returns no user or session after the first confirmation.
  if (!data.user && !data.session) return false;
  if (data.user?.id === userId && data.user.email === pendingEmail) return true;
  throw new Error("The updated email could not be confirmed. Reopen Profile to check the current address.");
}
