import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";
import { isValidStaffPassword, staffPasswordMinLength, staffPasswordMaxLength, staffPasswordRequirements } from "../../contracts/staffPassword";
import { useSaveConfirmation } from "./useSaveConfirmation";

const lockIcon = new URL("../../assets/profile/figma-lock.svg", import.meta.url).href;

export interface PasswordChangeActions {
  update: (password: string, code?: string) => Promise<"updated" | "verification-required">;
  sendCode: () => Promise<void>;
}

export default function AdminPasswordChange({ actions, children }: { actions: PasswordChangeActions; children?: ReactNode }) {
  const newPasswordId = useId();
  const confirmPasswordId = useId();
  const passwordHintId = useId();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [clock, setClock] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const { ask, confirmation: saveConfirmation } = useSaveConfirmation();
  const resendWait = Math.max(0, Math.ceil((resendAt - clock) / 1000));

  useEffect(() => {
    if (resendAt <= Date.now()) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setClock(now);
      if (now >= resendAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendAt]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Your password could not be updated. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    await actions.sendCode();
    setCode("");
    setNeedsCode(true);
    setClock(Date.now());
    setResendAt(Date.now() + 60_000);
    setMessage("6-digit verification code sent to your registered email. Enter it below to confirm your password change.");
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      if (!isValidStaffPassword(password)) throw new Error(staffPasswordRequirements);
      if (password !== confirmation) throw new Error("The passwords do not match.");
      if (!needsCode) {
        await sendCode();
        return;
      }
      if (!/^\d{6}$/.test(code)) throw new Error("Enter the six-digit verification code.");
      if (!await ask("Update your sign-in password?")) return;
      if (await actions.update(password, code) === "verification-required") {
        await sendCode();
        return;
      }
      setPassword("");
      setConfirmation("");
      setCode("");
      setNeedsCode(false);
      setShowPassword(false);
      setShowConfirmation(false);
      setResendAt(0);
      setMessage("Password updated.");
    });
  }

  return <form onSubmit={submit} aria-label="Change password" className="admin-profile-form">
    <fieldset disabled={busy} className="admin-profile-fieldset">
      <div className="admin-profile-field-row">
        <div className="admin-profile-field">
          <label htmlFor={newPasswordId} className="admin-profile-label">New Password</label>
          <div className="admin-profile-password-wrap">
            <input id={newPasswordId} className="admin-profile-input admin-profile-password-input" type={showPassword ? "text" : "password"} autoComplete="new-password" placeholder="Enter new password" required
              minLength={staffPasswordMinLength} maxLength={staffPasswordMaxLength} aria-describedby={passwordHintId}
              value={password} onChange={event => setPassword(event.target.value)} />
            <button type="button" className="admin-profile-password-eye"
              aria-label={showPassword ? "Hide new password" : "Show new password"}
              aria-pressed={showPassword}
              aria-controls={newPasswordId}
              onClick={() => setShowPassword(visible => !visible)}>
              {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            </button>
          </div>
        </div>
        <div className="admin-profile-field">
          <label htmlFor={confirmPasswordId} className="admin-profile-label">Confirm Password</label>
          <div className="admin-profile-password-wrap">
            <input id={confirmPasswordId} className="admin-profile-input admin-profile-password-input" type={showConfirmation ? "text" : "password"} autoComplete="new-password" placeholder="Re-enter new password" required
              minLength={staffPasswordMinLength} maxLength={staffPasswordMaxLength}
              value={confirmation} onChange={event => setConfirmation(event.target.value)} />
            <button type="button" className="admin-profile-password-eye"
              aria-label={showConfirmation ? "Hide confirm password" : "Show confirm password"}
              aria-pressed={showConfirmation}
              aria-controls={confirmPasswordId}
              onClick={() => setShowConfirmation(visible => !visible)}>
              {showConfirmation ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
      <p id={passwordHintId} className="admin-profile-helper">{staffPasswordRequirements}</p>
      {needsCode && <label className="admin-profile-field max-w-xs">
        <span className="admin-profile-label">Verification code from your current email</span>
        <input className="admin-profile-input admin-profile-otp-input" inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" required pattern="[0-9]{6}" maxLength={6} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
      </label>}
      {error && <p role="alert" className="admin-profile-feedback admin-profile-feedback-error">{error}</p>}
      {message && <p role="status" className="admin-profile-feedback admin-profile-feedback-success">{message}</p>}
    </fieldset>
    {children}
    <div className="admin-profile-card-actions">
      <button type="submit" disabled={busy} className="admin-profile-password-btn">
        <img src={lockIcon} alt="" aria-hidden="true" width={14} height={14} />
        <span>{busy ? "Please wait…" : needsCode ? "Verify & Update Password" : "Send Verification Code"}</span>
      </button>
      {needsCode && <button type="button" disabled={busy || resendWait > 0} className="admin-profile-secondary-btn" onClick={() => void run(sendCode)}>{resendWait ? `Resend in ${resendWait}s` : "Send another code"}</button>}
    </div>
    {saveConfirmation}
  </form>;
}
