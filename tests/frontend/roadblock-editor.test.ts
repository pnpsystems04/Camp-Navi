import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import RoadblockDetailsForm from "../../src/components/admin/RoadblockDetailsForm";
import type { CampRoadblock } from "../../src/contracts/runtimeOperations";

const panelOutput = resolve(".system_generated/tests/tactical-roadblocks-panel.mjs");
const bundledPanel = await build({
  entryPoints: [resolve("src/components/admin/TacticalRoadblocksPanel.tsx")],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  jsx: "automatic",
  plugins: [{
    name: "stub-css-and-map",
    setup(builder) {
      builder.onResolve({ filter: /\.css$/ }, args => ({ path: args.path, namespace: "stub-css" }));
      builder.onLoad({ filter: /.*/, namespace: "stub-css" }, () => ({ contents: "", loader: "js" }));
      builder.onResolve({ filter: /^\.\.\/network\/NetworkMap$/ }, () => ({ path: "map", namespace: "test-map" }));
      builder.onLoad({ filter: /.*/, namespace: "test-map" }, () => ({ contents: "export default function NetworkMap() { return null; }", loader: "js" }));
    },
  }],
});
await mkdir(dirname(panelOutput), { recursive: true });
await writeFile(panelOutput, bundledPanel.outputFiles[0].text);
const { default: TacticalRoadblocksPanel } = await import(pathToFileURL(panelOutput).href) as {
  default: ComponentType<{
    isOpen: boolean;
    onClose: () => void;
    fetchAsAdmin: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  }>;
};

test("roadblock form uses a selected path, removes manual naming/radius and offers removal for a saved closure", () => {
  const draft: CampRoadblock = { id: "roadblock-fixture", title: "Maintenance roadblock", locationName: "Fixture path", reason: "maintenance", description: "", center: [14.60785,121.0533], radiusMeters: 5, isActive: true,
    startsAt: new Date().toISOString(), expiresAt: new Date(Date.now()+3600_000).toISOString(), edgeId: "fixture", path: [[121.0533,14.60785],[121.0534,14.60785]] };
  const noop = () => {};
  const html = renderToStaticMarkup(createElement(RoadblockDetailsForm, { draft, saving: false, loading: false, onChange: noop, onSave: noop, onCancel: noop, onRemove: noop, onCloseFullStreet: noop }));
  for (const label of ["Selected path", "Fixture path", "Expand to full street", "Reason", "Expires (Asia/Manila)", "Visitor notice", "Save roadblock", "Remove roadblock"]) assert.ok(html.includes(label), label);
  assert.doesNotMatch(html, /<label>Title|<label>Location name|Radius|type="number"/);
});

test("roadblock modal header provides an active Facilities toggle, Point A to Point B instructions, and occludes the map help banner", () => {
  const html = renderToStaticMarkup(createElement(TacticalRoadblocksPanel, {
    isOpen: true,
    onClose: () => {},
    fetchAsAdmin: async () => new Response(JSON.stringify({ roadblocks: [] }), { status: 200 }),
  }));
  assert.match(html, /<button[^>]*class="network-button network-label-toggle"[^>]*aria-pressed="true"[^>]*>.*Facilities<\/button>/);
  assert.match(html, /Select Point A to Point B/);
  assert.match(html, /<p class="roadblock-map-help" role="status" data-map-occlusion="true"/);
});
