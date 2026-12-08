import assert from "node:assert/strict";
import test from "node:test";
import { repairPublicationIssues, formatRepairSummary } from "./publicationRepair";
import { validatePublication, type PublicationContext } from "./publicationValidator";
import type { NavigationNetwork } from "./types";

const ok: PublicationContext = { canPublish: true, archived: false, newerRevision: false, lifecycleReady: true };
const square = (lng: number, lat: number, d = 0.00002) => [[lng - d, lat - d], [lng + d, lat - d], [lng + d, lat + d], [lng - d, lat + d], [lng - d, lat - d]] as [number, number][];

function baseNetwork(): NavigationNetwork {
  return {
    version: 1,
    name: "Repair fixture",
    entryNodeId: "gate",
    nodes: [
      { id: "gate", point: [121.053, 14.608] },
      { id: "door-ok", point: [121.0531, 14.608] },
      { id: "island-a", point: [121.0533, 14.608] },
      { id: "island-b", point: [121.0534, 14.608] },
      { id: "restricted-node", point: [121.0535, 14.608] },
    ],
    edges: [
      { id: "walk-road", source: "gate", target: "door-ok", coordinates: [[121.053, 14.608], [121.0531, 14.608]], access: "public", open: true, direction: "both", pathType: "footway", modes: ["walk"] },
    ],
    places: [
      { id: "ok-place", name: "Reachable Building", code: "OK", aliases: [], point: [121.0531, 14.608], access: "public" },
    ],
    entrances: [
      { id: "ok-entry", placeId: "ok-place", nodeId: "door-ok", name: "OK Entrance", approved: true, modes: ["walk"] },
    ],
  };
}

test("repairPublicationIssues closes disconnected and restricted paths, trims modes, and hides unreachable/restricted buildings", () => {
  const network = baseNetwork();
  // Partial-mode entrance: walk+vehicle on a walk-only path should trim to walk.
  network.entrances[0].modes = ["walk", "vehicle"];
  // Disconnected public path + unreachable building + secondary unreachable entrance on ok-place.
  network.edges.push({ id: "island", source: "island-a", target: "island-b", coordinates: [[121.0533, 14.608], [121.0534, 14.608]], access: "public", open: true, direction: "both" });
  network.edges.push({ id: "restricted-edge", source: "door-ok", target: "restricted-node", coordinates: [[121.0531, 14.608], [121.0535, 14.608]], access: "public", open: true, direction: "both" });
  network.restrictedAreas = [{ id: "zone", coordinates: square(121.0535, 14.608, 0.00003) }];
  network.places.push(
    { id: "missing-door", name: "No Door", code: "ND", aliases: [], point: [121.0531, 14.6081], access: "public" },
    { id: "island-place", name: "Island Building", code: "IB", aliases: [], point: [121.0534, 14.608], access: "public" },
    { id: "restricted-place", name: "Restricted Building", code: "RB", aliases: [], point: [121.0535, 14.608], access: "public" },
  );
  network.entrances.push(
    { id: "ok-secondary-bad", placeId: "ok-place", nodeId: "island-b", name: "Disconnected Side Door", approved: true, modes: ["walk"] },
    { id: "island-entry", placeId: "island-place", nodeId: "island-b", name: "Island Door", approved: true, modes: ["walk"] },
  );

  assert.equal(validatePublication(network, ok).blocking, true);
  const { network: repaired, summary } = repairPublicationIssues(network);

  assert.equal(summary.closedRestrictedPaths, 1);
  assert.equal(summary.closedDisconnectedPaths, 1);
  assert.equal(summary.restrictedBuildings, 1);
  assert.equal(summary.unapprovedEntrances, 2);
  assert.equal(summary.trimmedEntranceModes, 1);
  assert.equal(summary.hiddenBuildings, 2);
  assert.ok(summary.totalChanges > 0);
  assert.match(formatRepairSummary(summary), /Ctrl\+Z to undo/);

  assert.equal(repaired.edges.find(e => e.id === "restricted-edge")?.open, false);
  assert.equal(repaired.edges.find(e => e.id === "island")?.open, false);
  assert.deepEqual(repaired.entrances.find(e => e.id === "ok-entry")?.modes, ["walk"]);
  assert.equal(repaired.entrances.find(e => e.id === "ok-secondary-bad")?.approved, false);
  assert.equal(repaired.places.find(p => p.id === "restricted-place")?.access, "restricted");
  assert.equal(repaired.places.find(p => p.id === "missing-door")?.access, "personnel");
  assert.equal(repaired.places.find(p => p.id === "island-place")?.access, "personnel");

  const revalidated = validatePublication(repaired, ok);
  assert.equal(revalidated.blocking, false);
});

test("repairPublicationIssues is a no-op when the map already has no fixable issues", () => {
  const network = baseNetwork();
  const { summary } = repairPublicationIssues(network);
  assert.equal(summary.totalChanges, 0);
  assert.equal(formatRepairSummary(summary), "No automatic fixes apply.");
});

test("repairPublicationIssues closes paths crossing external restricted zones and hides downstream destinations without mutating restrictedAreas", () => {
  const network = baseNetwork();
  network.nodes.push({ id: "door-2", point: [121.0534, 14.608] });
  network.edges.push({ id: "through-zone", source: "door-ok", target: "door-2", coordinates: [[121.0531, 14.608], [121.0534, 14.608]], access: "public", open: true, direction: "both", pathType: "footway", modes: ["walk"] });
  network.places.push({ id: "beyond", name: "Beyond Zone", code: "BZ", aliases: [], point: [121.0534, 14.608], access: "public" });
  network.entrances.push({ id: "beyond-entry", placeId: "beyond", nodeId: "door-2", name: "Beyond Door", approved: true, modes: ["walk"] });

  const external = [{ id: "canvas-zone-1", coordinates: square(121.05325, 14.608, 0.00003) }];
  assert.equal(validatePublication(network, { ...ok, externalRestrictedAreas: external }).blocking, true);

  const { network: repaired, summary } = repairPublicationIssues(network, external);
  assert.equal(summary.closedRestrictedPaths, 1);
  assert.equal(summary.unapprovedEntrances, 1);
  assert.equal(summary.hiddenBuildings, 1);
  assert.equal(repaired.restrictedAreas, undefined);
  assert.equal(repaired.edges.find(e => e.id === "through-zone")?.open, false);
  assert.equal(repaired.places.find(p => p.id === "beyond")?.access, "personnel");
  assert.equal(validatePublication(repaired, { ...ok, externalRestrictedAreas: external }).blocking, false);
});
