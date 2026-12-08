import { useState, type FormEvent } from "react";
import { useSaveConfirmation } from "./useSaveConfirmation";

export interface EmailChangeActions {
  pendingEmail?: string;
  request: (email: string) => Promise<string>;
  verify: (email: string, inbox: "current" | "new", code: string) => Promise<boolean>;
}

export default function AdminEmailChange({ email, actions }: { email: string; actions: EmailChangeActions }) {
  const [pending, setPending] = useState(actions.pendingEmail ?? "");
  const [address, setAddress] = useState(actions.pendingEmail ?? "");
  const [inbox, setInbox] = useState<"current" | "new">("current");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const { ask, confirmation } = useSaveConfirmation();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || done) return;
    if (!pending && !await ask("Change your sign-in email to " + address.trim() + "? Verification codes will be sent to both addresses.")) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (!pending) {
        setPending(await actions.request(address));
        setInbox("current");
      } else {
        const complete = await actions.verify(pending, inbox, code);
        setCode("");
        setDone(complete);
        if (complete) setMessage("Email updated.");
        else {
          setInbox(inbox === "current" ? "new" : "current");
          setMessage("Code accepted. Verify the code from the other inbox.");
        }
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} aria-label="Change email" className="admin-profile-email-change space-y-3">
    {error && <p role="alert" className="admin-profile-feedback admin-profile-feedback-error">{error}</p>}
    {message && <p role="status" className="admin-profile-feedback admin-profile-feedback-success">{message}</p>}
    <fieldset disabled={busy} className="space-y-3">
      {!done && (pending ? <>
        <p className="admin-muted text-xs leading-relaxed [overflow-wrap:anywhere]">Enter the six-digit codes sent to {email} and {pending}. Your email updates after both inboxes are confirmed.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="admin-profile-field">
            <span className="admin-profile-label">Code from</span>
            <select className="admin-control admin-profile-select w-full" value={inbox} onChange={event => {
              setInbox(event.target.value === "new" ? "new" : "current");
              setCode("");
              setError("");
            }}>
              <option value="current">Current email</option>
              <option value="new">New email</option>
            </select>
          </label>
          <label className="admin-profile-field">
            <span className="admin-profile-label">Verification code</span>
            <input className="admin-control admin-profile-input w-full" inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" pattern="[0-9]{6}" maxLength={6} required value={code}
              onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
          </label>
        </div>
      </> : <label className="admin-profile-field max-w-md">
        <span className="admin-profile-label">New email</span>
        <input className="admin-control admin-profile-input w-full" type="email" autoComplete="email" placeholder="officer@campcrame.gov.ph" maxLength={254} required value={address} onChange={event => setAddress(event.target.value)} />
      </label>)}
      <div className="flex flex-wrap gap-2">
        {!done && <button type="submit" className="admin-profile-save-btn" disabled={Boolean(pending) && code.length !== 6}>{busy ? "Please wait…" : pending ? "Verify code" : "Send verification codes"}</button>}
        {!done && pending && <button type="button" className="admin-profile-secondary-btn" onClick={() => {
          setAddress(pending);
          setPending("");
          setCode("");
          setError("");
          setMessage("");
        }}>Request new codes</button>}
      </div>
    </fieldset>
    {confirmation}
  </form>;
}
