import { useEffect, useRef, useState, type FormEvent } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, CheckCircle2, Eye, EyeOff, LoaderCircle, LockKeyhole } from "lucide-react";
import { isStaffUser } from "../../contracts/staffAccess";
import {
  isValidStaffPassword,
  staffPasswordMaxLength,
  staffPasswordMinLength,
  staffPasswordRequirements,
} from "../../contracts/staffPassword";

export type StaffInviteToken =
  | { kind: "token_hash"; tokenHash: string }
  | { kind: "session"; accessToken: string; refreshToken: string }
  | { kind: "error"; message: string };

const INVALID_INVITE_MESSAGE =
  "This invitation link is invalid or has expired. Ask an administrator to send a new account invite.";

function createInviteClient(): SupabaseClient | null {
  const url = import.meta.env?.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: "implicit",
    },
  });
}

export function readStaffInviteFromUrl(
  locationLike: Pick<Location, "search" | "hash">,
): StaffInviteToken | null {
  const searchParams = new URLSearchParams(locationLike.search);
  const hashParams = new URLSearchParams(locationLike.hash.replace(/^#/, ""));
  const type = searchParams.get("type") || hashParams.get("type");
  const error =
    searchParams.get("error") ||
    hashParams.get("error") ||
    searchParams.get("error_description") ||
    hashParams.get("error_description");
  const errorCode = searchParams.get("error_code") || hashParams.get("error_code");

  if ((error || errorCode === "otp_expired") && (type === "invite" || errorCode === "otp_expired")) {
    return { kind: "error", message: INVALID_INVITE_MESSAGE };
  }

  if (type !== "invite") return null;

  const tokenHash = searchParams.get("token_hash") || searchParams.get("token");
  if (tokenHash) return { kind: "token_hash", tokenHash };

  const accessToken = hashParams.get("access_token");
  const refreshToken = hashParams.get("refresh_token");
  if (accessToken && refreshToken) {
    return { kind: "session", accessToken, refreshToken };
  }

  return null;
}

const inputClass =
  "min-h-12 w-full rounded-xl border border-slate-400 bg-white px-3 pr-12 text-base outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700 dark:border-slate-500 dark:bg-slate-950 dark:focus-visible:outline-amber-300";
const buttonClass =
  "min-h-12 w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white dark:focus-visible:outline-amber-300";

export default function AdminInvitePasswordSetup({
  invite,
  onComplete,
  onBack,
}: {
  invite: StaffInviteToken;
  onComplete: (email: string) => void;
  onBack: () => void;
}) {
  const [step, setStep] = useState<"password" | "done" | "error">(
    invite.kind === "error" ? "error" : "password",
  );
  const [verifying, setVerifying] = useState(invite.kind !== "error");
  const [saving, setSaving] = useState(false);
  const [invitedEmail, setInvitedEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [error, setError] = useState(invite.kind === "error" ? invite.message : "");
  const clientRef = useRef<SupabaseClient | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  useEffect(() => {
    if (invite.kind === "error") return;
    const activeInvite = invite;
    let disposed = false;

    async function verifyInvite() {
      setVerifying(true);
      setError("");
      const client = createInviteClient();
      if (!client) {
        if (!disposed) {
          setError("The invitation service is unavailable right now. Please try again.");
          setStep("error");
          setVerifying(false);
        }
        return;
      }

      try {
        const result =
          activeInvite.kind === "token_hash"
            ? await client.auth.verifyOtp({ token_hash: activeInvite.tokenHash, type: "invite" })
            : await client.auth.setSession({
                access_token: activeInvite.accessToken,
                refresh_token: activeInvite.refreshToken,
              });

        if (disposed) {
          await client.auth.signOut({ scope: "local" }).catch(() => {});
          return;
        }

        if (result.error || !result.data.session || !result.data.user || !isStaffUser(result.data.user)) {
          await client.auth.signOut({ scope: "local" }).catch(() => {});
          setError(INVALID_INVITE_MESSAGE);
          setStep("error");
          setVerifying(false);
          return;
        }

        clientRef.current = client;
        setInvitedEmail(result.data.user.email ?? "");
        setVerifying(false);
      } catch {
        await client.auth.signOut({ scope: "local" }).catch(() => {});
        if (!disposed) {
          setError(INVALID_INVITE_MESSAGE);
          setStep("error");
          setVerifying(false);
        }
      }
    }

    void verifyInvite();

    return () => {
      disposed = true;
      const client = clientRef.current;
      clientRef.current = null;
      if (client) void client.auth.signOut({ scope: "local" }).catch(() => {});
    };
  }, [invite]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (verifying || saving) return;
    setError("");
    if (!isValidStaffPassword(password)) {
      setError(staffPasswordRequirements);
      return;
    }
    if (password !== confirmation) {
      setError("The passwords do not match.");
      return;
    }
    const client = clientRef.current;
    if (!client) {
      setError(INVALID_INVITE_MESSAGE);
      setStep("error");
      return;
    }
    setSaving(true);
    try {
      const { error: updateError } = await client.auth.updateUser({ password });
      if (updateError) {
        setError("The password was not accepted. Use a different password that meets the account policy.");
        return;
      }
      await client.auth.signOut({ scope: "local" }).catch(() => {});
      clientRef.current = null;
      setPassword("");
      setConfirmation("");
      setStep("done");
    } catch {
      setError("Your password could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function handleBack() {
    const client = clientRef.current;
    clientRef.current = null;
    if (client) await client.auth.signOut({ scope: "local" }).catch(() => {});
    onBack();
  }

  const title =
    step === "done"
      ? "Password created"
      : step === "error"
        ? "Invitation unavailable"
        : "Set your password";

  return (
    <section className="admin-recovery" aria-labelledby="admin-invite-title">
      <span
        className="mb-5 inline-flex size-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"
        aria-hidden="true"
      >
        {step === "done" ? <CheckCircle2 size={22} /> : <LockKeyhole size={22} />}
      </span>

      <h2
        id="admin-invite-title"
        ref={headingRef}
        tabIndex={-1}
        className="text-2xl font-bold tracking-tight outline-none"
      >
        {title}
      </h2>

      <p id="admin-invite-description" className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
        {step === "done" ? (
          "Your staff password is ready. Continue to Staff sign-in with your email and new password."
        ) : step === "error" ? (
          "This account setup link cannot be used."
        ) : (
          <>
            {invitedEmail ? (
              <>
                Create a password for{" "}
                <strong className="break-all font-semibold text-slate-900 dark:text-slate-100">
                  {invitedEmail}
                </strong>
                .{" "}
              </>
            ) : null}
            {staffPasswordRequirements}
          </>
        )}
      </p>

      {verifying && step === "password" && (
        <p
          role="status"
          aria-live="polite"
          className="mt-4 inline-flex items-center gap-2 text-sm leading-6 text-slate-600 dark:text-slate-300"
        >
          <LoaderCircle size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
          Verifying invitation link…
        </p>
      )}

      {error && (
        <p id="admin-invite-error" role="alert" className="mt-4 text-sm leading-6 text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}

      {step === "password" && (
        <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4" aria-busy={verifying || saving}>
          <fieldset disabled={verifying || saving} className="space-y-4">
            <div>
              <label htmlFor="invite-password" className="mb-1.5 block text-xs font-bold">
                New password
              </label>
              <div className="relative">
                <input
                  id="invite-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={staffPasswordMinLength}
                  maxLength={staffPasswordMaxLength}
                  required
                  aria-describedby={`admin-invite-description${error ? " admin-invite-error" : ""}`}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? "Hide new password" : "Show new password"}
                  aria-controls="invite-password"
                  className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                >
                  {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="invite-confirmation" className="mb-1.5 block text-xs font-bold">
                Confirm new password
              </label>
              <div className="relative">
                <input
                  id="invite-confirmation"
                  type={showConfirmation ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={staffPasswordMinLength}
                  maxLength={staffPasswordMaxLength}
                  required
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmation((value) => !value)}
                  aria-label={showConfirmation ? "Hide confirm password" : "Show confirm password"}
                  aria-controls="invite-confirmation"
                  className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                >
                  {showConfirmation ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
            </div>

            <button type="submit" className={buttonClass}>
              {saving ? "Creating password…" : "Create password"}
            </button>
          </fieldset>
        </form>
      )}

      {step === "done" && (
        <div className="mt-6">
          <button type="button" onClick={() => onComplete(invitedEmail)} className={buttonClass}>
            Continue to Staff sign-in
          </button>
        </div>
      )}

      {step !== "done" && (
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleBack()}
          className="mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900 disabled:opacity-60 dark:text-slate-300 dark:hover:text-white"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to sign in
        </button>
      )}
    </section>
  );
}
