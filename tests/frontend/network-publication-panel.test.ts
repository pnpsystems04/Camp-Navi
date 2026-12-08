import assert from "node:assert/strict";
import test from "node:test";
import { isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NetworkPublicationPanel from "../../src/components/network/NetworkPublicationPanel";
import { validatePublication, type PublicationContext, type PublicationFinding, type PublicationValidation } from "../../src/features/network/publicationValidator";
import type { NavigationNetwork, TravelMode } from "../../src/features/network/types";

type Props = ComponentProps<typeof NetworkPublicationPanel>;
interface ControlProps { children?: ReactNode; disabled?: boolean; onClick?: () => void }
const version = { id: "11111111-1111-1111-1111-111111111111", name: "Reviewed campus", revision: 4, savedAt: "2026-11-08T01:00:00Z" };
const ok: PublicationContext = { canPublish: true, archived: false, newerRevision: false, lifecycleReady: true };
const noop = () => {};

function textContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textContent).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textContent(node.props.children);
  return "";
}
function controls(node: ReactNode): Array<ReactElement<ControlProps>> {
  if (Array.isArray(node)) return node.flatMap(controls);
  if (!isValidElement<ControlProps>(node)) return [];
  return [node, ...controls(node.props.children)];
}
function buttons(props: Props) {
  return controls(NetworkPublicationPanel(props)).filter(node => node.type === "button");
}
function publishButton(props: Props) {
  const button = buttons(props).find(node => textContent(node).includes("Publish this version"));
  assert.ok(button);
  return button;
}

function fixture(modes: TravelMode[] = ["walk", "vehicle"]): NavigationNetwork {
  return {
    version: 1,
    name: "Synthetic publication fixture",
    entryNodeId: "gate",
    nodes: [{ id: "gate", point: [121.053, 14.608] }, { id: "door", point: [121.0531, 14.608] }],
    edges: [{ id: "road", source: "gate", target: "door", coordinates: [[121.053, 14.608], [121.0531, 14.608]], access: "public", open: true, direction: "both", pathType: "road", modes: ["walk", "vehicle"] }],
    places: [{ id: "place", name: "Synthetic destination", code: "", aliases: [], point: [121.0531, 14.608], access: "public" }],
    entrances: [{ id: "entry", placeId: "place", nodeId: "door", name: "Synthetic entrance", approved: true, modes }],
  };
}

test("error findings disable publishing and wire Locate, Auto-fix, and Save my own copy buttons", () => {
  const located: PublicationFinding[] = [];
  let autoFixCalls = 0;
  let saveCopyCalls = 0;
  const validation: PublicationValidation = {
    blocking: true,
    coverage: { walk: { routable: 0, total: 1 } },
    findings: [
      { id: "version-owner", severity: "error", category: "version", message: "Only the map owner can publish this version." },
      { id: "route-unreachable-place", severity: "error", category: "connectivity", message: "Destination cannot be reached from Gate 2 by walking.", targetId: "place", point: [121.0531, 14.608] },
      { id: "dead-ends", severity: "warning", category: "data", message: "1 public path ends without reaching an entrance or Gate 2.", point: [121.0532, 14.608] },
    ],
  };
  const props: Props = {
    version: { ...version, access: "editor" },
    validation,
    busy: false,
    fixableCount: 3,
    onPublish: noop,
    onLocate: finding => located.push(finding),
    onAutoFix: () => { autoFixCalls++; },
    onSaveCopy: () => { saveCopyCalls++; },
  };
  const html = renderToStaticMarkup(NetworkPublicationPanel(props));
  assert.match(html, /aria-label="Publication readiness"/);
  assert.match(html, /Reviewed campus · revision 4/);
  assert.match(html, /2 errors block publishing/);
  assert.match(html, /Walk: 0\/1 destinations routable/);
  assert.match(html, /Destination cannot be reached from Gate 2 by walking\./);
  assert.match(html, /Auto-fix map issues \(3\)/);
  assert.match(html, /Save my own copy/);
  assert.equal(publishButton(props).props.disabled, true);

  const panelButtons = buttons(props);
  const locateButtons = panelButtons.filter(node => textContent(node) === "Locate");
  assert.equal(locateButtons.length, 2);
  locateButtons[0].props.onClick?.();
  assert.equal(located.length, 1);
  assert.equal(located[0].id, "route-unreachable-place");

  const autoFixButton = panelButtons.find(node => textContent(node).includes("Auto-fix map issues"));
  assert.ok(autoFixButton);
  autoFixButton.props.onClick?.();
  assert.equal(autoFixCalls, 1);

  const saveCopyButton = panelButtons.find(node => textContent(node) === "Save my own copy");
  assert.ok(saveCopyButton);
  saveCopyButton.props.onClick?.();
  assert.equal(saveCopyCalls, 1);
});

test("warnings allow publishing, respect busy and dirty auto-save notice, and delegate explicit click", () => {
  let calls = 0;
  const validation: PublicationValidation = {
    blocking: false,
    coverage: { walk: { routable: 1, total: 1 }, vehicle: { routable: 1, total: 1 } },
    findings: [
      { id: "proposed-entrances", severity: "warning", category: "access", message: "2 approved entrances need physical check." },
      { id: "change-destinations", severity: "info", category: "change", message: "Compared with the live visitor map: 1 destination added, 0 removed." },
    ],
  };
  const props: Props = { version, validation, busy: false, dirty: true, onPublish: () => { calls++; } };
  const button = publishButton(props);
  assert.equal(calls, 0, "rendering a ready panel never publishes automatically");
  assert.equal(button.props.disabled, false);
  button.props.onClick?.();
  assert.equal(calls, 1);
  assert.equal(publishButton({ ...props, busy: true }).props.disabled, true);
  assert.equal(publishButton({ ...props, version: { ...version, access: "editor" } }).props.disabled, true);

  const html = renderToStaticMarkup(NetworkPublicationPanel(props));
  assert.match(html, /data-status="warning"/);
  assert.match(html, /Ready to publish · 1 warning to review/);
  assert.match(html, /Walk: 1\/1 · Vehicle: 1\/1 destinations routable/);
  assert.match(html, /Unsaved changes will be saved automatically when you publish\./);
  assert.match(html, /href="\/camp-map" target="_blank" rel="noopener noreferrer"/);
});

test("clean ready state shows ready banner and escapes version and finding content", () => {
  const clean: PublicationValidation = { blocking: false, coverage: { walk: { routable: 2, total: 2 } }, findings: [] };
  const readyHtml = renderToStaticMarkup(NetworkPublicationPanel({ validation: clean, busy: false, onPublish: noop }));
  assert.match(readyHtml, /Unsaved draft · saving automatically on publish/);
  assert.match(readyHtml, /data-status="ready"/);
  assert.match(readyHtml, /Ready to publish · All automatic checks passed/);

  const xssValidation: PublicationValidation = {
    blocking: true,
    coverage: {},
    findings: [{ id: "unsafe", severity: "error", category: "data", message: "<script>alert(1)</script>" }],
  };
  const escaped = renderToStaticMarkup(NetworkPublicationPanel({
    version: { ...version, name: '<img src=x onerror="unsafe">' },
    validation: xssValidation,
    busy: false,
    onPublish: noop,
  }));
  assert.doesNotMatch(escaped, /<img|<script>/);
  assert.match(escaped, /&lt;img/);
  assert.match(escaped, /&lt;script&gt;alert/);
});

test("integration with validatePublication catches mode routing, restricted areas, version blockers, and non-blocking one-way warnings", () => {
  const walkOnly = fixture(["walk", "vehicle"]);
  walkOnly.edges[0].modes = ["walk"];
  const vehicleBlocked = validatePublication(walkOnly, ok);
  assert.equal(vehicleBlocked.blocking, true);
  assert.ok(vehicleBlocked.findings.some(f => f.id === "route-unreachable-place" && /by vehicle/.test(f.message)));
  assert.equal(publishButton({ version, validation: vehicleBlocked, busy: false, onPublish: noop }).props.disabled, true);

  const oneWay = fixture(["walk", "vehicle"]);
  oneWay.edges[0].vehicleDirection = "forward";
  const trapResult = validatePublication(oneWay, ok);
  assert.equal(trapResult.blocking, false);
  assert.ok(trapResult.findings.some(f => f.severity === "warning" && f.id === "return-vehicle-place"));

  const restricted = fixture(["walk"]);
  restricted.restrictedAreas = [{ id: "zone", coordinates: [[121.05309, 14.60799], [121.05311, 14.60799], [121.05311, 14.60801], [121.05309, 14.60801], [121.05309, 14.60799]] }];
  const restrictedResult = validatePublication(restricted, ok);
  assert.equal(restrictedResult.blocking, true);
  assert.ok(restrictedResult.findings.some(f => f.severity === "error" && f.category === "security"));

  const archivedResult = validatePublication(fixture(["walk"]), { ...ok, archived: true });
  assert.equal(archivedResult.blocking, true);
  assert.ok(archivedResult.findings.some(f => f.id === "version-archived"));
});
