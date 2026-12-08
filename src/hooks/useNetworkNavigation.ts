import { useEffect, useMemo, useRef, useState } from "react";
import { calculateNetworkRoute, type RpcClient } from "../lib/navigationNetwork";
import { createNavigationNetwork, edgeLength, publicNetwork, searchPlaces } from "../features/network/graph";
import type { Coordinate, NavigationNetwork, NetworkRoute, NetworkSelection, NetworkView, TravelMode } from "../features/network/types";
import { networkForTravelMode } from "../features/network/travelMode";
import { useNavigationNetwork, type LiveNavigationNetwork } from "./useNavigationNetwork";
import { useScreenWakeLock } from "./useScreenWakeLock";
import { useDeviceGeolocation } from "./useDeviceGeolocation";
import { useNetworkGuidance } from "./useNetworkGuidance";
import { canDisplayNetworkPosition, createNetworkManeuvers, type GuidanceMode, type NetworkFix } from "../features/navigation/networkGuidance";
import { resolveDeviceRouteOrigin, type RouteOrigin } from "../features/navigation/routeOrigin";
import { draftRouteNetwork } from "../features/network/networkReview";
import { remainingNetworkRouteStops } from "../features/navigation/networkItinerary";
import { resolveNetworkDestination } from "../features/network/establishedMap";
import { buildRoadblockAdvisory } from "../features/navigation/civilianOperations";
import { useCampusMapOperations } from "./useCampusMapOperations";
import { avoidRoadblocks, isRoadblockActiveAt } from "../features/network/roadblockRouting";
import { defaultNetworkView } from "../features/network/viewMode";

export interface NetworkNavigationOptions {
  routePlanningEnabled?: boolean;
  initialTravelMode?: TravelMode;
  draft?: NavigationNetwork; live?: LiveNavigationNetwork; client?: RpcClient;
  position?: NetworkFix; positionManaged?: boolean; positionError?: string | null; onRequestPosition?: () => void;
  initialDestinationKey?: string; initialDestinationName?: string; active?: boolean;
  guidanceMode?: GuidanceMode;
}

/** Route and GPS state are shared; each audience owns its screen and map presentation. */
export function useNetworkNavigation({ draft, live, client, position, positionManaged = false, positionError, onRequestPosition, initialDestinationKey, initialDestinationName, initialTravelMode = "walk", active = true, routePlanningEnabled = true, guidanceMode: requestedGuidanceMode = "operational" }: NetworkNavigationOptions) {
  const guidanceMode: GuidanceMode = requestedGuidanceMode === "simulation" ? "simulation" : "operational";
  const loaded = useNavigationNetwork(!draft && !live, client), source = live ?? loaded;
  const operations = useCampusMapOperations(guidanceMode !== "simulation");
  const activeClosures = operations.roadblocks.filter(block => isRoadblockActiveAt(block, operations.now));
  const closureKey = JSON.stringify(activeClosures);
  const [travelMode, setTravelMode] = useState<TravelMode>(initialTravelMode);
  const network = useMemo(() => avoidRoadblocks(networkForTravelMode(draft ? publicNetwork(draftRouteNetwork(draft)) : publicNetwork(source.value?.network ?? createNavigationNetwork()), travelMode), activeClosures, operations.now),[draft,source.value,travelMode,closureKey]);
  const mapNetwork = useMemo(() => draft?.review ? { ...network, review: draft.review } : network, [network, draft?.review]);
  const [view,setView] = useState<NetworkView>(() => defaultNetworkView("civilian")), [query,setQuery] = useState(""), [selected,setSelected] = useState<string | null>(null);
  const mapSelection = useMemo<NetworkSelection>(() => selected ? { kind: "place", id: selected } : null, [selected]);
  const [plan,setPlan] = useState<string[]>([]), [route,setRoute] = useState<NetworkRoute | null>(null);
  const [busy,setBusy] = useState(false), [error,setError] = useState<string | null>(null), [locate,setLocate] = useState<Coordinate | null>(null);
  const gpsMode = true;
  const [gpsOrigin,setGpsOrigin] = useState<RouteOrigin | null>(null);
  const [routeRevision, setRouteRevision] = useState(0);
  const gate = network.nodes.find((node) => node.id === network.entryNodeId)!;
  const ownedPosition = useDeviceGeolocation({ initialPosition: [gate.point[1], gate.point[0]], autoStart: gpsMode && !positionManaged });
  const sharedFix = useRef<NetworkFix | null>(null);
  const observation = position ?? (!positionManaged && ownedPosition.source === "device" ? { point: [ownedPosition.position[1], ownedPosition.position[0]] as Coordinate, accuracy: ownedPosition.accuracy, updatedAt: ownedPosition.lastUpdatedAt } : null);
  if (observation && (observation.updatedAt ?? 0) >= (sharedFix.current?.updatedAt ?? 0)) sharedFix.current = observation;
  const raw = sharedFix.current;
  const fix = useMemo(() => raw ? { ...raw, point: [...raw.point] as Coordinate } : null, [raw?.point[0], raw?.point[1], raw?.accuracy, raw?.updatedAt, raw?.source]);
  const { progress, quality: observedQuality } = useNetworkGuidance(network, route, fix, gpsMode && active, guidanceMode);
  useScreenWakeLock(active && gpsMode && Boolean(route) && !progress.arrived);
  const locationError = positionManaged ? positionError : ownedPosition.error;
  const quality = locationError ? "waiting" : observedQuality;
  const pendingLocation = useRef(false);
  const pendingLocate = useRef(true);
  const lastRerouteFix = useRef<number | null>(null);
  const closureAdvisory = useMemo(() => buildRoadblockAdvisory(operations.roadblocks, route?.coordinates.map(([lng,lat]) => [lat,lng]) ?? [], operations.now), [operations.roadblocks, operations.now, route]);
  const names = useMemo(() => Object.fromEntries(network.places.map((place) => [place.id, place.name])), [network]);
  const maneuvers = useMemo(() => route ? createNetworkManeuvers(route, names, network.edges) : [], [route, names, network.edges]);
  const nextManeuver = maneuvers.find((step) => step.kind !== "start" && step.offsetM >= progress.offsetM - 3);
  const routeLength = route ? edgeLength(route.coordinates) : 0;
  useEffect(() => {
    if (!gpsMode || !fix || locationError) return;
    if (pendingLocate.current && canDisplayNetworkPosition(fix, Date.now(), guidanceMode)) {
      pendingLocate.current = false;
      setLocate([...fix.point]);
    }
    if (!canDisplayNetworkPosition(fix, Date.now(), guidanceMode)) return;
    if (!gpsOrigin || pendingLocation.current || !active) {
      const origin = resolveDeviceRouteOrigin(network, fix, Date.now(), guidanceMode);
      if (!origin) { setGpsOrigin(null); setError(travelMode === "vehicle" ? "Your GPS location cannot be matched to a permitted vehicle road. Move to a mapped road and retry." : "Your GPS location cannot be matched to a single open walkway. Move to an open area and retry."); return; }
      pendingLocation.current = false;
      if (!gpsOrigin || origin.estimated !== gpsOrigin.estimated || origin.edgeId !== gpsOrigin.edgeId || edgeLength([origin.point, gpsOrigin.point]) > 8) setGpsOrigin(origin);
    }
  }, [gpsMode, gpsOrigin, fix, network, locationError, guidanceMode, active, routeRevision, plan]);
  useEffect(() => {
    if (!route || !progress.reroutePoint || !fix || lastRerouteFix.current === fix.updatedAt) return;
    lastRerouteFix.current = fix.updatedAt;
    setPlan(remainingNetworkRouteStops(route, progress.offsetM));
    setGpsOrigin(resolveDeviceRouteOrigin(network, { ...fix, point: progress.reroutePoint }, Date.now(), guidanceMode));
  }, [route, progress.reroutePoint, progress.offsetM, fix]);
  const request = useRef(0), mounted = useRef(true), initialized = useRef(false);
  const previousClosures = useRef(closureKey);
  useEffect(() => {
    if (previousClosures.current === closureKey) return;
    previousClosures.current = closureKey; request.current++;
    if (active && route) setPlan(remainingNetworkRouteStops(route, progress.offsetM));
    setRoute(null); setResolvedRouteInputs(null); setGpsOrigin(null); pendingLocation.current = true;
  }, [closureKey]);
  const results = useMemo(() => searchPlaces(network,query,true),[network,query]);
  const selectedPlace = network.places.find((place) => place.id===selected);
  const selectedCongestion = selectedPlace && (operations.congestion[selectedPlace.code.toLocaleLowerCase()] ?? operations.congestion[selectedPlace.name.toLocaleLowerCase()]);
  const networkKey = useMemo(() => `${travelMode}:${source.value?.networkId ?? "draft"}:${JSON.stringify(network)}`, [network, source.value?.networkId, travelMode]);
  const planKey = JSON.stringify(plan);
  const previousRouteInputs = useRef("");
  const [resolvedRouteInputs, setResolvedRouteInputs] = useState<string | null>(null);
  const routeInputs = `${networkKey}:${planKey}:${JSON.stringify(gpsOrigin)}:${routeRevision}`;
  const routeCurrent = Boolean(routePlanningEnabled && route && resolvedRouteInputs === routeInputs && !busy && !error);
  const available = Boolean(draft || source.value);
  const missingCheckIn = available && initialDestinationKey && !selected && !resolveNetworkDestination(network, initialDestinationKey, initialDestinationName);
  useEffect(() => { mounted.current=true; return () => { mounted.current=false; request.current++; }; },[]);
  useEffect(() => {
    if (initialized.current || !available || !initialDestinationKey) return;
    initialized.current=true;
    const id = resolveNetworkDestination(network, initialDestinationKey, initialDestinationName);
    const place = network.places.find((place) => place.id === id);
    if(place) {setSelected(place.id);setPlan([place.id]);}
  },[network,available,initialDestinationKey,initialDestinationName]);
  useEffect(() => {
    const current=++request.current;
    const inputs = routeInputs;
    if (previousRouteInputs.current !== inputs) { setRoute(null); previousRouteInputs.current = inputs; }
    if (!routePlanningEnabled || !plan.length || !available) { setRoute(null); setError(null); setBusy(false); return; }
    if (plan.some((id) => id!=="@gate" && !network.places.some((place) => place.id===id))) { setError("A planned destination is no longer available. Choose your destinations again."); setBusy(false); return; }
    if (!gpsOrigin) { setBusy(false); return; }
    setError(null);
    if (gpsMode && (locationError || !canDisplayNetworkPosition(fix, Date.now(), guidanceMode))) { pendingLocation.current = true; setError("A fresh GPS location is required. Allow location access, then retry."); setBusy(false); return; }
    setBusy(true);
    void calculateNetworkRoute({ destinations:plan, travelMode, ...(draft ? {network} : {networkId:source.value?.networkId, network:source.value?.network}), startPoint:gpsOrigin.point }, draft ? undefined : client)
      .then((result) => {if(current===request.current && mounted.current) { setRoute(result); setResolvedRouteInputs(inputs); }})
      .catch((error) => {if(current===request.current && mounted.current)setError(error instanceof Error ? error.message : "Route unavailable.");})
      .finally(() => {if(current===request.current && mounted.current)setBusy(false);});
    return () => {request.current++;};
  },[networkKey,planKey,gpsOrigin,gpsMode,routeRevision,client,guidanceMode,travelMode,routePlanningEnabled]);

  function useGps() {
    // Invalidate the previous request immediately; an old GPS result
    // must never satisfy a new live-guidance start while location is pending.
    request.current++; setRoute(null); setResolvedRouteInputs(null); setBusy(false);
    setRouteRevision(value => value + 1);
    setError(null); pendingLocation.current = true; setGpsOrigin(null);
    pendingLocate.current = true;
    if (!locationError && canDisplayNetworkPosition(fix, Date.now(), guidanceMode)) {
      pendingLocate.current = false;
      setLocate([...fix.point]);
    }
    if (positionManaged) onRequestPosition?.();
    else ownedPosition.startTracking();
  }
  function clear() {request.current++;setPlan([]);setRoute(null);setSelected(null);setError(null);setBusy(false);setGpsOrigin(null);}
  const selectedEntrances = network.entrances.filter((entrance) => entrance.placeId===selected);
  function changeTravelMode(mode: TravelMode) {
    if (mode === travelMode) return;
    request.current++; setRoute(null); setResolvedRouteInputs(null); setBusy(false); setError(null); setGpsOrigin(null);
    pendingLocation.current = true; lastRerouteFix.current = null; setTravelMode(mode);
  }
  return { source, network, mapNetwork, view, setView, travelMode, changeTravelMode, query, setQuery, selected, setSelected, mapSelection, plan, setPlan,
    route, routeCurrent, busy, error, locate, setLocate, gpsMode, routeOrigin: gpsOrigin, quality, fix, progress, maneuvers, nextManeuver, routeLength, guidanceMode,
    available, results, selectedPlace, selectedEntrances, closureAdvisory, selectedCongestion, missingCheckIn, operationalNotice: operations.roadblockError,
    ownedPosition, locationError, useGps, clear,
    retryRoute: () => setRouteRevision((value) => value + 1) };
}
