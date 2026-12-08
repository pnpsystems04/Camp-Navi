import assert from "node:assert/strict";
import test from "node:test";
import { createCrameCampusNetwork } from "../../src/features/network/crameCampusNetwork";
import { withCampusTravelModes } from "../../src/features/network/campusTravelModes";
import { draftRouteNetwork } from "../../src/features/network/networkReview";
import { solveClientNavigationRoute } from "../../src/features/network/clientRouteSolver";
import { travelModes } from "../../src/features/network/travelMode";
import type { CampRoadblock } from "../../src/contracts/runtimeOperations";

const draft = draftRouteNetwork(withCampusTravelModes(createCrameCampusNetwork()));
for (const code of ["Hospital", "St Joseph", "PNP Forensic Group"]) {
  for (const mode of ["walk", "vehicle"] as const) test(`authored campus draft respects ${code} access from Gate 2 by ${mode}`, () => {
    const place = draft.places.find(place => place.code === code)!;
    assert.ok(place, code);
    // The current hospital connector has pedestrian permission only. Never infer a vehicle doorway.
    if (code === "Hospital" && mode === "vehicle") {
      assert.throws(() => solveClientNavigationRoute({ network: draft, travelMode: mode, destinations: [place.id], startNode: draft.entryNodeId }), /No available route/);
      return;
    }
    const route = solveClientNavigationRoute({ network: draft, travelMode: mode, destinations: [place.id], startNode: draft.entryNodeId });
    assert.equal(route.status, "found");
    assert.ok(route.distanceM > 0);
    assert.ok(route.edgeIds.length > 0);
    for (const id of route.edgeIds) {
      const edge = draft.edges.find(edge => edge.id === id)!;
      assert.equal(edge.open, true);
      assert.equal(edge.access, "public");
      assert.ok(travelModes(edge).includes(mode), `${mode} used ${id}`);
    }
  });
}

test("blocking every Gate 2 departure reports no route and clearing closures restores the campus route", () => {
  const destination = draft.places.find(place => place.code === "St Joseph")!;
  const exits = draft.edges.filter(edge => edge.source === draft.entryNodeId || edge.target === draft.entryNodeId);
  assert.ok(exits.length);
  const now = Date.now();
  const blocks: CampRoadblock[] = exits.map((edge, index) => ({ id: `workflow-closure-${index}`, title: "Synthetic workflow test", locationName: "Gate departure", reason: "maintenance", description: "", center: [edge.coordinates[0][1], edge.coordinates[0][0]], radiusMeters: 5,
    edgeId: edge.id, path: edge.coordinates, startsAt: new Date(now - 1000).toISOString(), expiresAt: new Date(now + 60000).toISOString(), isActive: true, showToVisitors: false, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString(), revision: 1 }));
  for (const mode of ["walk", "vehicle"] as const) {
    const input = { network: draft, destinations: [destination.id], travelMode: mode, startNode: draft.entryNodeId };
    assert.throws(() => solveClientNavigationRoute({ ...input, roadblocks: blocks }), /No available route/);
    assert.equal(solveClientNavigationRoute({ ...input, roadblocks: blocks.map(block => ({ ...block, isActive: false })) }).status, "found");
  }
});
