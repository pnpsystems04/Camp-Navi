import assert from "node:assert/strict";
import test from "node:test";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NetworkVersionGallery, { filterMapVersions, mapVersionStatus, NetworkVersionCard } from "../../src/components/network/NetworkVersionGallery";
import type { NavigationMapVersion } from "../../src/lib/navigationNetwork";

const first: NavigationMapVersion = { id: "11111111-1111-1111-1111-111111111111", name: "Main campus", revision: 3, savedAt: "2026-11-07T02:30:00Z" };
const second: NavigationMapVersion = { id: "22222222-2222-2222-2222-222222222222", name: "Ceremony layout", revision: 1, savedAt: "2026-11-06T08:00:00Z" };
const noop = () => {};

test("required map selection stays inline so dashboard navigation remains available", () => {
  const props = { versions: [first], loading: false, error: "", disabled: false, onOpen: noop, onClose: noop, onNew: noop, onRefresh: noop };
  const locked = renderToStaticMarkup(createElement(NetworkVersionGallery, { ...props, canClose: false }));
  assert.doesNotMatch(locked, /Back to dashboard|<dialog|aria-modal/);
  assert.match(locked, /network-version-gallery-workspace/);
  assert.match(locked, /<header[\s\S]*All admins and editors can view saved maps\. Owners, editors, and collaborators can edit\. Visitor maps change only after publication\.[\s\S]*<\/header>/);
  assert.match(locked, /class="network-version-shelf-description">Create a map version or open one you own or collaborate on to enter the editor\.<\/p>/);
  assert.doesNotMatch(locked, /Other maps are view only/);
  assert.match(locked, /<h2[^>]*>Map Builder Management<\/h2>/);
  assert.doesNotMatch(locked, /Close Map Builder Management/);
  const editing = renderToStaticMarkup(createElement(NetworkVersionGallery, { ...props, canClose: true }));
  assert.match(editing, /Close Map Builder Management/);
});

test("owners see pending requests in collaborator controls and viewers do not", () => {
  const props = { editing: false, disabled: false, onOpen: noop, onView: noop, onCollaborators: noop };
  const owner = renderToStaticMarkup(createElement(NetworkVersionCard, { ...props, version: { ...first, access: "owner", pendingRequests: 2 } }));
  assert.match(owner, /aria-label="Manage collaborators for Main campus, 2 pending requests"/);
  assert.match(owner, /class="network-version-pending" aria-hidden="true">2<\/span>/);
  const viewer = renderToStaticMarkup(createElement(NetworkVersionCard, { ...props, version: { ...first, access: "viewer", pendingRequests: 2 } }));
  assert.doesNotMatch(viewer, /2 pending|Collaborators/);
});

test("shared gallery separates viewing from editing and limits access management to owners", () => {
  const attributed = { ...first, owner: { id: first.id, name: "Map Owner" }, lastEditedBy: { id: second.id, name: "Other Editor" } };
  for (const access of ["owner", "editor", "viewer"] as const) {
    const html = renderToStaticMarkup(createElement(NetworkVersionCard, { version: { ...attributed, access }, editing: false, disabled: false, onOpen: noop, onView: noop, onDuplicate: noop, onArchive: noop, onRestore: noop, onCollaborators: noop }));
    assert.match(html, /<dt>Owner<\/dt><dd>Map Owner<\/dd>/);
    assert.match(html, /<dt>Last edited by<\/dt><dd>Other Editor<\/dd>/);
    assert.match(html, new RegExp(access === "owner" ? "Your map" : access === "editor" ? "Collaborator" : "View only"));
    if (access === "viewer") {
      assert.match(html, /View map/);
      assert.doesNotMatch(html, /Open editor|>Duplicate<|>Archive<|>Collaborators</);
    } else assert.match(html, /Open editor/);
    assert.equal(html.includes("Manage collaborators for"), access === "owner");
    assert.equal(html.includes("aria-label=\"Archive "), access === "owner");
  }
  assert.equal(filterMapVersions([attributed], "other editor", "all").length, 1);
  assert.equal(filterMapVersions([attributed], "map owner", "all").length, 1);
});

test("version gallery presents named editing actions and data-backed status filters", () => {
  const html = renderToStaticMarkup(createElement(NetworkVersionGallery, { versions: [first, second], currentId: first.id, loading: false, disabled: false, error: "", onOpen: noop, onClose: noop, onNew: noop, onRefresh: noop }));
  assert.match(html, /<section[^>]*aria-labelledby=/);
  assert.doesNotMatch(html, /<dialog|aria-modal/);
  assert.match(html, /Search map versions/);
  assert.match(html, /Filter map versions/);
  assert.match(html, /class="network-version-shelf-scroll" role="region" aria-label="Saved map versions" tabindex="0"/);
  assert.ok(html.indexOf('aria-label="Filter map versions"') < html.indexOf('class="network-version-shelf-scroll"'), "filters remain outside the scrolling versions");
  assert.ok(html.indexOf('aria-label="Filter map versions"') < html.indexOf('class="network-version-gallery-actions"') && html.indexOf('class="network-version-gallery-actions"') < html.indexOf('class="network-version-shelf-scroll"'), "map actions remain beside the filters and outside the scrolling versions");
  assert.ok(html.indexOf('class="network-version-shelf-scroll"') < html.indexOf('class="network-map-activity-panel"'), "activity remains separate from version filters");
  assert.match(html, /class="network-version-track"/);
  assert.doesNotMatch(html, /Scroll to next map|Scroll to previous map/);
  assert.match(html, /<section class="network-map-activity-panel"[^>]*>.*?<h2[^>]*>Activity history<\/h2>/);
  assert.match(html, /Saved changes across all maps, newest first/);
  assert.doesNotMatch(html, /aria-haspopup="dialog"|Close activity history/);
  assert.match(html, /Open editor for Main campus/);
  assert.match(html, /Open editor for Ceremony layout/);
  assert.match(html, />Editing<\/span>/);
  assert.match(html, />Saved draft<\/span>/);
  assert.match(html, /Preview unavailable/);
  assert.match(html, /Nov 7, 2026, 10:30 AM/);
  assert.match(html, />Published<\/button>/);
  assert.match(html, />Archived<\/button>/);
  assert.doesNotMatch(html, /network-version-badge[^>]*>Published|network-version-badge[^>]*>Archived|floors|<img/);
});

test("gallery search combines name matches with saved-draft and editing filters", () => {
  const versions = [first, second];
  assert.deepEqual(filterMapVersions(versions, " CAMPUS ", "all", first.id), [first]);
  assert.deepEqual(filterMapVersions(versions, "", "drafts", first.id), [first, second]);
  assert.deepEqual(filterMapVersions(versions, "", "editing", first.id), [first]);
  assert.deepEqual(filterMapVersions(versions, "ceremony", "editing", first.id), []);
  assert.deepEqual(filterMapVersions(versions, "", "editing"), []);
  assert.equal(versions.length, 2);
});

test("publication and archive filters reflect the actual saved revision and live release", () => {
  const publication = { networkId: "91", revision: first.revision, publishedAt: first.savedAt, active: true };
  const published = { ...first, publication };
  const changed = { ...second, revision: 2, publication: { ...publication, revision: 1 } };
  const archived = { ...second, id: "33333333-3333-3333-3333-333333333333", archivedAt: second.savedAt };
  const inactive = { ...second, id: "44444444-4444-4444-4444-444444444444", publication: { ...publication, revision: 1, active: false } };
  const versions = [published, changed, archived, inactive];
  assert.deepEqual(mapVersionStatus(published), { state: "published", label: "Published" });
  assert.equal(mapVersionStatus(changed).label, "Published revision 1 · draft changes");
  assert.equal(mapVersionStatus(inactive).label, "Saved draft");
  assert.equal(mapVersionStatus(archived).label, "Archived");
  assert.deepEqual(filterMapVersions(versions, "", "published"), [published, changed]);
  assert.deepEqual(filterMapVersions(versions, "", "drafts"), [changed, inactive]);
  assert.deepEqual(filterMapVersions(versions, "", "archived"), [archived]);
  assert.deepEqual(filterMapVersions(versions, "", "editing", archived.id), []);
  assert.deepEqual(filterMapVersions(versions, "", "all"), versions);
});

test("version cards duplicate saved IDs, archive complete metadata and restore archived versions", () => {
  const calls: unknown[] = [];
  const callbacks = { onOpen: (id: string) => calls.push(["open", id]), onDuplicate: (id: string) => calls.push(["duplicate", id]), onArchive: (version: NavigationMapVersion) => calls.push(["archive", version]), onRestore: (version: NavigationMapVersion) => calls.push(["restore", version]) };
  function buttons(node: ReactNode): Array<{ disabled?: boolean; onClick?: () => void; "aria-label"?: string }> {
    if (Array.isArray(node)) return node.flatMap(buttons);
    if (!isValidElement<{ children?: ReactNode; disabled?: boolean; onClick?: () => void; "aria-label"?: string }>(node)) return [];
    return [...(node.type === "button" ? [node.props] : []), ...buttons(node.props.children)];
  }
  const draft = buttons(NetworkVersionCard({ version: first, editing: false, disabled: false, ...callbacks }));
  draft.forEach(button => button.onClick?.());
  assert.deepEqual(calls, [["open", first.id], ["duplicate", first.id], ["archive", first]]);
  calls.length = 0;
  const archived = { ...first, archivedAt: first.savedAt };
  const archivedButtons = buttons(NetworkVersionCard({ version: archived, editing: true, disabled: false, ...callbacks }));
  assert.equal(archivedButtons.find(button => button["aria-label"]?.startsWith("Open editor"))?.disabled, true);
  assert.equal(archivedButtons.find(button => button["aria-label"]?.startsWith("Duplicate"))?.disabled, true);
  archivedButtons.find(button => button["aria-label"]?.startsWith("Restore"))?.onClick?.();
  assert.deepEqual(calls, [["restore", archived]]);
  const published = { ...first, revision: 4, publication: { networkId: "91", revision: 3, publishedAt: first.savedAt, active: true } };
  const liveButtons = buttons(NetworkVersionCard({ version: published, editing: false, disabled: false, ...callbacks }));
  assert.equal(liveButtons.find(button => button["aria-label"]?.startsWith("Archive"))?.disabled, true, "a newer saved draft does not permit archiving its still-live earlier release");
  assert.equal(buttons(NetworkVersionCard({ version: first, editing: false, disabled: true, ...callbacks })).every(button => button.disabled), true);
});

test("saved geometry and counts render from version data and text remains escaped", () => {
  const version = { ...first, name: '<script>unsafe</script>', summary: { buildings: 12, paths: 31, entrances: 14 }, preview: { paths: [[[121.051, 14.607], [121.053, 14.608]]] as [number, number][][], buildings: [[121.052, 14.6075]] as [number, number][] } };
  const html = renderToStaticMarkup(createElement(NetworkVersionCard, { version, editing: false, disabled: false, onOpen: noop }));
  assert.match(html, /<svg/);
  assert.match(html, /<path[^>]*d="M[\d.]+ [\d.]+ L[\d.]+ [\d.]+"/);
  assert.match(html, /<circle/);
  assert.match(html, /12 buildings/);
  assert.match(html, /31 paths/);
  assert.match(html, /14 entrances/);
  assert.match(html, /Revision 3/);
  assert.match(html, /Camp Crame<\/span>/);
  assert.doesNotMatch(html, />Map preview</);
  assert.match(html, /&lt;script&gt;unsafe&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

test("open editor forwards the exact saved version ID and respects the busy guard", () => {
  const opened: string[] = [];
  const tree = NetworkVersionCard({ version: second, editing: false, disabled: false, onOpen: id => opened.push(id) });
  const click = (node: ReactNode): void => {
    if (Array.isArray(node)) { node.forEach(click); return; }
    if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return;
    if (node.type === "button") node.props.onClick?.();
    else click(node.props.children);
  };
  click(tree);
  assert.deepEqual(opened, [second.id]);
  const html = renderToStaticMarkup(createElement(NetworkVersionCard, { version: second, editing: false, disabled: true, onOpen: noop }));
  assert.match(html, /<button[^>]*disabled=""[^>]*aria-label="Open editor for Ceremony layout"/);
});

test("empty, loading and failure states preserve useful recovery actions", () => {
  const props = { versions: [], currentId: undefined, disabled: false, error: "", loading: false, onOpen: noop, onClose: noop, onNew: noop, onRefresh: noop };
  const empty = renderToStaticMarkup(createElement(NetworkVersionGallery, props));
  assert.match(empty, /Create your first map version/);
  assert.match(empty, /New version/);
  const failure = renderToStaticMarkup(createElement(NetworkVersionGallery, { ...props, error: "Cloud <offline>" }));
  assert.match(failure, /role="alert">Cloud &lt;offline&gt;/);
  assert.match(failure, /Refresh map versions/);
  const loading = renderToStaticMarkup(createElement(NetworkVersionGallery, { ...props, loading: true }));
  assert.match(loading, /aria-busy="true"/);
  assert.match(loading, /Loading map versions/);
  assert.doesNotMatch(loading, /Create your first/);
});

test("gallery presents device recovery separately from cloud versions without recovering automatically", () => {
  let recovered = 0;
  const props = { versions: [first], loading: false, disabled: false, error: "", onOpen: noop, onClose: noop, onNew: noop, onRefresh: noop, recovery: { name: "Event <draft>", updatedAt: "2026-11-07T02:30:00Z" }, onRecover: () => { recovered++; } };
  const html = renderToStaticMarkup(createElement(NetworkVersionGallery, props));
  assert.match(html, /Device recovery available for Event &lt;draft&gt;/);
  assert.match(html, /11\/7\/2026, 10:30:00 AM Philippine time/);
  assert.match(html, /Cloud versions are unchanged/);
  assert.match(html, /Recover device work<\/button>/);
  assert.match(html, /<details class="network-device-recovery"><summary[^>]*aria-label="Unsaved work on this device"/);
  assert.doesNotMatch(html, /<dialog/);
  assert.match(html, /Open editor for Main campus/);
  assert.equal(recovered, 0, "rendering available device work never opens or overwrites a cloud version");
  const blocked = renderToStaticMarkup(createElement(NetworkVersionGallery, { ...props, disabled: true }));
  assert.match(blocked, /<button[^>]*disabled=""[^>]*>Recover device work<\/button>/);
  const withoutDate = renderToStaticMarkup(createElement(NetworkVersionGallery, { ...props, recovery: { name: "Legacy draft", updatedAt: null } }));
  assert.match(withoutDate, /Device recovery available for Legacy draft\. Cloud versions are unchanged/);
  assert.doesNotMatch(withoutDate, /Invalid Date|Legacy draft ·/);
  const absent = renderToStaticMarkup(createElement(NetworkVersionGallery, { ...props, recovery: undefined }));
  assert.doesNotMatch(absent, /Recover device work|Device recovery available/);
});

test("management keeps loading, errors and recovery with their controls without a bottom status bar", () => {
  const published = { ...second, publication: { networkId: "live", revision: second.revision, publishedAt: second.savedAt, active: true } };
  const props = { versions: [first, published], loading: false, disabled: false, error: "", onOpen: noop, onClose: noop, onNew: noop, onRefresh: noop };
  const ready = renderToStaticMarkup(createElement(NetworkVersionGallery, { ...props, recovery: { name: "Local draft", updatedAt: null } }));
  assert.match(ready, /role="status">2 versions/);
  assert.match(ready, /Device recovery available/);
  assert.doesNotMatch(ready, /All changes synced|network-version-status|Map management status/);
  const failed = renderToStaticMarkup(createElement(NetworkVersionGallery, { ...props, error: "Unable to load" }));
  assert.match(failed, /role="alert">Unable to load/);
  assert.doesNotMatch(failed, /Map management ready/);
  const loading = renderToStaticMarkup(createElement(NetworkVersionGallery, { ...props, loading: true, error: "Earlier failure" }));
  assert.match(loading, /role="status">Loading map versions/);
  const disabled = renderToStaticMarkup(createElement(NetworkVersionGallery, { ...props, disabled: true }));
  assert.match(disabled, /disabled=""[^>]*aria-label="Refresh map versions"/);
});
