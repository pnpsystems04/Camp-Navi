import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement, type ComponentProps, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SearchablePicker, { filterSearchablePickerOptions } from "../../src/components/SearchablePicker";
import DepartmentPicker, { departmentPickerOptions } from "../../src/components/admin/DepartmentPicker";
import { createCrameCampusNetwork } from "../../src/features/network/crameCampusNetwork";
import { builderSimulationContext } from "../../src/features/navigation/builderSimulation";
import type { CivilianNavigationViewProps } from "../../src/components/civilian/CivilianNavigationView";

const stubBrowserAssets = {
  name: "stub-browser-assets",
  setup(builder: import("esbuild").PluginBuild) {
    builder.onResolve({ filter: /\.css$|\?url$/ }, (args) => ({ path: args.path, namespace: "empty-asset" }));
    builder.onLoad({ filter: /.*/, namespace: "empty-asset" }, () => ({ contents: "export default '';", loader: "js" }));
  },
};

const simulatorOutput = resolve(".system_generated/tests/gps-field-simulator.mjs");
const simulatorBundle = await build({
  entryPoints: [resolve("src/components/development/GpsFieldSimulator.tsx")],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  loader: { ".png": "dataurl", ".css": "empty" },
  jsx: "automatic",
  plugins: [stubBrowserAssets],
});
await mkdir(dirname(simulatorOutput), { recursive: true });
await writeFile(simulatorOutput, simulatorBundle.outputFiles[0].text);
const { default: GpsFieldSimulator } = await import(pathToFileURL(simulatorOutput).href) as {
  default: ComponentType<{
    context?: ReturnType<typeof builderSimulationContext>;
    onBack?: () => void;
    initialDark?: boolean;
  }>;
};

const viewOutput = resolve(".system_generated/tests/civilian-nav-view-sim-pickers.mjs");
const viewBundle = await build({
  entryPoints: [resolve("src/components/civilian/CivilianNavigationView.tsx")],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  loader: { ".png": "dataurl", ".css": "empty" },
  jsx: "automatic",
  plugins: [stubBrowserAssets],
});
await writeFile(viewOutput, viewBundle.outputFiles[0].text);
const { default: CivilianNavigationView } = await import(pathToFileURL(viewOutput).href) as {
  default: ComponentType<CivilianNavigationViewProps>;
};

const noop = () => undefined;

test("SearchablePicker simulator theme matches aliases, codes, multi-word terms, and special origin labels", () => {
  const options = [
    { key: "@gate", name: "Gate 2", code: "GATE_BONI_2", aliases: ["Santolan Gate", "Visitor entrance"] },
    { key: "nhq", name: "Philippine National Police Headquarters", code: "NHQ", aliases: ["Main Building"] },
    { key: "feo", name: "Firearm Explosive Office", code: "FEO", aliases: ["Firearms and Explosives Office"] },
  ];

  assert.deepEqual(filterSearchablePickerOptions(options, "nhq").map(item => item.key), ["nhq"]);
  assert.deepEqual(filterSearchablePickerOptions(options, "santolan gate").map(item => item.key), ["@gate"]);
  assert.deepEqual(filterSearchablePickerOptions(options, "firearms office").map(item => item.key), ["feo"]);
  assert.equal(filterSearchablePickerOptions(options, "condo").length, 0);

  const emptyFrom = renderToStaticMarkup(createElement(SearchablePicker, {
    label: "From",
    listLabel: "Starting points",
    placeholder: "Search starting point",
    clearLabel: "Clear starting point",
    emptyMessage: "No starting points match your search.",
    value: "",
    options,
    onChange: noop,
    theme: "simulator",
  }));
  assert.match(emptyFrom, /role="combobox"/);
  assert.match(emptyFrom, /placeholder="Search starting point"/);
  assert.doesNotMatch(emptyFrom, /aria-label="Clear starting point"/);

  const mapOrigin = renderToStaticMarkup(createElement(SearchablePicker, {
    label: "From",
    listLabel: "Starting points",
    placeholder: "Search starting point",
    clearLabel: "Clear starting point",
    emptyMessage: "No starting points match your search.",
    value: "@map",
    selectedLabel: "Map point",
    options,
    onChange: noop,
    theme: "simulator",
  }));
  assert.match(mapOrigin, /value="Map point"/);
  assert.match(mapOrigin, /aria-label="Clear starting point"/);
});

test("Destinations panel renders searchable From and To comboboxes instead of native select elements", () => {
  const options = [
    { key: "@gate", name: "Gate 2", code: "GATE_BONI_2", aliases: ["Santolan Gate"] },
    { key: "feo", name: "Firearm Explosive Office", code: "FEO" },
  ];
  const routeControls = createElement(
    "div",
    { className: "gps-lab-route", role: "group", "aria-label": "Simulation route" },
    createElement(SearchablePicker, {
      label: "From",
      listLabel: "Starting points",
      placeholder: "Search starting point",
      clearLabel: "Clear starting point",
      emptyMessage: "No starting points match your search.",
      value: "",
      options,
      onChange: noop,
      theme: "simulator",
    }),
    createElement(SearchablePicker, {
      label: "To",
      listLabel: "Simulation destinations",
      placeholder: "Search destination",
      clearLabel: "Clear destination",
      emptyMessage: "No destinations match your search.",
      value: "",
      options,
      onChange: noop,
      theme: "simulator",
    }),
  );

  const html = renderToStaticMarkup(createElement(CivilianNavigationView, {
    hud: { mode: "explore" },
    onOverview: noop,
    onRetryGuidance: noop,
    onCancelStart: noop,
    activeTripSummary: null,
    map: createElement("div", { "aria-label": "Simulated campus map" }),
    viewToggle: null,
    routeControls,
    query: "",
    onQueryChange: noop,
    panel: "search",
    onPanelChange: noop,
    results: [],
    onSelect: noop,
    amenity: null,
    onAmenityChange: noop,
    gpsMessage: "Choose a starting point in From.",
    onLocate: noop,
    destinationSearch: true,
    directions: {
      isDarkMode: false,
      onToggleDarkMode: noop,
      selectedLocation: null,
      returningToGate: false,
      civilianGate: { id: "gate", name: "Gate 2", code: "GATE_BONI_2", position: [14.61, 121.053], source: "published" },
      displayGateCode: "GATE_BONI_2",
      originLabel: "Choose a starting point",
      onStartRoute: noop,
      estimatedWalkMinutes: 0,
      routeState: { status: "idle", result: null },
      routeSteps: [],
      routeLoading: false,
      routeError: null,
      routeReason: null,
      roadblockAdvisory: { kind: "none", message: null, activeRoadblocks: [], routeRoadblocks: [] },
      p95DurationMs: null,
      onFocusRoute: noop,
      onClearDirections: noop,
      onRetryRoute: noop,
      onReturnToGate: noop,
      onExitNow: noop,
      onAddStop: noop,
    },
  }));

  assert.match(html, /id="civilian_facility_search"[^>]*>.*>Destinations<\/h2>.*aria-label="Simulation route"/);
  assert.match(html, /placeholder="Search starting point"/);
  assert.match(html, /placeholder="Search destination"/);
  assert.doesNotMatch(html, /<select\b/);
});

test("GpsFieldSimulator renders with builder context without exposing condo facilities", () => {
  const context = builderSimulationContext(createCrameCampusNetwork());
  const html = renderToStaticMarkup(createElement(GpsFieldSimulator, { context, onBack: noop }));
  assert.match(html, /GPS Field Simulator/);
  assert.match(html, /166 public facilities from Map Builder/);
  assert.doesNotMatch(html, /\bcondo\b/i);
});

test("DepartmentPicker excludes restricted officer condos from default and map-supplied facilities", () => {
  const options = departmentPickerOptions([
    { name: "CONDO 6", code: "" },
    { name: "Condo 15", code: "" },
    { name: "Officer Housing", code: "Condominium" },
    { name: "Fiscal quarters", code: "" },
  ]);
  assert.equal(options.some(item => /\bcondo(?:minium)?s?\b/i.test(`${item.name} ${item.code ?? ""}`)), false);
  assert.equal(options.some(item => item.name === "Fiscal quarters"), true);
  assert.equal(options.some(item => item.name === "PNP Training Service Dormitory"), true);

  const html = renderToStaticMarkup(createElement(DepartmentPicker, {
    value: "",
    facilities: [{ name: "CONDO 6" }],
    onChange: noop,
  }));
  assert.match(html, /placeholder="Search departments or facilities"/);
});
