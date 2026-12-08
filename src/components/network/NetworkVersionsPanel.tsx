import type { NavigationMapVersion } from "../../lib/navigationNetwork";
import { mapVersionStatus } from "./NetworkVersionGallery";

export default function NetworkVersionsPanel({ versions, current, name, loading, error, disabled, dirty = false, cloudSaved = false, onName,
  onCopy, onManage, onSave }: {
  versions: NavigationMapVersion[]; current?: NavigationMapVersion; name: string;
  loading: boolean; error: string; disabled: boolean;
  dirty?: boolean; cloudSaved?: boolean; onSave?: () => void;
  onName: (name: string) => void; onCopy: () => void; onManage: () => void;
}) {
  const status = current && mapVersionStatus(current);
  const renamePending = Boolean(current && name.trim() !== current.name);
  const unsaved = dirty || renamePending;
  const publication = current?.publication;
  const archived = Boolean(current?.archivedAt);
  return <section className="network-versions network-section network-form" aria-label="Map versions">
    <div className="network-versions-heading"><h3>Save your map</h3></div>
    <p className="network-muted">Save your work so you can return to it on any device. Visitor routes change only after publication.</p>
    {loading && <p className="network-muted" role="status">Loading versions…</p>}
    <label>Map name<input value={name} maxLength={120} disabled={disabled || archived} onChange={event => onName(event.currentTarget.value)} placeholder="e.g. Main map or Event layout" /></label>
    <p className="network-versions-current">{current ? `Editing ${current.name} · revision ${current.revision}` : "Editing an unsaved version"}</p>
    {status && <p className="network-versions-status" data-status={status.state}>{status.label}</p>}
    {publication && <p className="network-muted">{publication.active ? `Visitors use published revision ${publication.revision}.` : `Previously published revision ${publication.revision}. That release is no longer active.`}</p>}
    {archived && <p className="network-versions-save-status" role="status">Restore this version in Map management before editing. You can save any working changes as a new version.</p>}
    {!archived && <p className="network-versions-save-status" role="status">{unsaved ? "Unsaved changes. Save this version to keep your edits in the cloud." : cloudSaved && current ? "Current version saved to cloud." : "Save to cloud to keep this layout across devices."}</p>}
    {renamePending && <p className="network-versions-rename">Name change pending. Save applies “{name.trim() || "a version name"}” to this version.</p>}
    {onSave && <button type="button" className="network-button primary" disabled={disabled || archived || !name.trim() || (!unsaved && cloudSaved && Boolean(current))} onClick={onSave}>Save changes</button>}
    <p className="network-muted">Save updates this map, including its name. It does not publish it to visitors.</p>
    <details className="network-version-copy"><summary>Keep a separate copy</summary>
      <p className="network-muted">Save a copy with your current edits. The original version stays unchanged.</p>
      <button type="button" className="network-button" disabled={disabled || !name.trim()} onClick={onCopy}>Save as new version</button>
    </details>
    <div className="network-versions-switch">
      <h3>Switch maps</h3>
      <p className="network-muted">Browse map previews to open another layout, create a version, or manage collaborators.</p>
      <button type="button" className="network-button" disabled={disabled || loading} onClick={onManage}>Map management ({loading ? "…" : versions.length})</button>
    </div>
    {error && <p role="alert" className="network-versions-error">{error}</p>}
  </section>;
}
