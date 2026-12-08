import { useEffect, useRef, useState, type FormEvent, type Ref } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ArrowLeft, CheckCircle2, LoaderCircle, LockKeyhole } from "lucide-react";
import { isStaffUser } from "../../contracts/staffAccess";
import { isValidStaffPassword, staffPasswordMinLength, staffPasswordMaxLength, staffPasswordRequirements } from "../../contracts/staffPassword";

const PATH = "/api/admin/password-recovery";

function getDirectClient(): SupabaseClient | null {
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
const inputClass = "min-h-12 w-full rounded-xl border border-slate-400 bg-white px-3 text-base outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700 dark:border-slate-500 dark:bg-slate-950 dark:focus-visible:outline-amber-300";
const buttonClass = "min-h-12 w-full rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white dark:focus-visible:outline-amber-300";

export function RecoveryCodeInput({ value, disabled, invalid, retryRequired = false, inputRef, onChange }: {
  value: string;
  disabled: boolean;
  invalid: boolean;
  retryRequired?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onChange: (value: string) => void;
}) {
  const [focused, setFocused] = useState(false);
  const [selection, setSelection] = useState({ start: value.length, end: value.length });
  return <div>
    <label htmlFor="recovery-code" className="sr-only">Six-digit recovery code</label>
    <div className="recovery-code" data-focused={focused} data-invalid={invalid} data-disabled={disabled}>
      <div className="recovery-code-slots" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => <span key={index} className="recovery-code-slot" data-active={focused && index === Math.min(selection.start, 5)} data-selected={focused && index >= selection.start && index < selection.end}>
          {value[index] ? <span key={`${index}-${value[index]}`} className="recovery-code-digit">{value[index]}</span> : <span className="recovery-code-placeholder">–</span>}
        </span>)}
      </div>
      <input ref={inputRef} id="recovery-code" className="recovery-code-native" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required value={value} disabled={disabled} aria-invalid={invalid || undefined} aria-describedby={`admin-recovery-description recovery-code-hint${invalid ? " admin-recovery-error" : ""}`} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onSelect={event => setSelection({ start: event.currentTarget.selectionStart ?? value.length, end: event.currentTarget.selectionEnd ?? value.length })} onChange={event => onChange(event.target.value.replace(/\D/g, "").slice(0, 6))}
        onClick={event => {
          if (event.detail !== 1) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          const start = Math.min(value.length, Math.max(0, Math.min(5, Math.floor((event.clientX - bounds.left) / bounds.width * 6))));
          const end = start + (value[start] ? 1 : 0);
          event.currentTarget.setSelectionRange(start, end);
          setSelection({ start, end });
        }}
        onPaste={event => {
          const digits = event.clipboardData.getData("text").replace(/\D/g, "");
          if (digits.length < 6) return;
          event.preventDefault();
          onChange(digits.slice(0, 6));
          setSelection({ start: 6, end: 6 });
        }}
      />
    </div>
    <p id="recovery-code-hint" className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">{retryRequired ? "Choose Verify code again to retry. Codes expire after 10 minutes." : "Checks automatically. Complete verification within 10 minutes of requesting the code."}</p>
  </div>;
}

export default function AdminPasswordRecovery({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const [step, setStep] = useState<"email" | "code" | "password" | "done">("email");
  const [email, setEmail] = useState(initialEmail.includes("@") ? initialEmail : "");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [invalidCode, setInvalidCode] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const inFlight = useRef(false);
  const [retryRequired, setRetryRequired] = useState(false);
  const autoAttempted = useRef(false);
  const [resendAt, setResendAt] = useState(0);
  const [verifyAt, setVerifyAt] = useState(0);
  const [clock, setClock] = useState(Date.now);
  const heading = useRef<HTMLHeadingElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const directClientRef = useRef<SupabaseClient | null>(null);
  const directEmailRef = useRef("");
  const directModeRef = useRef(false);
  const busy = busyAction !== null;
  const resendWait = Math.max(0, Math.ceil((resendAt - clock) / 1000));
  const verifyWait = Math.max(0, Math.ceil((verifyAt - clock) / 1000));

  useEffect(() => { heading.current?.focus(); }, [step]);
  useEffect(() => {
    if (Math.max(resendAt, verifyAt) <= Date.now()) return;
    const timer = window.setInterval(() => { const time = Date.now(); setClock(time); if (time >= Math.max(resendAt, verifyAt)) window.clearInterval(timer); }, 1000);
    return () => window.clearInterval(timer);
  }, [resendAt, verifyAt]);

  async function sendDirect(action: string, details: Record<string, string>): Promise<boolean> {
    if (action === "cancel") {
      const client = directClientRef.current;
      if (client) await client.auth.signOut({ scope: "local" }).catch(() => {});
      directClientRef.current = null;
      directEmailRef.current = "";
      directModeRef.current = false;
      return true;
    }
    if (action === "request") {
      const normalizedEmail = (details.email ?? "").trim().toLowerCase();
      if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        throw new Error("Enter your registered email address.");
      }
      const client = getDirectClient();
      if (!client) throw new Error("The recovery service is unavailable. Please try again.");
      directClientRef.current = client;
      directEmailRef.current = normalizedEmail;
      directModeRef.current = true;
      const { error: recoverError } = await client.auth.resetPasswordForEmail(normalizedEmail);
      if (recoverError) {
        if (recoverError.status === 429) {
          setClock(Date.now());
          setResendAt(Date.now() + 60_000);
          throw new Error("Too many requests. Wait before trying again.");
        }
        throw new Error("Recovery could not be completed. Try again.");
      }
      setClock(Date.now());
      setResendAt(Date.now() + 60_000);
      return true;
    }
    if (action === "verify") {
      const client = directClientRef.current;
      const targetEmail = directEmailRef.current;
      if (!client || !targetEmail) {
        setStep("email"); setCode(""); setPassword(""); setConfirmation("");
        directModeRef.current = false;
        throw new Error("This recovery attempt has expired. Request a new code.");
      }
      const { data, error: verifyError } = await client.auth.verifyOtp({
        email: targetEmail,
        token: details.code,
        type: "recovery",
      });
      if (verifyError?.status === 429) {
        setClock(Date.now());
        setVerifyAt(Date.now() + 60_000);
        throw new Error("Too many requests. Wait before trying again.");
      }
      if (verifyError || !data.session || !data.user || !isStaffUser(data.user)) {
        if (data?.session) await client.auth.signOut({ scope: "local" }).catch(() => {});
        setInvalidCode(true);
        throw new Error("The code is invalid or has expired. Check it or request a new one.");
      }
      return true;
    }
    if (action === "reset") {
      const client = directClientRef.current;
      if (!client) {
        setStep("email"); setCode(""); setPassword(""); setConfirmation("");
        directModeRef.current = false;
        throw new Error("This recovery attempt has expired. Request a new code.");
      }
      const { error: updateError } = await client.auth.updateUser({ password: details.password });
      if (updateError) {
        throw new Error("The password was not accepted. Use a different password that meets the account policy.");
      }
      await client.auth.signOut({ scope: "global" }).catch(() => {});
      directClientRef.current = null;
      directEmailRef.current = "";
      directModeRef.current = false;
      return true;
    }
    return false;
  }

  async function send(action: string, details: Record<string, string>): Promise<boolean> {
    if (inFlight.current || (action === "verify" && Date.now() < verifyAt) || (action === "request" && Date.now() < resendAt)) return false;
    inFlight.current = true;
    setBusyAction(action); setError(""); setInvalidCode(false);
    try {
      if (directModeRef.current) return await sendDirect(action, details);
      let response: Response;
      try {
        response = await fetch(`${PATH}/${action}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(details) });
      } catch (fetchError) {
        if (fetchError instanceof TypeError && getDirectClient()) {
          return await sendDirect(action, details);
        }
        throw fetchError;
      }
      const contentType = response.headers.get("content-type") ?? "";
      if ((response.status === 404 || response.status === 405 || !contentType.includes("application/json")) && getDirectClient()) {
        return await sendDirect(action, details);
      }
      const result = await response.json() as { message?: string; code?: string; resendAfterSeconds?: number };
      if (!response.ok) {
        if (response.status === 429) {
          const wait = Number(response.headers.get("Retry-After"));
          const until = Date.now() + (Number.isFinite(wait) && wait > 0 ? wait : 60) * 1000;
          setClock(Date.now());
          if (action === "verify") setVerifyAt(until);
          else if (action === "request") setResendAt(until);
        }
        if (action === "verify" && response.status === 400 && result.code !== "RECOVERY_EXPIRED") setInvalidCode(true);
        if (result.code === "RECOVERY_EXPIRED") { setStep("email"); setCode(""); setPassword(""); setConfirmation(""); }
        throw new Error(result.message || "Recovery could not be completed. Try again.");
      }
      if (result.resendAfterSeconds) { setClock(Date.now()); setResendAt(Date.now() + result.resendAfterSeconds * 1000); }
      return true;
    } catch (cause) {
      setError(cause instanceof Error && !(cause instanceof SyntaxError) && !(cause instanceof TypeError) ? cause.message : "The recovery service is unavailable. Please try again.");
      return false;
    } finally { inFlight.current = false; setBusyAction(null); }
  }

  async function requestCode() {
    if (await send("request", { email })) {
      setCode(""); setRetryRequired(false); autoAttempted.current = false;
      setStep("code");
    }
    if (step === "code") window.requestAnimationFrame(() => codeInput.current?.focus());
  }

  async function verifyCode(value: string) {
    if (inFlight.current || !/^\d{6}$/.test(value)) return;
    if (Date.now() < verifyAt) { setRetryRequired(true); return; }
    autoAttempted.current = true;
    if (await send("verify", { code: value })) { setCode(""); setStep("password"); }
    else { setRetryRequired(true); window.requestAnimationFrame(() => codeInput.current?.focus()); }
  }

  function changeCode(value: string) {
    setCode(value); setInvalidCode(false); setError("");
    if (value.length === 6 && !autoAttempted.current && !retryRequired) void verifyCode(value);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    if (step === "email") await requestCode();
    else if (step === "code") await verifyCode(code);
    else if (step === "password") {
      if (!isValidStaffPassword(password)) { setError(staffPasswordRequirements); return; }
      if (password !== confirmation) { setError("The passwords do not match."); return; }
      if (await send("reset", { password })) { setPassword(""); setConfirmation(""); setStep("done"); }
    }
  }

  async function back() {
    if (step === "done" || await send("cancel", {})) onBack();
  }

  return <section className="admin-recovery" aria-labelledby="admin-recovery-title">
    <span className="mb-5 inline-flex size-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200" aria-hidden="true">{step === "password" || step === "done" ? <CheckCircle2 size={22} /> : <LockKeyhole size={22} />}</span>
    <h2 id="admin-recovery-title" ref={heading} tabIndex={-1} className="text-2xl font-bold tracking-tight outline-none">{step === "email" ? "Forgot password?" : step === "code" ? "Check your email" : step === "password" ? "Set a new password" : "Password updated"}</h2>
    <p id="admin-recovery-description" className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
      {step === "email" ? "Enter the email registered to your admin account." : step === "code" ? <>Enter the six-digit email code for <strong className="break-all font-semibold text-slate-900 dark:text-slate-100">{email.trim()}</strong>.</> : step === "password" ? `Code verified. ${staffPasswordRequirements} Finish within five minutes.` : "Your new password is ready. Return to sign in."}
    </p>
    {error && <p id="admin-recovery-error" role="alert" className="mt-4 text-sm leading-6 text-rose-700 dark:text-rose-300">{error}</p>}
    <div role="status" aria-live="polite" className={busyAction === "verify" ? "mt-4 text-sm leading-6 text-slate-600 dark:text-slate-300" : "sr-only"}>
      {busyAction === "verify" && <span className="inline-flex items-center gap-2"><LoaderCircle size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />Checking code…</span>}
    </div>
    {step !== "done" && <form onSubmit={event => { void submit(event); }} className="mt-6 space-y-4" aria-busy={busy}>
      {step === "email" && <div><label htmlFor="recovery-email" className="mb-2 block text-sm font-semibold">Registered email address</label><input id="recovery-email" type="email" autoComplete="email" required maxLength={254} value={email} disabled={busy} onChange={event => setEmail(event.target.value)} aria-describedby="admin-recovery-description" className={inputClass} />{email.trim().toLowerCase().endsWith(".local") && <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">This demo address cannot receive email. Use a real registered mailbox.</p>}</div>}
      {step === "code" && <RecoveryCodeInput inputRef={codeInput} value={code} disabled={busy} invalid={invalidCode} retryRequired={retryRequired} onChange={changeCode} />}
      {step === "password" && <>
        <div><label htmlFor="recovery-password" className="mb-1.5 block text-xs font-bold">New password</label><input id="recovery-password" type="password" autoComplete="new-password" minLength={staffPasswordMinLength} maxLength={staffPasswordMaxLength} required aria-describedby="admin-recovery-description" value={password} disabled={busy} onChange={event => setPassword(event.target.value)} className={inputClass} /></div>
        <div><label htmlFor="recovery-confirmation" className="mb-1.5 block text-xs font-bold">Confirm new password</label><input id="recovery-confirmation" type="password" autoComplete="new-password" minLength={staffPasswordMinLength} maxLength={staffPasswordMaxLength} required value={confirmation} disabled={busy} onChange={event => setConfirmation(event.target.value)} className={inputClass} /></div>
      </>}
      {(step !== "code" || retryRequired) && <button type="submit" disabled={busy || (step === "email" && resendWait > 0) || (step === "code" && (verifyWait > 0 || code.length !== 6))} className={buttonClass}>{busy ? (step === "password" ? "Updating password…" : "Please wait…") : step === "email" ? (resendWait ? `Try again in ${resendWait}s` : "Send recovery code") : step === "code" ? (verifyWait ? `Try again in ${verifyWait}s` : "Verify code again") : "Update password"}</button>}
    </form>}
    {step === "code" && <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm font-semibold">
      <button type="button" disabled={busy || resendWait > 0} onClick={() => { void requestCode(); }} className="min-h-11 text-slate-700 underline decoration-slate-400 underline-offset-4 disabled:no-underline disabled:text-slate-500 dark:text-slate-200 dark:disabled:text-slate-400">{resendWait ? `Resend in ${resendWait}s` : "Resend code"}</button>
      <button type="button" disabled={busy} onClick={async () => { if (await send("cancel", {})) { setCode(""); setStep("email"); } }} className="min-h-11 text-slate-700 underline decoration-slate-400 underline-offset-4 dark:text-slate-200">Use another email</button>
    </div>}
    <button type="button" disabled={busy} onClick={() => { void back(); }} className="mt-6 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-slate-600 hover:text-slate-900 disabled:opacity-60 dark:text-slate-300 dark:hover:text-white"><ArrowLeft size={16} aria-hidden="true" />Back to sign in</button>
  </section>;
}
