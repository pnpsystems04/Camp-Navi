import { useEffect, useId, useRef, useState } from "react";
import { Archive, ArchiveRestore, ArrowUpRight, Building2, Copy, DoorOpen, GitFork, HardDrive, Layers, Map as MapIcon, Navigation, Plus, RefreshCw, Search, UsersRound, X } from "lucide-react";
import { CAMP_CRAME_CANVAS_BOUNDS } from "../../data";
import type { Coordinate } from "../../features/network/types";
import type { NavigationMapVersion } from "../../lib/navigationNetwork";
import NetworkMapActivityHistory from "./NetworkMapActivityHistory";

type GalleryVersion = NavigationMapVersion & {
  summary?: { buildings: number; paths: number; entrances: number };
  preview?: { paths: Coordinate[][]; buildings: Coordinate[] };
  archivedAt?: string | null;
  publication?: { networkId: string; revision: number; publishedAt: string; active: boolean } | null;
};
type VersionFilter = "all" | "drafts" | "published" | "archived" | "editing";

export function mapVersionStatus(version: GalleryVersion): { state: "archived" | "published" | "draft"; label: string } {
  if (version.archivedAt) return { state: "archived", label: "Archived" };
  if (version.publication?.active) return { state: "published", label: version.publication.revision === version.revision ? "Published" : `Published revision ${version.publication.revision} · draft changes` };
  return { state: "draft", label: "Saved draft" };
}

export function filterMapVersions(versions: GalleryVersion[], query: string, filter: VersionFilter, currentId?: string): GalleryVersion[] {
  const search = query.trim().toLocaleLowerCase();
  return versions.filter(version => {
    if (![version.name, version.owner?.name, version.lastEditedBy?.name].join(" ").toLocaleLowerCase().includes(search)) return false;
    if (filter === "all") return true;
    if (filter === "archived") return Boolean(version.archivedAt);
    if (version.archivedAt) return false;
    if (filter === "editing") return version.id === currentId;
    if (filter === "published") return Boolean(version.publication?.active);
    return !version.publication?.active || version.publication.revision !== version.revision;
  });
}

function VersionPreview({ version }: { version: GalleryVersion }) {
  const preview = version.preview;
  if (!preview || (!preview.paths.length && !preview.buildings.length)) return <div className="network-version-preview network-version-preview-empty"><Layers size={30} aria-hidden="true" /><span>{preview ? "No mapped geometry" : "Preview unavailable"}</span></div>;
  const { southWest, northEast } = CAMP_CRAME_CANVAS_BOUNDS;
  const longitudeScale = Math.cos((southWest[0] + northEast[0]) / 2 * Math.PI / 180);
  const width = (northEast[1] - southWest[1]) * longitudeScale, height = northEast[0] - southWest[0];
  const scale = Math.min(360 / width, 164 / height);
  const inset = 18;
  const previewWidth = width * scale + 2 * inset;
  const project = ([longitude, latitude]: Coordinate) => {
    const x = (Math.max(southWest[1], Math.min(northEast[1], longitude)) - southWest[1]) * longitudeScale;
    const y = northEast[0] - Math.max(southWest[0], Math.min(northEast[0], latitude));
    return [(inset + x * scale).toFixed(2), ((200 - height * scale) / 2 + y * scale).toFixed(2)];
  };
  const geometry = preview.paths.filter(path => path.length > 1).map(path => path.map((point, index) => `${index ? "L" : "M"}${project(point).join(" ")}`).join(" ")).join(" ");
  return <div className="network-version-preview"><svg viewBox={`0 0 ${previewWidth} 200`} role="img" aria-label={`Saved paths and buildings for ${version.name}`}>
    <path className="network-version-road-casing" d={geometry} fill="none" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
    <path className="network-version-road" d={geometry} fill="none" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    {preview.buildings.map((point, index) => { const [cx, cy] = project(point); return <circle key={index} className="network-version-building" cx={cx} cy={cy} r="2.5" strokeWidth="1" />; })}
  </svg></div>;
}

export function NetworkVersionCard({ version, editing, disabled, onOpen, onDuplicate, onArchive, onRestore, onView, onCollaborators }: {
  version: GalleryVersion; editing: boolean; disabled: boolean; onOpen: (id: string) => void;
  onView?: (id: string) => void; onCollaborators?: (version: NavigationMapVersion) => void;
  onDuplicate?: (id: string) => void; onArchive?: (version: NavigationMapVersion) => void; onRestore?: (version: NavigationMapVersion) => void;
}) {
  const saved = new Date(version.savedAt);
  const savedLabel = Number.isFinite(saved.getTime()) ? saved.toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "Unknown save date";
  const status = mapVersionStatus(version), archived = status.state === "archived", live = Boolean(version.publication?.active);
  const viewOnly = version.access === "viewer" || Boolean(version.access && archived);
  const owner = version.access === undefined || version.access === "owner";
  const accessLabel = archived && viewOnly ? "View only" : live ? "Live visitor map" : version.access === "owner" ? "Your map" : version.access === "editor" ? "Collaborator" : version.access === "viewer" ? "View only" : null;
  const pendingRequests = version.pendingRequests ?? 0;
  return <article className="network-version-card" data-editing={editing && !archived} data-status={status.state}>
    <div className="network-version-card-meta">
      <span>Revision {version.revision}</span>
      <div className="network-version-badges"><span className="network-version-badge" data-status={status.state}>{status.label}</span>{editing && !archived && <span className="network-version-editing-badge">Editing</span>}</div>
    </div>
    <div className="network-version-card-image">
      <div className="network-version-preview-bar"><MapIcon size={15} aria-hidden="true" /><span>Camp Crame</span>{accessLabel && <span className="network-version-preview-access">{accessLabel}</span>}</div>
      <VersionPreview version={version} />
    </div>
    <div className="network-version-card-content">
      <div className="network-version-card-title">
        <h3 title={version.name}>{version.name}</h3>
        <button type="button" className="network-button" data-view-only={viewOnly} disabled={disabled || (viewOnly ? !onView : archived)} title={archived && !viewOnly ? "Restore this version before opening it." : undefined} onClick={() => viewOnly ? onView?.(version.id) : onOpen(version.id)} aria-label={viewOnly ? `View ${version.name}` : `Open editor for ${version.name}`}><ArrowUpRight size={15} aria-hidden="true" />{viewOnly ? "View map" : "Open editor"}</button>
      </div>
      <dl className="network-version-card-details">
        {version.owner && <div><dt>Owner</dt><dd>{version.owner.name}</dd></div>}
        {version.lastEditedBy && <div><dt>Last edited by</dt><dd>{version.lastEditedBy.name}</dd></div>}
        <div><dt>Saved · <abbr title="Philippine time">PHT</abbr></dt><dd>{savedLabel}</dd></div>
      </dl>
      {version.summary ? <div className="network-version-counts" aria-label="Saved map contents">
        <div className="network-version-metric" aria-label={`${version.summary.buildings} buildings`}><span><Building2 size={14} aria-hidden="true" /><strong>{version.summary.buildings}</strong></span><small>Buildings</small></div>
        <div className="network-version-metric" aria-label={`${version.summary.paths} paths`}><span><GitFork size={14} aria-hidden="true" /><strong>{version.summary.paths}</strong></span><small>Paths</small></div>
        <div className="network-version-metric" aria-label={`${version.summary.entrances} entrances`}><span><DoorOpen size={14} aria-hidden="true" /><strong>{version.summary.entrances}</strong></span><small>Entrances</small></div>
      </div> : <p className="network-version-counts">Counts unavailable</p>}
      {(version.access !== "viewer" || owner) && (onDuplicate || onArchive || onRestore || onCollaborators) && <div className="network-version-card-actions">
        {onDuplicate && version.access !== "viewer" && <button type="button" disabled={disabled || archived} title={archived ? "Restore this version before duplicating it." : "Create an independent copy of this saved snapshot."} aria-label={`Duplicate ${version.name}`} onClick={() => onDuplicate(version.id)}><Copy size={14} aria-hidden="true" />Duplicate</button>}
        {owner && (archived ? onRestore && <button type="button" disabled={disabled} aria-label={`Restore ${version.name}`} onClick={() => onRestore(version)}><ArchiveRestore size={14} aria-hidden="true" />Restore</button> : onArchive && <button type="button" disabled={disabled || live} title={live ? "Publish another version before archiving the map visitors currently use." : "Hide this draft from active work. You can restore it later."} aria-label={`Archive ${version.name}`} onClick={() => onArchive(version)}><Archive size={14} aria-hidden="true" />Archive</button>)}
        {version.access === "owner" && onCollaborators && <button type="button" disabled={disabled} aria-label={`Manage collaborators for ${version.name}${pendingRequests ? `, ${pendingRequests} pending ${pendingRequests === 1 ? "request" : "requests"}` : ""}`} onClick={() => onCollaborators(version)}><UsersRound size={14} aria-hidden="true" />Collaborators{pendingRequests > 0 && <span className="network-version-pending" aria-hidden="true">{pendingRequests}</span>}</button>}
      </div>}
      {archived && <p className="network-version-card-note">Restore to edit or duplicate this version.</p>}
      {!archived && live && <p className="network-version-card-note">Visitors use revision {version.publication!.revision}. Publish another version before archiving this one.</p>}
      {!archived && !live && <p className="network-version-card-note">{version.access === "editor" ? "Shared editing access. Only the owner manages collaborators." : "This draft must be published before visitors can use it."}</p>}
    </div>
  </article>;
}

export default function NetworkVersionGallery({ versions, currentId, loading, error, disabled, onOpen, onClose, onNew, onRefresh, onOpenSimulator, onDuplicate, onArchive, onRestore, onView, onCollaborators, recovery, onRecover, canClose = true }: {
  versions: GalleryVersion[]; currentId?: string; loading: boolean; error: string; disabled: boolean;
  onOpen: (id: string) => void; onClose: () => void; onNew: () => void; onRefresh: () => void;
  canClose?: boolean;
  onOpenSimulator?: () => void;
  onView?: (id: string) => void; onCollaborators?: (version: NavigationMapVersion) => void;
  onDuplicate?: (id: string) => void; onArchive?: (version: NavigationMapVersion) => void; onRestore?: (version: NavigationMapVersion) => void;
  recovery?: { name: string; updatedAt: string | null }; onRecover?: () => void;
}) {
  const [query, setQuery] = useState(""), [filter, setFilter] = useState<VersionFilter>("all");
  const search = useRef<HTMLInputElement>(null);
  const shelf = useRef<HTMLDivElement>(null);
  const titleId = useId(), descriptionId = useId();
  const filtered = filterMapVersions(versions, query, filter, currentId);
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    search.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, []);
  useEffect(() => {
    shelf.current?.scrollTo({ top: 0, behavior: "instant" });
  }, [query, filter]);
  return <section className="network-version-gallery network-version-gallery-workspace" aria-labelledby={titleId} aria-describedby={descriptionId} onKeyDown={event => { if (event.key === "Escape" && !event.defaultPrevented && canClose) { event.preventDefault(); onClose(); } }}>
    <header className="network-version-gallery-header">
      <div className="network-version-heading">
        <div>
          <span className="network-version-heading-kicker">Operations / GIS authoring</span>
          <h2 id={titleId}>Map Builder Management</h2>
          <p id={descriptionId}>All admins and editors can view saved maps. Owners, editors, and collaborators can edit. Visitor maps change only after publication.</p>
        </div>
      </div>
      {canClose && <button type="button" className="network-icon" aria-label="Close Map Builder Management" onClick={onClose}><X size={20} aria-hidden="true" /></button>}
    </header>
    <div className="network-version-gallery-body" aria-busy={loading}>
      {error && <p className="network-version-gallery-error" role="alert">{error}</p>}
      <div className="network-version-shelf">
        <div className="network-version-shelf-header">
          <div className="network-version-shelf-title"><h2>Saved map versions</h2><span className="network-version-result-count" role="status">{loading ? "Loading map versions…" : <>{filtered.length} {filtered.length === 1 ? "version" : "versions"}{query.trim() || filter !== "all" ? ` shown · ${versions.length} total` : ""}</>}</span></div>
          <p className="network-version-shelf-description">Create a map version or open one you own or collaborate on to enter the editor.</p>
          <div className="network-version-search-filters">
            <label className="network-version-search"><Search size={15} aria-hidden="true" /><input ref={search} type="search" aria-label="Search map versions" placeholder="Search map versions…" value={query} onChange={event => setQuery(event.currentTarget.value)} /></label>
            <div className="network-version-filters" role="group" aria-label="Filter map versions">{([["all", "All"], ["drafts", "Active drafts"], ["published", "Published"], ["archived", "Archived"], ["editing", "Editing"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>
            <div className="network-version-gallery-actions">
              {recovery && <details className="network-device-recovery" onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
              }} onKeyDown={event => {
                if (event.key !== "Escape" || !event.currentTarget.open) return;
                event.preventDefault();
                event.currentTarget.open = false;
                event.currentTarget.querySelector("summary")?.focus();
              }}>
                <summary className="network-button" aria-label="Unsaved work on this device"><HardDrive size={16} aria-hidden="true" />Unsaved work</summary>
                <div className="network-device-recovery-content">
                  <p>Device recovery available for {recovery.name}{recovery.updatedAt ? ` · ${new Date(recovery.updatedAt).toLocaleString("en-PH", { timeZone: "Asia/Manila" })} Philippine time` : ""}. Cloud versions are unchanged.</p>
                  <button type="button" className="network-button" disabled={disabled} onClick={onRecover}>Recover device work</button>
                </div>
              </details>}
              {onOpenSimulator && <button type="button" className="network-button" disabled={disabled} onClick={onOpenSimulator}><Navigation size={16} aria-hidden="true" />GPS Simulator</button>}
              <button type="button" className="network-button" disabled={disabled || loading} onClick={onRefresh} aria-label="Refresh map versions"><RefreshCw size={16} aria-hidden="true" />Refresh</button>
              <button type="button" className="network-button primary" disabled={disabled || loading} onClick={onNew}><Plus size={16} aria-hidden="true" />New version</button>
            </div>
          </div>
        </div>
        <div ref={shelf} className="network-version-shelf-scroll" role="region" aria-label="Saved map versions" tabIndex={filtered.length ? 0 : undefined}>
        {filtered.length > 0 ? <>
          <div className="network-version-track">
            {filtered.map(version => <NetworkVersionCard key={version.id} version={version} editing={version.id === currentId} disabled={disabled || loading} onOpen={onOpen} onDuplicate={onDuplicate} onArchive={onArchive} onRestore={onRestore} onView={onView} onCollaborators={onCollaborators} />)}
          </div>
        </> : !loading && <div className="network-version-empty"><Layers size={34} aria-hidden="true" /><h3>{versions.length ? "No matching versions" : "Create your first map version"}</h3><p>{versions.length ? "Try another name or choose All to see your saved layouts." : "Save the current layout as a named version, then edit each layout independently."}</p>{!versions.length && <button type="button" className="network-button primary" disabled={disabled} onClick={onNew}><Plus size={16} aria-hidden="true" />New version</button>}</div>}
        </div>
      </div>
      <NetworkMapActivityHistory ready={!disabled && !loading} />
    </div>
  </section>;
}
