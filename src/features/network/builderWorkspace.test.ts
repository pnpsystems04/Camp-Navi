import assert from "node:assert/strict";
import test from "node:test";
import { builderBaselineIdentity, builderWorkspaceBaseline, createDeviceDraft, hasRecoverableDeviceDraft, networkContentIdentity, parseDeviceDraft } from "./builderWorkspace";
import { createCrameCampusNetwork } from "./crameCampusNetwork";
import { CRAME_CAMPUS_DATA } from "./crameCampusData";
import { parseNetwork } from "./graph";
import type { BuilderSaveState } from "./establishedMap";
import type { NavigationNetwork } from "./types";

const owner = "admin-a", otherOwner = "admin-b";
const version = { id: "7cb62d9a-9b61-443c-9f9b-024e3f9c355e", name: "Main campus", revision: 4, savedAt: "2026-11-08T01:00:00Z" };
const now = new Date("2026-11-08T02:00:00Z");
function reorderKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map(reorderKeys) as T;
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reorderKeys(item)])) as T;
  return value;
}
function cloudState(network: NavigationNetwork): BuilderSaveState {
  return builderWorkspaceBaseline(network, { cloud: true, mapVersion: version }).saveState;
}

test("network identity ignores JSONB object-key ordering while preserving authored array order", () => {
  const campus = createCrameCampusNetwork(), before = JSON.stringify(campus);
  const jsonb = JSON.parse(JSON.stringify(reorderKeys(campus))) as NavigationNetwork;
  assert.notEqual(JSON.stringify(jsonb), before);
  assert.equal(networkContentIdentity(jsonb), networkContentIdentity(campus));
  assert.equal(builderBaselineIdentity(JSON.stringify(jsonb)), networkContentIdentity(campus));
  assert.notEqual(networkContentIdentity({ ...campus, edges: [...campus.edges].reverse() }), networkContentIdentity(campus));
  assert.equal(JSON.stringify(campus), before, "identity comparison never changes the graph");
});

test("loading source permissions establishes a clean local baseline without claiming a cloud save", () => {
  const source = parseNetwork(CRAME_CAMPUS_DATA), before = JSON.stringify(source);
  const baseline = builderWorkspaceBaseline(source, { cloud: true, mapVersion: version });
  assert.equal(baseline.saveState.identity, networkContentIdentity(baseline.network));
  assert.equal(baseline.saveState.cloud, false);
  assert.equal(baseline.saveState.cloudIdentity, networkContentIdentity(source));
  assert.notEqual(baseline.saveState.identity, baseline.saveState.cloudIdentity);
  assert.deepEqual(baseline.saveState.mapVersion, version);
  assert.equal(baseline.saveState.versionName, version.name);
  assert.equal(builderBaselineIdentity(before), baseline.saveState.identity);
  assert.equal(JSON.stringify(source), before, "loading never persists or mutates a compatibility upgrade");
});

test("a cloud graph already normalized remains saved after a JSONB roundtrip", () => {
  const campus = createCrameCampusNetwork();
  const baseline = builderWorkspaceBaseline(reorderKeys(campus), { cloud: true, mapVersion: version });
  assert.equal(baseline.saveState.cloud, true);
  assert.equal(baseline.saveState.identity, baseline.saveState.cloudIdentity);
  assert.equal(baseline.saveState.identity, networkContentIdentity(campus));
  const deleted = { ...campus, edges: campus.edges.slice(1) };
  const reopened = builderWorkspaceBaseline(reorderKeys(deleted), { cloud: true, mapVersion: version });
  assert.equal(reopened.network.edges.length, campus.edges.length - 1);
  assert.equal(reopened.saveState.cloud, true);
});

test("device recovery preserves unsaved geometry, original baseline, and safe expected revision", () => {
  const campus = createCrameCampusNetwork(), state = cloudState(campus);
  const edited = { ...campus, edges: campus.edges.slice(1) };
  const stored = createDeviceDraft(edited, state, owner, now);
  const recovered = parseDeviceDraft(JSON.parse(JSON.stringify(reorderKeys(stored))), owner);
  assert.equal(recovered.network.edges.length, campus.edges.length - 1);
  assert.equal(recovered.saveState.identity, state.identity, "autosave does not mark edits saved");
  assert.equal(recovered.saveState.cloud, false);
  assert.equal(recovered.saveState.cloudIdentity, state.cloudIdentity);
  assert.deepEqual(recovered.saveState.mapVersion, version, "recovery retains the stale revision for conflict detection");
  assert.equal(recovered.updatedAt, now.toISOString());
  assert.equal(hasRecoverableDeviceDraft(recovered, campus, state), true);
});

test("recovery distinguishes rename-only work and version identity even with identical geometry", () => {
  const campus = createCrameCampusNetwork(), state = cloudState(campus);
  const same = createDeviceDraft(campus, state, owner, now);
  assert.equal(hasRecoverableDeviceDraft(same, reorderKeys(campus), state), false);
  const renamed = createDeviceDraft(campus, { ...state, versionName: "Event layout" }, owner, now);
  assert.equal(hasRecoverableDeviceDraft(renamed, campus, state), true);
  assert.equal(renamed.saveState.identity, state.identity);
  assert.equal(renamed.saveState.mapVersion?.name, version.name, "pending rename does not replace confirmed metadata");
  assert.equal(hasRecoverableDeviceDraft(same, campus, { ...state, mapVersion: { ...version, revision: 5 } }), true);
  assert.equal(hasRecoverableDeviceDraft(same, campus, { ...state, mapVersion: { ...version, id: "a3d2e154-764f-45fa-b462-8acbda49d067" } }), true);
});

test("legacy owner-keyed graph drafts are readable and equal geometry does not trigger duplicate recovery", () => {
  const campus = createCrameCampusNetwork(), legacy = parseDeviceDraft(JSON.parse(JSON.stringify(campus)), owner);
  assert.equal(legacy.ownerId, owner);
  assert.equal(legacy.legacy, true);
  assert.equal(legacy.updatedAt, null);
  assert.equal(legacy.saveState.cloud, false);
  assert.equal(legacy.saveState.mapVersion, undefined);
  assert.equal(hasRecoverableDeviceDraft(legacy, campus, cloudState(campus)), false);
  assert.equal(hasRecoverableDeviceDraft(legacy, { ...campus, edges: campus.edges.slice(1) }, cloudState(campus)), true);
});

test("device envelopes reject another owner, malformed metadata, and invalid graphs", () => {
  const campus = createCrameCampusNetwork(), stored = createDeviceDraft(campus, cloudState(campus), owner, now);
  assert.throws(() => parseDeviceDraft(stored, otherOwner), /current administrator/);
  assert.throws(() => parseDeviceDraft(stored, ""), /Sign in/);
  assert.throws(() => parseDeviceDraft({ ...stored, schema: 3 }, owner), /invalid/);
  assert.throws(() => parseDeviceDraft({ ...stored, updatedAt: "yesterday" }, owner), /invalid/);
  assert.throws(() => parseDeviceDraft({ ...stored, network: { version: 1 } }, owner), /navigation network/);
  for (const revision of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => parseDeviceDraft({ ...stored, saveState: { ...stored.saveState, mapVersion: { ...version, revision } } }, owner), /version details/);
  }
  assert.throws(() => parseDeviceDraft({ ...stored, saveState: { ...stored.saveState, identity: "not json" } }, owner));
});

test("new unsaved drafts keep their empty baseline and compatibility changes remain local in recovery", () => {
  const source = parseNetwork(CRAME_CAMPUS_DATA), baseline = builderWorkspaceBaseline(source, { cloud: true, mapVersion: version });
  const upgraded = createDeviceDraft(baseline.network, baseline.saveState, owner, now);
  assert.equal(upgraded.saveState.cloud, false);
  assert.equal(upgraded.saveState.cloudIdentity, networkContentIdentity(source));
  const unsaved = createDeviceDraft(createCrameCampusNetwork(), { identity: "", cloud: false, versionName: "" }, owner, now);
  assert.equal(unsaved.saveState.identity, "");
  assert.equal(unsaved.saveState.versionName, "");
  assert.equal(unsaved.saveState.mapVersion, undefined);
});
