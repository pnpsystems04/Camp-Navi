import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CivilianNavigationView, { type CivilianPanel, type SessionNotice } from "./CivilianNavigationView";
import EndRouteConfirmationDialog from "../EndRouteConfirmationDialog";
import { useNetworkNavigation, type NetworkNavigationOptions } from "../../hooks/useNetworkNavigation";
import { civilianCategories, civilianNetworkDestinations, filterCivilianNetworkDestinations, civilianRouteStopIndex, civilianVisiblePlaceIds } from "../../features/navigation/civilianNetwork";
import { civilianGuidanceIssue, createCivilianActiveTripSummary, createCivilianHud } from "../../features/navigation/civilianHud";
import type { CivilianDestinationOption, CivilianGateOption } from "../../features/navigation/publishedNavigation";
import type { MapCameraRequest } from "../../features/network/mapPresentation";
import { useDeviceCompass } from "../../hooks/useDeviceCompass";
import { canDisplayNetworkPosition, guidanceQualityUsable } from "../../features/navigation/networkGuidance";
import type { Coordinate, NetworkRoute, TravelMode } from "../../features/network/types";
import { travelMinutes } from "../../features/network/travelMode";
import type { VisitorSosDispatchResult } from "../../lib/visitorSos";

const NetworkMap = React.lazy(() => import("../network/NetworkMap"));
const CivilianViewToggle = React.lazy(() => import("../network/NetworkViewPicker").then((module) => ({ default: module.CivilianViewToggle })));

/** A visitor screen can browse the public map or preview it without starting a live visitor session. */
export default function CivilianNetworkScreen({ isDarkMode = false, onToggleDarkMode, gateCode = "GATE_BONI_2", demo = false, liveNotice, sessionNotice, onRetrySession, onSendSos, position, positionError, simulation, ...options }: Omit<NetworkNavigationOptions, "guidanceMode" | "routePlanningEnabled"> & {
  sessionNotice?: SessionNotice | null; onRetrySession?: () => void;
  onSendSos?: () => Promise<VisitorSosDispatchResult>;
  simulation?: {
    onRoute: (route: NetworkRoute | null) => void;
    onPlace?: (point: Coordinate) => void;
    startSequence?: number;
    origin?: { label: string } | null;
    onRouteChoice?: () => void;
    playback: { playing: boolean; canStart: boolean; onToggle: () => void; onPause: () => void };
    renderRouteControls?: (destination: string, chooseDestination: (id: string) => void) => React.ReactNode;
  };
  isDarkMode?: boolean; onToggleDarkMode?: () => void; gateCode?: string; demo?: boolean; liveNotice?: string | null;
}) {
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [panel, setPanel] = useState<CivilianPanel>(null);
  const [addingStop, setAddingStop] = useState(false);
  const [travelModeChosen, setTravelModeChosen] = useState(false);
  const [active, setActive] = useState(false), [amenityFilter, setAmenity] = useState<string | null>(null);
  const amenity = civilianCategories.find(name => name === amenityFilter) ?? null;
  const [pendingStart, setPendingStart] = useState<string | null>(null);
  const handledSimulationStart = useRef(0);
  const focusAfterEnd = useRef<"explore" | "search">("explore");
  const [camera, setCamera] = useState<MapCameraRequest>();
  const compass = useDeviceCompass({ autoStart: !simulation });
  const guidanceMode = simulation ? "simulation" : "operational";
  const simulationOrigin = simulation?.origin;
  const originRequired = simulationOrigin === null;
  const originLabel = simulationOrigin?.label ?? (originRequired ? "Choose a starting point" : simulation ? "Simulated starting point" : "My Location");
  const nav = useNetworkNavigation({ ...options, active, position, positionError, guidanceMode, routePlanningEnabled: travelModeChosen && !originRequired });
  const previousOrigin = useRef(simulationOrigin);
  useEffect(() => {
    if (previousOrigin.current === simulationOrigin) return;
    previousOrigin.current = simulationOrigin;
    cancelStart();
    nav.useGps();
    if (nav.plan.length) setPanel(current => current === "search" ? current : "directions");
  }, [simulationOrigin]);
  const onSimulationRoute = simulation?.onRoute;
  useEffect(() => { if (guidanceMode === "simulation") onSimulationRoute?.(nav.routeCurrent ? nav.route : null); }, [guidanceMode, onSimulationRoute, nav.routeCurrent, nav.route]);
  const gate = nav.available ? nav.network.nodes.find((node) => node.id === nav.network.entryNodeId) : null;
  const destinations = useMemo(() => civilianNetworkDestinations(nav.network, demo), [nav.network, demo]);
  const healthServicePlace = useMemo(
    () => destinations.find((place) => /(hospital|health\s*service)/i.test(place.name)) ?? null,
    [destinations],
  );
  const nearestFacilityName = useMemo(() => {
    const point = nav.fix?.point;
    if (!point || !destinations.length) return null;
    const [lng, lat] = point;
    const cosLat = Math.cos((lat * Math.PI) / 180);
    let best: CivilianDestinationOption | null = null;
    let bestDistance = Infinity;
    for (const place of destinations) {
      const dLat = place.position[0] - lat;
      const dLng = (place.position[1] - lng) * cosLat;
      const distance = dLat * dLat + dLng * dLng;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = place;
      }
    }
    return best?.name ?? null;
  }, [destinations, nav.fix?.point]);
  const results = useMemo(() => {
    const gateOption: CivilianDestinationOption[] = gate && nav.available ? [{ key: "@gate", kind: "civilian_gate", name: "Gate 2", code: gateCode, facilityId: null,
      source: demo ? "demo" : "published", position: [gate.point[1], gate.point[0]], entranceLocationId: null, entranceName: "Gate 2" }] : [];
    return filterCivilianNetworkDestinations([...destinations, ...gateOption], nav.query, amenity);
  }, [destinations, nav.query, amenity, gate, gateCode, nav.available, demo]);
  const visiblePlaceIds = useMemo(() => civilianVisiblePlaceIds(results, nav.selected, nav.plan), [results, nav.selected, nav.plan]);
  const civilianGate: CivilianGateOption | null = gate ? { id: gate.id, name: "Gate 2", code: gateCode, position: [gate.point[1], gate.point[0]], source: demo ? "demo" : "published" } : null;
  const returningToGate = nav.plan.at(-1) === "@gate";
  const selectedLocation = destinations.find((place) => place.key === nav.selected) ?? null;
  const stops = nav.plan.flatMap((id) => { const place = destinations.find((item) => item.key === id); return place ? [place] : []; });
  const routeSteps = useMemo(() => nav.maneuvers.map((step) => step.instruction), [nav.maneuvers]);
  const ready = nav.routeCurrent;
  const focusRoute = useCallback(() => { setCamera((previous) => ({ kind: "route", sequence: (previous?.sequence ?? 0) + 1 })); }, []);
  const planKey = JSON.stringify(nav.plan);
  const planningMessage = !nav.locationError && nav.routeOrigin?.estimated && canDisplayNetworkPosition(nav.fix, Date.now(), guidanceMode)
    ? `Estimated route from your reported location · GPS accuracy ±${Math.ceil(nav.fix!.accuracy!)} m. Starts on the nearest mapped walkway${nav.routeOrigin.offsetM >= 1 ? `, ${Math.ceil(nav.routeOrigin.offsetM)} m from the reported position` : ""}. Live guidance waits for a reliable GPS match.` : null;
  const guidanceInput = { ...nav, planningMessage, closureConflict: nav.closureAdvisory.kind === "route_conflict" };
  const guidanceIssue = civilianGuidanceIssue(guidanceInput);
  const arrived = active && !guidanceIssue && nav.progress.arrived;
  useEffect(() => {
    if (!pendingStart) return;
    if (pendingStart !== planKey) { setPendingStart(null); return; }
    if (!guidanceIssue && nav.routeCurrent && nav.gpsMode) {
      setPendingStart(null); setActive(true); focusRoute();
    }
  }, [pendingStart, planKey, guidanceIssue, nav.routeCurrent, nav.gpsMode, focusRoute]);
  function cancelStart() { setPendingStart(null); setActive(false); }
  function startRoute() {
    if (!travelModeChosen) { setPanel("directions"); return; }
    if (originRequired || !nav.plan.length || nav.closureAdvisory.kind === "route_conflict") return;
    setActive(false); setPendingStart(planKey); nav.useGps();
    setPanel(null);
  }
  useEffect(() => {
    const sequence = simulation?.startSequence ?? 0;
    if (guidanceMode === "simulation" && sequence > handledSimulationStart.current && nav.plan.length && nav.routeCurrent) {
      handledSimulationStart.current = sequence;
      if (!active) {
        setPendingStart(null);
        setActive(true);
        setPanel(null);
        focusRoute();
      }
    }
  }, [guidanceMode, simulation?.startSequence, nav.plan.length, nav.routeCurrent, active, focusRoute]);
  function retryGuidance() { if (active) nav.useGps(); else startRoute(); }
  function overview() { simulation?.playback.onPause(); cancelStart(); focusRoute(); }
  function fitCampus() { setCamera((previous) => ({ kind: "campus", sequence: (previous?.sequence ?? 0) + 1 })); }
  function toggleHeading() {
    setPanel(null);
    if (compass.isHeadsUp) {
      compass.resetNorthUp();
      setCamera((previous) => ({ kind: "north", sequence: (previous?.sequence ?? 0) + 1 }));
    } else compass.toggleHeadsUp();
  }
  function clearRoute() { onSimulationRoute?.(null); cancelStart(); nav.clear(); setTravelModeChosen(false); setAddingStop(false); setConfirmEnd(false); }
  function chooseTravelMode(mode: TravelMode) {
    simulation?.onRouteChoice?.();
    cancelStart(); nav.changeTravelMode(mode); setTravelModeChosen(true); nav.useGps(); setPanel("directions");
  }
  function selectDestination(place: CivilianDestinationOption, append = addingStop) {
    if (place.kind === "civilian_gate") { returnToGate(); return; }
    if (!append) simulation?.onRouteChoice?.();
    cancelStart(); nav.setSelected(place.key); setPanel("directions"); setAmenity(null); nav.setQuery("");
    if (append) nav.setPlan((previous) => previous.includes(place.key) || previous.length >= 4 ? previous : [...previous.filter((id) => id !== "@gate"), place.key]);
    else nav.setPlan([place.key]);
    if (!append) setTravelModeChosen(false);
    setAddingStop(false);
    if (!append) focusRoute();
  }
  function returnToGate() {
    if (!civilianGate) return;
    simulation?.onRouteChoice?.();
    cancelStart(); nav.setSelected(null); nav.setPlan(["@gate"]); setPanel("directions"); setAmenity(null); nav.setQuery("");
    nav.useGps();
    focusRoute();
  }
  function chooseSimulationDestination(id: string) {
    if (!id) {
      clearRoute();
      return;
    }
    if (id === "@gate") {
      setTravelModeChosen(false);
      setAddingStop(false);
      returnToGate();
      return;
    }
    const place = destinations.find(item => item.key === id);
    if (place) selectDestination(place, false);
  }
  const hud = createCivilianHud({ ...guidanceInput, planned: nav.plan.length > 0, active, pending: pendingStart === planKey,
    origin: simulation ? originLabel : "My location",
    destination: returningToGate ? "Gate 2" : selectedLocation?.name ?? "Selected destination" });
  if (!travelModeChosen && hud.mode === "preview") {
    hud.message = "Choose Walk or Vehicle in Directions to see your route."; hud.canRetry = false;
  }
  const activeTripSummary = createCivilianActiveTripSummary({
    available: active && hud.mode === "active" && nav.gpsMode && ready && guidanceIssue === null && guidanceQualityUsable(nav.quality, guidanceMode) && nav.progress.status === "tracking",
    routeLengthM: nav.routeLength,
    progressM: nav.progress.offsetM,
    arrived: hud.mode === "active" && hud.arrived,
    now: Date.now(),
    travelMode: nav.travelMode,
  });
  const previewMinutes = hud.mode === "preview" ? hud.minutes : null;
  const previewDistanceM = hud.mode === "preview" ? hud.distanceM : null;
  const routePreviewSummary = useMemo(() => previewMinutes !== null && previewDistanceM !== null
    ? { minutes: previewMinutes, distanceM: previewDistanceM } : null, [previewMinutes, previewDistanceM]);
  const restoreFocusAfterEnd = useCallback(() => {
    const targetId = focusAfterEnd.current === "search" ? "civilian_search_input" : "civilian_more_trigger";
    requestAnimationFrame(() => document.getElementById(targetId)?.focus());
  }, []);
  const finishRoute = useCallback(() => {
    focusAfterEnd.current = "explore";
    clearRoute();
    setPanel(null);
  }, []);
  const chooseAnotherDestination = useCallback(() => {
    focusAfterEnd.current = "search";
    clearRoute();
    setPanel("search");
  }, []);
  const confirmArrival = useCallback(() => {
    focusAfterEnd.current = "explore";
    clearRoute();
    setPanel(null);
    restoreFocusAfterEnd();
  }, [restoreFocusAfterEnd]);
  const accuracy = position?.accuracy ?? nav.ownedPosition.accuracy;
  const waitingForFix = simulation ? "Waiting for a fresh simulated position. Recenter the simulation, then retry." : "Waiting for a fresh device location. Allow location access, then retry.";
  const gpsMessage = originRequired ? "Choose a starting point in From." : nav.locationError || (guidanceQualityUsable(nav.quality, guidanceMode) ? `${guidanceMode === "simulation" ? "Simulated location" : "Live location"}${accuracy === null ? "" : ` · ±${Math.round(accuracy)} m`}` : canDisplayNetworkPosition(nav.fix, Date.now(), guidanceMode) ? `Location found (±${Math.ceil(nav.fix!.accuracy!)} m). Route planning uses an estimated starting path. Live guidance waits for a reliable GPS match.` : waitingForFix);
  const mapMessage = !options.draft && nav.source.loading ? "Loading the campus visitor map…"
    : !options.draft && nav.source.error ? "The visitor map could not be loaded. Try again or ask gate personnel for help."
      : !options.draft && !nav.source.value ? "The visitor map is not available yet. Ask gate personnel for help." : null;
  const notice = liveNotice || nav.operationalNotice || (nav.missingCheckIn ? "Choose your destination again from the visitor facility search." : null)
    || (!originRequired && (hud.mode === "explore" || panel === "search") ? nav.error || (nav.gpsMode && (nav.locationError || !guidanceQualityUsable(nav.quality, guidanceMode)) ? gpsMessage : null) : null);
  return <>
    <div className="civilian-screen">
    <CivilianNavigationView
      hud={hud} onOverview={overview} onRetryGuidance={retryGuidance} onCancelStart={cancelStart} activeTripSummary={activeTripSummary}
      travelMode={nav.travelMode} travelModeChosen={travelModeChosen} onTravelModeChange={chooseTravelMode}
      map={<React.Suspense fallback={<p role="status" className="p-8">Loading campus map…</p>}><NetworkMap audience="visitor" network={nav.network} view={nav.view} route={travelModeChosen ? nav.route : null} routePreviewSummary={routePreviewSummary} dark={isDarkMode}
        visiblePlaceIds={visiblePlaceIds}
        selection={nav.mapSelection} locate={nav.locate} cameraRequest={camera} heading={compass.heading} onHeadingInterrupted={compass.resetNorthUp} currentPosition={nav.fix?.point} positionAccuracy={nav.fix?.accuracy} positionSource={simulation ? "simulated" : "device"}
        matchedPosition={guidanceQualityUsable(nav.quality, guidanceMode) && nav.gpsMode ? nav.progress.match?.point : undefined} progressM={active && nav.gpsMode ? nav.progress.offsetM : 0}
        roadblocks={nav.closureAdvisory.activeRoadblocks} onClick={(_point, item) => {
          if (guidanceMode === "simulation" && simulation?.onPlace) { simulation.onPlace(_point); return; }
          if (item?.kind === "place") { const place = destinations.find((place) => place.key === item.id); if (place) selectDestination(place); }
        }} /></React.Suspense>}
      viewToggle={<React.Suspense fallback={null}><CivilianViewToggle view={nav.view} onChange={(view) => { setPanel(null); nav.setView(view); }} /></React.Suspense>} onFitCampus={fitCampus}
      query={nav.query} onQueryChange={nav.setQuery} panel={panel} onPanelChange={setPanel} results={results} onSelect={selectDestination}
      amenity={amenity} onAmenityChange={setAmenity} gpsMessage={planningMessage || gpsMessage} onLocate={nav.useGps}
      routeControls={simulation?.renderRouteControls?.(nav.plan.at(-1) ?? "", chooseSimulationDestination)}
      simulationPlayback={simulation?.playback}
      destinationSearch={simulationOrigin !== undefined} locateLabel={simulation ? "Center on simulated position" : undefined}
      headingControl={{ active: compass.isHeadsUp, busy: compass.status === "requesting", heading: compass.heading, onToggle: toggleHeading, onDismiss: compass.resetNorthUp,
        message: compass.error || (compass.status === "waiting" && compass.isManual ? "Getting phone direction. Hold your phone in front of you…" : null) }}
      notice={notice} mapMessage={mapMessage} onRefresh={nav.source.refresh} demo={demo} sessionNotice={sessionNotice} onRetrySession={onRetrySession}
      onSendSos={onSendSos}
      sosContext={{
        destinationName: (returningToGate ? "Gate 2" : selectedLocation?.name ?? options.initialDestinationName) ?? null,
        nearestFacilityName,
        gateCode,
        onRouteToHealthService: healthServicePlace ? () => selectDestination(healthServicePlace, false) : undefined,
      }}
      directions={{ isDarkMode, onToggleDarkMode, travelMode: nav.travelMode,
        selectedLocation, returningToGate, civilianGate, displayGateCode: gateCode,
        originLabel, originDescription: originRequired ? undefined : simulation ? "Simulated GPS observation" : "Device GPS position",
        estimatedWalkMinutes: ready ? travelMinutes(nav.route!.distanceM, nav.travelMode) : 0,
        routeState: { status: nav.busy ? "routing" : nav.error ? "error" : ready ? "ready" : "idle", result: nav.route },
        routeSteps, routeLoading: nav.busy, routeError: nav.error, routeReason: nav.travelMode === "vehicle" ? "Via permitted vehicle roads · time estimated at 10 km/h" : demo ? "Demo walking directions" : "Via visitor walkways",
        roadblockAdvisory: nav.closureAdvisory, facilityCongestion: nav.selectedCongestion || null, p95DurationMs: null,
        onFocusRoute: focusRoute, onClearDirections: clearRoute, onRetryRoute: nav.useGps, onReturnToGate: returnToGate, onExitNow: civilianGate ? returnToGate : undefined,
        onStartRoute: simulation?.playback.onToggle ?? startRoute,
        simulationStart: simulation ? { enabled: simulation.playback.canStart, label: nav.travelMode === "vehicle" ? "Start drive" : "Auto-walk" } : undefined,
        isRouteActive: active, hasArrived: arrived, onConfirmArrival: arrived ? confirmArrival : undefined, onRequestEndRoute: () => setConfirmEnd(true),
        missionStops: stops, currentStopIndex: active && nav.gpsMode ? civilianRouteStopIndex(nav.route, nav.progress.offsetM) : 0,
        onAddStop: () => { setAddingStop(true); setPanel("search"); nav.setQuery(""); },
        onRemoveStop: (index) => { cancelStart(); const id = stops[index]?.key, remaining = nav.plan.filter((item) => item !== id); if (!remaining.length) clearRoute(); else { nav.setPlan(remaining); if (nav.selected === id) nav.setSelected(remaining.at(-1) ?? null); } },
      }} />
    <EndRouteConfirmationDialog open={confirmEnd} destinationName={returningToGate ? "Gate 2" : selectedLocation?.name} onCancel={() => setConfirmEnd(false)} onEndRoute={finishRoute} focusFallback={restoreFocusAfterEnd}
      onReplaceDestination={chooseAnotherDestination} onArriveDestination={arrived ? finishRoute : undefined} />
    </div>
  </>;
}
