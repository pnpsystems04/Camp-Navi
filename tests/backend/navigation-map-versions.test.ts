import assert from "node:assert/strict";
import test from "node:test";
import { createNavigationNetwork } from "../../src/features/network/graph";
import { archiveNavigationMapVersion, getNavigationMapVersion, getNavigationPublication, listNavigationMapVersions, loadNavigationNetwork, publishNavigationMapVersion, restoreNavigationMapVersion, saveNavigationMapVersion, listMapCollaborators, setMapCollaborator, previewNavigationMapVersion, type RpcClient } from "../../src/lib/navigationNetwork";
import type { Coordinate } from "../../src/features/network/types";
import { getMapAccessRequest, requestMapAccess, listMapAccessRequests, decideMapAccessRequest } from "../../src/lib/navigationNetwork";

const version = { id: "a0000000-0000-4000-8000-000000000001", name: "Main map", revision: 3, savedAt: "2026-11-07T06:00:00Z" };
const otherId = "a0000000-0000-4000-8000-000000000002";
function client(data: unknown, error: { message: string; code?: string } | null = null) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const database: RpcClient = { rpc: async (name, args) => { calls.push({ name, args }); return { data, error }; } };
  return { database, calls };
}

test("shared version metadata validates permissions and previews remain distinct from editor loading", async () => {
  const shared = { ...version, access: "viewer", owner: { id: otherId, name: "Map Owner" }, lastEditedBy: { id: otherId, name: "Map Owner" } };
  assert.deepEqual(await listNavigationMapVersions(client([shared]).database), [shared]);
  for (const invalid of [{ ...shared, access: "admin" }, { ...shared, owner: { id: "bad", name: "Name" } }]) await assert.rejects(listNavigationMapVersions(client([invalid]).database), /invalid map/);
  const archived = { ...shared, archivedAt: version.savedAt, network: createNavigationNetwork() };
  assert.equal((await previewNavigationMapVersion(version.id, client(archived).database)).access, "viewer");
  await assert.rejects(getNavigationMapVersion(version.id, client(archived).database), /Restore/);
});

test("access request clients use exact identities and require confirmed status and decisions", async () => {
  const requester = { id: otherId, name: "Map Editor", email: "editor@example.test", requestedAt: version.savedAt };
  const db = client({ status: "pending" });
  assert.equal(await requestMapAccess(version.id, db.database), "pending");
  assert.deepEqual(db.calls, [{ name: "request_navigation_map_access_v1", args: { p_id: version.id } }]);
  assert.equal(await getMapAccessRequest(version.id, client({ status: "declined" }).database), "declined");
  assert.deepEqual(await listMapAccessRequests(version.id, client([requester]).database), [requester]);
  const approved = client({ requests: [], collaborators: [requester] });
  assert.equal((await decideMapAccessRequest(version.id, otherId, true, approved.database)).collaborators[0].id, otherId);
  assert.deepEqual(approved.calls, [{ name: "decide_navigation_map_access_request_v1", args: { p_id: version.id, p_requester: otherId, p_approve: true } }]);
  await assert.rejects(requestMapAccess(version.id, client({ status: "none" }).database), /did not confirm/);
  for (const status of ["editor", ["pending"], null, 1]) await assert.rejects(getMapAccessRequest(version.id, client({ status }).database), /invalid access request/);
  await assert.rejects(listMapAccessRequests(version.id, client([{ ...requester, requestedAt: "yesterday" }]).database), /invalid access request list/);
  await assert.rejects(decideMapAccessRequest(version.id, otherId, true, client({ requests: [], collaborators: [] }).database), /did not confirm/);
  await assert.rejects(decideMapAccessRequest(version.id, otherId, false, client({ requests: [requester], collaborators: [] }).database), /did not confirm/);
  await assert.rejects(decideMapAccessRequest(version.id, otherId, true, client(null, { message: "VERSION_OWNER_REQUIRED" }).database), /Only the map owner/);
  await assert.rejects(decideMapAccessRequest(version.id, otherId, true, client(null, { message: "ACCESS_REQUEST_NOT_PENDING" }).database), /already reviewed/);
  await assert.rejects(listNavigationMapVersions(client([{ ...version, pendingRequests: -1 }]).database), /invalid access request count/);
  const invalid = client(null);
  await assert.rejects(requestMapAccess("not-a-version", invalid.database), /valid saved map/);
  assert.equal(invalid.calls.length, 0);
});

test("collaborator changes send an exact version and registered email and require confirmed results", async () => {
  const person = { id: otherId, name: "Map Editor", email: "editor@example.test" };
  assert.deepEqual(await listMapCollaborators(version.id, client([person]).database), [person]);
  const add = client([person]);
  assert.deepEqual(await setMapCollaborator(version.id, " Editor@example.test ", true, add.database), [person]);
  assert.deepEqual(add.calls[0], { name: "set_navigation_map_collaborator_v1", args: { p_id: version.id, p_email: person.email, p_enabled: true } });
  assert.deepEqual(await setMapCollaborator(version.id, person.email, false, client([]).database), []);
  await assert.rejects(setMapCollaborator(version.id, person.email, true, client([]).database), /did not confirm/);
  await assert.rejects(setMapCollaborator(version.id, person.email, true, client(null, { message: "VERSION_OWNER_REQUIRED" }).database), /Only the map owner/);
});

test("map version list requests metadata, accepts empty lists and rejects duplicate identities", async () => {
  const db = client([version]);
  assert.deepEqual(await listNavigationMapVersions(db.database), [version]);
  assert.deepEqual(db.calls, [{ name: "list_navigation_map_versions_v1", args: {} }]);
  assert.deepEqual(await listNavigationMapVersions(client([]).database), []);
  await assert.rejects(listNavigationMapVersions(client([version, { ...version, name: "Duplicate" }]).database), /duplicate map versions/);
  for (const invalid of [null, {}, "versions"]) await assert.rejects(listNavigationMapVersions(client(invalid).database), /invalid map version list/);
});

test("map version metadata rejects malformed IDs, names, revisions and timestamps", async () => {
  for (const invalid of [
    null, {}, { ...version, id: "" }, { ...version, id: 7 }, { ...version, id: null },
    { ...version, id: " " }, { ...version, id: "not-a-uuid" },
    { ...version, name: "" }, { ...version, name: "   " }, { ...version, name: "x".repeat(121) }, { ...version, name: null },
    { ...version, revision: 0 }, { ...version, revision: -1 }, { ...version, revision: 1.5 },
    { ...version, revision: "3" }, { ...version, revision: Number.MAX_SAFE_INTEGER + 1 }, { ...version, revision: Infinity },
    { ...version, savedAt: "yesterday" }, { ...version, savedAt: "" }, { ...version, savedAt: 1730959200000 },
  ]) await assert.rejects(listNavigationMapVersions(client([invalid]).database), /invalid map version/);
});

test("opening a version requests its exact identity and validates the returned graph", async () => {
  const network = createNavigationNetwork();
  const db = client({ ...version, network });
  assert.deepEqual(await getNavigationMapVersion(version.id, db.database), { ...version, network });
  assert.deepEqual(db.calls, [{ name: "get_navigation_map_version_v1", args: { p_id: version.id } }]);
  await assert.rejects(getNavigationMapVersion(version.id, client({ ...version, id: otherId, network }).database), /different map version/);
  await assert.rejects(getNavigationMapVersion(version.id, client({ ...version, network: { version: 1 } }).database), /Camp Navi navigation network/);
});

test("new version saves trim the name and omit a parent identity or revision", async () => {
  const network = createNavigationNetwork();
  const saved = { ...version, revision: 1 };
  const db = client(saved);
  assert.deepEqual(await saveNavigationMapVersion({ name: "  Main map  ", network }, db.database), saved);
  assert.deepEqual(db.calls, [{ name: "save_navigation_map_version_v1", args: {
    p_id: null, p_name: "Main map", p_network: network, p_expected_revision: null,
  } }]);
});

test("existing version saves send the original revision and require one confirmed increment", async () => {
  const network = createNavigationNetwork();
  const saved = { ...version, revision: 4 };
  const db = client(saved);
  assert.deepEqual(await saveNavigationMapVersion({ id: version.id, name: version.name, revision: 3, network }, db.database), saved);
  assert.deepEqual(db.calls, [{ name: "save_navigation_map_version_v1", args: {
    p_id: version.id, p_name: version.name, p_network: network, p_expected_revision: 3,
  } }]);
  for (const invalid of [{ ...saved, id: otherId }, { ...saved, name: "Other map" }, { ...saved, revision: 3 }, { ...saved, revision: 5 }]) {
    await assert.rejects(saveNavigationMapVersion({ id: version.id, name: version.name, revision: 3, network }, client(invalid).database), /did not confirm/);
  }
  await assert.rejects(saveNavigationMapVersion({ name: version.name, network }, client(version).database), /did not confirm/);
  await assert.rejects(saveNavigationMapVersion({ name: version.name, network }, client(null).database), /invalid map version/);
});

test("invalid names or graphs fail before a version save reaches the RPC", async () => {
  const network = createNavigationNetwork();
  for (const name of ["", "   ", "x".repeat(121)]) {
    const db = client({ ...version, revision: 1 });
    await assert.rejects(saveNavigationMapVersion({ name, network }, db.database), /between 1 and 120/);
    assert.equal(db.calls.length, 0);
  }
  const db = client({ ...version, revision: 1 });
  await assert.rejects(saveNavigationMapVersion({ name: "Invalid graph", network: { ...network, entryNodeId: "missing-gate" } }, db.database), /Gate 2/);
  assert.equal(db.calls.length, 0);
});

test("server conflicts and missing versions become actionable errors rather than save success", async () => {
  const network = createNavigationNetwork();
  const db = client(null, { message: "VERSION_CONFLICT" });
  await assert.rejects(saveNavigationMapVersion({ id: version.id, name: version.name, revision: 3, network }, db.database), /changed in another session.*Save a new version/);
  assert.equal(db.calls.length, 1);
  await assert.rejects(getNavigationMapVersion(version.id, client(null, { message: "VERSION_NOT_FOUND" }).database), /unavailable for your account/);
  await assert.rejects(listNavigationMapVersions(client(null, { code: "PGRST202", message: "missing function" }).database), /setup is not installed/);
});

test("invalid saved identities and update revisions fail before any RPC", async () => {
  const network = createNavigationNetwork();
  for (const id of ["", "  ", "not-a-uuid"]) {
    const db = client(version);
    await assert.rejects(getNavigationMapVersion(id, db.database), /valid saved map version/);
    await assert.rejects(saveNavigationMapVersion({ id, name: version.name, revision: 3, network }, db.database), /Reopen this map version/);
    assert.equal(db.calls.length, 0);
  }
  for (const revision of [undefined, 0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    const db = client(version);
    await assert.rejects(saveNavigationMapVersion({ id: version.id, name: version.name, revision, network }, db.database), /Reopen this map version/);
    assert.equal(db.calls.length, 0);
  }
});

test("map list retains complete summary counts and bounded valid preview geometry", async () => {
  const point: Coordinate = [121.053, 14.608];
  const next: Coordinate = [121.0532, 14.6081];
  const detailed = { ...version, summary: { buildings: 169, paths: 560, entrances: 170 }, preview: { paths: [[point, next]], buildings: [point] } };
  assert.deepEqual(await listNavigationMapVersions(client([detailed]).database), [detailed]);
  const empty = { ...version, summary: { buildings: 0, paths: 0, entrances: 0 }, preview: { paths: [], buildings: [] } };
  assert.deepEqual(await listNavigationMapVersions(client([empty]).database), [empty]);
  const capped = { ...detailed, preview: { paths: Array.from({ length: 120 }, () => [point, next]), buildings: Array.from({ length: 120 }, () => point) } };
  assert.deepEqual(await listNavigationMapVersions(client([capped]).database), [capped]);
});

test("map metadata rejects malformed summary counts and preview coordinates or collection bounds", async () => {
  for (const summary of [null, {}, { buildings: -1, paths: 0, entrances: 0 }, { buildings: 1, paths: 0.5, entrances: 0 },
    { buildings: 1, paths: 2, entrances: "3" }, { buildings: Infinity, paths: 0, entrances: 0 },
    { buildings: Number.MAX_SAFE_INTEGER + 1, paths: 0, entrances: 0 }]) {
    await assert.rejects(listNavigationMapVersions(client([{ ...version, summary }]).database), /invalid map counts/);
  }
  const point: Coordinate = [121.053, 14.608];
  for (const preview of [null, {}, { paths: {}, buildings: [] }, { paths: [], buildings: {} },
    { paths: Array.from({ length: 121 }, () => [point, point]), buildings: [] },
    { paths: [], buildings: Array.from({ length: 121 }, () => point) },
    { paths: [Array.from({ length: 1001 }, () => point)], buildings: [] },
    { paths: [[[181, 0], point]], buildings: [] }, { paths: [[point, [121, 91]]], buildings: [] },
    { paths: [[point, [Infinity, 14]]], buildings: [] }, { paths: [[point, [121]]], buildings: [] },
    { paths: [], buildings: [null] }, { paths: [], buildings: [["121", 14]] }, { paths: [], buildings: [[121, 14, 0]] }]) {
    await assert.rejects(listNavigationMapVersions(client([{ ...version, preview }]).database), /invalid map preview/);
  }
});

test("draft reload restores validated version identity while legacy and public reads omit it", async () => {
  const network = createNavigationNetwork();
  const payload = { network, networkId: null, savedAt: version.savedAt, mapVersion: version };
  const db = client(payload);
  assert.deepEqual(await loadNavigationNetwork(true, db.database), payload);
  assert.deepEqual(db.calls, [{ name: "get_navigation_network_v1", args: { p_draft: true } }]);
  for (const mapVersion of [null, undefined]) {
    assert.deepEqual(await loadNavigationNetwork(true, client({ ...payload, mapVersion }).database), {
      network, networkId: null, savedAt: version.savedAt,
    });
  }
  await assert.rejects(loadNavigationNetwork(true, client({ ...payload, mapVersion: { ...version, revision: 0 } }).database), /invalid map version/);
  const publicRead = client({ ...payload, networkId: "42", mapVersion: { private: "Do not expose" } });
  assert.deepEqual(await loadNavigationNetwork(false, publicRead.database), { network, networkId: "42", savedAt: version.savedAt });
  assert.deepEqual(publicRead.calls, [{ name: "get_navigation_network_v1", args: { p_draft: false } }]);
});

test("version metadata preserves archive and precise live publication state with legacy compatibility", async () => {
  const publication = { networkId: "9223372036854775807", revision: 2, publishedAt: version.savedAt, active: true };
  const current = { ...version, archivedAt: null, publication };
  assert.deepEqual(await listNavigationMapVersions(client([current]).database), [current], "a newer saved revision may retain an older live publication");
  const archived = { ...version, archivedAt: version.savedAt, publication: { ...publication, active: false } };
  assert.deepEqual(await listNavigationMapVersions(client([archived]).database), [archived]);
  const unpublished = { ...version, archivedAt: null, publication: null };
  assert.deepEqual(await listNavigationMapVersions(client([unpublished]).database), [unpublished]);
});

test("version lifecycle metadata rejects malformed timestamps, release identities and impossible active archive state", async () => {
  for (const archivedAt of ["", "yesterday", 1, {}, false]) {
    await assert.rejects(listNavigationMapVersions(client([{ ...version, archivedAt }]).database), /invalid map archive status/);
  }
  const publication = { networkId: "42", revision: 2, publishedAt: version.savedAt, active: true };
  for (const invalid of [{}, { ...publication, networkId: "" }, { ...publication, networkId: "0" }, { ...publication, networkId: "-1" },
    { ...publication, networkId: "42.5" }, { ...publication, networkId: 42 }, { ...publication, networkId: "not-a-release" },
    { ...publication, revision: 0 }, { ...publication, revision: 4 }, { ...publication, revision: 1.5 }, { ...publication, revision: "2" },
    { ...publication, publishedAt: "yesterday" }, { ...publication, active: "true" }]) {
    await assert.rejects(listNavigationMapVersions(client([{ ...version, publication: invalid }]).database), /invalid map publication status/);
  }
  await assert.rejects(listNavigationMapVersions(client([{ ...version, archivedAt: version.savedAt, publication }]).database), /invalid map publication status/);
});

test("archived versions cannot be opened, resumed or accepted as a successful save", async () => {
  const network = createNavigationNetwork();
  const archived = { ...version, archivedAt: version.savedAt, publication: null };
  await assert.rejects(getNavigationMapVersion(version.id, client({ ...archived, network }).database), /Restore this archived map version/);
  await assert.rejects(loadNavigationNetwork(true, client({ network, networkId: null, savedAt: version.savedAt, mapVersion: archived }).database), /Restore this archived map version/);
  await assert.rejects(saveNavigationMapVersion({ id: version.id, revision: 3, name: version.name, network }, client({ ...archived, revision: 4 }).database), /did not confirm/);
});

test("archive and restore send exact identities and require a confirmed state plus one revision increment", async () => {
  const archived = { ...version, revision: 4, archivedAt: version.savedAt, publication: null };
  const archiveDb = client(archived);
  assert.deepEqual(await archiveNavigationMapVersion(version, archiveDb.database), archived);
  assert.deepEqual(archiveDb.calls, [{ name: "archive_navigation_map_version_v1", args: { p_id: version.id, p_expected_revision: 3 } }]);
  const restored = { ...archived, revision: 5, archivedAt: null };
  const restoreDb = client(restored);
  assert.deepEqual(await restoreNavigationMapVersion(archived, restoreDb.database), restored);
  assert.deepEqual(restoreDb.calls, [{ name: "restore_navigation_map_version_v1", args: { p_id: version.id, p_expected_revision: 4 } }]);
  for (const invalid of [{ ...archived, id: otherId }, { ...archived, revision: 3 }, { ...archived, archivedAt: null }, version]) {
    await assert.rejects(archiveNavigationMapVersion(version, client(invalid).database), /did not confirm/);
  }
  for (const invalid of [{ ...restored, id: otherId }, { ...restored, revision: 4 }, { ...restored, archivedAt: version.savedAt }, { ...version, revision: 5 }]) {
    await assert.rejects(restoreNavigationMapVersion(archived, client(invalid).database), /did not confirm/);
  }
});

test("publication sends only saved identity and requires exact version, revision and release confirmation", async () => {
  const published = { networkId: "42", versionId: version.id, revision: 3, publishedAt: version.savedAt };
  const db = client(published);
  assert.deepEqual(await publishNavigationMapVersion(version, db.database), published);
  assert.deepEqual(db.calls, [{ name: "publish_navigation_map_version_v1", args: { p_id: version.id, p_expected_revision: 3 } }]);
  for (const invalid of [null, {}, { ...published, versionId: otherId }, { ...published, revision: 2 }, { ...published, revision: 4 },
    { ...published, networkId: "0" }, { ...published, networkId: "other" }, { ...published, networkId: 42 }, { ...published, publishedAt: "yesterday" }]) {
    await assert.rejects(publishNavigationMapVersion(version, client(invalid).database), /did not confirm.*publication/);
  }
});

test("lifecycle preflight rejects invalid identities or revisions without calling the RPC", async () => {
  for (const invalid of [{ ...version, id: "" }, { ...version, id: "not-a-uuid" }, { ...version, revision: 0 },
    { ...version, revision: -1 }, { ...version, revision: 1.5 }, { ...version, revision: Infinity }]) {
    for (const operation of [archiveNavigationMapVersion, restoreNavigationMapVersion, publishNavigationMapVersion]) {
      const db = client(version);
      await assert.rejects(operation(invalid, db.database), /Reopen this map version/);
      assert.equal(db.calls.length, 0);
    }
  }
});

test("lifecycle errors explain live-map archive protection, recovery and publication guards", async () => {
  await assert.rejects(archiveNavigationMapVersion(version, client(null, { message: "ACTIVE_VERSION_CANNOT_ARCHIVE" }).database), /Publish another map version.*currently used by visitors/);
  await assert.rejects(publishNavigationMapVersion(version, client(null, { message: "VERSION_ARCHIVED" }).database), /Restore this archived map version/);
  await assert.rejects(restoreNavigationMapVersion(version, client(null, { message: "VERSION_NOT_ARCHIVED" }).database), /not archived.*Refresh/);
  await assert.rejects(publishNavigationMapVersion(version, client(null, { message: "REVIEW_REQUIRED" }).database), /field and access review/);
  await assert.rejects(publishNavigationMapVersion(version, client(null, { message: "PUBLICATION_NOT_CONFIRMED" }).database), /current visitor map is unchanged/);
});

test("shared visitor publication requests only metadata and supports absent or legacy live associations", async () => {
  const shared = { networkId: "42", versionId: otherId, versionName: "Another administrator's map", revision: 7, publishedAt: version.savedAt };
  const db = client({ ...shared, network: { private: "Never expose" }, owner_id: "private account" });
  assert.deepEqual(await getNavigationPublication(db.database), shared);
  assert.deepEqual(db.calls, [{ name: "get_navigation_publication_v1", args: {} }]);
  assert.equal(await getNavigationPublication(client(null).database), null);
  const legacy = { networkId: "42", versionId: null, versionName: null, revision: null, publishedAt: version.savedAt };
  assert.deepEqual(await getNavigationPublication(client(legacy).database), legacy);
  await assert.rejects(getNavigationPublication(client(null, { message: "ADMIN_REQUIRED" }).database), /administrator or map editor/);
});

test("shared visitor publication rejects malformed or inconsistent nullable associations", async () => {
  const shared = { networkId: "42", versionId: otherId, versionName: "Another administrator's map", revision: 7, publishedAt: version.savedAt };
  for (const invalid of [{}, { ...shared, networkId: "0" }, { ...shared, networkId: 42 }, { ...shared, publishedAt: "yesterday" },
    { ...shared, versionId: "invalid" }, { ...shared, versionId: null }, { ...shared, versionName: null },
    { ...shared, versionName: "  " }, { ...shared, versionName: "x".repeat(121) }, { ...shared, revision: null },
    { ...shared, revision: 0 }, { ...shared, revision: 1.5 }, { ...shared, revision: "7" },
    { ...shared, versionId: null, versionName: null, revision: 7 }, { ...shared, versionId: null, versionName: "Legacy guess", revision: null }]) {
    await assert.rejects(getNavigationPublication(client(invalid).database), /invalid visitor map publication/);
  }
});
