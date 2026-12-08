import { useEffect, useRef, useState, type FormEvent } from "react";
import { Users, X } from "lucide-react";
import { decideMapAccessRequest, listMapAccessRequests, listMapCollaborators, setMapCollaborator, type MapAccessRequest, type MapCollaborator, type NavigationMapVersion } from "../../lib/navigationNetwork";

export default function NetworkVersionCollaborators({ version, onClose }: { version: NavigationMapVersion; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [people, setPeople] = useState<MapCollaborator[]>([]), [email, setEmail] = useState("");
  const [requests, setRequests] = useState<MapAccessRequest[]>([]);
  const [busy, setBusy] = useState(true), [error, setError] = useState("");
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    element?.showModal();
    let active = true;
    void Promise.all([listMapCollaborators(version.id), listMapAccessRequests(version.id)]).then(([members, pending]) => { if (active) { setPeople(members); setRequests(pending); } }).catch(failure => { if (active) setError(failure instanceof Error ? failure.message : "Unable to load collaborators and access requests."); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; element?.close(); if (previous?.isConnected) previous.focus(); };
  }, [version.id]);
  async function update(address: string, enabled: boolean) {
    if (busy) return;
    setBusy(true); setError("");
    try { setPeople(await setMapCollaborator(version.id, address, enabled)); setRequests(items => items.filter(item => item.email.toLowerCase() !== address.trim().toLowerCase())); setEmail(""); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Unable to change collaborators."); }
    finally { setBusy(false); }
  }
  async function review(requesterId: string, approve: boolean) {
    if (busy) return;
    setBusy(true); setError("");
    try { const result = await decideMapAccessRequest(version.id, requesterId, approve); setPeople(result.collaborators); setRequests(result.requests); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Unable to review this access request."); }
    finally { setBusy(false); }
  }
  return <dialog ref={dialog} className="network-version-gallery network-collaborator-dialog" aria-modal="true" aria-labelledby="map-collaborators-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="network-version-gallery-header">
      <div className="network-dialog-head-lead">
        <span className="network-dialog-icon" data-tone="teal" aria-hidden="true"><Users size={18} /></span>
        <div className="network-dialog-title-group">
          <h2 id="map-collaborators-title">Collaborators</h2>
          <p>{version.name} · Owner: {version.owner?.name ?? "You"}</p>
        </div>
      </div>
      <button type="button" className="network-dialog-close" disabled={busy} aria-label="Close collaborators" onClick={onClose}><X size={18} /></button>
    </header>
    <div className="network-version-gallery-body network-form network-collaborator-body">
      <p className="network-collaborator-intro">All admins can view this map. Collaborators can save edits. Only the owner can publish, archive, or manage access.</p>
      {error && <p role="alert" className="network-version-gallery-error">{error}</p>}
      <section aria-labelledby="map-access-requests-title" className="network-collaborator-section">
        <h3 id="map-access-requests-title">Access requests{requests.length ? ` (${requests.length})` : ""}</h3>
        {requests.length > 0 && (
          <ul aria-label="Pending editing access requests" className="network-collaborator-list">
            {requests.map(person => (
              <li key={person.id} className="network-collaborator-row">
                <div className="network-collaborator-meta">
                  <strong>{person.name}</strong>
                  <span>{person.email}</span>
                  <small>Requested {new Date(person.requestedAt).toLocaleString("en-PH", { timeZone: "Asia/Manila" })} · Philippine time</small>
                </div>
                <div className="network-action-row">
                  <button type="button" className="network-button primary" disabled={busy || Boolean(version.archivedAt)} aria-label={`Approve ${person.email}`} onClick={() => void review(person.id, true)}>Approve</button>
                  <button type="button" className="network-button" disabled={busy} aria-label={`Decline ${person.email}`} onClick={() => void review(person.id, false)}>Decline</button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {!requests.length && <p role="status" className="network-collaborator-empty">{busy ? "Loading access requests…" : "No pending access requests."}</p>}
        {version.archivedAt && <p className="network-dialog-callout" data-tone="amber">Restore this map before approving editing access.</p>}
      </section>
      <section className="network-collaborator-section" aria-label="Manage collaborators">
        <h3>Map collaborators</h3>
        <form className="network-form" onSubmit={(event: FormEvent) => { event.preventDefault(); void update(email, true); }}>
          <label>Registered admin email
            <div className="network-collaborator-add">
              <input type="email" required maxLength={254} value={email} disabled={busy} placeholder="admin@pnp.gov.ph" onChange={event => setEmail(event.target.value)} autoComplete="off" />
              <button type="submit" className="network-button primary" disabled={busy || !email.trim()}>Add collaborator</button>
            </div>
          </label>
        </form>
        {people.length > 0 && (
          <ul aria-label="Map collaborators" className="network-collaborator-list">
            {people.map(person => (
              <li key={person.id} className="network-collaborator-row">
                <div className="network-collaborator-meta">
                  <strong>{person.name}</strong>
                  <span>{person.email}</span>
                </div>
                <button type="button" className="network-button" disabled={busy} onClick={() => void update(person.email, false)} aria-label={`Remove ${person.email}`}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        {!people.length && <p role="status" className="network-collaborator-empty">{busy ? "Loading collaborators…" : "No collaborators added."}</p>}
      </section>
    </div>
  </dialog>;
}
