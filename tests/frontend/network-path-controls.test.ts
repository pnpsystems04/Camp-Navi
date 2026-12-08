import assert from "node:assert/strict";
import test from "node:test";
import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NetworkPathControls from "../../src/components/network/NetworkPathControls";
import type { NetworkEdge } from "../../src/features/network/types";
import { createCrameCampusNetwork } from "../../src/features/network/crameCampusNetwork";

const path: NetworkEdge = { id: "chosen-path", name: "Hospital access", source: "a", target: "b", coordinates: [[121.053, 14.608], [121.0531, 14.608]], access: "public", open: true, direction: "both" };
const noop = () => {};

test("path removal requires a selected segment and preserves distinct drawing controls", () => {
  const html = renderToStaticMarkup(NetworkPathControls({ paths: [path], onSelectPath: noop, mode: "remove", disabled: false, onModeChange: noop, onRemove: noop }));
  assert.match(html, /aria-label="Path actions"/);
  assert.match(html, /aria-pressed="true">Remove path/);
  assert.match(html, /Click anywhere along a path line to select its whole segment/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>.*Remove selected path<\/button>/);
  const draw = renderToStaticMarkup(NetworkPathControls({ paths: [path], onSelectPath: noop, mode: "draw", disabled: false, selectedPath: path, onModeChange: noop, onRemove: noop }));
  assert.match(draw, /aria-pressed="true">Draw path/);
  assert.doesNotMatch(draw, /Remove selected path/);
});

test("selected path actions identify the segment, escape names, and respect edit guards", () => {
  const html = renderToStaticMarkup(NetworkPathControls({ paths: [path], onSelectPath: noop, mode: "remove", selectedPath: { ...path, name: "Access <img src=x>" }, disabled: false, onModeChange: noop, onRemove: noop }));
  assert.match(html, /Access &lt;img src=x&gt; · \d+ m selected in purple/);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /disabled=""/);
  const guarded = renderToStaticMarkup(NetworkPathControls({ paths: [path], onSelectPath: noop, mode: "remove", selectedPath: path, disabled: true, onModeChange: noop, onRemove: noop }));
  assert.equal((guarded.match(/disabled=""/g) ?? []).length, 4);
  assert.match(guarded, /Undo restores a removed segment/);
});

test("path controls delegate drawing, removal mode, and the explicit removal command separately", () => {
  const commands: string[] = [];
  const tree = NetworkPathControls({ paths: [path], onSelectPath: noop, mode: "remove", selectedPath: path, disabled: false, onModeChange: (mode) => commands.push(mode), onRemove: () => commands.push("delete-selected") });
  function clickButtons(node: ReactNode): void {
    if (Array.isArray(node)) { node.forEach(clickButtons); return; }
    if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return;
    if (node.type === "button") node.props.onClick?.();
    else clickButtons(node.props.children);
  }
  clickButtons(tree);
  assert.deepEqual(commands, ["draw", "remove", "delete-selected"]);
});

test("the existing-path picker includes all preloaded and closed campus segments without a result cap", () => {
  const campus = createCrameCampusNetwork();
  const html = renderToStaticMarkup(NetworkPathControls({ mode: "remove", paths: campus.edges, selectedPath: campus.edges[0], disabled: false, onModeChange: noop, onSelectPath: noop, onRemove: noop }));
  assert.equal((html.match(/<option/g) ?? []).length, campus.edges.length + 1);
  assert.match(html, /Choose from 559 network paths/);
  assert.match(html, /Preloaded, saved, and newly drawn network paths can all be removed/);
  assert.match(html, / · Closed/);
  for (const edge of campus.edges) assert.ok(html.includes(`value="${edge.id}"`), edge.id);
  const empty = renderToStaticMarkup(NetworkPathControls({ mode: "remove", paths: [], disabled: false, onModeChange: noop, onSelectPath: noop, onRemove: noop }));
  assert.match(empty, /<select[^>]*disabled=""/);
});

test("selecting an existing path forwards its exact ID independently of removal", () => {
  const commands: string[] = [];
  const tree = NetworkPathControls({ mode: "remove", paths: [path], disabled: false, onModeChange: noop, onSelectPath: (id) => commands.push(id), onRemove: () => commands.push("removed") });
  function selectPath(node: ReactNode): boolean {
    if (Array.isArray(node)) return node.some(selectPath);
    if (!isValidElement<{ children?: ReactNode; onChange?: (event: { currentTarget: { value: string } }) => void }>(node)) return false;
    if (node.type === "select") { node.props.onChange?.({ currentTarget: { value: path.id } }); return true; }
    return selectPath(node.props.children);
  }
  assert.equal(selectPath(tree), true);
  assert.deepEqual(commands, [path.id]);
});

test("Remove selected path is immediately beside Remove path in the command row", () => {
  const html = renderToStaticMarkup(NetworkPathControls({ mode: "remove", paths: [path], selectedPath: path, disabled: false, onModeChange: noop, onSelectPath: noop, onRemove: noop }));
  const row = html.match(/<div class="network-path-commands"[^>]*>(.*?)<\/div>/)?.[1];
  assert.ok(row);
  assert.match(row, /Remove path<\/button><button[^>]*class="network-path-remove"/);
  assert.match(row, /Remove selected path/);
  assert.doesNotMatch(row, /<select/);
});

test("multi-selected paths display batch count, combined length, and a Clear selection action", () => {
  const second: NetworkEdge = { ...path, id: "chosen-path-2", name: "Side walkway", coordinates: [[121.0531, 14.608], [121.0532, 14.608]] };
  const commands: string[] = [];
  const props = { mode: "remove" as const, paths: [path, second], selectedPaths: [path, second], disabled: false, onModeChange: noop, onSelectPath: noop, onRemove: () => commands.push("remove-batch"), onClearSelection: () => commands.push("clear-batch") };
  const html = renderToStaticMarkup(NetworkPathControls(props));
  assert.match(html, /Remove selected paths \(2\)/);
  assert.match(html, /Clear selection/);
  assert.match(html, /2 path segments · \d+ m selected in purple/);

  const tree = NetworkPathControls(props);
  function clickButtons(node: ReactNode): void {
    if (Array.isArray(node)) { node.forEach(clickButtons); return; }
    if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return;
    if (node.type === "button") node.props.onClick?.();
    else clickButtons(node.props.children);
  }
  clickButtons(tree);
  assert.deepEqual(commands, ["remove-batch", "clear-batch"]);
});
