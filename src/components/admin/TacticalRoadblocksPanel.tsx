import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Construction, Hand, MapPin, RefreshCw, X } from "lucide-react";
import type { CampRoadblock } from "../../contracts/runtimeOperations";
import { notifyRoadblocksChanged, saveRoadblockDrafts, saveTacticalRoadblock } from "../../lib/roadblocks";
import { isRoadblockActiveAt, parseRoadblockPayload } from "../../features/navigation/civilianOperations";
import { establishedBuilderNetwork } from "../../features/network/establishedMap";
import { withinCamp } from "../../features/network/graph";
import type { Coordinate, NavigationNetwork, NetworkView } from "../../features/network/types";
import NetworkViewPicker from "../network/NetworkViewPicker";
import { defaultNetworkView } from "../../features/network/viewMode";
import "../network/network.css";
import { fullStreetRoadblockSpan, nearestRoadblockPath, roadblockSpanBetweenPoints, type RoadblockSpan } from "../../features/network/roadblockRouting";
import RoadblockDetailsForm from "./RoadblockDetailsForm";

interface TacticalRoadblocksPanelProps {
  currentUserId?: string; canManageAll?: boolean;
  isOpen: boolean; onClose: () => void; isDarkMode?: boolean; network?: NavigationNetwork | null;
  fetchAsAdmin: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}
const philippineTime = (iso: string) => new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila" });
const NetworkMap = lazy(() => import("../network/NetworkMap"));

export default function TacticalRoadblocksPanel({ isOpen, onClose, isDarkMode = false, network, fetchAsAdmin, currentUserId, canManageAll = true }: TacticalRoadblocksPanelProps) {
  const [roadblocks, setRoadblocks] = useState<CampRoadblock[]>([]);
  const [drafts, setDrafts] = useState<CampRoadblock[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pendingStart, setPendingStart] = useState<{ point: Coordinate; locationName: string } | null>(null);
  const [selectedSavedIds, setSelectedSavedIds] = useState<string[]>([]);
  const draft = drafts.find(block => block.id === selectedId) ?? null;
  const [loading, setLoading] = useState(false), [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const [tool, setTool] = useState<"roadblock" | "pan">("pan");
  const [view, setView] = useState<NetworkView>(() => defaultNetworkView("admin"));
  const [showFacilities, setShowFacilities] = useState(true);
  const dialog = useRef<HTMLElement>(null), closeButton = useRef<HTMLButtonElement>(null), pending = useRef(false), mounted = useRef(false);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const displayed = useMemo(() => establishedBuilderNetwork(network ?? null, null, null), [network]);
  const roadblockNetwork = useMemo(
    () => ({ ...displayed, entrances: [] }),
    [displayed],
  );
  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const response = await fetchAsAdmin("/api/admin/roadblocks", { cache: "no-store" });
      if (!response.ok) throw new Error("Saved roadblocks could not be loaded. Check the database migration and connection, then reload.");
      const data = await response.json(), rows = parseRoadblockPayload(data);
      if (!Array.isArray(data?.roadblocks) || rows.length !== data.roadblocks.length) throw new Error("The server returned incomplete roadblock records. Reload before editing.");
      if (mounted.current) setRoadblocks(rows);
    } catch (error) { if (mounted.current) setError(error instanceof Error ? error.message : "Unable to load roadblocks."); }
    finally { if (mounted.current) setLoading(false); }
  }, [fetchAsAdmin]);
  const pendingStartRef = useRef(pendingStart); pendingStartRef.current = pendingStart;
  useEffect(() => {
    if (!isOpen) return;
    mounted.current = true; setTool("pan"); setDrafts([]); setSelectedId(null); setPendingStart(null); setSelectedSavedIds([]); setMessage(null); void load();
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending.current) {
        event.preventDefault();
        if (pendingStartRef.current) { setPendingStart(null); setError(null); }
        else closeRef.current();
      }
      if (event.key !== "Tab") return;
      const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]') ?? []).filter(node => node.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      if (!dialog.current?.contains(document.activeElement)) { event.preventDefault(); first?.focus(); }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", keydown);
    return () => { mounted.current = false; document.removeEventListener("keydown", keydown); if (opener?.isConnected) opener.focus(); };
  }, [isOpen, load]);
  useEffect(() => { if (isOpen && draft) dialog.current?.querySelector<HTMLSelectElement>("select")?.focus(); }, [isOpen, draft?.id]);
  const addDraftFromSpan = useCallback((span: RoadblockSpan) => {
    const now = Date.now();
    const id = `draft-${crypto.randomUUID()}`;
    const template = drafts.find(block => block.id === selectedId);
    setDrafts(previous => [...previous, {
      id,
      title: template?.title ?? "Maintenance roadblock",
      reason: template?.reason ?? "maintenance",
      description: template?.description ?? "",
      radiusMeters: 5,
      isActive: template?.isActive ?? true,
      startsAt: new Date(now).toISOString(),
      expiresAt: template?.expiresAt ?? new Date(now + 2 * 3600_000).toISOString(),
      center: span.center,
      edgeId: span.edgeId,
      path: span.path,
      locationName: span.locationName,
    }]);
    setSelectedId(id);
    setPendingStart(null);
    setError(null);
    setMessage(null);
  }, [drafts, selectedId]);
  const place = useCallback((point: Coordinate) => {
    if (pending.current) return;
    if (!withinCamp(point)) { setError("Place the roadblock inside Camp Crame."); return; }
    if (!pendingStart) {
      const selected = nearestRoadblockPath(displayed, point);
      if (!selected) { setError("Select a mapped road or pedestrian path. Zoom in and click Point A on its line."); return; }
      setPendingStart({ point: selected.point, locationName: selected.edge.name?.slice(0, 160) || "Mapped campus path" });
      setError(null); setMessage(null);
      return;
    }
    const span = roadblockSpanBetweenPoints(displayed, pendingStart.point, point);
    if (!span) { setError("Select Point B along a connected open path at least 0.5 m from Point A."); return; }
    addDraftFromSpan(span);
  }, [displayed, pendingStart, addDraftFromSpan]);
  const closeFullStreet = useCallback((point: Coordinate, targetId?: string) => {
    if (pending.current) return;
    const span = fullStreetRoadblockSpan(displayed, point);
    if (!span) { setError("Select a mapped road or pedestrian path to close the full street."); return; }
    if (targetId) {
      setDrafts(previous => previous.map(block => block.id === targetId
        ? { ...block, center: span.center, edgeId: span.edgeId, path: span.path, locationName: span.locationName }
        : block));
      setError(null); setMessage(null);
      return;
    }
    addDraftFromSpan(span);
  }, [displayed, addDraftFromSpan]);
  const moveEndpoint = useCallback((movingId: string, which: "start" | "end", nextPoint: Coordinate) => {
    if (pending.current) return;
    if (!withinCamp(nextPoint)) { setError("Place the roadblock inside Camp Crame."); return; }
    const target = drafts.find(block => block.id === movingId);
    if (!target) return;
    if (!target.path?.length) {
      const selected = nearestRoadblockPath(displayed, nextPoint);
      if (!selected) { setError("Select a mapped road or pedestrian path. Drag the handle onto a path line."); return; }
      setDrafts(previous => previous.map(block => block.id === movingId
        ? { ...block, center: [selected.point[1], selected.point[0]], edgeId: selected.edge.id, path: selected.edge.coordinates.map(p => [...p]), locationName: selected.edge.name?.slice(0, 160) || "Mapped campus path" }
        : block));
      setError(null);
      return;
    }
    const anchor = which === "start" ? target.path[target.path.length - 1] : target.path[0];
    const span = roadblockSpanBetweenPoints(displayed, which === "start" ? nextPoint : anchor, which === "start" ? anchor : nextPoint);
    if (!span) { setError("Keep Point A and Point B along connected open paths at least 0.5 m apart."); return; }
    setDrafts(previous => previous.map(block => block.id === movingId
      ? { ...block, center: span.center, edgeId: span.edgeId, path: span.path, locationName: span.locationName }
      : block));
    setError(null);
  }, [displayed, drafts]);
  const placement = useMemo(() => {
    if (!draft || saving || tool !== "roadblock") return undefined;
    if (draft.path && draft.path.length >= 2) {
      return {
        id: draft.id,
        point: draft.path[0],
        endPoint: draft.path[draft.path.length - 1],
        onMove: (point: Coordinate) => moveEndpoint(draft.id, "start", point),
        onMoveEnd: (point: Coordinate) => moveEndpoint(draft.id, "end", point),
      };
    }
    return {
      id: draft.id,
      point: [draft.center[1], draft.center[0]] as Coordinate,
      onMove: (point: Coordinate) => moveEndpoint(draft.id, "start", point),
    };
  }, [draft, saving, tool, moveEndpoint]);
  const selectSaved = useCallback((id: string) => {
    if (pending.current) return;
    setPendingStart(null);
    if (drafts.some(block => block.id === id)) { setSelectedId(id); setError(null); return; }
    const block = roadblocks.find(block => block.id === id);
    if (block && (canManageAll || block.createdBy === currentUserId)) { setDrafts(previous => [...previous, { ...block, center: [...block.center] }]); setSelectedId(id); setError(null); setMessage(null); }
  }, [roadblocks, drafts, canManageAll, currentUserId]);
  if (!isOpen) return null;
  const discardDraft = (id: string) => { setDrafts(previous => previous.filter(block => block.id !== id)); setSelectedId(previous => previous === id ? null : previous); setError(null); };
  const cancelDraft = () => { closeButton.current?.focus(); if (draft) discardDraft(draft.id); };
  const applyDetailsToAll = () => {
    if (!draft || drafts.length < 2) return;
    setDrafts(previous => previous.map(block => ({
      ...block,
      title: draft.title,
      reason: draft.reason,
      expiresAt: draft.expiresAt,
      description: draft.description,
      isActive: draft.isActive,
      startsAt: draft.isActive ? draft.startsAt : block.startsAt,
    })));
    setError(null);
    setMessage(`Applied reason, expiry, and notice to all ${drafts.length} pending roadblocks.`);
  };
  async function save(records: CampRoadblock[]) {
    if (!records.length || pending.current) return;
    let confirmed = 0;
    try {
      pending.current = true; setSaving(true); setError(null);
      await saveRoadblockDrafts(fetchAsAdmin, records, (block, saved) => {
        confirmed++;
        notifyRoadblocksChanged();
        if (!mounted.current) return;
        setRoadblocks(previous => [saved, ...previous.filter(item => item.id !== saved.id)]);
        setDrafts(previous => previous.filter(item => item.id !== block.id));
        setSelectedId(previous => previous === block.id ? null : previous);
      });
      if (!mounted.current) return;
      dialog.current?.focus();
      setMessage(`${confirmed} roadblock${confirmed === 1 ? "" : "s"} saved. Routes will use other permitted paths when available.`);
    } catch (error) { if (mounted.current) setError(`${confirmed ? `${confirmed} saved; remaining changes are still pending. ` : ""}${error instanceof Error ? error.message : "Unable to confirm the save. Reload before retrying."}`); }
    finally { pending.current = false; if (mounted.current) setSaving(false); }
  }
  async function clear(block: CampRoadblock) {
    if (pending.current) return;
    pending.current = true; setSaving(true); setError(null);
    try {
      const saved = await saveTacticalRoadblock(fetchAsAdmin, block.id, false);
      if (!mounted.current) return;
      setRoadblocks(saved); discardDraft(block.id); setSelectedSavedIds(prev => prev.filter(id => id !== block.id)); setMessage(`Roadblock removed from ${block.locationName}. Routes can use this path again.`); notifyRoadblocksChanged();
    } catch { if (mounted.current) setError("Unable to confirm the change. Reload before retrying."); }
    finally { pending.current = false; if (mounted.current) setSaving(false); }
  }
  const canManageBlock = (block: CampRoadblock) => Boolean(block.revision) && (canManageAll || block.createdBy === currentUserId);
  const savedBlocks = roadblocks.filter(block => block.isActive && Date.parse(block.expiresAt) > Date.now());
  const activeSelectedSavedIds = selectedSavedIds.filter(id => savedBlocks.some(block => block.id === id && canManageBlock(block)));
  async function clearSelected() {
    if (!activeSelectedSavedIds.length || pending.current) return;
    pending.current = true; setSaving(true); setError(null);
    let removedCount = 0;
    try {
      for (const id of activeSelectedSavedIds) {
        const saved = await saveTacticalRoadblock(fetchAsAdmin, id, false);
        removedCount++;
        notifyRoadblocksChanged();
        if (!mounted.current) return;
        setRoadblocks(saved);
        discardDraft(id);
        setSelectedSavedIds(prev => prev.filter(item => item !== id));
      }
      if (!mounted.current) return;
      setMessage(`${removedCount} roadblock${removedCount === 1 ? "" : "s"} removed. Routes can use those paths again.`);
    } catch {
      if (mounted.current) setError(`${removedCount ? `${removedCount} removed; remaining roadblocks could not be cleared. ` : ""}Unable to confirm the change. Reload before retrying.`);
    } finally { pending.current = false; if (mounted.current) setSaving(false); }
  }
  const blocksOnMap = [...roadblocks.filter(block => !drafts.some(draft => draft.id === block.id) && isRoadblockActiveAt(block, Date.now())), ...drafts];
  return <div className="fixed inset-0 z-[2500] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm">
    <section ref={dialog} tabIndex={-1} className="network-workspace roadblock-dialog" data-theme={isDarkMode ? "dark" : "light"} role="dialog" aria-modal="true" aria-labelledby="roadblocks_modal_title">
      <header className="network-monitor-header"><div><h2 id="roadblocks_modal_title" className="flex items-center gap-2 text-base font-bold"><Construction size={19} />Roadblock</h2><p>Select Point A to Point B (or a full street), set expiry, then save.</p></div>
        <div className="flex flex-wrap items-center gap-2"><button type="button" className="network-button network-label-toggle" aria-pressed={showFacilities} title="Show facility names and mapped outlines. Zoom in to reveal crowded names." onClick={() => setShowFacilities(value => !value)}><MapPin size={16} aria-hidden="true" />Facilities</button><NetworkViewPicker view={view} onChange={setView} /><button ref={closeButton} type="button" className="network-icon" disabled={saving} onClick={onClose} aria-label="Close roadblock editor and discard unsaved changes"><X size={19} /></button></div></header>
      <div className="roadblock-layout"><nav className="roadblock-tools" aria-label="Roadblock map tools">
        <button type="button" aria-pressed={tool === "pan"} disabled={saving} onClick={() => { setTool("pan"); setPendingStart(null); }}><Hand size={21} aria-hidden="true" /><span>Pan</span></button>
        <button type="button" aria-pressed={tool === "roadblock"} disabled={loading || saving} onClick={() => setTool("roadblock")}><Construction size={21} aria-hidden="true" /><span>Roadblock</span></button>
      </nav><div className="roadblock-map">
        <Suspense fallback={<p role="status">Loading the campus map…</p>}><NetworkMap audience="network" network={roadblockNetwork} showFacilities={showFacilities} showRestrictedAreas view={view} route={null} dark={isDarkMode} interaction={tool === "pan" ? "pan" : "roadblock"} roadblocks={blocksOnMap} roadblockPlacement={placement} roadblockPendingStart={tool === "roadblock" && !saving ? pendingStart?.point ?? null : null} onSelectRoadblock={saving ? undefined : selectSaved} onClick={tool === "roadblock" && !loading && !saving ? point => place(point) : undefined} /></Suspense>
        <p className="roadblock-map-help" role="status" data-map-occlusion>{tool === "pan" ? "Pan: drag to move the map. Choose Roadblock to place Point A → Point B closures." : pendingStart ? "Point A set. Click Point B along a connected path to close the stretch, or use Close full street. Escape cancels Point A." : "Click Point A to start a roadblock stretch, then click Point B. Queue multiple closures before saving, or drag A/B handles to adjust."}</p>
      </div><div className="roadblock-details">
        {error && <p role="alert" className="mb-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</p>}
        {message && <p role="status" className="mb-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{message}</p>}
        {tool === "roadblock" && pendingStart && <div className="roadblock-pending-start mb-3" role="status"><strong>Point A set: {pendingStart.locationName}</strong><span className="w-full">Click Point B on a connected path, or close the whole street at once.</span><button type="button" className="network-button" disabled={saving || loading} onClick={() => closeFullStreet(pendingStart.point)}>Close full street</button><button type="button" className="network-button" disabled={saving} onClick={() => { setPendingStart(null); setError(null); }}>Cancel Point A</button></div>}
        {drafts.length > 0 && <div className="mb-4 space-y-2" aria-label="Pending roadblocks"><h3 className="font-bold">Pending changes ({drafts.length})</h3><ul className="space-y-2">{drafts.map((block, index) => <li key={block.id} className="flex items-center gap-2"><button type="button" className="network-button flex-1" aria-pressed={block.id === selectedId} disabled={saving} onClick={() => selectSaved(block.id)}>{index + 1}. {block.locationName}</button><button type="button" className="network-icon" aria-label={`Discard pending roadblock ${index + 1}`} disabled={saving} onClick={() => discardDraft(block.id)}><X size={16} /></button></li>)}</ul>{drafts.length > 1 && <div className="flex flex-wrap gap-2"><button type="button" className="network-button roadblock-save" disabled={saving || loading} onClick={() => void save(drafts)}>Save all roadblocks ({drafts.length})</button>{draft && <button type="button" className="network-button" disabled={saving || loading} onClick={applyDetailsToAll}>Apply details to all ({drafts.length})</button>}</div>}</div>}
        {draft && <RoadblockDetailsForm draft={draft} saving={saving} loading={loading} onChange={updated => setDrafts(previous => previous.map(block => block.id === updated.id ? updated : block))} onSave={() => void save([draft])} onCancel={cancelDraft} onRemove={!draft.id.startsWith("draft-") ? () => void clear(draft) : undefined} onCloseFullStreet={draft.path?.length ? () => closeFullStreet(draft.path![0], draft.id) : undefined} />}
        <div className="mt-4">
          <div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-bold">Saved roadblocks</h3><button type="button" className="network-icon" disabled={loading || saving} onClick={() => void load()} aria-label="Reload saved roadblocks"><RefreshCw size={16} /></button></div>
          {activeSelectedSavedIds.length > 0 && <div className="roadblock-bulk-bar mb-3"><button type="button" className="network-button danger" disabled={saving || loading} onClick={() => void clearSelected()}>Remove selected ({activeSelectedSavedIds.length})</button><button type="button" className="network-button" disabled={saving} onClick={() => setSelectedSavedIds([])}>Clear</button></div>}
          {loading ? <p role="status">Loading saved roadblocks…</p> : savedBlocks.length === 0 && !error ? <p>No saved roadblocks. Choose Roadblock and click Point A → Point B on the map.</p> : null}
          <ul className="space-y-3">{savedBlocks.map(block => {
            const manageable = canManageBlock(block);
            const checked = activeSelectedSavedIds.includes(block.id);
            return <li key={block.id} className="roadblock-record"><div className="roadblock-record-select">{manageable && <input type="checkbox" aria-label={`Select roadblock ${block.locationName}`} checked={checked} disabled={saving || loading} onChange={event => { const next = event.currentTarget.checked; setSelectedSavedIds(prev => next ? [...prev, block.id] : prev.filter(item => item !== block.id)); }} />}<div className="min-w-0 flex-1"><strong>{block.locationName}</strong><p>{block.reason} · {isRoadblockActiveAt(block, Date.now()) ? "Active" : "Scheduled"}</p><p>Created by {block.createdByName || "Staff member"}{block.createdAt ? ` · ${philippineTime(block.createdAt)}` : ""}</p>{block.updatedByName && block.updatedByName !== block.createdByName && <p>Last edited by {block.updatedByName}</p>}<p>Expires {philippineTime(block.expiresAt)}</p><div className="mt-2 flex flex-wrap gap-2"><button type="button" className="network-button" disabled={saving || loading || !manageable} onClick={() => selectSaved(block.id)}>Edit roadblock</button><button type="button" className="network-button danger" disabled={saving || loading || (!canManageAll && block.createdBy !== currentUserId)} onClick={() => void clear(block)}>Remove roadblock</button></div></div></div></li>;
          })}</ul>
        </div>
        <p className="mt-4 text-xs leading-relaxed">Saved active roadblocks close the selected Point A → Point B stretch. Walking and vehicle routes automatically use other permitted paths. If none is available, navigation reports that no route is available.</p>
      </div></div>
    </section>
  </div>;
}
