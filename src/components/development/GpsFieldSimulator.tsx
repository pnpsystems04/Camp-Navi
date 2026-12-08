import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, Monitor, Moon, Pause, Play, RotateCcw, Smartphone, Sun } from "lucide-react";
import CivilianNetworkScreen from "../civilian/CivilianNetworkScreen";
import SearchablePicker from "../SearchablePicker";
import { createSimulationJournal, parseSimulationReplay, recordSimulationObservation, sampleSimulationRoute } from "../../features/navigation/gpsSimulation";
import { GPS_SIMULATION_NETWORK, GPS_SIMULATION_SCENARIOS, SIMULATION_GATE } from "../../features/navigation/gpsSimulationFixture";
import { guidanceQualityUsable, locationQuality, matchNetworkPosition, projectOnRoute, type NetworkFix } from "../../features/navigation/networkGuidance";
import { visitorMapMarkers } from "../../features/network/visitorMarkers";
import { builderRouteStarts } from "../../features/network/builderRouteStarts";
import { civilianNetworkDestinations } from "../../features/navigation/civilianNetwork";
import type { Coordinate, NetworkRoute } from "../../features/network/types";
import type { builderSimulationContext } from "../../features/navigation/builderSimulation";
import { SIMULATION_ZONE } from "../../features/navigation/gpsSimulationFixture";
import type { ActiveSession } from "../../types";
import { defaultNetworkView } from "../../features/network/viewMode";
import "./gps-simulator.css";

const NetworkMap = lazy(() => import("../network/NetworkMap"));
const time = (value: number) => new Date(value).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour12: false });
const safetyLabels = { safe: "Safe in test area", uncertain: "Uncertain / awaiting observations", outside: "Outside campus (simulated)", restricted: "Restricted test area (simulated)", weak: "Weak observation", stale: "Stale observation" };
type SimulatedOrigin = { id: string; label: string; point: Coordinate };

/** Isolated composition. No authentication or live-session hook is mounted. */
export default function GpsFieldSimulator({ context, onBack, initialDark = false }: { context?: ReturnType<typeof builderSimulationContext>; onBack?: () => void; initialDark?: boolean }) {
  const network = context?.network ?? GPS_SIMULATION_NETWORK;
  const gate = context?.gate ?? SIMULATION_GATE;
  const zones = useMemo(() => context?.zones ?? [SIMULATION_ZONE], [context]);
  const networkKey = context?.replayKey ?? "synthetic-gps-fixture";
  const scenarios = context ? GPS_SIMULATION_SCENARIOS.filter(item => ["gate", "weak", "stale"].includes(item.id)) : GPS_SIMULATION_SCENARIOS;
  const starts = useMemo(() => context ? [{ id: "@gate", nodeId: network.entryNodeId, label: "Gate 2" }, ...builderRouteStarts(network)] : [], [context, network]);
  const destinations = useMemo(() => context ? civilianNetworkDestinations(network).sort((a, b) => a.name.localeCompare(b.name, "en")) : [], [context, network]);
  const placeById = useMemo(() => new Map(network.places.map(place => [place.id, place])), [network.places]);
  const entranceById = useMemo(() => new Map(network.entrances.map(entrance => [entrance.id, entrance])), [network.entrances]);
  const startOptions = useMemo(() => starts.map(start => {
    if (start.id === "@gate") return { key: start.id, name: start.label, code: "GATE_BONI_2", aliases: ["Santolan Gate", "Visitor entrance"] };
    const place = placeById.get(entranceById.get(start.id)?.placeId ?? "");
    return { key: start.id, name: start.label, code: place?.code, aliases: place?.aliases };
  }), [starts, placeById, entranceById]);
  const destinationOptions = useMemo(() => [
    { key: "@gate", name: "Gate 2", code: "GATE_BONI_2", aliases: ["Santolan Gate", "Visitor entrance"] },
    ...destinations.map(place => {
      const source = placeById.get(place.key);
      return { key: place.key, name: place.name, code: place.code || source?.code, aliases: source?.aliases };
    }),
  ], [destinations, placeById]);
  const [origin, setOrigin] = useState<SimulatedOrigin | null>(null);
  const hasPosition = !context || origin !== null;
  const [tab, setTab] = useState<"map" | "admin" | "controls">("map");
  const [phoneView, setPhoneView] = useState(false);
  const [dark, setDark] = useState(initialDark), [playing, setPlaying] = useState(false), [speed, setSpeed] = useState(1);
  useEffect(() => setDark(initialDark), [initialDark]);
  const [placing, setPlacing] = useState(false), [frozen, setFrozen] = useState(false), [generation, setGeneration] = useState(0), [startSequence, setStartSequence] = useState(0);
  const [fix, setFix] = useState<NetworkFix>(() => ({ point: [...gate], accuracy: 5, updatedAt: Date.now(), source: "simulated" }));
  const [journal, setJournal] = useState(() => context ? createSimulationJournal() : recordSimulationObservation(createSimulationJournal(), fix, Date.now(), zones));
  const [route, setRoute] = useState<NetworkRoute | null>(null), [now, setNow] = useState(Date.now);
  const [message, setMessage] = useState(context ? "Choose From and To on the map, then choose Walk or Vehicle in Directions." : "Search for a destination and choose Walk or Vehicle in Directions.");
  const [scenario, setScenario] = useState(context ? "" : "gate");
  const [trace, setTrace] = useState<NetworkFix[]>([]), [replaying, setReplaying] = useState(false);
  const replay = useRef<{ trace: NetworkFix[]; index: number; startedAt: number } | null>(null);
  const fixRef = useRef(fix), routeRef = useRef(route), offset = useRef(0), endSamples = useRef(0);
  fixRef.current = fix;
  const publish = useCallback((next: NetworkFix) => {
    fixRef.current = next; setFix(next);
    setJournal((previous) => recordSimulationObservation(previous, next, Date.now(), zones));
  }, [zones]);
  const receiveRoute = useCallback((next: NetworkRoute | null) => {
    if (routeRef.current === next) return;
    routeRef.current = next; setRoute(next);
    setPlaying(false);
    offset.current = next ? projectOnRoute(fixRef.current.point, next.coordinates)?.offsetM ?? 0 : 0;
    endSamples.current = 0;
  }, []);
  const place = useCallback((point: Coordinate) => {
    replay.current = null; setReplaying(false);
    setPlaying(false); setFrozen(false); setScenario("");
    if (context) setOrigin(previous => previous ?? { id: "@map", label: "Map point", point });
    setMessage("Placed a simulated observation. Keep Tap placement on to move again.");
    publish({ point, accuracy: fixRef.current.accuracy, updatedAt: Date.now(), source: "simulated" });
  }, [context, publish]);
  useEffect(() => {
    let previousTick = Date.now();
    const tick = window.setInterval(() => {
      const clock = Date.now(); setNow(clock);
      if (document.visibilityState !== "visible") { setPlaying(false); replay.current = null; setReplaying(false); setFrozen(true); previousTick = clock; return; }
      const elapsed = clock - previousTick; previousTick = clock;
      if (frozen || !hasPosition) return;
      if (elapsed > 5000) { setPlaying(false); replay.current = null; setReplaying(false); setFrozen(true); setMessage("Replay paused after inactivity. Restart or refresh the simulated observation deliberately."); return; }
      const recording = replay.current;
      if (recording) {
        while (recording.index < recording.trace.length) {
          const next = recording.trace[recording.index];
          const relativeTime = next.updatedAt! - recording.trace[0].updatedAt!;
          if (clock - recording.startedAt < relativeTime) break;
          publish({ ...next, point: [...next.point], updatedAt: recording.startedAt + relativeTime, source: "simulated" });
          recording.index++;
        }
        if (recording.index >= recording.trace.length) { replay.current = null; setReplaying(false); setFrozen(true); setMessage("Recorded replay finished. Its original observation intervals were preserved."); }
        return;
      }
      const playbackRoute = routeRef.current;
      if (playing && playbackRoute) {
        const sample = sampleSimulationRoute(playbackRoute.coordinates, offset.current, elapsed, speed, fixRef.current.accuracy ?? 5, clock, playbackRoute.travelMode);
        offset.current = sample.offsetM; publish(sample.fix);
        endSamples.current = sample.finished ? endSamples.current + 1 : 0;
        if (endSamples.current >= 2) { setPlaying(false); setMessage("Replay reached the test entrance. Arrival here is simulated; no visit was checked out."); }
      } else {
        if (playing) setPlaying(false);
        publish({ ...fixRef.current, point: [...fixRef.current.point], updatedAt: clock, source: "simulated" });
      }
    }, replaying ? 100 : 1000);
    return () => window.clearInterval(tick);
  }, [playing, frozen, hasPosition, speed, publish, replaying]);

  function setStartingPoint(start: SimulatedOrigin) {
    replay.current = null; setReplaying(false); setPlaying(false); setFrozen(false); setPlacing(false); setScenario("");
    receiveRoute(null); setJournal(createSimulationJournal()); setOrigin({ ...start });
    publish({ point: [...start.point], accuracy: 5, updatedAt: Date.now(), source: "simulated" });
  }

  function chooseStart(id: string) {
    if (!id) {
      replay.current = null; setReplaying(false); setPlaying(false); setFrozen(false); setScenario("");
      receiveRoute(null); setJournal(createSimulationJournal()); setOrigin(null);
      setMessage("Choose a starting point in From.");
      return;
    }
    const start = starts.find(option => option.id === id);
    const node = start && network.nodes.find(item => item.id === start.nodeId);
    if (!start || !node) return;
    setStartingPoint({ id: start.id, label: start.label, point: node.point });
    setMessage(`Starting point set to ${start.label}.`);
  }

  function restartFromOrigin() {
    if (origin && (playing || replaying || fixRef.current.point.some((coordinate, index) => coordinate !== origin.point[index]))) {
      setStartingPoint(origin);
      setMessage(`Ready to test another route from ${origin.label}.`);
    }
  }

  function reset() {
    replay.current = null; setReplaying(false); setTrace([]);
    setPlaying(false); setFrozen(false); setPlacing(false); setStartSequence(0); setScenario(context ? "" : "gate");
    setJournal(createSimulationJournal()); receiveRoute(null); setGeneration((value) => value + 1);
    setOrigin(null);
    if (!context) publish({ point: [...gate], accuracy: 5, updatedAt: Date.now(), source: "simulated" });
    setMessage(context ? "Choose From and To to start a new route test." : "Reset to the map entry gate. No hosted records exist for this test.");
  }
  function loadScenario(id: string) {
    const selected = scenarios.find((item) => item.id === id);
    if (!selected || (context && !hasPosition && id !== "gate")) return;
    replay.current = null; setReplaying(false);
    setScenario(id); setPlaying(false); setPlacing(false); setFrozen(id === "stale"); setJournal(createSimulationJournal());
    if (id === "stale") { setStartSequence(0); setGeneration((value) => value + 1); }
    const point = context ? (id === "gate" ? gate : fixRef.current.point) : selected.point;
    if (context && id === "gate") setOrigin({ id: "@gate", label: "Gate 2", point });
    publish({ point: [...point], accuracy: selected.accuracy, updatedAt: Date.now() - (id === "stale" ? 20_000 : 0), source: "simulated" });
    setMessage(`${selected.expected}.${id === "teleport" ? " Start a walking replay before loading this scenario to exercise the jump guard." : ""}`);
  }
  const quality = locationQuality(fix, now);
  const state = quality === "stale" ? "stale" : quality === "weak" ? "weak" : journal.state;
  const canPlay = Boolean(hasPosition && route && endSamples.current < 2 && guidanceQualityUsable(quality, "simulation")
    && (projectOnRoute(fix.point, route.coordinates)?.distanceM ?? Infinity) <= 8);
  const startLabel = route?.travelMode === "vehicle" ? "Start drive" : "Auto-walk";
  function pausePlayback() {
    setPlaying(false);
    setMessage("Simulation paused. Stationary observations continue unless frozen.");
  }
  function togglePlayback() {
    if (replaying) { replay.current = null; setReplaying(false); setFrozen(true); setMessage("Recorded replay stopped. Use Replay observations to restart it."); return; }
    if (playing) { pausePlayback(); return; }
    if (!canPlay) return;
    setFrozen(false); setPlacing(false); setPlaying(true); setStartSequence((value) => value + 1);
    setMessage(route?.travelMode === "vehicle" ? "Driving the selected route in simulation." : "Walking the selected route in simulation.");
  }
  function replayObservations() {
    const captured = trace.length ? trace : journal.entries.map((entry) => entry.fix);
    if (captured.length < 2) { setMessage("Capture or import at least two observations first."); return; }
    if (captured.at(-1)!.updatedAt! - captured[0].updatedAt! > 300_000) { setMessage("This journal spans more than five minutes. Reset and capture a shorter replay."); return; }
    const startedAt = Date.now();
    replay.current = { trace: captured, index: 1, startedAt };
    if (context) setOrigin({ id: "@recording", label: "Recorded start", point: captured[0].point });
    setPlaying(false); setFrozen(false); setPlacing(false); setReplaying(true); setStartSequence(1); setGeneration((value) => value + 1); setJournal(createSimulationJournal());
    publish({ ...captured[0], point: [...captured[0].point], updatedAt: startedAt, source: "simulated" });
    setMessage(`Replaying ${captured.length} recorded observations with original timing. Absolute timestamps are rebased to this run.`);
  }
  async function importReplay(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > 512_000) throw new Error("Replay file is too large");
      const imported = parseSimulationReplay(await file.text(), networkKey); setTrace(imported);
      setMessage(`Loaded ${imported.length} simulated observations. Press Replay observations to run them.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Invalid simulator export"); }
  }
  function download() {
    const blob = new Blob([JSON.stringify({ version: 1, provenance: "local-simulation", network: networkKey, speed, observations: journal.entries, events: journal.events }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob), link = document.createElement("a");
    link.href = url; link.download = "camp-navi-simulated-observations.json"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const reportedAt = new Date(fix.updatedAt!).toISOString();
  const localSession: ActiveSession = { sessionId: "local-simulation", userId: "local-test-user", userName: "Test visitor · simulated", userType: "civilian", gateId: "gate", gateCode: "TEST", createdAt: reportedAt, lastActive: reportedAt, lastLocationAt: reportedAt, latitude: fix.point[1], longitude: fix.point[0], isGeofenced: state === "safe", isInRestrictedZone: state === "restricted" };
  const visitors = hasPosition && (state === "safe" || state === "outside" || state === "restricted") ? visitorMapMarkers([localSession]) : [];
  const simulation = {
    onRoute: receiveRoute, onPlace: placing ? place : undefined, startSequence,
    origin: context ? origin : undefined, onRouteChoice: context ? restartFromOrigin : undefined,
    playback: { playing, canStart: canPlay && !replaying, onToggle: togglePlayback, onPause: pausePlayback },
    renderRouteControls: context ? (destination: string, chooseDestination: (id: string) => void) => (
      <div className="gps-lab-route" role="group" aria-label="Simulation route">
        <SearchablePicker
          label="From"
          listLabel="Starting points"
          placeholder="Search starting point"
          clearLabel="Clear starting point"
          emptyMessage="No starting points match your search."
          value={origin?.id ?? ""}
          selectedLabel={origin?.label}
          options={startOptions}
          onChange={chooseStart}
          theme="simulator"
        />
        <SearchablePicker
          label="To"
          listLabel="Simulation destinations"
          placeholder="Search destination"
          clearLabel="Clear destination"
          emptyMessage="No destinations match your search."
          value={destination}
          options={destinationOptions}
          onChange={chooseDestination}
          theme="simulator"
        />
      </div>
    ) : undefined,
  };
  const nextPhoneView = tab === "map" ? !phoneView : phoneView;
  const ViewIcon = phoneView ? Smartphone : Monitor;
  const viewName = phoneView ? "Phone View" : "Desktop View";
  const nextViewName = nextPhoneView ? "Phone View" : "Desktop View";

  return <main className={`gps-lab ${context ? "gps-lab-embedded" : ""} ${dark ? "dark" : ""}`} data-theme={dark ? "dark" : "light"}>
    <header className="gps-lab-header">
      {onBack ? <button type="button" onClick={onBack} aria-label="Open Map Builder" title="Open Map Builder"><ArrowLeft size={19} aria-hidden="true" /></button> : !context && <a href="/" aria-label="Return to Camp-Navi" title="Return to Camp-Navi"><ArrowLeft size={19} aria-hidden="true" /></a>}
      <div className="gps-lab-title"><h1>GPS Field Simulator</h1><span>{context ? "Map Builder routes · simulated positions" : "Simulation · local only"}</span></div>
      <nav aria-label="Simulator views">
        <button type="button" className="gps-lab-view-toggle" onClick={() => { setPhoneView(nextPhoneView); setTab("map"); }}>
          <ViewIcon size={16} aria-hidden="true" />
          <span>
            <span>{viewName}</span>
            <small>{tab === "map" ? `Switch to ${nextViewName}` : `Return to ${nextViewName}`}</small>
          </span>
        </button>
        <button type="button" aria-pressed={tab === "admin"} onClick={() => setTab("admin")}>Admin preview</button>
        <button type="button" aria-pressed={tab === "controls"} onClick={() => setTab("controls")}>Controls</button>
      </nav>
      {(replaying || (playing && tab === "admin")) && (
        <button type="button" className="gps-lab-play" onClick={togglePlayback}><Pause size={17} aria-hidden="true" />{replaying ? "Stop replay" : "Pause simulation"}</button>
      )}
    </header>
    <div className="gps-lab-stage">
      <section className="gps-lab-civilian" hidden={tab !== "map"} data-phone={phoneView} aria-label="Simulated civilian screen">
        <CivilianNetworkScreen key={generation} draft={network} positionManaged position={hasPosition ? fix : undefined} simulation={simulation}
          initialDestinationKey={context ? undefined : "test-clinic"} isDarkMode={dark} onToggleDarkMode={() => setDark((value) => !value)}
          liveNotice={state === "restricted" ? "Simulation: entered a restricted area." : state === "outside" ? "Simulation: outside the campus boundary." : null}
          onRequestPosition={() => { if (hasPosition) { setFrozen(false); publish({ ...fixRef.current, updatedAt: Date.now(), source: "simulated" }); } }} />
        {placing && <p className="gps-lab-placement" role="status">Tap the map to place simulated GPS. Search still selects destinations.</p>}
      </section>
      <section className="gps-lab-admin" hidden={tab !== "admin"} aria-label="Local admin tracking preview">
        <div className="gps-lab-admin-map"><Suspense fallback={<p role="status">Loading simulation map…</p>}><NetworkMap network={network} view={defaultNetworkView("admin")} route={null} dark={dark} visitors={visitors} currentPosition={hasPosition ? fix.point : undefined} positionAccuracy={fix.accuracy} positionSource="simulated" showRestrictedAreas onClick={placing ? place : undefined} /></Suspense></div>
        <aside className="gps-lab-admin-details">
          {!hasPosition ? <p>Choose a starting point on the map to see the simulated visitor.</p> : <>
          <h2>Test visitor · simulated</h2><p className="gps-lab-state" data-state={state}>{safetyLabels[state]}</p>
          <p>Local simulation evaluation. These are not server-confirmed safety alerts.</p>
          <dl><div><dt>Source</dt><dd>simulated</dd></div><div><dt>Accuracy radius</dt><dd>±{fix.accuracy} m</dd></div><div><dt>Observation · PHT</dt><dd>{time(fix.updatedAt!)}</dd></div><div><dt>Age</dt><dd>{Math.max(0, Math.floor((now - fix.updatedAt!) / 1000))} s</dd></div><div><dt>Walkway match</dt><dd>{matchNetworkPosition(network, fix, null, "simulation") ? "Matched in simulation" : "Unavailable / ambiguous"}</dd></div></dl>
          <h3>Local events</h3>{!journal.events.length ? <p>No confirmed test transitions yet.</p> : <ol>{journal.events.slice(-10).reverse().map((event) => <li key={event.id}><strong>{safetyLabels[event.state]}</strong><span>{time(event.observedAt)} PHT</span></li>)}</ol>}
          <h3>Accepted observations</h3><p>{journal.entries.length} retained locally · maximum 120. Stale/out-of-order samples do not advance safety.</p>
          <ol>{journal.entries.slice(-6).reverse().map((entry) => <li key={entry.id}><span>#{entry.id} · {time(entry.fix.updatedAt!)} PHT</span><span>{entry.fix.point[1].toFixed(6)}, {entry.fix.point[0].toFixed(6)}</span></li>)}</ol>
          </>}
        </aside>
      </section>
      <section className="gps-lab-controls" hidden={tab !== "controls"} aria-label="GPS simulation controls">
        <div className="gps-lab-controls-inner"><h2>Replay controls</h2><p>{context ? `Using ${network.name}: ${network.edges.length} public paths and ${network.places.length} public facilities from Map Builder.` : "Use synthetic paths and no-go areas to test the real civilian guidance screen."} No real GPS permission, visitor account, hosted session, or checkout is used.</p>
          <p role="status" className="gps-lab-message">{message}</p>
          <div className="gps-lab-options"><label>Playback speed<select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}><option value={1}>1× route speed</option><option value={3}>3× route speed</option></select></label>
          <label>Accuracy radius · {fix.accuracy} m<input aria-label="Simulated accuracy radius" type="range" min={1} max={100} step={1} value={fix.accuracy ?? 5} disabled={!hasPosition} onChange={(event) => publish({ ...fixRef.current, accuracy: Number(event.target.value), updatedAt: Date.now(), source: "simulated" })} /></label>
          <label className="gps-lab-check"><input type="checkbox" checked={frozen} onChange={(event) => { setFrozen(event.target.checked); setPlaying(false); replay.current = null; setReplaying(false); }} />Freeze observations to test stale GPS</label>
          <label className="gps-lab-check"><input type="checkbox" checked={placing} onChange={(event) => { setPlacing(event.target.checked); setPlaying(false); replay.current = null; setReplaying(false); setFrozen(false); }} />Tap-map placement mode</label></div>
          {placing && <button type="button" onClick={() => setTab("map")}>Open map to place GPS</button>}
          <div className="gps-lab-actions"><button type="button" onClick={togglePlayback} disabled={!replaying && !playing && !canPlay}>{playing || replaying ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}{replaying ? "Stop replay" : playing ? "Pause simulation" : startLabel}</button><button type="button" onClick={reset}><RotateCcw size={17} aria-hidden="true" />Reset test</button><button type="button" onClick={download}><Download size={17} aria-hidden="true" />Export timestamped observations</button><button type="button" onClick={() => setDark((value) => !value)}>{dark ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}{dark ? "Light theme" : "Dark theme"}</button></div>
          <div className="gps-lab-replay"><label>Import simulator export<input aria-label="Import simulator export" type="file" accept="application/json,.json" onChange={(event) => { void importReplay(event.target.files?.[0]); event.target.value = ""; }} /></label><button type="button" onClick={replayObservations} disabled={replaying || (trace.length < 2 && journal.entries.length < 2)}>Replay observations</button><p>{trace.length ? `${trace.length} imported observations loaded.` : "Replay the current local journal or import a previous simulator export."} At most 120 observations / five minutes.</p></div>
          {!canPlay && <p>Playback needs a current route and a usable simulated position on that route.</p>}
          <h3>Load a scenario</h3><p>Each preset starts a new local journal. Stale GPS also resets the civilian preview; the jump scenario should be loaded during active guidance.</p>
          <div className="gps-lab-scenarios">{scenarios.map((item) => <button key={item.id} type="button" disabled={!hasPosition && item.id !== "gate"} aria-pressed={scenario === item.id} onClick={() => loadScenario(item.id)}><strong>{item.name}</strong><span>{item.expected}</span></button>)}</div>
          <p className="gps-lab-footnote">The basemap provides geographic context. {context ? "Paths, facilities and restricted areas come from the current Map Builder snapshot; all positions and events are simulated." : "All test paths, facilities, permissions and the no-go area are synthetic."} This screen does not verify a real campus boundary or dispatch assistance.</p>
        </div>
      </section>
    </div>
  </main>;
}
