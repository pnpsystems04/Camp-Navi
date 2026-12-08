import { AlertCircle, AlertTriangle, Globe, Info, Wrench } from "lucide-react";
import type { NavigationMapVersion, NavigationPublication } from "../../lib/navigationNetwork";
import type { FindingSeverity, PublicationFinding, PublicationValidation } from "../../features/network/publicationValidator";

const GROUP_TITLES: Record<FindingSeverity, string> = {
  error: "Errors",
  warning: "Warnings",
  info: "Visitor map impact",
};

function FindingIcon({ severity }: { severity: FindingSeverity }) {
  if (severity === "error") return <AlertCircle size={15} aria-hidden="true" />;
  if (severity === "warning") return <AlertTriangle size={15} aria-hidden="true" />;
  return <Info size={15} aria-hidden="true" />;
}

export default function NetworkPublicationPanel({ version, publication, validation, busy, dirty = false, fixableCount = 0, onPublish, onLocate, onAutoFix, onSaveCopy }: {
  version?: NavigationMapVersion;
  publication?: NavigationPublication | null;
  validation: PublicationValidation;
  busy: boolean;
  dirty?: boolean;
  fixableCount?: number;
  onPublish: () => void;
  onLocate?: (finding: PublicationFinding) => void;
  onAutoFix?: () => void;
  onSaveCopy?: () => void;
}) {
  const errors = validation.findings.filter(finding => finding.severity === "error");
  const warnings = validation.findings.filter(finding => finding.severity === "warning");
  const infos = validation.findings.filter(finding => finding.severity === "info");
  const status: FindingSeverity | "ready" = errors.length > 0 ? "error" : warnings.length > 0 ? "warning" : "ready";

  const statusText = errors.length > 0
    ? `${errors.length} ${errors.length === 1 ? "error blocks" : "errors block"} publishing`
    : warnings.length > 0
      ? `Ready to publish · ${warnings.length} ${warnings.length === 1 ? "warning" : "warnings"} to review`
      : "Ready to publish · All automatic checks passed";

  const coverageParts: string[] = [];
  if (validation.coverage.walk) coverageParts.push(`Walk: ${validation.coverage.walk.routable}/${validation.coverage.walk.total}`);
  if (validation.coverage.vehicle) coverageParts.push(`Vehicle: ${validation.coverage.vehicle.routable}/${validation.coverage.vehicle.total}`);

  const groups: Array<{ severity: FindingSeverity; items: PublicationFinding[] }> = ([
    { severity: "error", items: errors },
    { severity: "warning", items: warnings },
    { severity: "info", items: infos },
  ] satisfies Array<{ severity: FindingSeverity; items: PublicationFinding[] }>).filter(group => group.items.length > 0);

  return <section className="network-section network-publication" aria-label="Publication readiness">
    <h3>Publish to visitor map</h3>
    <p className="network-muted">{version ? `${version.name} · revision ${version.revision}` : "Unsaved draft · saving automatically on publish"}</p>
    {publication === null && <p className="network-muted">Visitor map: no map has been published.</p>}
    {publication && <p className="network-muted">Visitors currently use {publication.versionName ? `${publication.versionName} · revision ${publication.revision}` : "an earlier published map whose saved-version association is unavailable"}.</p>}
    <p className="network-muted">Publishing replaces the map visitors use. Saving a draft keeps the current visitor map in place.</p>
    <p className="network-publication-progress" role="status" data-status={status}>{statusText}</p>
    {coverageParts.length > 0 && <p className="network-publication-coverage">{coverageParts.join(" · ")} destinations routable</p>}
    {onAutoFix && fixableCount > 0 && (
      <div className="network-publication-autofix">
        <button type="button" className="network-button" disabled={busy} onClick={onAutoFix}>
          <Wrench size={15} aria-hidden="true" />
          Auto-fix map issues ({fixableCount})
        </button>
        <p className="network-muted">Closes disconnected/restricted paths and hides unreachable buildings from visitors. Undo restores all changes.</p>
      </div>
    )}
    {groups.map(group => <div key={group.severity} className="network-publication-group" data-severity={group.severity}>
      <h4>{GROUP_TITLES[group.severity]}</h4>
      <ul>{group.items.map(finding => <li key={finding.id} data-severity={finding.severity}>
        <FindingIcon severity={finding.severity} />
        <span className="network-finding-body">{finding.message}</span>
        {finding.id === "version-owner" && onSaveCopy && (
          <button type="button" className="network-locate-button" disabled={busy} onClick={onSaveCopy}>Save my own copy</button>
        )}
        {(finding.point || finding.targetId) && onLocate && (
          <button type="button" className="network-locate-button" onClick={() => onLocate(finding)}>Locate</button>
        )}
      </li>)}</ul>
    </div>)}
    {dirty && !validation.blocking && <p className="network-muted">Unsaved changes will be saved automatically when you publish.</p>}
    {version?.access && version.access !== "owner" && <p className="network-muted">Only the owner can publish this version.</p>}
    <button type="button" className="network-button primary" disabled={busy || validation.blocking || Boolean(version?.access && version.access !== "owner")} onClick={onPublish}><Globe size={15} aria-hidden="true" />Publish this version</button>
    <a className="network-public-link" href="/camp-map" target="_blank" rel="noopener noreferrer">Open visitor map</a>
  </section>;
}
