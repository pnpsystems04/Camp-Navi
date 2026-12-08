import { useEffect, useRef, useState } from "react";
import { Check, ImageOff, LoaderCircle, MapPin, ShieldCheck, X } from "lucide-react";
import { ACTIVITY_TIME_ZONE } from "../../contracts/activityHistory";
import { findVisitorVisitId } from "../../lib/staffVisitors";
import { fetchVisitorProfile, type VisitorProfile } from "../../lib/visitorAccess";

export interface VisitorCredentialsSelection {
  visitId?: string | null;
  sessionId?: string | null;
  name?: string;
}

const credentialTime = new Intl.DateTimeFormat("en-PH", {
  timeZone: ACTIVITY_TIME_ZONE,
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const secondaryPhotos = [
  { kind: "id_front", label: "ID front" },
  { kind: "id_back", label: "ID back" },
] as const;

export default function VisitorProfilePanel({
  selection,
  onClose,
  onViewed,
  onLocate,
}: {
  selection: VisitorCredentialsSelection;
  onClose: () => void;
  onViewed?: (visitId: string) => void;
  onLocate?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { visitId, sessionId, name } = selection;
  const [profile, setProfile] = useState<VisitorProfile | null>();
  const [error, setError] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const id = visitId || (sessionId ? await findVisitorVisitId(sessionId) : null);
      if (cancelled) return;
      const loaded = id ? await fetchVisitorProfile(id) : null;
      if (cancelled) return;
      setProfile(loaded);
      if (loaded?.activatedAt) onViewed?.(loaded.id);
    }
    void load().catch(() => {
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
    };
  }, [visitId, sessionId, onViewed]);

  const selfieUrl = profile?.media.find((item) => item.kind === "current_photo")?.signedUrl;
  const checkInStamp = profile ? profile.activatedAt || profile.createdAt : null;

  return (
    <dialog
      ref={dialog}
      aria-labelledby="visitor_credentials_title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="admin-credentials-drawer"
    >
      <header className="admin-credentials-header">
        <div className="min-w-0 flex-1 space-y-1.5">
          <span className="admin-credentials-badge">
            <span className="admin-credentials-badge-dot" aria-hidden="true" />
            <h2 id="visitor_credentials_title">Audited visitor credentials</h2>
          </span>
          {(profile?.fullName || name) && (
            <p className="admin-credentials-name">{profile?.fullName || name}</p>
          )}
          {checkInStamp && (
            <p className="admin-credentials-meta">
              Checked in {credentialTime.format(new Date(checkInStamp))} PHT
              {profile?.gateCode ? ` · ${profile.gateCode}` : ""}
            </p>
          )}
        </div>
        <button
          type="button"
          autoFocus
          onClick={onClose}
          aria-label="Close visitor credentials"
          className="admin-credentials-close"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="admin-credentials-body">
        <div className="admin-credentials-audit-banner">
          <ShieldCheck size={16} aria-hidden="true" className="shrink-0" />
          <p>
            Protected access — Viewing submitted credentials is recorded in the staff audit log and
            marks this arrival as viewed.
          </p>
        </div>

        {error ? (
          <p role="alert" className="admin-tone rounded-lg p-3 text-sm" data-tone="rose">
            The submitted credentials could not be loaded. Close this window and try again.
          </p>
        ) : profile === undefined ? (
          <p role="status" className="admin-muted flex items-center gap-2 py-6 text-sm">
            <LoaderCircle size={16} aria-hidden="true" className="animate-spin" />
            Loading visitor credentials…
          </p>
        ) : profile === null ? (
          <p role="status" className="admin-muted py-6 text-sm">
            No submitted credentials are available for this visit.
          </p>
        ) : (
          <>
            <dl className="admin-credentials-meta-grid">
              <div className="admin-credentials-meta-card">
                <dt>Destination</dt>
                <dd>{profile.destinationName ?? "Not recorded"}</dd>
              </div>
              <div className="admin-credentials-meta-card">
                <dt>Purpose of visit</dt>
                <dd>{profile.purpose}</dd>
              </div>
            </dl>

            <section className="space-y-2.5" aria-label="Submitted identity media">
              <div className="flex items-center justify-between gap-2">
                <h3 className="admin-credentials-media-heading">Submitted identity media</h3>
                <span className="admin-muted text-xs">Private expiring links</span>
              </div>

              <div className="admin-credentials-media-bento">
                <figure className="admin-credentials-media-card admin-credentials-media-selfie">
                  <figcaption className="admin-credentials-media-cap">
                    <span>Visitor selfie</span>
                    <span className="admin-muted text-[11px] font-normal">
                      {profile.gateCode ? `At ${profile.gateCode}` : "Live capture"}
                    </span>
                  </figcaption>
                  {selfieUrl ? (
                    <img src={selfieUrl} alt="Visitor selfie" className="admin-credentials-media-img admin-credentials-selfie-img" />
                  ) : (
                    <p className="admin-credentials-media-empty admin-credentials-selfie-img">
                      <ImageOff size={16} aria-hidden="true" />
                      Image unavailable
                    </p>
                  )}
                </figure>

                <div className="admin-credentials-media-ids">
                  {secondaryPhotos.map(({ kind, label }) => {
                    const url = profile.media.find((item) => item.kind === kind)?.signedUrl;
                    return (
                      <figure key={kind} className="admin-credentials-media-card">
                        <figcaption className="admin-credentials-media-cap">
                          <span>{label}</span>
                        </figcaption>
                        {url ? (
                          <img src={url} alt={label} className="admin-credentials-media-img admin-credentials-id-img" />
                        ) : (
                          <p className="admin-credentials-media-empty admin-credentials-id-img">
                            <ImageOff size={16} aria-hidden="true" />
                            Image unavailable
                          </p>
                        )}
                      </figure>
                    );
                  })}
                </div>
              </div>
            </section>
          </>
        )}
      </div>

      <footer className="admin-credentials-footer">
        <p className="admin-credentials-audit-note">
          <Check size={15} aria-hidden="true" className="shrink-0" />
          <span>
            {profile?.activatedAt
              ? "Marked as viewed · Audit logged"
              : "Access to submitted credentials is recorded."}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {onLocate && (
            <button type="button" onClick={onLocate} className="admin-credentials-locate-btn">
              <MapPin size={14} aria-hidden="true" />
              <span>Locate live</span>
            </button>
          )}
          <button type="button" onClick={onClose} className="admin-credentials-close-btn">
            Close
          </button>
        </div>
      </footer>
    </dialog>
  );
}
