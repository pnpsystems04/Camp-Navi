import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CivilianNavigationViewProps, SosSendState } from "../../src/components/civilian/CivilianNavigationView";
import { buildSosRecipientUnits, parseVisitorSosDispatchResult, type VisitorSosDispatchResult } from "../../src/lib/visitorSos";

// Bundle the real sheet and its image asset; no DOM or map engine is mocked into the view.
const output = resolve(".system_generated/tests/civilian-network-view.mjs");
const bundled = await build({ entryPoints: [resolve("src/components/civilian/CivilianNavigationView.tsx")], bundle: true, platform: "node", format: "esm", packages: "external", write: false, loader: { ".png": "dataurl" }, jsx: "automatic" });
await mkdir(dirname(output), { recursive: true });
await writeFile(output, bundled.outputFiles[0].text);
const {
  default: View,
  CivilianSosHelpPanel,
  executeSosSend,
} = await import(pathToFileURL(output).href) as {
  default: ComponentType<CivilianNavigationViewProps>;
  CivilianSosHelpPanel: ComponentType<{
    sosState: SosSendState;
    sosDispatch: VisitorSosDispatchResult | null;
    sosUnits: ReturnType<typeof buildSosRecipientUnits>;
    canSendSos: boolean;
    onSend: () => void;
    onClose: () => void;
    onRouteToHealthService?: () => void;
    onReturnToGate: () => void;
  }>;
  executeSosSend: (
    onSendSos: () => Promise<VisitorSosDispatchResult>,
    setState: (state: SosSendState) => void,
    setDispatch: (dispatch: VisitorSosDispatchResult | null) => void,
  ) => Promise<boolean>;
};
const noop = () => undefined;
function props(): CivilianNavigationViewProps {
  return {
    hud: { mode: "preview", origin: "My location", destination: "Firearm Explosive Office", minutes: 2, distanceM: 100, pending: false, canRetry: false, message: null }, onOverview: noop, onRetryGuidance: noop, onCancelStart: noop, activeTripSummary: null,
    map: createElement("div", { "aria-label": "Established visitor map" }), viewToggle: null,
    query: "", onQueryChange: noop, panel: "directions", onPanelChange: noop, results: [], onSelect: noop,
    amenity: null, onAmenityChange: noop, gpsMessage: "Device location", onLocate: noop,
    directions: {
      isDarkMode: false, onToggleDarkMode: noop,
      selectedLocation: { key: "feo", name: "Firearm Explosive Office", code: "FEO", kind: "facility", source: "published", facilityId: null, position: [14.605,121.055], entranceLocationId: null, entranceName: "Visitor entrance" },
      returningToGate: false, civilianGate: { id: "gate", name: "Gate 2", code: "GATE_BONI_2", position: [14.61,121.053], source: "published" }, displayGateCode: "GATE_BONI_2",
      originLabel: "My Location", originDescription: "Device GPS position",
      onStartRoute: noop, estimatedWalkMinutes: 0, routeState: { status: "idle", result: null }, routeSteps: [], routeLoading: false,
      routeError: null, routeReason: null, roadblockAdvisory: { kind: "none", message: null, activeRoadblocks: [], routeRoadblocks: [] }, p95DurationMs: null,
      onFocusRoute: noop, onClearDirections: noop, onRetryRoute: noop, onReturnToGate: noop, onExitNow: noop, onAddStop: noop,
    },
  };
}
const render = (value: CivilianNavigationViewProps) => renderToStaticMarkup(createElement(View, value)).replace(/src="data:[^"]+"/g, 'src="test-logo.png"');

test("vehicle mode exposes the mode choice, driving actions and vehicle guidance without walking instructions", () => {
  const value = props();
  value.travelMode = "vehicle"; value.onTravelModeChange = noop;
  value.directions.travelMode = "vehicle";
  value.directions.routeState = { status: "ready", result: {} };
  const html = render(value);
  assert.match(html, /aria-label="Travel mode"/);
  assert.match(html, /aria-pressed="true"[^>]*>.*Vehicle/);
  assert.match(html, /Start drive/);
  assert.match(html, /authorized vehicle roads and drop-off points/);
  assert.doesNotMatch(html, /Start walking navigation|Follow authorized visitor walkways/);
});

test("civilian view retains directions, search, SOS and theme without authoring or checkout UI", () => {
  const html = render(props());
  for (const expected of ["Civilian directions panel", "civilian_directions_sheet", "Change destination", "Minimize directions", "Established visitor map", "Firearm Explosive Office", "Add stop"]) assert.ok(html.includes(expected), expected);
  for (const forbidden of ["Where are you going?", "Leave Camp", "Map Builder preview", "Proposed access point", "path segments", "Save network", "Remove selected path", "Shared listing location"]) assert.ok(!html.includes(forbidden), forbidden);
  assert.doesNotMatch(html, /vehicle_directions_btn|Vehicle|Start drive|Start at Gate 2|Preview from Gate 2/);
});

test("directions and active navigation have no voice feature even when browser speech is supported", () => {
  const descriptors = ["window", "SpeechSynthesisUtterance"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  Object.defineProperty(globalThis, "window", { value: { speechSynthesis: {} }, configurable: true });
  Object.defineProperty(globalThis, "SpeechSynthesisUtterance", { value: class {}, configurable: true });
  try {
    const value = props(); value.directions.routeState = { status: "ready", result: {} };
    assert.doesNotMatch(render(value), /Voice On|Voice Off|Enable voice guidance|Mute voice guidance/);
    value.panel = null;
    value.hud = { mode: "active", destination: "Fixture office", paused: null, arrived: false, maneuver: null, distanceM: 20, following: null };
    assert.doesNotMatch(render(value), /voice|data-map-control="voice"/i);
    assert.match(render(value), /Pause guidance and show route overview/);
  } finally {
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test("a ready exit route can start, while failed routes and live closure conflicts disable GO", () => {
  const value = props();
  value.directions.returningToGate = true; value.directions.selectedLocation = null;
  value.directions.routeState = { status: "ready", result: {} };
  const ready = render(value);
  assert.ok(!/disabled=""[^>]*id="go_route_btn"/.test(ready));
  value.directions.roadblockAdvisory = { kind: "route_conflict", message: "Do not enter the closure.", activeRoadblocks: [], routeRoadblocks: [] };
  assert.ok(/disabled=""[^>]*id="go_route_btn"/.test(render(value)));
  value.directions.roadblockAdvisory.kind = "none";
  value.directions.routeState = { status: "error", result: null };
  assert.ok(/disabled=""[^>]*id="go_route_btn"/.test(render(value)));
});

test("GO can request GPS before a route is ready, while pending, errors and closures still block repeat starts", () => {
  const value = props();
  value.directions.originLabel = "My Location";
  value.hud = { mode: "preview", origin: "My location", destination: "Firearm Explosive Office", minutes: null, distanceM: null,
    pending: false, canRetry: true, message: "Location found (±94 m). Walking guidance needs 25 m accuracy or better." };
  const checkStart = (enabled: boolean) => {
    for (const panel of ["directions", null] as const) {
      value.panel = panel;
      const html = render(value);
      const tags: string[] = html.match(/<button\b[^>]*>/g) ?? [];
      const buttons = tags.filter(tag => tag.includes('id="go_route_btn"') || /aria-label="(?:Start walking navigation to |Get location and start walking navigation to |Waiting for a fresh location|Calculating walking route)/.test(tag));
      assert.equal(buttons.length, panel === "directions" ? value.directions.selectedLocation || value.directions.returningToGate ? 1 : 0 : 2);
      for (const button of buttons) assert.equal(button.includes('disabled=""'), !enabled, button);
    }
  };
  checkStart(true);
  value.hud.pending = true;
  checkStart(false);
  assert.ok(render(value).includes("Cancel start"));
  value.hud.pending = false;
  value.directions.routeState.status = "error";
  checkStart(false);
  value.directions.routeState.status = "idle";
  value.directions.routeError = "Route failed";
  checkStart(false);
  value.directions.routeError = null;
  value.directions.roadblockAdvisory.kind = "route_conflict";
  checkStart(false);
  value.directions.roadblockAdvisory.kind = "none";
  value.directions.routeLoading = true;
  checkStart(false);
  value.directions.routeLoading = false;
  value.directions.selectedLocation = null;
  checkStart(false);
});

test("collapsed directions retain expand and exit controls, with public facility results kept in search", () => {
  const value = props(); value.panel = "search";
  value.results = [value.directions.selectedLocation!];
  const html = render(value);
  assert.ok(html.includes('data-directions-expanded="false"'));
  assert.ok(html.includes("Expand directions") && html.includes('role="listbox"'));
  assert.ok(html.includes("Firearm Explosive Office") && html.includes("SOS"));
});

test("GPS recovery retains retry and cancel without offering any manual route origin", () => {
  const value = props();
  for (const panel of [null, "directions"] as const) {
    value.panel = panel;
    for (const message of ["Location permission was denied. Allow location access, then retry.", "Waiting for better GPS accuracy (±91 m).", "Your GPS location cannot be matched to a single open walkway."]) {
      value.hud = { mode: "preview", origin: "My location", destination: "Fixture office", minutes: null, distanceM: null,
        pending: false, canRetry: true, message };
      assert.match(render(value), /Retry/);
      value.hud.pending = true;
      assert.match(render(value), /Cancel start/);
      assert.doesNotMatch(render(value), /Choose start|Choose on map|Use this starting point|Map-confirmed|Start at Gate 2|Gate 2 preview/);
    }
  }
  assert.match(render(value), /Refresh GPS location/);
});

test("theme switching is available only through More in every civilian HUD mode", () => {
  const value = props();
  for (const isDarkMode of [false, true]) {
    value.directions.isDarkMode = isDarkMode;
    for (const hud of [{ mode: "explore" as const }, props().hud,
      { mode: "active" as const, destination: "Fixture office", paused: null, arrived: false, maneuver: null, distanceM: 20, following: null }]) {
      value.hud = hud;
      for (const panel of [null, "directions", "actions"] as const) {
        value.panel = panel;
        const html = render(value);
        assert.doesNotMatch(html, /civilian_sidebar_theme_toggle_btn/);
        assert.equal((html.match(/Switch to (?:light|dark) mode/g) ?? []).length, panel === "actions" ? 1 : 0);
        if (panel === "actions") assert.ok(html.includes(isDarkMode ? "Switch to light mode" : "Switch to dark mode"));
      }
    }
  }
});

test("search, directions and navigation actions never expand together", () => {
  const value = props(); value.demo = true; value.onFitCampus = noop;
  for (const panel of [null, "search", "directions", "actions", "sos"] as const) {
    value.panel = panel;
    const html = render(value);
    assert.equal(html.includes('aria-label="Facility search results"'), panel === "search");
    assert.equal(html.includes('aria-label="Facility categories"'), panel === "search");
    assert.equal(html.includes('data-directions-expanded="true"'), panel === "directions");
    assert.equal(html.includes('aria-label="Navigation actions"'), panel === "actions");
    assert.equal(html.includes('aria-label="SOS help"'), panel === "sos");
    assert.equal(html.includes("Show whole campus"), panel === "actions");
    assert.equal(html.includes("Preview mode · Demo campus map"), panel === "actions");
    assert.ok(!html.includes("Demo preview"));
  }
});

test("SOS help and Exit Now remain separate from each other and visitor checkout", () => {
  const value = props(); value.hud = { mode: "explore" }; value.panel = "actions";
  let html = render(value);
  assert.match(html, />SOS<\/button>/);
  assert.match(html, />Exit Now<\/button>/);
  assert.doesNotMatch(html, /Leave Camp|civilian_sidebar_logout_btn/);
  assert.doesNotMatch(html, /SOS \/ Exit Now/);
  value.panel = "sos";
  html = render(value);
  assert.ok(html.includes('aria-label="SOS help"') && html.includes("nearest PNP personnel"));
  assert.ok(html.includes("SOS sending is unavailable in this view."));
  assert.doesNotMatch(html, />Send SOS<\/button>/);
  assert.ok(html.includes("Show Gate 2 route") && html.includes("Close SOS help"));
  assert.ok(!html.includes('aria-label="Navigation actions"'));
  const allQueuedDispatch: VisitorSosDispatchResult = {
    id: "sos-1",
    destinationName: "ITMS Headquarters",
    nearestFacilityName: "PNP Grandstand",
    gate: "GATE_BONI_2",
    deduplicated: false,
    totalRecipients: 4,
    groups: [
      { kind: "health_service", status: "queued", recipientCount: 1, reason: null },
      { kind: "destination", status: "queued", recipientCount: 1, reason: null },
      { kind: "nearest", status: "queued", recipientCount: 1, reason: null },
      { kind: "gate", status: "queued", recipientCount: 1, reason: null },
    ],
  };
  value.onSendSos = async () => allQueuedDispatch;
  value.sosContext = {
    destinationName: "ITMS Headquarters",
    nearestFacilityName: "PNP Grandstand",
    gateCode: "GATE_BONI_2",
    onRouteToHealthService: noop,
  };
  const activeSosHtml = render(value);
  assert.match(activeSosHtml, />Send SOS<\/button>/);
  assert.match(activeSosHtml, /PNP Health Service/);
  assert.match(activeSosHtml, /ITMS Headquarters.*Facility going to/);
  assert.match(activeSosHtml, /PNP Grandstand.*Facility near \/ from/);
  assert.match(activeSosHtml, /Gate 2 Duty Officers/);
  assert.match(activeSosHtml, />Route to PNP General Hospital<\/button>/);
});

test("compact glass previews retain estimates while pending starts keep recovery space", () => {
  const value = props(); value.panel = null;
  let html = render(value);
  assert.ok(html.includes("civilian-glass-sheet") && html.includes('data-compact-preview="true"'));
  assert.match(html, /2 min<\/strong>/);
  assert.match(html, /100 m walk/);
  assert.ok(html.includes("civilian-peek-estimate") && !html.includes("civilian-route-summary"));
  assert.doesNotMatch(html, /civilian-bento-/);
  value.hud = { ...value.hud, mode: "preview", origin: "Gate 2", destination: "Firearm Explosive Office", minutes: null, distanceM: null, pending: true, canRetry: true, message: "Waiting for your device location." };
  html = render(value);
  assert.ok(html.includes('data-compact-preview="false"') && html.includes("civilian-route-summary"));
  assert.ok(html.includes("Retry") && html.includes("Cancel start") && html.includes("Waiting for your device location."));
  assert.ok(!html.includes("100 m walk"));
});

test("Preview uses header search once and active guidance retains its menu search entry", () => {
  const value = props(); value.panel = "actions";
  let html = render(value);
  assert.equal((html.match(/aria-label="Change destination"/g) ?? []).length, 1);
  assert.ok(!html.includes(">Change destination</button>"));
  value.hud = { mode: "active", destination: "Firearm Explosive Office", arrived: false, paused: null, distanceM: 42, maneuver: null, following: null };
  html = render(value);
  assert.ok(html.includes(">Change destination</button>"));
  assert.ok(!html.includes('aria-label="Change destination"'));
});

test("live recovery notices do not cover the navigation or SOS panels", () => {
  const value = props();
  value.sessionNotice = { key: "DUPLICATE_ACTIVE_SESSION", title: "Live visit already active", detail: "Recover the existing session.", actionLabel: "Use here" };
  value.onRetrySession = noop;
  for (const panel of ["actions", "sos"] as const) {
    value.panel = panel;
    assert.ok(!render(value).includes("Live visit already active"));
  }
  value.panel = null;
  assert.ok(render(value).includes("Live visit already active"));
});

test("Explore uses top search without reserving an idle drawer or duplicating destinations", () => {
  const value = props(); value.hud = { mode: "explore" };
  value.results = [value.directions.selectedLocation!];
  for (const panel of [null, "search", "actions", "directions"] as const) {
    value.panel = panel;
    const html = render(value);
    assert.ok(html.includes('aria-label="Search campus facilities"'));
    assert.ok(html.includes('data-directions-expanded="false"'));
    for (const removed of ['id="civilian_directions_sheet"', "Quick destinations", "Explore Camp Crame", 'aria-label="Choose Firearm Explosive Office as destination"']) assert.ok(!html.includes(removed), removed);
    assert.equal(html.includes('role="listbox"'), panel === "search");
    assert.equal(html.includes('aria-label="Facility categories"'), panel === "search");
    assert.ok(!html.includes('aria-label="Filter facilities'));
  }
});

test("one search dropdown owns category filters, active selection and the All reset", () => {
  const value = props(); value.hud = { mode: "explore" }; value.panel = null; value.amenity = "Medical";
  let html = render(value);
  assert.ok(!html.includes('aria-label="Filter facilities'));
  assert.ok(html.includes('placeholder="Search medical…"'));
  assert.ok(!html.includes('aria-label="Facility categories"'));
  value.panel = "search";
  html = render(value);
  assert.equal((html.match(/aria-label="Facility search results"/g) ?? []).length, 1);
  assert.equal((html.match(/role="listbox"/g) ?? []).length, 1);
  assert.match(html, /aria-label="All facility categories"[^>]*aria-pressed="false"/);
  assert.ok(html.indexOf('aria-label="Facility categories"') > html.indexOf('id="civilian_facility_search"'));
  assert.ok(!html.includes('>Water</button>'));
  assert.ok(!html.includes('>Canteen</button>'));
  assert.match(html, /aria-pressed="true"[^>]*>.*?Medical<\/button>/);
  value.amenity = null;
  assert.match(render(value), /aria-label="All facility categories"[^>]*aria-pressed="true"/);
});

test("simulator endpoints appear below the Destinations heading only while search is open", () => {
  const value = props();
  value.routeControls = createElement("div", { role: "group", "aria-label": "Simulation route" }, "From and To");
  for (const hud of [value.hud, { mode: "explore" } as const]) {
    value.hud = hud;
    value.panel = null;
    assert.doesNotMatch(render(value), /aria-label="Simulation route"/);
    value.panel = "search";
    const html = render(value);
    assert.match(html, /id="civilian_facility_search"[^>]*>.*>Destinations<\/h2>.*aria-label="Simulation route".*aria-label="Facility categories"/);
  }
});

test("facility search exposes a linked combobox, selectable destination and useful empty recovery", () => {
  const value = props(); value.hud = { mode: "explore" }; value.panel = "search";
  value.results = [value.directions.selectedLocation!];
  let html = render(value);
  assert.match(html, /role="combobox"[^>]*aria-autocomplete="list"[^>]*aria-expanded="true"[^>]*aria-controls="civilian_facility_results"/);
  assert.match(html, /id="civilian_facility_results"[^>]*role="listbox"/);
  assert.match(html, /id="civilian_search_result_feo"[^>]*role="option"[^>]*aria-selected="true"/);
  assert.ok(html.includes("1 place"));
  value.results = [{ ...value.results[0], key: "@gate", kind: "civilian_gate", name: "Gate 2", code: "GATE_BONI_2" }];
  html = render(value);
  assert.ok(html.includes("Visitor entrance") && !html.includes("GATE_BONI_2"));
  value.results = []; value.query = "unmapped office";
  html = render(value);
  assert.ok(html.includes("No destinations found") && html.includes("Try a shorter name") && html.includes("Reset search"));
  value.panel = null;
  assert.match(render(value), /role="combobox"[^>]*aria-expanded="false"/);
});

test("expanded Directions offers one start action, disables pending start and hides it during guidance", () => {
  const value = props(); value.directions.routeState = { status: "ready", result: {} };
  value.directions.routeSteps = ["Follow the mapped walkway."];
  value.directions.missionStops = [value.directions.selectedLocation!];
  let html = render(value);
  assert.equal((html.match(/Start navigation to Firearm Explosive Office/g) ?? []).length, 1);
  assert.ok(!html.includes("Drag handle") && !html.includes("Route response p95") && !html.includes("Stop 1 ·"));
  assert.ok(value.hud.mode === "preview");
  value.hud = { ...value.hud, pending: true };
  assert.match(render(value), /disabled=""[^>]*id="go_route_btn"/);
  value.directions.isRouteActive = true;
  html = render(value);
  assert.ok(!html.includes('id="go_route_btn"'));
});

test("phone direction control announces follow, north reset, pending permission and unavailable readings", () => {
  const value = props(); value.panel = null;
  value.headingControl = { active: false, busy: false, heading: null, message: null, onToggle: noop, onDismiss: noop };
  assert.match(render(value), /aria-label="Align map with phone direction"[^>]*aria-pressed="false"/);
  value.headingControl.active = true; value.headingControl.heading = 90;
  assert.match(render(value), /aria-label="Stop following phone direction and reset north"[^>]*aria-pressed="true"[^>]*aria-description="Phone direction 90 degrees"/);
  value.headingControl.active = false; value.headingControl.busy = true;
  assert.match(render(value), /aria-busy="true"[^>]*disabled=""/);
  value.headingControl.message = "Phone direction is unavailable.";
  assert.match(render(value), /Phone direction is unavailable\./);
  assert.match(render(value), /Dismiss phone direction message/);
  value.panel = "search";
  assert.doesNotMatch(render(value), /Phone direction is unavailable\./);
});


test("live-session recovery exposes readable status and an explicit recovery action", () => {
  const options = props();
  options.panel = null;
  options.sessionNotice = { key: "DUPLICATE_ACTIVE_SESSION", title: "Live visit already active", detail: "Use here ends the previous live session before starting here.", actionLabel: "Use here" };
  options.onRetrySession = noop;
  const html = renderToStaticMarkup(createElement(View, options));
  assert.ok(html.includes("Live visit already active"));
  assert.ok(html.includes(">Use here</button>"));
  assert.ok(html.includes("ends the previous live session"));
  assert.ok(html.includes('aria-label="Dismiss live tracking status"'));
  assert.ok(!html.includes("DUPLICATE_ACTIVE_SESSION"));
});

test("route preview replaces search, retains full destination text, and exposes waiting recovery controls", () => {
  const value = props(); value.panel = null;
  const destination = "Fixture medical and administrative public services office with a long entrance name";
  value.hud = { mode: "preview", origin: "My location", destination, minutes: null, distanceM: null, pending: true, canRetry: true, message: "Waiting for your device location." };
  const html = render(value);
  assert.ok(html.includes('aria-label="Walking route preview"') && html.includes(destination));
  assert.ok(html.includes("Change destination") && html.includes("Clear route") && html.includes("Cancel start") && html.includes(">Retry</button>"));
  assert.ok(!html.includes('aria-label="Search campus facilities"'));
  assert.ok(!html.includes('aria-label="Facility categories"'));
  value.panel = "search";
  const search = render(value);
  assert.ok(search.includes('aria-label="Search campus facilities"') && search.includes('aria-label="Facility categories"'));
  assert.ok(!search.includes('aria-label="Walking route preview"'));
  assert.ok(!search.includes('aria-label="Filter facilities'));
});

test("active guidance stays outside collapsed directions and pauses without displaying turn distances", () => {
  const value = props(); value.panel = null;
  value.hud = { mode: "active", destination: "Fixture office", arrived: false, paused: null, distanceM: 42,
    maneuver: { id: "turn", point: [121.053, 14.608], offsetM: 42, kind: "right", instruction: "Turn right onto the next mapped path." }, following: "Arrive at Fixture office." };
  let html = render(value);
  assert.ok(html.includes('aria-label="Live walking guidance"') && html.includes("42 m") && html.includes("Then: Arrive at Fixture office."));
  assert.ok(html.includes("Overview") && !html.includes('aria-label="Search campus facilities"'));
  assert.ok(!html.includes('aria-live="polite"'));
  value.hud.paused = "Location is out of date.";
  html = render(value);
  assert.ok(html.includes('aria-label="Guidance paused"') && html.includes("Retry guidance"));
  assert.ok(!html.includes("42 m") && !html.includes("Then:"));
  value.hud.paused = null; value.hud.arrived = true; value.directions.onConfirmArrival = noop;
  assert.ok(render(value).includes("Confirm arrival"));
});


test("travel mode is chosen inside Directions before a route or start action is shown", () => {
  const value = props(); value.travelModeChosen = false; value.onTravelModeChange = noop;
  value.directions.routeState = { status: "ready", result: {} };
  const html = render(value);
  assert.ok(html.indexOf('aria-label="Travel mode"') > html.indexOf('id="civilian_directions_sheet"'));
  assert.match(html,/How are you traveling/);
  assert.match(html,/Select how you are traveling to see the route/);
  assert.match(html, /aria-label="Route planning"[^>]*>.*<dt[^>]*>From<\/dt><dd[^>]*>Current GPS location<\/dd>.*<dt[^>]*>To<\/dt><dd[^>]*>Firearm Explosive Office<\/dd>/);
  assert.doesNotMatch(html, /id="directions_header_sos_btn"|aria-label="Exit Now: start navigation to Gate 2"/);
  assert.doesNotMatch(html,/id="go_route_btn"|Step-by-step directions|aria-pressed="true"[^>]*>.*?Vehicle/);
  const picker = html.slice(html.indexOf('aria-label="Travel mode"'),html.indexOf('aria-label="Route planning"'));
  assert.equal((picker.match(/aria-pressed="false"/g) ?? []).length,2,"neither mode is silently selected");
});

test("confirmed arrival offers exit directions and browsing keeps Exit Now in More", () => {
  const value = props();
  value.hud = { mode:"active",destination:"Firearm Explosive Office",paused:null,arrived:true,maneuver:null,distanceM:0,following:null };
  value.directions.isRouteActive = true; value.directions.hasArrived = true; value.directions.onConfirmArrival = noop;
  value.directions.routeState = { status:"ready",result:{} };
  assert.match(render(value),/Get directions to Gate 2 from your current location. Your visit stays active/);
  value.hud = {mode:"explore"}; value.panel = null;
  const html = render(value);
  assert.match(html,/aria-label="More navigation actions"/);
  assert.doesNotMatch(html,/Exit Now/);
  assert.doesNotMatch(html,/Leave Camp|civilian_sidebar_logout_btn/);
  value.panel = "actions";
  assert.match(render(value),/id="civilian_navigation_actions"[^>]*>.*<button[^>]*>[^]*?Exit Now<\/button>/);
});

test("SOS confirmation renders truthful queued, skipped, unavailable, and acknowledged group states without hardcoding 4 notified units", () => {
  assert.throws(() => parseVisitorSosDispatchResult({ id: "sos-legacy" }));
  assert.throws(() => parseVisitorSosDispatchResult({
    id: "sos-bad",
    deduplicated: false,
    totalRecipients: 1,
    groups: [
      { kind: "health_service", status: "queued", recipientCount: 0, reason: null },
      { kind: "destination", status: "queued", recipientCount: 1, reason: null },
      { kind: "nearest", status: "queued", recipientCount: 1, reason: null },
      { kind: "gate", status: "queued", recipientCount: 1, reason: null },
    ],
  }));

  const units = buildSosRecipientUnits({
    destinationName: "ITMS Headquarters",
    nearestFacilityName: null,
    gateCode: "GATE_BONI_2",
  });
  const renderSos = (sosState: SosSendState, sosDispatch: VisitorSosDispatchResult | null) =>
    renderToStaticMarkup(createElement(CivilianSosHelpPanel, {
      sosState,
      sosDispatch,
      sosUnits: units,
      canSendSos: true,
      onSend: noop,
      onClose: noop,
      onReturnToGate: noop,
    }));

  const fullQueued = parseVisitorSosDispatchResult({
    id: "sos-full",
    destinationName: "ITMS Headquarters",
    nearestFacilityName: "PNP Grandstand",
    gate: "GATE_BONI_2",
    deduplicated: false,
    totalRecipients: 4,
    groups: [
      { kind: "health_service", status: "queued", recipientCount: 1, reason: null },
      { kind: "destination", status: "queued", recipientCount: 1, reason: null },
      { kind: "nearest", status: "queued", recipientCount: 1, reason: null },
      { kind: "gate", status: "queued", recipientCount: 1, reason: null },
    ],
  });
  const fullHtml = renderSos("sent", fullQueued);
  assert.match(fullHtml, /SOS Queued/);
  assert.match(fullHtml, /Queued for all 4 response groups/);
  assert.match(fullHtml, /SOS queued for all 4 response groups\./);
  assert.equal((fullHtml.match(/>Queued<\/span>/g) ?? []).length, 4);
  assert.doesNotMatch(fullHtml, /Notified|4 response units notified|SOS sent to all 4 response units/);

  const stalePartial = parseVisitorSosDispatchResult({
    id: "sos-stale",
    destinationName: "ITMS Headquarters",
    nearestFacilityName: null,
    gate: "GATE_BONI_2",
    deduplicated: false,
    totalRecipients: 3,
    groups: [
      { kind: "health_service", status: "queued", recipientCount: 1, reason: null },
      { kind: "destination", status: "queued", recipientCount: 1, reason: null },
      { kind: "nearest", status: "skipped", recipientCount: 0, reason: "stale_gps" },
      { kind: "gate", status: "queued", recipientCount: 1, reason: null },
    ],
  });
  const staleHtml = renderSos("sent", stalePartial);
  assert.match(staleHtml, /Partial SOS/);
  assert.match(staleHtml, /Queued for 3 of 4 response groups/);
  assert.match(staleHtml, /SOS queued for 3 of 4 response groups\. Nearby responders could not be selected because your GPS location is outdated\./);
  assert.equal((staleHtml.match(/>Queued<\/span>/g) ?? []).length, 3);
  assert.equal((staleHtml.match(/>Skipped<\/span>/g) ?? []).length, 1);

  const mixedAckUnavailable = parseVisitorSosDispatchResult({
    id: "sos-ack",
    destinationName: "ITMS Headquarters",
    nearestFacilityName: null,
    gate: "GATE_BONI_2",
    deduplicated: true,
    totalRecipients: 2,
    groups: [
      { kind: "health_service", status: "acknowledged", recipientCount: 1, reason: null },
      { kind: "destination", status: "unavailable", recipientCount: 0, reason: "no_eligible_responders" },
      { kind: "nearest", status: "skipped", recipientCount: 0, reason: "missing_gps" },
      { kind: "gate", status: "acknowledged", recipientCount: 1, reason: null },
    ],
  });
  const mixedHtml = renderSos("sent", mixedAckUnavailable);
  assert.equal((mixedHtml.match(/Acknowledged<\/span>/g) ?? []).length, 2);
  assert.equal((mixedHtml.match(/>Unavailable<\/span>/g) ?? []).length, 1);
  assert.equal((mixedHtml.match(/>Skipped<\/span>/g) ?? []).length, 1);
  assert.match(mixedHtml, /Destination lobby has no active responders assigned\./);
});

test("SOS send clears stale dispatch on failure, stays retryable, and renders truthful partial coverage after retry", async () => {
  const states: SosSendState[] = [];
  let latestState: SosSendState = "idle";
  let latestDispatch: VisitorSosDispatchResult | null = null;
  let attempts = 0;
  const staleDispatch: VisitorSosDispatchResult = {
    id: "sos-retry",
    destinationName: "ITMS Headquarters",
    nearestFacilityName: null,
    gate: "GATE_BONI_2",
    deduplicated: false,
    totalRecipients: 3,
    groups: [
      { kind: "health_service", status: "queued", recipientCount: 1, reason: null },
      { kind: "destination", status: "queued", recipientCount: 1, reason: null },
      { kind: "nearest", status: "skipped", recipientCount: 0, reason: "stale_gps" },
      { kind: "gate", status: "queued", recipientCount: 1, reason: null },
    ],
  };

  const sendWithRetry = async () => {
    attempts++;
    if (attempts === 1) throw new Error("NO_SOS_RECIPIENTS");
    return staleDispatch;
  };

  const firstOk = await executeSosSend(
    sendWithRetry,
    (next) => { latestState = next; states.push(next); },
    (dispatch) => { latestDispatch = dispatch; },
  );
  assert.equal(firstOk, false);
  assert.equal(latestState, "error");
  assert.equal(latestDispatch, null);

  const errorHtml = renderToStaticMarkup(createElement(CivilianSosHelpPanel, {
    sosState: latestState,
    sosDispatch: latestDispatch,
    sosUnits: buildSosRecipientUnits({ destinationName: "ITMS Headquarters", gateCode: "GATE_BONI_2" }),
    canSendSos: true,
    onSend: noop,
    onClose: noop,
    onReturnToGate: noop,
  }));
  assert.match(errorHtml, /SOS could not be sent/);
  assert.match(errorHtml, />Send SOS<\/button>/);

  const retryOk = await executeSosSend(
    sendWithRetry,
    (next) => { latestState = next; states.push(next); },
    (dispatch) => { latestDispatch = dispatch; },
  );
  assert.equal(retryOk, true);
  assert.equal(latestState, "sent");
  assert.deepEqual(states, ["sending", "error", "sending", "sent"]);

  const retriedHtml = renderToStaticMarkup(createElement(CivilianSosHelpPanel, {
    sosState: latestState,
    sosDispatch: latestDispatch,
    sosUnits: buildSosRecipientUnits({ destinationName: "ITMS Headquarters", gateCode: "GATE_BONI_2" }),
    canSendSos: true,
    onSend: noop,
    onClose: noop,
    onReturnToGate: noop,
  }));
  assert.match(retriedHtml, /SOS queued for 3 of 4 response groups\./);
  assert.doesNotMatch(retriedHtml, /Send SOS<\/button>/);
});
