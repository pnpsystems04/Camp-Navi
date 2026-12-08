import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { getMapAccessRequest, previewNavigationMapVersion, requestMapAccess, type MapAccessRequestStatus, type NavigationMapVersion } from "../../lib/navigationNetwork";
import type { NavigationNetwork } from "../../features/network/types";
import NetworkMap from "./NetworkMap";

export default function NetworkVersionViewer({ id, dark, onClose }: { id: string; dark: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [version, setVersion] = useState<(NavigationMapVersion & { network: NavigationNetwork }) | null>(null);
  const [error, setError] = useState("");
  const [access, setAccess] = useState<MapAccessRequestStatus | null>(null), [accessBusy, setAccessBusy] = useState(true), [accessError, setAccessError] = useState("");
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    element?.showModal();
    let active = true;
    void previewNavigationMapVersion(id).then(value => { if (active) setVersion(value); }).catch(failure => { if (active) setError(failure instanceof Error ? failure.message : "Unable to open this map."); });
    void getMapAccessRequest(id).then(value => { if (active) setAccess(value); }).catch(failure => { if (active) setAccessError(failure instanceof Error ? failure.message : "Unable to check editing access."); }).finally(() => { if (active) setAccessBusy(false); });
    return () => { active = false; element?.close(); if (previous?.isConnected) previous.focus(); };
  }, [id]);
  async function updateAccess(sendRequest: boolean) {
    if (accessBusy) return;
    setAccessBusy(true); setAccessError("");
    try { setAccess(await (sendRequest ? requestMapAccess(id) : getMapAccessRequest(id))); }
    catch (failure) { setAccessError(failure instanceof Error ? failure.message : "Unable to update your access request."); }
    finally { setAccessBusy(false); }
  }
  return <dialog ref={dialog} className="network-version-gallery" aria-modal="true" aria-labelledby="version-view-title" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="network-version-gallery-header"><div><h2 id="version-view-title">{version?.name ?? "Map preview"}</h2><p>View only{version ? ` · Owner: ${version.owner?.name ?? "Administrator"} · Revision ${version.revision}` : ""}.</p></div><div className="network-action-row">
      {version?.access === "viewer" && !version.archivedAt && access !== "approved" && <button type="button" className="network-button primary" disabled={accessBusy || access === "pending" || access === null} onClick={() => void updateAccess(true)}>{accessBusy ? "Checking access…" : access === "pending" ? "Access requested" : access === "declined" ? "Request access again" : "Request editing access"}</button>}
      <button type="button" className="network-icon" aria-label="Close map preview" onClick={onClose}><X size={20} /></button></div></header>
    {version?.access === "viewer" && !version.archivedAt && <div className="network-notice" role="status">
      {access === "approved" ? "Editing access granted. Close this preview and choose Open editor in Map management." : access === "pending" ? "Your request is waiting for the map owner’s approval." : access === "declined" ? "The owner declined your previous request. You can request access again." : "Request editing access from the map owner. You can view this map while they review it."}
      {(access === "pending" || accessError) && <button type="button" className="network-button" disabled={accessBusy} onClick={() => void updateAccess(false)}>Check access</button>}
    </div>}
    {accessError && version?.access === "viewer" && <p role="alert" className="network-notice">{accessError}</p>}
    {error && <p role="alert" className="network-notice">{error}</p>}
    {!version && !error && <p role="status" className="network-notice">Loading saved map…</p>}
    {version && <div className="relative min-h-0 flex-1"><NetworkMap network={version.network} view="2d" route={null} audience="monitor" dark={dark} showFacilities showRestrictedAreas /></div>}
  </dialog>;
}
