import assert from "node:assert/strict";
import test from "node:test";
import { isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NetworkVersionsPanel from "../../src/components/network/NetworkVersionsPanel";

type Props = ComponentProps<typeof NetworkVersionsPanel>;
interface ControlProps {
  children?: ReactNode; disabled?: boolean; value?: string; maxLength?: number;
  onClick?: () => void; onChange?: (event: { currentTarget: { value: string } }) => void;
}
const version = { id: "a0000000-0000-4000-8000-000000000001", name: "Main map", revision: 3, savedAt: "2026-11-07T06:00:00Z" };
const noop = () => {};
const base: Props = { versions: [version], current: version, name: "Event layout", loading: false, error: "", disabled: false,
  onName: noop, onCopy: noop, onManage: noop };
function controls(node: ReactNode): Array<ReactElement<ControlProps>> {
  if (Array.isArray(node)) return node.flatMap(controls);
  if (!isValidElement<ControlProps>(node)) return [];
  return [node, ...controls(node.props.children)];
}
function text(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(text).join("");
  return isValidElement<ControlProps>(node) ? text(node.props.children) : "";
}
function button(props: Props, name: string) {
  const result = controls(NetworkVersionsPanel(props)).find(node => node.type === "button" && text(node.props.children) === name);
  assert.ok(result, `${name} button exists`);
  return result;
}

test("version panel explains updates, independent copies and publication without changing visitor routes", () => {
  const html = renderToStaticMarkup(NetworkVersionsPanel(base));
  assert.match(html, /aria-label="Map versions"/);
  assert.match(html, /Editing Main map · revision 3/);
  assert.match(html, /Save updates this map/);
  assert.match(html, /The original version stays unchanged/);
  assert.match(html, /Visitor routes change only after publication/);
  assert.match(html, /Map management \(1\)/);
  assert.match(html, /Browse map previews/);
  assert.match(html, /maxLength="120"/i);
  assert.doesNotMatch(html, /<select|<option|Open selected version|Refresh/);
});

test("version panel escapes server names and errors and exposes an alert", () => {
  const dangerous = '<img src=x onerror="alert(1)">';
  const html = renderToStaticMarkup(NetworkVersionsPanel({ ...base, versions: [{ ...version, name: dangerous }], current: { ...version, name: dangerous }, error: dangerous }));
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
  assert.match(html, /role="alert"/);
});

test("version panel delegates renaming, copying and opening the gallery as separate commands", () => {
  const calls: string[] = [];
  const props: Props = { ...base, onName: name => calls.push(`name:${name}`),
    onCopy: () => calls.push("copy"), onManage: () => calls.push("manage") };
  const nodes = controls(NetworkVersionsPanel(props));
  assert.deepEqual(calls, [], "rendering does not trigger saves or open a version");
  nodes.find(node => node.type === "input")!.props.onChange?.({ currentTarget: { value: "Event revised" } });
  button(props, "Save as new version").props.onClick?.();
  button(props, "Map management (1)").props.onClick?.();
  assert.deepEqual(calls, ["name:Event revised", "copy", "manage"]);
});

test("version controls respect edit guards, loading and required name", () => {
  for (const node of controls(NetworkVersionsPanel({ ...base, disabled: true })).filter(node => ["button", "input", "select"].includes(String(node.type)))) {
    assert.equal(node.props.disabled, true, `${node.type} respects disabled state`);
  }
  assert.equal(button({ ...base, name: "   " }, "Save as new version").props.disabled, true);
  const loading = { ...base, loading: true };
  assert.equal(button(loading, "Map management (…)").props.disabled, true);
  const loadingMarkup = renderToStaticMarkup(NetworkVersionsPanel(loading));
  assert.match(loadingMarkup, /role="status">Loading versions/);
  assert.doesNotMatch(loadingMarkup, /Map management \(1\)/);
  const empty = { ...base, current: undefined, versions: [] };
  assert.match(renderToStaticMarkup(NetworkVersionsPanel(empty)), /Editing an unsaved version/);
  assert.equal(button(empty, "Map management (0)").props.disabled, false, "the empty gallery remains accessible");
});

test("panel saves a pending rename explicitly and distinguishes draft saving from saved-card duplication", () => {
  const calls: string[] = [];
  const props: Props = { ...base, dirty: false, cloudSaved: true, onSave: () => calls.push("save"), onCopy: () => calls.push("copy-current-draft") };
  const html = renderToStaticMarkup(NetworkVersionsPanel(props));
  assert.match(html, /Name change pending/);
  assert.match(html, /Save applies “Event layout” to this version/);
  assert.match(html, /Unsaved changes/);
  assert.match(html, /including its name/);
  assert.match(html, /Keep a separate copy/);
  assert.equal(button(props, "Save changes").props.disabled, false);
  button(props, "Save changes").props.onClick?.();
  button(props, "Save as new version").props.onClick?.();
  assert.deepEqual(calls, ["save", "copy-current-draft"]);
  const saved = { ...props, name: version.name };
  assert.equal(button(saved, "Save changes").props.disabled, true);
  assert.match(renderToStaticMarkup(NetworkVersionsPanel(saved)), /Current version saved to cloud/);
});

test("panel reports the precise published revision and requires archive restoration", () => {
  const published = { ...version, publication: { networkId: "19", revision: 2, publishedAt: version.savedAt, active: true } };
  const html = renderToStaticMarkup(NetworkVersionsPanel({ ...base, current: published, name: published.name, cloudSaved: true }));
  assert.match(html, /Published revision 2 · draft changes/);
  assert.match(html, /Visitors use published revision 2/);
  const archived = { ...version, archivedAt: version.savedAt };
  const props: Props = { ...base, current: archived, onSave: noop };
  assert.match(renderToStaticMarkup(NetworkVersionsPanel(props)), /Restore this version in Map management before editing/);
  assert.equal(button(props, "Save changes").props.disabled, true);
  assert.equal(button(props, "Save as new version").props.disabled, false);
  assert.equal(button(props, "Map management (1)").props.disabled, false);
});
