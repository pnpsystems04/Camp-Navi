import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Building2, Check, CircleHelp, DoorOpen, Download, Globe, MapPin, Plus, Redo2, Route, Search, Trash2, Undo2, Upload, X } from "lucide-react";
import { supabase } from "../../lib/supabase";
import type { User } from "@supabase/supabase-js";
import { MAP_BUILDER_NAVIGATION_REQUEST_EVENT, MAP_BUILDER_OPEN_VERSIONS_EVENT, type MapBuilderNavigationRequestDetail } from "../../contracts/mapBuilderEvents";
import { archiveNavigationMapVersion, restoreNavigationMapVersion, publishNavigationMapVersion, getNavigationPublication, loadNavigationNetwork, calculateNetworkRoute, getNavigationMapVersion, listNavigationMapVersions, NETWORK_CHANGED_EVENT, saveNavigationMapVersion, type NavigationMapVersion, type NavigationPublication } from "../../lib/navigationNetwork";
import { fetchActiveMapMetadataV1, fetchAdminMapLayoutVersionV1 } from "../../lib/mapLayout";
import { addEntrance, addWalkway, checkNetwork, closestConnection, connectJunction, deleteNodes, deletePathsAndNodes, deleteSelection, distanceMeters, edgeLength, findLooseNodeIds, moveNode, parseNetwork, reachableNodes, searchPlaces, withinCamp } from "../../features/network/graph";
import type { Coordinate, NavigationNetwork, NetworkPlace, NetworkRoute, NetworkSelection, NetworkView, PathType, TravelMode } from "../../features/network/types";
import { networkForTravelMode, travelModes } from "../../features/network/travelMode";
import { withCampusTravelModes } from "../../features/network/campusTravelModes";
import { useCampusMapOperations } from "../../hooks/useCampusMapOperations";
import { isRoadblockActiveAt } from "../../features/network/roadblockRouting";
import TravelModePicker from "./TravelModePicker";
import NetworkTravelPermissions from "./NetworkTravelPermissions";
import NetworkMap, { NetworkViewPicker } from "./NetworkMap";
import CivilianNetworkScreen from "../civilian/CivilianNetworkScreen";
import GoogleMapsReferencePanel from "./GoogleMapsReferencePanel";
import ReferenceFacilityList from "./ReferenceFacilityList";
import NetworkReviewPanel from "./NetworkReviewPanel";
import NetworkPathControls from "./NetworkPathControls";
import NetworkBuilderHeader from "./NetworkBuilderHeader";
import NetworkBuilderExitDialog from "./NetworkBuilderExitDialog";
import NetworkBuildingToolControls from "./NetworkBuildingToolControls";
import NetworkVersionsPanel from "./NetworkVersionsPanel";
import NetworkInspectorNavigation, { type InspectorSection } from "./NetworkInspectorNavigation";
import NetworkVersionGallery from "./NetworkVersionGallery";
import NetworkVersionViewer from "./NetworkVersionViewer";
import NetworkVersionCollaborators from "./NetworkVersionCollaborators";
import NetworkPublicationPanel from "./NetworkPublicationPanel";
import NetworkVersionNameDialog from "./NetworkVersionNameDialog";
import "./networkVersions.css";
import "./networkVersionGallery.css";
import "./networkPublication.css";
import { createCrameCampusNetwork, mergeCrameCampusNetwork } from "../../features/network/crameCampusNetwork";
import { confirmNetworkReview, draftRouteNetwork, invalidateNetworkReview } from "../../features/network/networkReview";
import { REFERENCE_BUILDING_LABELS, searchReferenceBuildingLabels } from "../../features/network/referenceBuildingLabels";
import { CAMP_CRAME_CANVAS_BOUNDS } from "../../data";
import { CAMP_GOOGLE_MAPS_REFERENCE } from "../../features/network/reference";
import { builderStorageKey, type BuilderSaveState } from "../../features/network/establishedMap";
import { defaultNetworkView, networkViewMode, networkViewOptions } from "../../features/network/viewMode";
import { canEditMaps } from "../../contracts/staffAccess";
import { canEditBuilderVersion } from "../../features/network/builderAccess";
import { builderRouteStarts } from "../../features/network/builderRouteStarts";
import { builderBaselineIdentity, builderWorkspaceBaseline, createDeviceDraft, hasRecoverableDeviceDraft, networkContentIdentity, parseDeviceDraft, type DeviceBuilderDraft } from "../../features/network/builderWorkspace";
import { validatePublication, type PublicationFinding, type RestrictedZoneInput } from "../../features/network/publicationValidator";
import { formatRepairSummary, repairPublicationIssues } from "../../features/network/publicationRepair";

import { BUILDER_TOOL_DESCRIPTIONS as descriptions, BUILDER_TOOL_GROUPS, getBuilderStepBadge, type BuilderTool as Tool } from "./builderToolConfig";

function PlaceDetails({ place, onApply }: { place: NetworkPlace; onApply: (place: NetworkPlace) => void }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    onApply({ ...place, name: String(data.get("name")).trim(), code: String(data.get("code")).trim(),
      aliases: String(data.get("aliases")).split(",").map((value) => value.trim()).filter(Boolean),
      access: data.get("access") as NetworkPlace["access"], ...(data.get("height") ? { height: Number(data.get("height")) } : {}) });
  }
  return <form key={place.id} className="network-form" onSubmit={submit}>
    <label>Building name<input name="name" required maxLength={250} defaultValue={place.name} /></label>
    <label>Code<input name="code" maxLength={80} defaultValue={place.code} /></label>
    <label>Also known as<input name="aliases" defaultValue={place.aliases.join(", ")} placeholder="Names or abbreviations, separated by commas" /></label>
    <label>Access<select name="access" defaultValue={place.access}><option value="public">Public destination</option><option value="personnel">Personnel only</option><option value="restricted">Restricted</option></select></label>
    <label>Known building height (m)<input name="height" type="number" min="0.1" max="150" step="0.1" defaultValue={place.height} placeholder="Optional · otherwise illustrative" /></label>
    <button type="submit" className="network-button primary">Apply details</button>
  </form>;
}

export default function NetworkMapBuilder({ isDarkMode = false, initialNetwork, onNetworkChange, saveState, onSaveStateChange, onOpenSimulator }: {
  isDarkMode?: boolean;
  initialNetwork?: NavigationNetwork | null;
  onNetworkChange?: (network: NavigationNetwork) => void;
  saveState?: BuilderSaveState;
  onSaveStateChange?: (state: BuilderSaveState) => void;
  onOpenSimulator?: () => void;
}) {
  const [initialWorkspace] = useState(() => builderWorkspaceBaseline(initialNetwork ?? createCrameCampusNetwork(), { cloud: saveState?.cloud ?? false, mapVersion: saveState?.mapVersion, versionName: saveState?.versionName }));
  const [network,setNetwork] = useState<NavigationNetwork>(initialWorkspace.network);
  const [travelMode, setTravelMode] = useState<TravelMode>("walk");
  const [pathType, setPathType] = useState<PathType>("footway");
  const modeNetwork = useMemo(() => networkForTravelMode(network, travelMode), [network, travelMode]);
  const [selection,setSelection] = useState<NetworkSelection>(null), [selectedPathIds, setSelectedPathIds] = useState<string[]>([]), [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]), [tool,setTool] = useState<Tool>("select");
  const [view,setView] = useState<NetworkView>(() => defaultNetworkView("builder")), [drawing,setDrawing] = useState<Coordinate[]>([]);
  const [showReferenceNames,setShowReferenceNames] = useState(true);
  const [focusedReferenceId,setFocusedReferenceId] = useState<string | null>(null);
  const [showGoogleReference,setShowGoogleReference] = useState(false);
  const googleReferenceButton = useRef<HTMLElement>(null);
  const [query,setQuery] = useState(""), [target,setTarget] = useState(""), [start,setStart] = useState("");
  const routeStarts = useMemo(() => builderRouteStarts(network, travelMode), [network, travelMode]);
  const selectedStartId = routeStarts.some(item => item.id === start) ? start : "";
  const [route,setRoute] = useState<NetworkRoute | null>(null), [busy,setBusy] = useState<string | null>(null);
  const [liveNetwork, setLiveNetwork] = useState<NavigationNetwork | null>(null);
  const [externalRestrictedAreas, setExternalRestrictedAreas] = useState<RestrictedZoneInput[]>([]);
  const [debouncedNetwork, setDebouncedNetwork] = useState<NavigationNetwork>(network);
  const [reviewEvidence, setReviewEvidence] = useState("");
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [warningsAck, setWarningsAck] = useState(false);
  const [message,setMessage] = useState(""), [failure,setFailure] = useState(false);
  const [userId,setUserId] = useState<string | null>(null), [authChecked,setAuthChecked] = useState(false);
  const operations = useCampusMapOperations(Boolean(userId));
  const activeRoadblocks = operations.roadblocks.filter(block => isRoadblockActiveAt(block, operations.now));
  const roadblockKey = JSON.stringify(activeRoadblocks);
  const [savedIdentity,setSavedIdentity] = useState(() => saveState?.identity ? builderBaselineIdentity(saveState.identity) : initialWorkspace.saveState.identity), [cloudSaved,setCloudSaved] = useState(saveState?.cloud ?? false);
  const [cloudIdentity, setCloudIdentity] = useState(saveState?.cloudIdentity ?? initialWorkspace.saveState.cloudIdentity ?? "");
  const [mapVersion, setMapVersion] = useState<NavigationMapVersion | undefined>(saveState?.mapVersion);
  const [versionName, setVersionName] = useState(saveState?.versionName ?? saveState?.mapVersion?.name ?? "Current map");
  const [versions, setVersions] = useState<NavigationMapVersion[]>([]), [showVersions, setShowVersions] = useState(true);
  const [openedVersionId, setOpenedVersionId] = useState<string | undefined>();
  const [confirmExit, setConfirmExit] = useState(false);
  const [inspectorSection, updateInspectorSection] = useState<InspectorSection>("edit");
  const inspectorPanel = useRef<HTMLElement>(null);
  const [versionAction, setVersionAction] = useState<{ name: string; sourceId?: string } | null>(null);
  const [viewVersionId, setViewVersionId] = useState<string | null>(null);
  const [collaboratorVersion, setCollaboratorVersion] = useState<NavigationMapVersion | null>(null);
  const [versionsLoading, setVersionsLoading] = useState(true), [versionsError, setVersionsError] = useState("");
  const [publication, setPublication] = useState<NavigationPublication | null | undefined>(undefined);
  const versionOwner = useRef<string | null>(null), versionLoad = useRef(0);
  const [preview,setPreview] = useState(false), [inspector,setInspector] = useState(true), [locate,setLocate] = useState<Coordinate | null>(null);
  const [mapMounted, setMapMounted] = useState(false);
  const recoveryFlush = useRef<(() => void) | null>(null);
  const [snap,setSnap] = useState<{ label: string; point: Coordinate } | null>(null);
  const [showHelp,setShowHelp] = useState(false), [confirmLive,setConfirmLive] = useState(false), [restore,setRestore] = useState<DeviceBuilderDraft | null>(null);
  const [deviceCheckedKey, setDeviceCheckedKey] = useState<string | null>(null), [deviceCheckpoint, setDeviceCheckpoint] = useState("");
  const history = useRef<{ past: NavigationNetwork[]; future: NavigationNetwork[] }>({ past: [], future: [] });
  const [historyTick,setHistoryTick] = useState(0), request = useRef(0), dialog = useRef<HTMLDialogElement>(null);
  const key = userId ? builderStorageKey(import.meta.env.VITE_SUPABASE_URL, userId) : null;
  const identity = useMemo(() => networkContentIdentity(network),[network]);
  const dirty = identity !== savedIdentity || versionName.trim() !== (mapVersion?.name ?? "Current map");
  const pendingWork = dirty || drawing.length > 0;
  const currentVersion = mapVersion ? { ...mapVersion, publication: versions.find(item => item.id === mapVersion.id)?.publication ?? mapVersion.publication, archivedAt: versions.find(item => item.id === mapVersion.id)?.archivedAt ?? mapVersion.archivedAt } : undefined;
  const archived = Boolean(currentVersion?.archivedAt);
  const currentAccess = versions.find(item => item.id === mapVersion?.id)?.access ?? mapVersion?.access;
  const canEditVersion = authChecked && canEditBuilderVersion(userId, mapVersion?.id, versions, openedVersionId);
  const galleryOpen = showVersions || !canEditVersion;
  const normalizationPending = Boolean(cloudIdentity) && identity !== cloudIdentity && !dirty;
  const checkpoint = JSON.stringify([identity, versionName, mapVersion?.id, mapVersion?.revision]);
  const newerRevision = mapVersion && versions.find(version => version.id === mapVersion.id && version.revision !== mapVersion.revision);
  const lifecycleReady = versions.some(version => Object.hasOwn(version, "archivedAt") && Object.hasOwn(version, "publication"));
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedNetwork(network), 300);
    return () => window.clearTimeout(timer);
  }, [network]);
  useEffect(() => { setReviewConfirmed(false); setWarningsAck(false); }, [network]);
  useEffect(() => {
    if (!userId) { setExternalRestrictedAreas([]); return; }
    let active = true;
    void (async () => {
      try {
        const meta = await fetchActiveMapMetadataV1();
        if (!meta || !active) { if (active) setExternalRestrictedAreas([]); return; }
        const layout = await fetchAdminMapLayoutVersionV1(meta.id);
        if (!layout || !active) { if (active) setExternalRestrictedAreas([]); return; }
        const zones: RestrictedZoneInput[] = layout.restricted_zones
          .filter(zone => zone.properties.is_active && zone.geometry.type === "Polygon" && zone.geometry.coordinates[0]?.length >= 4)
          .map(zone => ({
            id: `canvas-zone-${zone.properties.id}`,
            name: zone.properties.name,
            coordinates: zone.geometry.coordinates[0] as Coordinate[],
          }));
        setExternalRestrictedAreas(zones);
      } catch {
        if (active) setExternalRestrictedAreas([]);
      }
    })();
    return () => { active = false; };
  }, [userId]);
  const validation = useMemo(
    () => validatePublication(debouncedNetwork, {
      canPublish: !currentAccess || currentAccess === "owner",
      archived,
      newerRevision: Boolean(newerRevision),
      lifecycleReady,
      live: liveNetwork,
      externalRestrictedAreas,
    }),
    [debouncedNetwork, currentAccess, archived, newerRevision, lifecycleReady, liveNetwork, externalRestrictedAreas],
  );
  const repairPreview = useMemo(() => repairPublicationIssues(debouncedNetwork, externalRestrictedAreas), [debouncedNetwork, externalRestrictedAreas]);
  const publishWarnings = validation.findings.filter(finding => finding.severity === "warning");
  const needsReview = network.review?.status !== "verified";
  const needsAutoSave = dirty || !cloudSaved || !mapVersion || needsReview;
  const canConfirmPublish = !busy
    && !validation.blocking
    && drawing.length === 0
    && Boolean(versionName.trim())
    && (publishWarnings.length === 0 || warningsAck)
    && (!needsReview || (reviewConfirmed && reviewEvidence.trim().length >= 12));
  useEffect(() => { if (userId && canEditVersion) onNetworkChange?.(network); }, [network, userId, canEditVersion, onNetworkChange]);
  useEffect(() => { if (!galleryOpen && canEditVersion) setMapMounted(true); }, [galleryOpen, canEditVersion]);
  useEffect(() => { if (userId && canEditVersion) onSaveStateChange?.({ identity: savedIdentity, cloud: cloudSaved, cloudIdentity, mapVersion, versionName }); }, [savedIdentity, cloudSaved, cloudIdentity, mapVersion, versionName, userId, canEditVersion, onSaveStateChange]);
  const issues = useMemo(() => checkNetwork(network),[network]), reachable = useMemo(() => reachableNodes(modeNetwork),[modeNetwork]);
  const places = useMemo(() => searchPlaces(network,query),[network,query]);
  const referenceFacilities = useMemo(() => searchReferenceBuildingLabels(query),[query]);
  const selectedPlace = selection?.kind === "place" ? network.places.find((place) => place.id === selection.id) : undefined;
  const selectedEdge = selection?.kind === "edge" ? network.edges.find((edge) => edge.id === selection.id) : undefined;
  const selectedNode = selection?.kind === "node" ? network.nodes.find((node) => node.id === selection.id) : undefined;
  const announce = (text: string, error = false) => { setMessage(text); setFailure(error); };
  const invalidate = () => { request.current++; setRoute(null); setMessage("Route cleared. Run a new route test."); setFailure(false); };
  useEffect(() => { if (route && target) void runRoute(); }, [roadblockKey]);
  const commit = useCallback((next: NavigationNetwork, reviewed = false) => {
    if (!canEditVersion) { setMessage("This map is view only. Ask the owner to add you as a collaborator."); setFailure(true); return false; }
    if (!versionOwner.current || archived) { setMessage("Restore this archived version before editing."); setFailure(true); return false; }
    try {
      const parsed = parseNetwork(reviewed ? next : invalidateNetworkReview(next));
      history.current.past = [...history.current.past.slice(-49),network]; history.current.future = [];
      setHistoryTick((value) => value+1); setNetwork(parsed); request.current++; setRoute(null); setMessage("Network changed."); setFailure(false);
      return true;
    } catch (error) { setMessage(error instanceof Error ? error.message : "This change is invalid."); setFailure(true); return false; }
  },[network, archived, canEditVersion]);

  useEffect(() => {
    let mounted = true, authEventSeen = false;
    const update = (user: Pick<User,"id"|"app_metadata"|"banned_until"> | null) => {
      if (!mounted) return;
      const id = user && canEditMaps(user) ? user.id : null;
      const previousOwner = versionOwner.current;
      if (previousOwner !== id) {
        setOpenedVersionId(undefined);
        setConfirmExit(false);
        request.current++; versionLoad.current++;
        setBusy(null); setVersionsLoading(Boolean(id)); setVersionsError(""); setRoute(null); setTarget(""); setStart(""); setDeviceCheckedKey(null); setDeviceCheckpoint("");
        setTool("select"); setSelectedPathIds([]); setSelectedNodeIds([]); setSnap(null); setConfirmLive(false); setReviewEvidence(""); setReviewConfirmed(false); setWarningsAck(false); setShowHelp(false); setVersionAction(null); setPublication(undefined); setLiveNetwork(null); setViewVersionId(null); setCollaboratorVersion(null);
      }
      versionOwner.current = id;
      setUserId(id); setAuthChecked(true);
      if (!id || (previousOwner !== null && previousOwner !== id)) { const baseline = builderWorkspaceBaseline(createCrameCampusNetwork()); setNetwork(baseline.network); setRestore(null); setSavedIdentity(baseline.saveState.identity); setCloudSaved(false); setCloudIdentity(""); setMapVersion(undefined); setVersionName("Current map"); setVersions([]); setShowVersions(Boolean(id)); setPreview(false); setSelection(null); setSelectedPathIds([]); setSelectedNodeIds([]); setDrawing([]); history.current = { past: [], future: [] }; }
    };
    void supabase.auth.getUser().then(({data}) => { if (!authEventSeen) update(data.user); }).catch(() => { if (!authEventSeen) update(null); });
    const {data} = supabase.auth.onAuthStateChange((_event,session) => { authEventSeen = true; update(session?.user ?? null); });
    return () => { mounted=false; versionOwner.current = null; data.subscription.unsubscribe(); };
  },[]);
  const refreshVersions = useCallback(async () => {
    if (!userId) return;
    const current = ++versionLoad.current;
    setVersionsLoading(true); setVersionsError("");
    try {
      const items = await listNavigationMapVersions();
      if (versionOwner.current === userId && current === versionLoad.current) {
        setVersions(items);
        if (items.some(version => Object.hasOwn(version, "publication"))) {
          const [active, live] = await Promise.all([
            getNavigationPublication(),
            loadNavigationNetwork(false).then(result => result?.network ?? null).catch(() => null),
          ]);
          if (versionOwner.current === userId && current === versionLoad.current) {
            setPublication(active);
            setLiveNetwork(active ? live : null);
          }
        } else {
          setPublication(undefined);
          setLiveNetwork(null);
        }
      }
    } catch (error) {
      if (versionOwner.current === userId && current === versionLoad.current) setVersionsError(error instanceof Error ? error.message : "Unable to load map versions.");
    } finally { if (versionOwner.current === userId && current === versionLoad.current) setVersionsLoading(false); }
  }, [userId]);
  useEffect(() => { void refreshVersions(); return () => { versionLoad.current++; }; }, [refreshVersions]);
  useEffect(() => {
    const openVersions = () => { setOpenedVersionId(undefined); setPreview(false); setShowVersions(true); void refreshVersions(); };
    window.addEventListener(MAP_BUILDER_OPEN_VERSIONS_EVENT, openVersions);
    return () => window.removeEventListener(MAP_BUILDER_OPEN_VERSIONS_EVENT, openVersions);
  }, [refreshVersions]);
  useEffect(() => {
    if (!key || !userId) return;
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const device = parseDeviceDraft(JSON.parse(raw), userId);
        if (hasRecoverableDeviceDraft(device, network, { identity: savedIdentity, cloud: cloudSaved, cloudIdentity, mapVersion, versionName })) setRestore(device);
      }
    }
    catch { announce("A device draft could not be read. Open a downloaded network backup instead.",true); }
    setDeviceCheckedKey(key);
  },[key]);
  useEffect(() => {
    recoveryFlush.current = null;
    if (!key || !userId || !canEditVersion || deviceCheckedKey !== key || restore) return;
    const persist = (report = false) => {
      try {
        const device = createDeviceDraft(network, { identity: savedIdentity, cloud: cloudSaved, cloudIdentity, mapVersion, versionName }, userId);
        localStorage.setItem(key, JSON.stringify(device));
        if (report) setDeviceCheckpoint(checkpoint);
      } catch { if (report) { setDeviceCheckpoint(""); announce("Device recovery could not be saved. Save to cloud or download a backup.", true); } }
    };
    const timer = window.setTimeout(() => persist(true), 350);
    const flush = () => persist();
    recoveryFlush.current = flush;
    window.addEventListener("pagehide", flush); window.addEventListener("beforeunload", flush);
    return () => { window.clearTimeout(timer); window.removeEventListener("pagehide", flush); window.removeEventListener("beforeunload", flush); };
  }, [key, userId, canEditVersion, deviceCheckedKey, restore, network, savedIdentity, cloudSaved, cloudIdentity, mapVersion, versionName, checkpoint]);
  useEffect(() => () => recoveryFlush.current?.(), []);
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => { if (userId && canEditVersion && pendingWork) { event.preventDefault(); event.returnValue=""; } };
    const navigate = (event: Event) => {
      if (!userId || !canEditVersion || !pendingWork) return;
      const detail = (event as CustomEvent<MapBuilderNavigationRequestDetail>).detail;
      event.preventDefault();
      if (window.confirm(drawing.length ? "Leave with an unfinished drawing? Finish or cancel it first to avoid losing these points." : "Leave this network? Your committed edits have a device recovery copy. Save to cloud to sync them across devices.")) detail?.continueNavigation?.();
    };
    window.addEventListener("beforeunload",guard); window.addEventListener(MAP_BUILDER_NAVIGATION_REQUEST_EVENT,navigate);
    return () => { window.removeEventListener("beforeunload",guard); window.removeEventListener(MAP_BUILDER_NAVIGATION_REQUEST_EVENT,navigate); };
  },[userId,canEditVersion,pendingWork,drawing.length]);
  useEffect(() => {
    if (showHelp || confirmLive) dialog.current?.showModal(); else dialog.current?.close();
  },[showHelp,confirmLive]);

  function exitEditor() {
    if (busy) return;
    if (pendingWork) { setConfirmExit(true); return; }
    leaveEditor();
  }
  function leaveEditor() {
    recoveryFlush.current?.();
    request.current++; setRoute(null); setDrawing([]); setSelectedPathIds([]); setSelectedNodeIds([]); setTool("select"); setSnap(null);
    setConfirmExit(false); setOpenedVersionId(undefined); setShowVersions(true); void refreshVersions();
  }

  function changeTool(next: Tool) {
    if (busy || !userId || archived || !canEditVersion) return;
    setDrawing([]); setSnap(null); setTool(next); if (networkViewOptions(view).tilted && !["select","pan"].includes(next)) setView(networkViewMode({ ...networkViewOptions(view), tilted: false }));
    if (next !== tool) setSelectedNodeIds([]);
    if (next !== "remove-path") setSelectedPathIds([]);
    if (next === "remove-path") { setSelection(null); setInspector(false); }
    if (!["select","pan"].includes(next) && window.matchMedia("(max-width: 767px)").matches) setInspector(false);
    announce(descriptions[next]);
  }
  function setInspectorSection(section: InspectorSection) {
    updateInspectorSection(section);
    inspectorPanel.current?.scrollTo({ top: 0 });
  }
  function chooseBuilding(id: string) {
    setInspectorSection("edit");
    const place = network.places.find(item => item.id === id);
    setSelection(place ? { kind: "place", id: place.id } : null); setDrawing([]);
    if (place?.point) setLocate([...place.point]);
  }
  function addBuilding(point: Coordinate | null = null) {
    if (!userId || busy) return;
    const place: NetworkPlace = { id: crypto.randomUUID(), name: "New building", code: "", aliases: [], point, access: "public" };
    if (!commit({ ...network, places: [...network.places, place] })) return;
    setSelection({ kind: "place", id: place.id }); setDrawing([]); setTool(point ? "select" : "place"); setInspector(true);
    setInspectorSection("edit");
    announce(point ? "Building added. Enter its name in the side panel, then add its entrance." : "New building ready. Click its location on the map, then enter its name in the side panel.");
  }
  function mapClick(point: Coordinate, item: NetworkSelection, modifiers?: { shiftKey: boolean }) {
    if (busy || !userId) return;
    try {
      if (tool === "pan") return;
      if (tool === "remove-path") {
        if (item?.kind === "edge") {
          const nextIds = selectedPathIds.includes(item.id)
            ? selectedPathIds.filter(id => id !== item.id)
            : [...selectedPathIds, item.id];
          setSelectedPathIds(nextIds);
          setSelection(
            nextIds.length
              ? { kind: "edge", id: nextIds[nextIds.length - 1] }
              : selectedNodeIds.length
                ? { kind: "node", id: selectedNodeIds[selectedNodeIds.length - 1] }
                : null,
          );
          return;
        }
        if (item?.kind === "node") {
          if (item.id === network.entryNodeId) {
            announce("Gate 2 is the starting point. Move it instead of deleting it.", true);
            return;
          }
          const nextNodeIds = selectedNodeIds.includes(item.id)
            ? selectedNodeIds.filter(id => id !== item.id)
            : [...selectedNodeIds, item.id];
          setSelectedNodeIds(nextNodeIds);
          setSelection(
            nextNodeIds.length
              ? { kind: "node", id: nextNodeIds[nextNodeIds.length - 1] }
              : selectedPathIds.length
                ? { kind: "edge", id: selectedPathIds[selectedPathIds.length - 1] }
                : null,
          );
        }
        return;
      }
      if (tool === "select") {
        if (modifiers?.shiftKey && item?.kind === "node") {
          if (item.id === network.entryNodeId) {
            announce("Gate 2 is the starting point. Move it instead of deleting it.", true);
            return;
          }
          const base = selectedNodeIds.length
            ? selectedNodeIds
            : selection?.kind === "node" && selection.id !== network.entryNodeId
              ? [selection.id]
              : [];
          const nextNodeIds = base.includes(item.id)
            ? base.filter(id => id !== item.id)
            : [...base, item.id];
          setSelectedNodeIds(nextNodeIds);
          setSelection(nextNodeIds.length ? { kind: "node", id: nextNodeIds[nextNodeIds.length - 1] } : null);
          setInspector(true);
          setInspectorSection("edit");
          return;
        }
        setSelectedNodeIds([]);
        setSelection(item);
        if (item) { setInspector(true); setInspectorSection("edit"); }
        return;
      }
      if (!withinCamp(point) && tool !== "align") throw new Error("Keep the navigation network inside Camp Crame.");
      if ((tool === "place" || tool === "entrance" || tool === "footprint") && !selectedPlace) {
        if (item?.kind === "place") { chooseBuilding(item.id); announce("Building selected. Follow the next step above the map."); }
        else if (tool === "place") addBuilding(point);
        else announce("Choose a building in the tool panel or click its blue building pin first.", true);
        return;
      }
      if ((tool === "entrance" || tool === "footprint") && !selectedPlace?.point) { announce("Place the selected building first using the button above the map.", true); return; }
      if (tool === "path") { const connection = closestConnection(modeNetwork,point); setDrawing((current) => [...current,connection?.point ?? point]); return; }
      if (tool === "footprint" || tool === "align") {
        const next = [...drawing,point];
        if (tool === "align" && next.length === 4 && network.reference) {
          if (!commit({ ...network, reference: { ...network.reference, corners: next as [Coordinate,Coordinate,Coordinate,Coordinate] } })) return;
          setDrawing([]); setTool("select"); announce("Plan image aligned to the four selected corners.");
        } else setDrawing(next);
        return;
      }
      if (tool === "junction") { if (commit(connectJunction(network,point))) announce("Junction connected. Test a route through it."); }
      if (tool === "move" && selectedNode) { if (commit(moveNode(network,selectedNode.id,point))) setTool("select"); }
      if (tool === "place" && selectedPlace) { if (!commit({ ...network, places: network.places.map((place) => place.id === selectedPlace.id ? { ...place, point } : place) })) return; setTool("select"); setInspector(true); announce(`${selectedPlace.code || selectedPlace.name} placed. Mark its visitor entrance next.`); }
      if (tool === "entrance" && selectedPlace) { if (!commit(addEntrance(network,selectedPlace.id,point,[travelMode]))) return; setTool("select"); announce(`${travelMode === "walk" ? "Pedestrian entrance" : "Vehicle access / drop-off"} added. Connect an allowed path to its green node.`); }
    } catch (error) { announce(error instanceof Error ? error.message : "Unable to edit this location.",true); }
  }
  function selectExistingPath(id: string) {
    if (!userId || busy) return;
    if (!id) { setSelectedPathIds([]); setSelection(null); return; }
    const path = network.edges.find((edge) => edge.id === id);
    if (!path) { setSelection(null); return; }
    if (tool !== "remove-path") changeTool("remove-path");
    const nextIds = selectedPathIds.includes(id) ? selectedPathIds : [...selectedPathIds, id];
    setSelectedPathIds(nextIds);
    setSelection({ kind: "edge", id });
    const longitudes = path.coordinates.map((point) => point[0]), latitudes = path.coordinates.map((point) => point[1]);
    setLocate([(Math.min(...longitudes) + Math.max(...longitudes)) / 2, (Math.min(...latitudes) + Math.max(...latitudes)) / 2]);
    announce(`${nextIds.length} path segment${nextIds.length === 1 ? "" : "s"} selected in purple. Click more paths or choose Remove selected path${nextIds.length === 1 ? "" : "s"}.`);
  }
  function updateEntranceMode(id: string, mode: TravelMode, enabled: boolean) {
    commit({ ...network, entrances: network.entrances.map(entrance => {
      if (entrance.id !== id) return entrance;
      const current = travelModes(entrance), modes = enabled ? [...current, mode] : current.filter(value => value !== mode);
      return modes.length ? { ...entrance, modes } : entrance;
    }) });
  }
  function finishDrawing() {
    try {
      if (tool === "path") { if (!commit(addWalkway(network,drawing,2,{ modes: [travelMode], pathType: travelMode === "vehicle" ? "road" : pathType }))) return; }
      else if (tool === "footprint" && selectedPlace) {
        if (drawing.length<3) throw new Error("Mark at least three footprint corners.");
        if (!commit({ ...network, places: network.places.map((place) => place.id === selectedPlace.id ? { ...place, footprint: [...drawing,drawing[0]] } : place) })) return;
      } else return;
      setDrawing([]); setTool("select"); announce("Geometry added. Select it to review its details.");
    } catch (error) { announce(error instanceof Error ? error.message : "Unable to finish drawing.",true); }
  }
  function undo(redo = false) {
    if (!userId || busy || archived || !canEditVersion) return;
    const stack = redo ? history.current.future : history.current.past, next = stack.pop(); if (!next) return;
    (redo ? history.current.past : history.current.future).push(network); setNetwork(next); invalidate(); setDrawing([]); setSelectedPathIds([]); setSelectedNodeIds([]); setSelection(null); setHistoryTick((value) => value+1); setMessage(`${redo ? "Redo" : "Undo"} complete.`);
  }
  function removeSelected() {
    if (!userId || busy || !selection) return;
    try {
      if (!commit(deleteSelection(network, selection))) return;
      setSelectedNodeIds([]);
      setSelection(null);
      announce(`${selection.kind === "edge" ? "Path" : "Selection"} removed from the draft. Undo restores it.`);
    } catch (error) { announce(error instanceof Error ? error.message : "Unable to remove this selection.", true); }
  }
  function removeSelectedNodes() {
    if (!userId || busy || !selectedNodeIds.length) return;
    const validIds = selectedNodeIds.filter(id => id !== network.entryNodeId && network.nodes.some(node => node.id === id));
    if (!validIds.length) return;
    try {
      if (!commit(deleteNodes(network, validIds))) return;
      setSelectedNodeIds([]);
      setSelection(null);
      announce(`${validIds.length} network node${validIds.length === 1 ? "" : "s"} removed from this draft. Undo restores the whole batch.`);
    } catch (error) { announce(error instanceof Error ? error.message : "Unable to remove selected nodes.", true); }
  }
  function removeSelectedPaths() {
    if (!userId || busy) return;
    const targetIds = selectedPathIds.length ? selectedPathIds : selection?.kind === "edge" ? [selection.id] : [];
    const removed = targetIds.filter(id => modeNetwork.edges.some(edge => edge.id === id));
    if (!removed.length) return;
    const nextNetwork = deletePathsAndNodes(network, removed, [], { pruneOrphanedPathEndpoints: true });
    if (!commit(nextNetwork)) return;
    const surviving = new Set(nextNetwork.nodes.map(node => node.id));
    setSelectedPathIds([]);
    setSelectedNodeIds(current => current.filter(id => surviving.has(id)));
    setSelection(null);
    announce(`${removed.length} path segment${removed.length === 1 ? "" : "s"} removed from this draft. Undo restores the whole batch.`);
  }
  function removeSelectedBatch() {
    if (!userId || busy) return;
    const pathIds = selectedPathIds.filter(id => modeNetwork.edges.some(edge => edge.id === id));
    const nodeIds = selectedNodeIds.filter(id => id !== network.entryNodeId && network.nodes.some(node => node.id === id));
    if (!pathIds.length && !nodeIds.length) return;
    if (!commit(deletePathsAndNodes(network, pathIds, nodeIds, { pruneOrphanedPathEndpoints: true }))) return;
    setSelectedPathIds([]);
    setSelectedNodeIds([]);
    setSelection(null);
    const parts = [
      pathIds.length ? `${pathIds.length} path segment${pathIds.length === 1 ? "" : "s"}` : "",
      nodeIds.length ? `${nodeIds.length} node${nodeIds.length === 1 ? "" : "s"}` : "",
    ].filter(Boolean);
    announce(`${parts.join(" and ")} removed from this draft. Undo restores the whole batch.`);
  }
  function cleanLooseNodes() {
    if (!userId || busy || !looseNodeIds.length) return;
    const count = looseNodeIds.length;
    try {
      if (!commit(deleteNodes(network, looseNodeIds))) return;
      setSelectedNodeIds([]);
      setSelection(current => current?.kind === "node" && looseNodeIds.includes(current.id) ? null : current);
      announce(`${count} unused loose node${count === 1 ? "" : "s"} removed from this draft. Undo restores them.`);
    } catch (error) { announce(error instanceof Error ? error.message : "Unable to clean loose nodes.", true); }
  }
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (!canEditVersion || event.defaultPrevented || (event.target as HTMLElement)?.closest("input,textarea,select,[contenteditable],dialog,.network-header") || busy || preview || galleryOpen) return;
      if (event.key === "Escape") { setDrawing([]); setSelectedPathIds([]); setSelectedNodeIds([]); setSelection(null); setTool("select"); }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (tool === "remove-path" && (selectedPathIds.length || selectedNodeIds.length)) { event.preventDefault(); removeSelectedBatch(); }
        else if (tool === "select" && selectedNodeIds.length) { event.preventDefault(); removeSelectedNodes(); }
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); undo(event.shiftKey); }
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        if (event.key.toLowerCase() === "v") changeTool("select");
        if (event.key.toLowerCase() === "h") changeTool("pan");
      }
      if (event.key === "Enter" && drawing.length && (tool === "path" || tool === "footprint")) { event.preventDefault(); finishDrawing(); }
    };
    window.addEventListener("keydown",keyboard); return () => window.removeEventListener("keydown",keyboard);
  });

  async function save(asNew = false, name = versionName) {
    if (!asNew && !canEditVersion) { announce("Only the owner and invited collaborators can save this version.", true); return; }
    if (!userId || busy || (archived && !asNew)) return;
    if (drawing.length) { setVersionsError("Finish or cancel the active drawing before saving a version."); announce("Finish or cancel the active drawing before saving.", true); return; }
    if (!name.trim()) { setInspector(true); setInspectorSection("save"); announce("Give this map version a name first.", true); return; }
    if (restore && !window.confirm("A different device recovery copy is available. Replace it with this working map and continue saving?")) return;
    if (restore) setRestore(null);
    setBusy("Saving"); let local = false;
    try { if (key) { localStorage.setItem(key, JSON.stringify(createDeviceDraft(network, { identity: savedIdentity, cloud: cloudSaved, cloudIdentity, mapVersion, versionName: name }, userId))); local=true; } } catch { /* Cloud save can still succeed. */ }
    try {
      const saved = await saveNavigationMapVersion({ id: asNew ? undefined : mapVersion?.id, revision: asNew ? undefined : mapVersion?.revision, name, network });
      if (versionOwner.current !== userId) return;
      setMapVersion(saved); setVersionName(saved.name);
      setVersions(items => [saved, ...items.filter(item => item.id !== saved.id)]);
      setSavedIdentity(identity); setCloudSaved(true); setCloudIdentity(identity); setVersionsError(""); setRestore(null);
      if (asNew) { setOpenedVersionId(saved.id); setShowVersions(false); if (inspectorSection !== "publish") setInspectorSection("edit"); }
      announce(`${saved.name} saved to cloud · revision ${saved.revision}. Visitors keep their current map until publication.`);
      void refreshVersions();
    }
    catch (error) { if (versionOwner.current === userId) { setVersionsError(error instanceof Error ? error.message : "Cloud save failed."); announce(`${local ? "Recovery copy saved on this device; cloud changes are still pending. " : "Work is not saved. Download a backup. "}${error instanceof Error ? error.message : "Cloud save failed."}`,true); } }
    finally { if (versionOwner.current === userId) setBusy(null); }
  }
  async function openCloudNetwork(id = mapVersion?.id) {
    if (!userId || busy) return;
    setInspector(true);
    if (!id) { setShowVersions(true); await refreshVersions(); return; }
    if (restore && !window.confirm("A device recovery copy is available. Open the saved cloud version instead and replace that recovery copy?")) return;
    if (pendingWork && !window.confirm("Open this map version and discard unsaved edits or drawing points? Save as a new version first to keep completed edits.")) return;
    setBusy("Loading");
    try {
      const saved = await getNavigationMapVersion(id);
      if (versionOwner.current !== userId) return;
      const { network: _network, ...metadata } = saved;
      setVersions(items => [metadata, ...items.filter(item => item.id !== saved.id)]);
      if (!canEditBuilderVersion(userId, saved.id, [metadata], saved.id)) { setOpenedVersionId(undefined); setViewVersionId(id); return; }
      const baseline = builderWorkspaceBaseline(saved.network, { cloud: true, mapVersion: saved, versionName: saved.name });
      setNetwork(baseline.network); setSavedIdentity(baseline.saveState.identity); setCloudSaved(baseline.saveState.cloud); setCloudIdentity(baseline.saveState.cloudIdentity ?? ""); setRestore(null);
      setMapVersion(metadata); setVersionName(saved.name); setOpenedVersionId(saved.id); setShowVersions(false); setInspectorSection("edit");
      history.current = { past: [], future: [] }; setHistoryTick(value => value + 1);
      request.current++; setRoute(null); setTarget(""); setStart(""); setSelection(null); setSelectedPathIds([]); setSelectedNodeIds([]); setDrawing([]); setTool("select"); setSnap(null); setVersionsError("");
      announce(`${saved.name} opened for editing. Other versions are unchanged.`);
    } catch (error) { if (versionOwner.current === userId) { setVersionsError(error instanceof Error ? error.message : "Unable to open the saved version."); announce(error instanceof Error ? error.message : "Unable to open the saved version.", true); } }
    finally { if (versionOwner.current === userId) setBusy(null); }
  }
  function recoverDeviceWork() {
    if (!restore || !userId || busy) return;
    if (dirty && !window.confirm("Replace the current working changes with the device recovery copy?")) return;
    setNetwork(restore.network); setSavedIdentity(restore.saveState.identity); setCloudSaved(false); setCloudIdentity(restore.saveState.cloudIdentity ?? "");
    setMapVersion(restore.saveState.mapVersion); setVersionName(restore.saveState.versionName ?? restore.saveState.mapVersion?.name ?? "Recovered map");
    setOpenedVersionId(restore.saveState.mapVersion?.id); setInspectorSection("edit");
    setRestore(null); setShowVersions(false); setSelection(null); setSelectedPathIds([]); setSelectedNodeIds([]); setDrawing([]); setTool("select"); setRoute(null); request.current++;
    history.current = { past: [], future: [] }; setHistoryTick(value => value + 1);
    announce("Device work recovered. Save to cloud to sync it. A newer cloud revision will require saving a separate version.");
  }
  async function duplicateSavedVersion(id: string, name: string) {
    if (!userId || busy) return;
    const selected = versions.find(version => version.id === id);
    if (!selected || selected.archivedAt) return;
    if (!name.trim()) return;
    setBusy("Duplicating saved version");
    try {
      const source = await getNavigationMapVersion(id);
      if (versionOwner.current !== userId) return;
      const copy = await saveNavigationMapVersion({ name, network: source.network });
      if (versionOwner.current !== userId) return;
      setVersions(items => [copy, ...items]); setVersionsError("");
      announce(`${copy.name} created from saved revision ${source.revision}. Open its editor to make changes.`);
      void refreshVersions();
    } catch (error) { if (versionOwner.current === userId) setVersionsError(error instanceof Error ? error.message : "Unable to duplicate this version."); }
    finally { if (versionOwner.current === userId) setBusy(null); }
  }
  async function changeArchiveState(version: NavigationMapVersion, archive: boolean) {
    if (!userId || busy) return;
    if (archive && version.id === mapVersion?.id && (dirty || drawing.length)) { setVersionsError("Save your current edits as a new version, or discard them by reopening the saved version, before archiving this version."); return; }
    if (archive && !window.confirm(`Archive “${version.name}”? It remains recoverable in Archived versions.`)) return;
    setBusy(archive ? "Archiving version" : "Restoring version");
    try {
      const saved = await (archive ? archiveNavigationMapVersion(version) : restoreNavigationMapVersion(version));
      if (versionOwner.current !== userId) return;
      setVersions(items => items.map(item => item.id === saved.id ? { ...item, ...saved } : item)); setVersionsError("");
      announce(`${saved.name} ${archive ? "archived. Restore it to edit again." : "restored. Open its editor to load the latest revision."}`);
      if (mapVersion?.id === saved.id) { setShowVersions(true); setDrawing([]); setTool("select"); }
    } catch (error) { if (versionOwner.current === userId) setVersionsError(error instanceof Error ? error.message : "Unable to update this version."); }
    finally { if (versionOwner.current === userId) setBusy(null); }
  }
  function locateFinding(finding: PublicationFinding) {
    if (finding.targetId) {
      if (network.places.some(place => place.id === finding.targetId)) setSelection({ kind: "place", id: finding.targetId });
      else if (network.edges.some(edge => edge.id === finding.targetId)) setSelection({ kind: "edge", id: finding.targetId });
      else if (network.nodes.some(node => node.id === finding.targetId)) setSelection({ kind: "node", id: finding.targetId });
    }
    if (finding.point) {
      setLocate([...finding.point]);
      setInspector(false);
    } else {
      setInspectorSection("edit");
    }
    announce(finding.message);
  }
  function autoFixPublicationIssues() {
    if (!userId || busy) return;
    const { network: fixed, summary } = repairPublicationIssues(network, externalRestrictedAreas);
    if (summary.totalChanges === 0) {
      announce("No automatic fixes apply to the remaining issues.");
      return;
    }
    if (!commit(fixed)) return;
    setDebouncedNetwork(fixed);
    announce(formatRepairSummary(summary));
  }
  function saveOwnCopy() {
    if (!userId || busy) return;
    setVersionAction({ name: `${versionName.trim() || mapVersion?.name || "Campus map"} copy` });
  }
  async function runRoute(destination = target, originId = selectedStartId) {
    if (!destination || busy) return;
    const origin = routeStarts.find(item => item.id === originId)?.nodeId ?? network.entryNodeId;
    setTarget(destination); setStart(originId);
    const current = ++request.current; setBusy("Calculating route"); setRoute(null);
    try { const result = await calculateNetworkRoute({ network: draftRouteNetwork(network), destinations: [destination], startNode: origin, travelMode, roadblocks: activeRoadblocks });
      if (current === request.current) { setRoute(result); announce(result.status === "already_there" ? "The start is already at this entrance." : `${network.review?.status === "proposed" ? "Proposed draft route" : "Shortest allowed route"}: ${Math.round(result.distanceM)} m. Calculated using Dijkstra.`); }
    } catch (error) { if (current === request.current) announce(error instanceof Error ? error.message : "Route unavailable.",true); }
    finally { setBusy(null); }
  }
  async function activate() {
    if (currentAccess && currentAccess !== "owner") { announce("Only the owner can publish this version.", true); setConfirmLive(false); return; }
    if (busy || !userId) return;
    if (drawing.length) { announce("Finish or cancel the active drawing before publishing.", true); setConfirmLive(false); return; }
    const trimmedName = versionName.trim();
    if (!trimmedName) { announce("Give this map version a name first.", true); setConfirmLive(false); return; }
    const fresh = validatePublication(network, {
      canPublish: !currentAccess || currentAccess === "owner",
      archived,
      newerRevision: Boolean(newerRevision),
      lifecycleReady,
      live: liveNetwork,
      externalRestrictedAreas,
    });
    if (fresh.blocking) {
      announce(fresh.findings.find(finding => finding.severity === "error")?.message ?? "Fix the blocking errors before publishing.", true);
      setConfirmLive(false);
      return;
    }
    const reviewPending = network.review?.status !== "verified";
    if (reviewPending && (!reviewConfirmed || reviewEvidence.trim().length < 12)) {
      announce("Complete the field attestation before publishing.", true);
      return;
    }
    const nextNetwork = reviewPending ? parseNetwork(confirmNetworkReview(network, userId, reviewEvidence)) : network;
    const mustSave = dirty || !cloudSaved || !mapVersion || nextNetwork !== network;
    setBusy("Making network available");
    try {
      let targetVersion = mapVersion;
      if (mustSave) {
        const saved = await saveNavigationMapVersion({ id: mapVersion?.id, revision: mapVersion?.revision, name: trimmedName, network: nextNetwork });
        if (versionOwner.current !== userId) return;
        const nextIdentity = networkContentIdentity(nextNetwork);
        setNetwork(nextNetwork);
        setDebouncedNetwork(nextNetwork);
        setMapVersion(saved);
        setVersionName(saved.name);
        setOpenedVersionId(saved.id);
        setVersions(items => [saved, ...items.filter(item => item.id !== saved.id)]);
        setSavedIdentity(nextIdentity);
        setCloudSaved(true);
        setCloudIdentity(nextIdentity);
        setVersionsError("");
        setRestore(null);
        if (key) {
          try {
            localStorage.setItem(key, JSON.stringify(createDeviceDraft(nextNetwork, { identity: nextIdentity, cloud: true, cloudIdentity: nextIdentity, mapVersion: saved, versionName: saved.name }, userId)));
          } catch { /* Cloud save already succeeded. */ }
        }
        targetVersion = saved;
      }
      if (!targetVersion) throw new Error("Save this map version before publishing.");
      const published = await publishNavigationMapVersion(targetVersion);
      if (versionOwner.current !== userId) return;
      setConfirmLive(false);
      setReviewEvidence("");
      setReviewConfirmed(false);
      setWarningsAck(false);
      setMapVersion(version => version && ({ ...version, publication: { networkId: published.networkId, revision: published.revision, publishedAt: published.publishedAt, active: true } }));
      void refreshVersions();
      window.dispatchEvent(new Event(NETWORK_CHANGED_EVENT));
      announce(`${targetVersion.name} revision ${published.revision} is now the visitor map.`);
    }
    catch (error) { if (versionOwner.current === userId) { announce(error instanceof Error ? error.message : "Unable to publish this version.", true); setConfirmLive(false); } }
    finally { if (versionOwner.current === userId) setBusy(null); }
  }
  async function importFile(file: File | undefined) {
    if (!file) return;
    try { if (file.size>8*1024*1024) throw new Error("Network backups must be 8 MB or smaller."); const parsed = parseNetwork(JSON.parse(await file.text()));
      if (dirty && !window.confirm("Replace the current working network with this backup?")) return;
      if (!commit(parsed)) return;
      setSelection(null); announce("Network backup opened. Test its routes before making it available.");
    } catch (error) { announce(error instanceof Error ? error.message : "Invalid network backup.",true); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([identity],{type:"application/json"})); const link = document.createElement("a");
    link.href=url; link.download="camp-crame-navigation.campnavi-network.json"; link.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
    announce("Network backup downloaded. It includes your private draft and reference image.");
  }
  async function uploadReference(file: File | undefined) {
    if (!file) return;
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>3*1024*1024) { announce("Use a PNG, JPEG, or WebP plan image up to 3 MB.",true); return; }
    const reader = new FileReader(); reader.onerror=() => announce("The plan image could not be read.",true);
    reader.onload=() => {
      const { southWest: sw,northEast: ne }=CAMP_CRAME_CANVAS_BOUNDS;
      if (!commit({ ...network, reference: { image: String(reader.result), opacity:0.65, corners: [[sw[1],ne[0]],[ne[1],ne[0]],[ne[1],sw[0]],[sw[1],sw[0]]] } })) return;
      announce("Plan image added as a private tracing reference. Use Set image corners to align it.");
    }; reader.readAsDataURL(file);
  }

  const saveStatus = archived ? "Archived version" : dirty ? `Unsaved cloud changes${deviceCheckpoint === checkpoint ? " · recovery copy on device" : ""}` : cloudSaved ? `Saved to cloud${mapVersion ? ` · Revision ${mapVersion.revision}` : ""}` : normalizationPending ? "Compatibility update ready to sync" : "Local draft · save to cloud";
  const saveStatusTone: "saved" | "dirty" | "muted" = archived ? "muted" : dirty ? "dirty" : cloudSaved ? "saved" : "muted";
  const handleViewChange = (next: NetworkView) => {
    if (drawing.length) return;
    setView(next);
    if (networkViewOptions(next).tilted) setTool("select");
  };
  const stepBadge = getBuilderStepBadge(tool, selectedPlace);
  const looseNodeIds = useMemo(() => findLooseNodeIds(network), [network]);
  const selectedErasePaths = useMemo(
    () => modeNetwork.edges.filter((edge) => selectedPathIds.includes(edge.id)),
    [modeNetwork.edges, selectedPathIds],
  );
  const selectedEraseMeters = useMemo(
    () => Math.round(selectedErasePaths.reduce((sum, edge) => sum + edgeLength(edge.coordinates), 0)),
    [selectedErasePaths],
  );
  const isCardTool = tool === "remove-path" || tool === "path" || tool === "place" || tool === "entrance" || tool === "footprint";
  const cancelActiveTool = () => {
    setDrawing([]);
    setSelectedPathIds([]);
    setSelectedNodeIds([]);
    setSelection(null);
    setTool("select");
  };
  const travelPicker = <TravelModePicker mode={travelMode} disabled={Boolean(busy) || Boolean(drawing.length)} onChange={mode => {
    request.current++; setTravelMode(mode); setSelection(null); setSelectedPathIds([]); setSelectedNodeIds([]); setRoute(null); setStart(""); setTool("select"); setSnap(null);
    announce(`${mode === "walk" ? "Walking map · pedestrian paths and permitted roads" : "Vehicle map · vehicle roads only"}. Route tests use this network.`);
  }} />;
  if (preview && canEditVersion) return <div className="network-workspace"><div className="network-preview-bar"><button type="button" onClick={() => setPreview(false)}><ArrowLeft size={17} />Return to builder</button><span>{network.review?.status === "proposed" ? "Proposed draft preview · verify access and doorways" : "Draft visitor preview"}</span></div><CivilianNetworkScreen draft={network} initialTravelMode={travelMode} isDarkMode={isDarkMode} demo /></div>;
  return <section className="network-workspace" data-theme={isDarkMode ? "dark" : "light"} aria-label="Camp Crame navigation builder">
    {canEditVersion && <div className="network-builder-editor" hidden={galleryOpen}>
    <NetworkBuilderHeader name={versionName} saveStatus={saveStatus} saveStatusTone={saveStatusTone} travelModePicker={travelPicker} view={view} drawing={Boolean(drawing.length)} canSave={Boolean(userId) && !busy && !drawing.length && !archived} saving={busy === "Saving"}
      showNames={showReferenceNames} showReference={showGoogleReference} referenceTrigger={googleReferenceButton} onExitEditor={exitEditor} exitDisabled={Boolean(busy)}
      onView={handleViewChange}
      onNames={() => setShowReferenceNames(visible => !visible)} onReference={() => { setShowGoogleReference(open => !open); if (!showGoogleReference) setInspector(false); }}
      onPreview={() => { if (drawing.length && !window.confirm("Discard the unfinished drawing and open visitor preview?")) return; setDrawing([]); setSelectedPathIds([]); setSelectedNodeIds([]); setTool("select"); setPreview(true); }} onOpen={() => { setShowVersions(true); void refreshVersions(); }} onSave={() => void save()} onHelp={() => setShowHelp(true)} />
    {(busy || message) && <div className={`network-notice${failure ? " network-error" : ""}`} role={failure ? "alert" : "status"}>
      <span>{busy ? `${busy}…` : message}</span>
      {!busy && <button type="button" className="network-button" aria-label="Dismiss builder message" onClick={() => { setMessage(""); setFailure(false); }}>Dismiss</button>}
    </div>}
    <div className="network-mode-bar network-mode-bar-mobile">{travelPicker}<span>{travelMode === "walk" ? "Walking map · pedestrian routes" : "Vehicle map · roads and vehicle access"} · {modeNetwork.edges.length} paths</span></div>
    {!userId && <p role="status" className="network-notice">{authChecked ? "Sign in as an administrator or map editor to build or test the navigation network." : "Checking administrator access…"}</p>}
    {restore && <div className="network-notice"><span>Device recovery available: {restore.saveState.versionName ?? "Recovered map"}.</span><button type="button" onClick={recoverDeviceWork}>Recover device work</button><button type="button" onClick={() => { if (window.confirm("Discard this device recovery copy? Your saved cloud versions remain available.")) setRestore(null); }}>Discard recovery copy</button></div>}
    {normalizationPending && <p className="network-notice" role="status">This saved map is open without manual edits. Travel permissions were updated locally for compatibility; save to sync them to cloud.</p>}
    {newerRevision && <p className="network-notice" role="status">A newer cloud revision exists. Open it in Manage versions, or save your working changes as a new version.</p>}
    {archived && <p className="network-notice" role="status">This version is archived. Restore and reopen it in Manage versions before editing.</p>}
    <div className="network-body" data-google-reference={showGoogleReference}>
      <div className="network-canvas">
        <nav className="network-tools" data-map-occlusion aria-label="Network drawing tools">
          {BUILDER_TOOL_GROUPS.map((group, groupIndex) => (
            <Fragment key={group.id}>
              {groupIndex > 0 && <span className="network-tool-divider" aria-hidden="true" />}
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={!userId || Boolean(busy) || archived}
                  aria-label={item.ariaLabel}
                  aria-pressed={tool === item.id}
                  data-tone={item.tone}
                  title={item.shortcut ? `${item.label} (${item.shortcut}): ${descriptions[item.id]}` : `${item.label}: ${descriptions[item.id]}`}
                  onClick={() => changeTool(item.id)}
                >
                  <item.icon size={17} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              ))}
            </Fragment>
          ))}
          <span className="network-tool-divider" aria-hidden="true" />
          <button type="button" disabled={!history.current.past.length || Boolean(busy)} onClick={() => undo()} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 size={17} aria-hidden="true" /></button>
          <button type="button" disabled={!history.current.future.length || Boolean(busy)} onClick={() => undo(true)} title="Redo (Ctrl+Shift+Z)" aria-label="Redo"><Redo2 size={17} aria-hidden="true" /></button>
        </nav>
        {mapMounted && <NetworkMap network={modeNetwork} view={view} route={route} drawing={drawing} selection={selection} selectedEdgeIds={tool === "remove-path" ? selectedPathIds : undefined} selectedNodeIds={tool === "remove-path" || tool === "select" ? selectedNodeIds : undefined} looseNodeIds={tool === "remove-path" ? looseNodeIds : undefined} editing={Boolean(userId) && !archived} dark={isDarkMode} locate={locate} interaction={busy || archived ? "busy" : tool} showReferenceNames={showReferenceNames} focusedReferenceId={focusedReferenceId} roadblocks={activeRoadblocks}
        onClick={mapClick} onMoveNode={(id,point) => { if (!userId || busy || tool !== "select") return; try { commit(moveNode(network,id,point)); } catch (error) { announce((error as Error).message,true); } }}
        onDrawPath={points => {
          if (!userId || busy || tool !== "path") return;
          try { if (!commit(addWalkway(network, points, 2, { modes: [travelMode], pathType: travelMode === "vehicle" ? "road" : pathType }))) return; setDrawing([]); setSnap(null); announce("Path drawn. Drag again to add another path, or Undo to restore."); }
          catch (error) { announce(error instanceof Error ? error.message : "Unable to draw this path.", true); }
        }}
        onEraseItems={({ edgeIds, nodeIds }) => {
          if (!userId || busy || tool !== "remove-path") return;
          const validEdgeIds = edgeIds.filter(id => modeNetwork.edges.some(edge => edge.id === id));
          const looseSet = new Set(looseNodeIds);
          const validNodeIds = nodeIds.filter(id => id !== network.entryNodeId && looseSet.has(id));
          if (!validEdgeIds.length && !validNodeIds.length) return;
          if (!commit(deletePathsAndNodes(network, validEdgeIds, validNodeIds, { pruneOrphanedPathEndpoints: true }))) return;
          setSelectedPathIds([]);
          setSelectedNodeIds([]);
          setSelection(null);
          const parts = [
            validEdgeIds.length ? `${validEdgeIds.length} path segment${validEdgeIds.length === 1 ? "" : "s"}` : "",
            validNodeIds.length ? `${validNodeIds.length} loose node${validNodeIds.length === 1 ? "" : "s"}` : "",
          ].filter(Boolean);
          announce(`${parts.join(" and ")} removed from this draft. Undo restores the whole stroke.`);
        }}
        onPointer={(point) => { if (tool !== "path") return; const candidate=closestConnection(modeNetwork,point); setSnap(candidate ? { label: candidate.nodeId ? "Snap to node" : "Attach and split path", point:candidate.point } : null); }} />}
        <div className="network-instruction" data-tool={tool} data-tone={stepBadge.tone} data-layout={isCardTool ? "card" : "bar"} data-map-occlusion>
          {!isCardTool ? <>
            <span className="network-mode-badge">{stepBadge.label}</span>
            <span className="network-instruction-copy">{descriptions[tool]}</span>
            {tool === "select" && (
              <span className="network-instruction-shortcuts" aria-hidden="true"><kbd>V</kbd> Select · <kbd>H</kbd> Pan · <kbd>Ctrl+Z</kbd> Undo</span>
            )}
            {tool !== "select" && tool !== "pan" && (
              <div className="network-instruction-actions">
                <button type="button" onClick={cancelActiveTool}><X size={14} aria-hidden="true" />Cancel</button>
              </div>
            )}
          </> : <>
            <div className="network-step-head">
              <div className="network-step-head-left">
                <span className="network-mode-badge">{stepBadge.label}</span>
                {tool === "remove-path" && (
                  selectedErasePaths.length > 0 && selectedNodeIds.length > 0
                    ? <span className="network-step-chip" data-tone="violet">{selectedErasePaths.length} paths · {selectedNodeIds.length} nodes</span>
                    : selectedErasePaths.length > 0
                      ? <span className="network-step-chip" data-tone="violet">{selectedErasePaths.length} {selectedErasePaths.length === 1 ? "segment" : "segments"} · {selectedEraseMeters} m</span>
                      : selectedNodeIds.length > 0
                        ? <span className="network-step-chip" data-tone="violet">{selectedNodeIds.length} {selectedNodeIds.length === 1 ? "node" : "nodes"} selected</span>
                        : <span className="network-step-meta">Click or drag paths and nodes</span>
                )}
                {tool === "path" && <>
                  <span className="network-snap-pill" data-snapped={Boolean(snap)}>{snap ? snap.label : "Snap ready"}</span>
                  {drawing.length > 0 && <span className="network-step-chip">{drawing.length} {drawing.length === 1 ? "pt" : "pts"}</span>}
                </>}
                {(tool === "place" || tool === "entrance" || tool === "footprint") && (
                  selectedPlace
                    ? <span className="network-step-chip">{selectedPlace.name}{tool === "footprint" && drawing.length > 0 ? ` · ${drawing.length} corners` : ""}</span>
                    : <span className="network-step-meta">Choose or click a building</span>
                )}
              </div>
              <div className="network-step-head-right">
                {tool === "remove-path" && selectedNodeIds.length > 0 && <>
                  <button type="button" className="network-step-danger" disabled={!userId || Boolean(busy)} onClick={selectedErasePaths.length > 0 ? removeSelectedBatch : removeSelectedNodes}>
                    <Trash2 size={14} aria-hidden="true" />
                    {selectedErasePaths.length > 0 ? `Remove all (${selectedErasePaths.length + selectedNodeIds.length})` : `Remove ${selectedNodeIds.length} ${selectedNodeIds.length === 1 ? "node" : "nodes"}`}
                  </button>
                  <button type="button" disabled={Boolean(busy)} onClick={() => { setSelectedNodeIds([]); if (!selectedErasePaths.length) setSelection(null); }}>Clear</button>
                </>}
                {tool === "remove-path" && looseNodeIds.length > 0 && selectedNodeIds.length === 0 && (
                  <button type="button" className="network-step-subtle" disabled={!userId || Boolean(busy)} onClick={cleanLooseNodes}>
                    Clean {looseNodeIds.length} loose {looseNodeIds.length === 1 ? "node" : "nodes"}
                  </button>
                )}
                {(tool === "path" || tool === "footprint") && <>
                  <button type="button" className="network-step-primary" disabled={drawing.length < (tool === "path" ? 2 : 3)} onClick={finishDrawing}><Check size={14} aria-hidden="true" />Finish {tool === "path" ? "path" : "outline"}</button>
                  <button type="button" disabled={!drawing.length} onClick={() => setDrawing((points) => points.slice(0,-1))}>Undo point</button>
                </>}
                <button type="button" className="network-step-dismiss" onClick={cancelActiveTool}><X size={14} aria-hidden="true" />{tool === "remove-path" ? "Done" : "Cancel"}</button>
              </div>
            </div>
            <div className="network-step-body">
              {(tool === "place" || tool === "entrance" || tool === "footprint") && (
                <NetworkBuildingToolControls tool={tool} places={network.places} selectedPlace={selectedPlace} disabled={!userId || Boolean(busy) || Boolean(drawing.length)} onSelect={chooseBuilding} onAdd={() => addBuilding()} onPlace={() => changeTool("place")} />
              )}
              {tool === "path" && (
                <div className="network-step-draw-row">
                  {travelMode === "walk" && (
                    <label className="network-path-type-picker">
                      <span>Type</span>
                      <select aria-label="New pedestrian path type" value={pathType} disabled={Boolean(drawing.length)} onChange={event => setPathType(event.currentTarget.value as PathType)}>
                        <option value="footway">Footway / sidewalk</option>
                        <option value="crossing">Crossing</option>
                        <option value="steps">Steps</option>
                        <option value="road">Shared road</option>
                      </select>
                    </label>
                  )}
                  <NetworkPathControls mode="draw" paths={modeNetwork.edges} selectedPath={selectedEdge} selectedPaths={selectedErasePaths} disabled={!userId || Boolean(busy)} onModeChange={(mode) => changeTool(mode === "draw" ? "path" : "remove-path")} onSelectPath={selectExistingPath} onRemove={removeSelectedPaths} onClearSelection={() => { setSelectedPathIds([]); setSelection(null); }} />
                </div>
              )}
              {tool === "remove-path" && (
                <NetworkPathControls mode="remove" paths={modeNetwork.edges} selectedPath={selectedEdge} selectedPaths={selectedErasePaths} disabled={!userId || Boolean(busy)} onModeChange={(mode) => changeTool(mode === "draw" ? "path" : "remove-path")} onSelectPath={selectExistingPath} onRemove={removeSelectedPaths} onClearSelection={() => { setSelectedPathIds([]); setSelection(selectedNodeIds.length ? { kind: "node", id: selectedNodeIds[selectedNodeIds.length - 1] } : null); }} />
              )}
            </div>
          </>}
        </div>
        <div className="network-canvas-camera" data-map-occlusion>
          <div className="network-canvas-view-dock">
            <NetworkViewPicker view={view} mapLabel="2D" disabled={Boolean(drawing.length)} onChange={handleViewChange} />
          </div>
          <button type="button" className="network-inspector-toggle" aria-expanded={inspector} onClick={() => setInspector((open) => !open)}>{inspector ? "Hide details" : "Map details"}</button>
        </div>
      </div>
      {showGoogleReference && <GoogleMapsReferencePanel onClose={() => { setShowGoogleReference(false); googleReferenceButton.current?.focus(); }} />}
      {inspector && <aside ref={inspectorPanel} className="network-inspector" aria-label="Network details"><div className="network-inspector-header">
          <div className="network-inspector-title"><h3>Map details</h3><button type="button" className="network-icon" aria-label="Close details" onClick={() => setInspector(false)}><X size={18} /></button></div>
          <p className="network-inspector-map-name">{currentVersion?.name}</p>
          <NetworkInspectorNavigation section={inspectorSection} onChange={setInspectorSection} />
        </div>
        <div id="network-inspector-edit" className="network-inspector-panel" hidden={inspectorSection !== "edit"}>
        <p className="network-inspector-intro">Select a building or path on the map to change its details. Use the drawing tools to add one.</p>
        {selectedPlace && <section className="network-section"><h3>{selectedPlace.name}</h3><PlaceDetails key={selectedPlace.id} place={selectedPlace} onApply={(place) => commit({ ...network,places:network.places.map((item) => item.id===place.id ? place : item) })} />
          <div className="network-action-row"><button type="button" className="network-button" disabled={Boolean(busy) || (!userId && network.review?.status !== "proposed") || !selectedPlace.point || selectedPlace.access !== "public"} onClick={() => void runRoute(selectedPlace.id, "")}><Route size={15} />Show route from Gate 2</button><button type="button" className="network-button" disabled={!userId} onClick={() => changeTool("place")}><MapPin size={15} />{selectedPlace.point ? "Move building pin" : "Place on map"}</button><button type="button" className="network-button" disabled={!userId || !selectedPlace.point} onClick={() => changeTool("entrance")}><DoorOpen size={15} />Add entrance</button><button type="button" className="network-button" disabled={!userId || !selectedPlace.point} onClick={() => changeTool("footprint")}>Trace footprint</button></div>
          {network.entrances.filter((item) => item.placeId===selectedPlace.id).map((entrance) => <div key={entrance.id} className="network-entrance"><p>{travelModes(entrance).includes("vehicle") ? travelModes(entrance).includes("walk") ? "Walking and vehicle access" : "Vehicle access / drop-off" : "Pedestrian entrance"}</p>{(["walk", "vehicle"] as TravelMode[]).map(mode => <label key={mode} className="network-check"><input type="checkbox" checked={travelModes(entrance).includes(mode)} disabled={travelModes(entrance).length === 1 && travelModes(entrance).includes(mode)} onChange={event => updateEntranceMode(entrance.id, mode, event.currentTarget.checked)} />{mode === "walk" ? "Walking access" : "Vehicle access / drop-off"}</label>)}<button type="button" onClick={() => { setSelection({kind:"node",id:entrance.nodeId}); setLocate([...network.nodes.find((node) => node.id===entrance.nodeId)!.point]); }}>{entrance.name}</button>{network.review?.status === "proposed" && selectedPlace.point && <p className="network-muted">{Math.round(distanceMeters(selectedPlace.point, network.nodes.find((node) => node.id===entrance.nodeId)!.point))} m from facility reference. Verify the physical doorway and its connection.</p>}<label><input type="checkbox" checked={entrance.approved} onChange={(event) => commit({...network,entrances:network.entrances.map((item) => item.id===entrance.id ? {...item,approved:event.target.checked} : item)})} />{network.review?.status === "proposed" ? "Include in draft route tests" : "Approved"}</label></div>)}
        </section>}
        {selectedEdge && <section className="network-section network-form"><h3>Selected path · {Math.round(edgeLength(selectedEdge.coordinates))} m</h3>{selectedEdge.name && <p className="network-muted">{selectedEdge.name}</p>}{selectedEdge.sourceUrl && <a href={selectedEdge.sourceUrl} target="_blank" rel="noopener noreferrer">View source map geometry</a>}<label>Visitor access<select value={selectedEdge.access} onChange={(event) => commit({...network,edges:network.edges.map((edge) => edge.id===selectedEdge.id ? {...edge,access:event.target.value as typeof edge.access} : edge)})}><option value="public">Public visitor access</option><option value="personnel">Personnel only</option><option value="restricted">Restricted</option></select></label><label>Walking direction<select value={selectedEdge.direction} onChange={(event) => commit({...network,edges:network.edges.map((edge) => edge.id===selectedEdge.id ? {...edge,direction:event.target.value as typeof edge.direction} : edge)})}><option value="both">Both ways</option><option value="forward">Start to end only</option><option value="reverse">End to start only</option></select></label><label className="network-check"><input type="checkbox" checked={selectedEdge.open} onChange={(event) => commit({...network,edges:network.edges.map((edge) => edge.id===selectedEdge.id ? {...edge,open:event.target.checked} : edge)})} />Open for routing</label><p className="network-muted">Start: {selectedEdge.source.slice(0,8)} · End: {selectedEdge.target.slice(0,8)}</p></section>}
        {selectedEdge && <section className="network-section"><NetworkTravelPermissions path={selectedEdge} onChange={path => commit({ ...network, edges: network.edges.map(edge => edge.id === path.id ? path : edge) })} /></section>}
        {selectedNodeIds.length > 1 ? (
          <section className="network-section">
            <h3>{selectedNodeIds.length} network nodes selected</h3>
            <p className="network-muted">Shift+click nodes on the map to add or remove them, or press Delete to remove all selected nodes and any connected paths.</p>
            <div className="network-action-row">
              <button type="button" className="network-button danger" disabled={!userId || Boolean(busy)} onClick={removeSelectedNodes}><Trash2 size={15} />Delete {selectedNodeIds.length} selected nodes</button>
              <button type="button" className="network-button" disabled={Boolean(busy)} onClick={() => { setSelectedNodeIds([]); setSelection(null); }}>Clear selection</button>
            </div>
          </section>
        ) : selectedNode && (
          <section className="network-section">
            <h3>{selectedNode.id===network.entryNodeId ? "Gate 2" : "Selected network node"}</h3>
            <p className="network-muted">{selectedNode.point[1].toFixed(6)}, {selectedNode.point[0].toFixed(6)}</p>
            <button type="button" className="network-button" onClick={() => changeTool("move")}>Move node and connected paths</button>
            <p className="network-muted">Tip: Shift+click more nodes to select multiple, or use Erase to remove nodes in bulk.</p>
          </section>
        )}
        {selection && selectedNodeIds.length <= 1 && <button type="button" className="network-button danger" disabled={!userId || Boolean(busy) || selection.id===network.entryNodeId} onClick={removeSelected}><Trash2 size={15} />{selection.kind === "edge" ? "Remove selected path" : `Delete selected ${selection.kind}`}</button>}
        <label className="network-search"><Search size={17} /><input aria-label="Search buildings" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search facility, building, or code" /></label>
        <h3 className="network-inventory-heading">Buildings on this map</h3>
        <button type="button" className="network-button network-add" disabled={!userId || Boolean(busy)} onClick={() => addBuilding()}><Plus size={16} />Add building</button>
        <div className="network-inventory">{places.length ? places.map((place) => {
          const entries=network.entrances.filter((item) => item.placeId===place.id && item.approved), connected=entries.some((item) => reachable.has(item.nodeId));
          return <button key={place.id} type="button" aria-pressed={selection?.kind==="place" && selection.id===place.id} onClick={() => chooseBuilding(place.id)}><Building2 size={18} /><span><strong>{place.code || place.name}</strong><small>{place.code ? place.name : place.access}</small></span><em className={connected ? "connected" : ""}>{!place.point ? "Unplaced" : place.access!=="public" ? "Private" : connected ? "Connected" : "Needs path"}</em></button>;
        }) : <p className="network-muted">No authored buildings match this search.</p>}</div>
        <details className="network-section"><summary>Find a campus reference</summary>
        <ReferenceFacilityList facilities={referenceFacilities} total={REFERENCE_BUILDING_LABELS.length} selectedId={focusedReferenceId} onLocate={(facility) => {
          setShowReferenceNames(true); setFocusedReferenceId(facility.id); setLocate([...facility.point]); setInspector(false);
          announce(`${facility.name} located on the map.`);
        }} />
        </details>
        <section className="network-section network-form"><h3>Test a route</h3><p className="network-muted">Routes follow only paths and entrances allowed for the selected travel mode.</p>
          <label>Start<select value={selectedStartId} onChange={(event) => { setStart(event.target.value); invalidate(); }}><option value="">Gate 2</option>{routeStarts.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          <label>Destination<select value={target} onChange={(event) => { setTarget(event.target.value); invalidate(); }}><option value="">Choose a building</option>{network.places.filter((place) => place.point && place.access==="public").map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}</select></label>
          <button type="button" className="network-button primary" disabled={(!userId && network.review?.status !== "proposed") || !target || Boolean(busy)} onClick={() => void runRoute()}><Route size={16} />{busy==="Calculating route" ? "Calculating…" : "Find shortest route"}</button>
          {route && <p className="network-route-result">{route.status==="already_there" ? "Already at this entrance" : `${Math.round(route.distanceM)} m · ${route.edgeIds.length} path segments`}</p>}
        </section>
        <details className="network-section"><summary>Network connections · {issues.filter((issue) => issue.kind==="error").length} issues</summary><div className="network-issues">{issues.length ? issues.map((issue,index) => <button key={`${issue.id}-${index}`} type="button" onClick={() => { const place=network.places.find((item) => item.id===issue.id); if (place) { setSelection({kind:"place",id:place.id}); if(place.point)setLocate([...place.point]); } }}><span className={issue.kind}>{issue.kind==="error" ? "Needs connection" : "Review"}</span>{issue.message}</button>) : <p>Every placed public building has a route from Gate 2.</p>}</div></details>
        <details className="network-section network-form"><summary>Layout reference & backups</summary><a className="network-button" href={CAMP_GOOGLE_MAPS_REFERENCE} target="_blank" rel="noopener noreferrer">Open Google Maps reference</a><label className="network-button"><Upload size={16} />Add plan image<input type="file" accept="image/png,image/jpeg,image/webp" disabled={!userId || Boolean(busy)} onChange={(event) => { void uploadReference(event.target.files?.[0]); event.target.value=""; }} /></label>
          {network.reference && <><label>Plan opacity<input type="range" min="0" max="1" step="0.05" value={network.reference.opacity} onChange={(event) => commit({...network,reference:{...network.reference!,opacity:Number(event.target.value)}})} /></label><button type="button" className="network-button" onClick={() => changeTool("align")}>Set image corners</button><button type="button" className="network-button" onClick={() => { const {reference: _removed,...rest}=network; commit(rest); }}>Remove reference</button><p className="network-muted">Private tracing reference. Visitor maps use the buildings and paths you draw.</p></>}
          <button type="button" className="network-button" onClick={download} disabled={!userId}><Download size={16} />Download network backup</button><label className="network-button"><Upload size={16} />Open network backup<input type="file" accept="application/json,.campnavi-network.json" disabled={!userId} onChange={(event) => { void importFile(event.target.files?.[0]); event.target.value=""; }} /></label>
        </details>
        </div>
        <div id="network-inspector-save" className="network-inspector-panel" hidden={inspectorSection !== "save"}>
        <NetworkVersionsPanel versions={versions} current={currentVersion} name={versionName} loading={versionsLoading} error={versionsError} disabled={!userId || Boolean(busy) || Boolean(drawing.length)} dirty={dirty} cloudSaved={cloudSaved} onSave={() => void save()} onName={setVersionName} onCopy={() => void save(true)} onManage={() => { setShowVersions(true); void refreshVersions(); }} />
        {!versionsLoading && mapVersion && !lifecycleReady && <p className="network-notice" role="status">Archive and publication controls need administrator setup. Saved draft editing remains available.</p>}
        </div>
        <div id="network-inspector-publish" className="network-inspector-panel" hidden={inspectorSection !== "publish"}>
        <NetworkPublicationPanel version={currentVersion && { ...currentVersion, access: currentAccess }} publication={publication} validation={validation} dirty={dirty} busy={!userId || Boolean(busy)} fixableCount={repairPreview.summary.totalChanges} onLocate={locateFinding} onAutoFix={autoFixPublicationIssues} onSaveCopy={saveOwnCopy} onPublish={() => { setReviewEvidence(""); setReviewConfirmed(false); setWarningsAck(false); setConfirmLive(true); }} />
        <NetworkReviewPanel network={network} onLoad={() => {
          try { const next = mergeCrameCampusNetwork(network); if (!commit(next)) return; setTarget(next.places.find((place) => place.code === "Hospital")?.id ?? ""); setSelection(null); setQuery(""); announce("Campus paths added. Choose a facility and Find shortest route. Verify proposed access points before publication."); } catch (error) { announce((error as Error).message, true); }
        }} onInspect={(point) => { setLocate([...point]); setInspector(false); }} />
        </div>
      </aside>}
    </div>
    </div>}
    {confirmExit && canEditVersion && <NetworkBuilderExitDialog unfinishedDrawing={drawing.length > 0} onStay={() => setConfirmExit(false)} onExit={leaveEditor} />}
    {galleryOpen && <NetworkVersionGallery versions={versions} currentId={canEditVersion ? mapVersion?.id : undefined} loading={!authChecked || versionsLoading} error={versionsError} disabled={!userId || Boolean(busy)} canClose={canEditVersion} recovery={restore ? { name: restore.saveState.versionName ?? "Recovered map", updatedAt: restore.updatedAt } : undefined} onRecover={recoverDeviceWork} onClose={() => { if (canEditVersion) setShowVersions(false); }} onRefresh={() => void refreshVersions()} onOpenSimulator={onOpenSimulator} onOpen={id => void openCloudNetwork(id)} onView={setViewVersionId} onCollaborators={setCollaboratorVersion} onDuplicate={id => setVersionAction({ sourceId: id, name: `${versions.find(version => version.id === id)?.name ?? "Saved map"} copy` })} onArchive={lifecycleReady ? version => void changeArchiveState(version, true) : undefined} onRestore={lifecycleReady ? version => void changeArchiveState(version, false) : undefined} onNew={() => setVersionAction({ name: `${mapVersion?.name ?? "Campus map"} copy` })} />}
    {viewVersionId && <NetworkVersionViewer id={viewVersionId} dark={isDarkMode} onClose={() => { setViewVersionId(null); void refreshVersions(); }} />}
    {collaboratorVersion && <NetworkVersionCollaborators version={collaboratorVersion} onClose={() => { setCollaboratorVersion(null); void refreshVersions(); }} />}
    {versionAction && <NetworkVersionNameDialog name={versionAction.name} source={versionAction.sourceId ? "Create an independent copy of the selected saved version. Unsaved editor changes are excluded." : "Create a separate version from your current working map."} onName={name => setVersionAction(action => action && ({ ...action, name }))} onClose={() => setVersionAction(null)} onCreate={() => {
      const action = versionAction; setVersionAction(null);
      if (action.sourceId) void duplicateSavedVersion(action.sourceId, action.name); else void save(true, action.name);
    }} />}
    <dialog ref={dialog} className="network-dialog network-dialog-wide" onCancel={() => { setShowHelp(false); setConfirmLive(false); }}>
      <div className="network-dialog-head">
        <span className="network-dialog-icon" data-tone="teal" aria-hidden="true">
          {confirmLive ? <Globe size={18} /> : <CircleHelp size={18} />}
        </span>
        <div className="network-dialog-title-group">
          <h3>{confirmLive ? (mapVersion ? `Publish ${versionName.trim() || mapVersion.name}?` : `Save and publish ${versionName.trim() || "this map"}?`) : "Build a connected navigation map"}</h3>
          <p className="network-dialog-subtitle">{confirmLive ? "Make this verified map live for Camp Crame visitors." : "Workflow guide and editor shortcuts for Camp Crame routing."}</p>
        </div>
        <button type="button" className="network-dialog-close" disabled={Boolean(busy)} aria-label="Close dialog" onClick={() => { setShowHelp(false); setConfirmLive(false); }}><X size={16} /></button>
      </div>
      <div className="network-dialog-body">
        {confirmLive ? <>
          <p>Publishing replaces the live map visitors use. Private tracing images and non-public features stay excluded.</p>
          {needsAutoSave && <p className="network-dialog-callout">Current draft changes will be saved to the cloud automatically before publishing.</p>}
          {publishWarnings.length > 0 && (
            <label className="network-dialog-check">
              <input type="checkbox" checked={warningsAck} onChange={event => setWarningsAck(event.currentTarget.checked)} />
              <span>I reviewed the {publishWarnings.length} {publishWarnings.length === 1 ? "warning" : "warnings"} and still want to publish.</span>
            </label>
          )}
          {needsReview && (
            <div className="network-dialog-attestation">
              <label className="network-dialog-field">
                Field check or authorized source
                <textarea
                  value={reviewEvidence}
                  onChange={event => setReviewEvidence(event.currentTarget.value)}
                  maxLength={4000}
                  placeholder="Describe your physical check or authorized source (at least 12 characters)…"
                />
              </label>
              <label className="network-dialog-check">
                <input type="checkbox" checked={reviewConfirmed} onChange={event => setReviewConfirmed(event.currentTarget.checked)} />
                <span>I verified pedestrian paths, crossings, vehicle roads and directions, drop-off points, doorways, visitor permissions, and restricted areas in this draft.</span>
              </label>
            </div>
          )}
        </> : <>
          <div className="network-help-grid">
            <div className="network-help-item"><strong>Buildings &amp; entrances</strong><span>Place a building pin, then mark its public doorway so routes terminate safely.</span></div>
            <div className="network-help-item"><strong>Draw &amp; erase paths</strong><span>Use Draw from Gate 2 and Erase to clean or batch-remove segments. Attach ends to split paths.</span></div>
            <div className="network-help-item"><strong>Junctions</strong><span>Connect crossing paths with Junction so visitor routes can turn between them.</span></div>
            <div className="network-help-item"><strong>Outlines &amp; 3D</strong><span>Outline traces a building’s 2D footprint and illustrative 3D volume; add entrances separately.</span></div>
          </div>
          <div className="network-help-shortcuts"><kbd>V</kbd> Select · <kbd>H</kbd> Pan · <kbd>Enter</kbd> Finish · <kbd>Esc</kbd> Cancel · <kbd>Ctrl+Z</kbd> Undo</div>
        </>}
      </div>
      <div className="network-dialog-footer">
        <button type="button" className="network-button" disabled={Boolean(busy)} onClick={() => { setShowHelp(false); setConfirmLive(false); }}>Close</button>
        {confirmLive && <button type="button" className="network-button primary" disabled={!canConfirmPublish} onClick={() => void activate()}>Make available</button>}
      </div>
    </dialog>
  </section>;
}
