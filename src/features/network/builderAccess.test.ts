import assert from "node:assert/strict";
import test from "node:test";
import { canEditBuilderVersion } from "./builderAccess";
import { defaultNetworkView } from "./viewMode";
import type { NavigationMapVersion } from "../../lib/navigationNetwork";

const version: NavigationMapVersion = { id: "saved-version", name: "Campus", revision: 1, savedAt: "2026-11-09T00:00:00Z", access: "owner", owner: { id: "owner", name: "Map Owner" } };
test("builder requires a selected saved version with verified owner or collaborator access", () => {
  assert.equal(canEditBuilderVersion("owner", version.id, [version], version.id), true);
  assert.equal(canEditBuilderVersion("collaborator", version.id, [{ ...version, access: "editor" }], version.id), true);
  for (const [userId, currentId, versions] of [
    [null, version.id, [version]], ["owner", undefined, [version]], ["owner", version.id, []],
    ["other", version.id, [version]], ["owner", "missing", [version]],
    ["owner", version.id, [{ ...version, access: "viewer" }]], ["owner", version.id, [{ ...version, access: undefined }]],
    ["owner", version.id, [{ ...version, archivedAt: version.savedAt }]],
  ] as const) assert.equal(canEditBuilderVersion(userId, currentId, versions, currentId), false);
});
test("remembered map metadata and closing the gallery cannot authorize entry on a new builder visit", () => {
  assert.equal(canEditBuilderVersion("owner", version.id, [version], undefined), false);
  assert.equal(canEditBuilderVersion("owner", version.id, [version], "another-map"), false);
  assert.equal(canEditBuilderVersion("owner", version.id, [version], version.id), true);
  assert.equal(canEditBuilderVersion("owner", version.id, [version], undefined), false, "returning from another dashboard page requires choosing again");
  assert.equal(canEditBuilderVersion("owner", version.id, [{ ...version, access: "viewer" }], version.id), false, "an explicit open cannot override revoked access");
});
test("map defaults use satellite for operational audiences and 2D for authoring", () => {
  assert.equal(defaultNetworkView("admin"), "satellite");
  assert.equal(defaultNetworkView("civilian"), "satellite");
  assert.equal(defaultNetworkView("builder"), "2d");
});
