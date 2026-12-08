import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Clock, X } from "lucide-react";
import { readPhoneContact } from "../../contracts/adminAccounts";
import type { NetworkPlace } from "../../features/network/types";
import AdminEmailChange, { type EmailChangeActions } from "./AdminEmailChange";
import AdminPasswordChange, { type PasswordChangeActions } from "./AdminPasswordChange";
import DepartmentPicker from "./DepartmentPicker";
import { useSaveConfirmation } from "./useSaveConfirmation";

const editIcon = new URL("../../assets/profile/figma-edit.svg", import.meta.url).href;
const lockIcon = new URL("../../assets/profile/figma-lock.svg", import.meta.url).href;
const monitorIcon = new URL("../../assets/profile/figma-monitor.svg", import.meta.url).href;
const saveIcon = new URL("../../assets/profile/figma-save.svg", import.meta.url).href;
const shieldIcon = new URL("../../assets/profile/figma-shield.svg", import.meta.url).href;

type ProfileDetails = { name: string; department: string; workPhone: string };

function formatLastSignInValue(value: string | null | undefined): string {
  if (!value) return "Current session · Manila PST (UTC+8)";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Current session · Manila PST (UTC+8)";
  const formatted = parsed.toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    dateStyle: "medium",
    timeStyle: "short",
  });
  return `${formatted} (Manila PST)`;
}

export default function AdminProfilePage({
  name,
  email,
  department,
  workPhone = "",
  lastSignInAt = null,
  facilities,
  emailChange,
  passwordChange,
  roleLabel = "Admin",
  staffAccounts,
  onSave,
}: {
  name: string;
  email: string;
  department: string;
  roleLabel?: string;
  workPhone?: string;
  lastSignInAt?: string | null;
  facilities?: readonly Pick<NetworkPlace, "name" | "code">[];
  emailChange?: EmailChangeActions;
  passwordChange?: PasswordChangeActions;
  staffAccounts?: ReactNode;
  onSave?: (details: ProfileDetails) => Promise<void>;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const profileFormId = useId();
  const accountEmail = email.trim();
  const displayName = name.trim() || accountEmail.split("@")[0] || "Administrator";
  const initials = displayName
    .split(/\s+/, 2)
    .map(part => Array.from(part)[0] ?? "")
    .join("")
    .toUpperCase() || "A";

  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [form, setForm] = useState<ProfileDetails>({ name: displayName, department, workPhone });
  const [emailEditorOpen, setEmailEditorOpen] = useState(false);
  const [passwordEditorOpen, setPasswordEditorOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedProfile, setSavedProfile] = useState(false);
  const { ask, confirmation } = useSaveConfirmation();

  useEffect(() => {
    heading.current?.focus();
  }, []);

  useEffect(() => {
    if (!isEditingProfile) {
      setForm({ name: displayName, department, workPhone });
    }
  }, [isEditingProfile, displayName, department, workPhone]);

  const details = [
    ["Full Name", displayName],
    ["Official Email", accountEmail || "Not set"],
    ["Department", department.trim() || "Not set"],
    ["Phone Contact", workPhone || "Not set"],
    ["Role", roleLabel],
  ] as const;

  const lastSignInValue = formatLastSignInValue(lastSignInAt);
  const profileEditActive = Boolean(onSave && isEditingProfile);
  const passwordEditActive = Boolean(passwordChange && passwordEditorOpen);

  function openProfileEditor() {
    setForm({ name: displayName, department, workPhone });
    setError("");
    setSavedProfile(false);
    setEmailEditorOpen(Boolean(emailChange?.pendingEmail));
    setIsEditingProfile(true);
  }

  function closeProfileEditor() {
    setForm({ name: displayName, department, workPhone });
    setError("");
    setEmailEditorOpen(false);
    setIsEditingProfile(false);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onSave || saving) return;
    const nextDetails = {
      name: form.name.trim(),
      department: form.department.trim(),
      workPhone: readPhoneContact(form.workPhone),
    };
    if (!nextDetails.name) {
      setError("Enter your name.");
      return;
    }
    if (form.workPhone.trim() && !nextDetails.workPhone) {
      setError("Enter a work phone number or office extension.");
      return;
    }
    if (
      nextDetails.name === displayName
      && nextDetails.department === department.trim()
      && nextDetails.workPhone === workPhone
    ) {
      setError("No profile details changed.");
      return;
    }
    if (!await ask("Save these changes to your profile?")) return;
    setSaving(true);
    setError("");
    setSavedProfile(false);
    try {
      await onSave(nextDetails);
      setIsEditingProfile(false);
      setEmailEditorOpen(false);
      setSavedProfile(true);
    } catch {
      setError("Your profile could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  const securityStatusContent = (
    <>
      <div className="admin-profile-security-callout">
        <img src={shieldIcon} alt="" aria-hidden="true" width={18} height={18} />
        <div className="min-w-0">
          <p className="admin-profile-security-callout-title">Email OTP Verification</p>
          <p className="admin-profile-security-callout-copy">
            6-digit email verification enforced for email and password updates
          </p>
        </div>
      </div>

      <div className="admin-profile-session-card">
        <div className="admin-profile-session-row">
          <div className="admin-profile-session-info">
            <img src={monitorIcon} alt="" aria-hidden="true" width={16} height={16} />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              Current authenticated browser session (Asia/Manila)
            </span>
          </div>
          <span className="admin-profile-session-badge">
            <span className="admin-profile-session-dot" aria-hidden="true" />
            Active now
          </span>
        </div>

        <div className="admin-profile-session-row">
          <div className="admin-profile-session-info">
            <Clock size={15} aria-hidden="true" className="shrink-0" />
            <span>Last sign-in</span>
          </div>
          <span className="admin-profile-session-value">{lastSignInValue}</span>
        </div>
      </div>
    </>
  );

  return (
    <section
      id="admin_profile_workspace"
      aria-labelledby="admin-profile-title"
      className="admin-workspace min-h-0 flex-1 overflow-y-auto"
    >
      <header className="admin-profile-header">
        <div className="admin-profile-header-inner">
          <h1
            ref={heading}
            tabIndex={-1}
            id="admin-profile-title"
            className="admin-profile-header-title outline-none"
          >
            {staffAccounts ? "Account & Staff Management" : "Your profile"}
          </h1>
          <p className="admin-profile-header-subtitle">
            {staffAccounts
              ? "Your profile, session security, and authorized command staff accounts"
              : "Your profile, operator credentials, and session security"}
          </p>
        </div>
      </header>

      <div className="admin-page admin-profile-page">
        <div className="admin-profile-settings-grid">
          <section
            className="admin-profile-card admin-profile-details-card"
            data-editing={profileEditActive}
            aria-labelledby="admin-profile-details-title"
          >
            <div className="admin-profile-card-header">
              <div className="admin-profile-card-id">
                <span className="admin-profile-card-avatar" aria-hidden="true">
                  {initials}
                </span>
                <div className="min-w-0">
                  <h2 id="admin-profile-details-title" className="admin-profile-card-title">
                    Profile &amp; Contact
                  </h2>
                  <p className="admin-profile-card-subtitle">
                    Saved identity and command contact details
                  </p>
                </div>
              </div>

              {onSave && (
                <button
                  type="button"
                  className={profileEditActive ? "admin-profile-close-toggle" : "admin-profile-edit-toggle"}
                  disabled={saving}
                  aria-expanded={profileEditActive}
                  onClick={() => (profileEditActive ? closeProfileEditor() : openProfileEditor())}
                >
                  {profileEditActive ? (
                    <>
                      <X size={13} aria-hidden="true" />
                      <span>Close editor</span>
                    </>
                  ) : (
                    <>
                      <img src={editIcon} alt="" aria-hidden="true" width={13} height={13} />
                      <span>Edit profile</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {savedProfile && !profileEditActive && (
              <p role="status" className="admin-profile-feedback admin-profile-feedback-success mb-3">
                Profile saved.
              </p>
            )}

            {profileEditActive ? (
              <>
                <form
                  id={profileFormId}
                  onSubmit={save}
                  aria-label="Edit profile"
                  className="admin-profile-form"
                >
                  <fieldset disabled={saving} className="admin-profile-fieldset">
                    <div className="admin-profile-field-row">
                      <label className="admin-profile-field">
                        <span className="admin-profile-label">Full Name</span>
                        <input
                          autoComplete="name"
                          required
                          maxLength={100}
                          className="admin-profile-input"
                          value={form.name}
                          onChange={event => {
                            setSavedProfile(false);
                            setError("");
                            setForm(current => ({ ...current, name: event.target.value }));
                          }}
                        />
                      </label>

                      <div className="admin-profile-field">
                        <span className="admin-profile-label">Official Email</span>
                        <div className="admin-profile-readonly-field">
                          <span className="min-w-0 flex-1 truncate [overflow-wrap:anywhere]">
                            {accountEmail || "Not set"}
                          </span>
                          {emailChange && accountEmail && (
                            <button
                              type="button"
                              className="admin-profile-inline-link"
                              aria-expanded={emailEditorOpen}
                              onClick={() => setEmailEditorOpen(open => !open)}
                            >
                              {emailEditorOpen
                                ? "Cancel"
                                : emailChange.pendingEmail
                                  ? "Continue email change"
                                  : "Change email"}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="admin-profile-field admin-profile-department-field">
                      <DepartmentPicker
                        value={form.department}
                        facilities={facilities}
                        onChange={nextDepartment => {
                          setSavedProfile(false);
                          setError("");
                          setForm(current => ({ ...current, department: nextDepartment }));
                        }}
                      />
                    </div>

                    <div className="admin-profile-field">
                      <label className="admin-profile-field">
                        <span className="admin-profile-label">Phone / Office Extension</span>
                        <input
                          type="tel"
                          autoComplete="work tel"
                          maxLength={40}
                          placeholder="e.g. +63 917 123 4567 or local 123"
                          className="admin-profile-input"
                          value={form.workPhone}
                          onChange={event => {
                            setSavedProfile(false);
                            setError("");
                            setForm(current => ({ ...current, workPhone: event.target.value }));
                          }}
                        />
                      </label>
                      <p className="admin-profile-helper">
                        Visible to authorized administrators.
                      </p>
                    </div>

                    {error && (
                      <p role="alert" className="admin-profile-feedback admin-profile-feedback-error">
                        {error}
                      </p>
                    )}
                  </fieldset>

                  <div className="admin-profile-card-actions">
                    <button type="submit" disabled={saving} className="admin-profile-save-btn">
                      <img src={saveIcon} alt="" aria-hidden="true" width={16} height={16} />
                      <span>{saving ? "Saving…" : "Save Profile Changes"}</span>
                    </button>
                  </div>
                </form>

                {emailEditorOpen && emailChange && accountEmail && (
                  <div className="admin-profile-inline-security-drawer">
                    <p className="admin-profile-drawer-title">Verify Email Change (Dual-Inbox OTP)</p>
                    <AdminEmailChange email={accountEmail} actions={emailChange} />
                  </div>
                )}
              </>
            ) : (
              <dl className="admin-profile-ro-grid">
                {details.map(([label, value]) => (
                  <div
                    key={label}
                    className={`admin-profile-ro-item ${label === "Role" ? "admin-profile-ro-item-full" : ""}`}
                  >
                    <dt className="admin-profile-label">{label}</dt>
                    <dd
                      className={
                        label === "Role"
                          ? "admin-tone admin-badge admin-profile-ro-role"
                          : value === "Not set"
                            ? "admin-profile-ro-value admin-profile-ro-muted"
                            : "admin-profile-ro-value"
                      }
                    >
                      {value}
                    </dd>
                    {label === "Official Email" && onSave && emailChange?.pendingEmail && (
                      <p className="admin-profile-pending-note">Email change pending verification</p>
                    )}
                  </div>
                ))}
              </dl>
            )}
          </section>

          <section
            className="admin-profile-card admin-profile-security-card"
            data-editing={passwordEditActive}
            aria-labelledby="admin-security-settings-title"
          >
            <div className="admin-profile-card-header">
              <div className="min-w-0">
                <h2 id="admin-security-settings-title" className="admin-profile-card-title">
                  Security
                </h2>
                <p className="admin-profile-card-subtitle">
                  Password, OTP verification, and session activity
                </p>
              </div>

              {passwordChange && (
                <button
                  type="button"
                  className={passwordEditActive ? "admin-profile-close-toggle" : "admin-profile-card-toggle"}
                  aria-expanded={passwordEditActive}
                  onClick={() => setPasswordEditorOpen(open => !open)}
                >
                  {passwordEditActive ? (
                    <>
                      <X size={13} aria-hidden="true" />
                      <span>Cancel</span>
                    </>
                  ) : (
                    <>
                      <img src={lockIcon} alt="" aria-hidden="true" width={13} height={13} />
                      <span>Change password</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {passwordEditActive && passwordChange ? (
              <AdminPasswordChange actions={passwordChange}>
                {securityStatusContent}
              </AdminPasswordChange>
            ) : (
              <div className="admin-profile-security-readonly">
                {securityStatusContent}
              </div>
            )}
          </section>
        </div>

        {confirmation}
        {staffAccounts && (
          <div className="admin-profile-card admin-personnel-panel flex min-w-0 flex-col">
            {staffAccounts}
          </div>
        )}
      </div>
    </section>
  );
}
