import assert from "node:assert/strict";
import test from "node:test";
import { createCrameArterialNetwork, mergeCrameArterialNetwork } from "./crameArterialNetwork";
import { checkNetwork, createNavigationNetwork, parseNetwork, publicNetwork } from "./graph";
import { confirmNetworkReview, draftRouteNetwork, invalidateNetworkReview } from "./networkReview";
import { solveClientNavigationRoute } from "./clientRouteSolver";
import { activateNavigationNetwork } from "../../lib/navigationNetwork";

test("source-backed starter is deterministic, connected in both directions, and remains proposed", () => {
  const starter = createCrameArterialNetwork();
  assert.deepEqual(starter, createCrameArterialNetwork());
  assert.equal(starter.review?.status, "proposed");
  assert.equal(starter.entrances.length, 6);
  assert.deepEqual(checkNetwork(starter).filter((issue) => issue.kind === "error"), []);
  const draft = draftRouteNetwork(starter);
  for (const place of starter.places.filter((place) => place.point && place.access === "public")) {
    const route = solveClientNavigationRoute({ network: draft, destinations: [place.id, "@gate"] });
    assert.equal(route.legs.length, 2);
    assert.ok(route.distanceM > 0);
    assert.deepEqual(route.coordinates[0], route.coordinates.at(-1));
  }
  assert.ok(starter.edges.filter((edge) => edge.sourceUrl?.startsWith("https://www.openstreetmap.org/way/")).length > 20);
});

test("unreviewed starter is withheld from public projection and activation", async () => {
  const starter = createCrameArterialNetwork();
  assert.equal(publicNetwork(starter).edges.length, 0);
  assert.equal(publicNetwork(starter).places.length, 0);
  await assert.rejects(activateNavigationNetwork(starter, { rpc: async () => { throw new Error("RPC must not be called"); } }), /field and access review/);
  assert.throws(() => solveClientNavigationRoute({ network: starter, destinations: [starter.entrances[0].placeId] }), /not available/);
});

test("starter import preserves existing work, rejects repeats, and does not mutate its source", () => {
  const current = createNavigationNetwork();
  current.places.push({ id: "existing", code: "EX", name: "Existing private record", point: null, aliases: [], access: "restricted" });
  const before = structuredClone(current);
  const merged = mergeCrameArterialNetwork(current);
  assert.deepEqual(current, before);
  assert.deepEqual(merged.places.find((place) => place.id === "existing"), before.places.at(-1));
  assert.throws(() => mergeCrameArterialNetwork(merged), /already in this draft/);
  assert.equal(merged.nodes.filter((node) => node.id === merged.entryNodeId).length, 1);
  merged.nodes[1].point[0] += 0.00001;
  assert.notDeepEqual(merged.nodes[1].point, createCrameArterialNetwork().nodes[1].point);
});

test("review records survive round-trip, require evidence, and are invalidated by later edits", () => {
  const starter = createCrameArterialNetwork();
  assert.throws(() => confirmNetworkReview(starter, "reviewer", ""), /Record the field check/);
  const reviewed = confirmNetworkReview(starter, "reviewer", "QA fixture review only; not an operational field approval", new Date("2026-10-21T00:00:00Z"));
  assert.equal(parseNetwork(JSON.parse(JSON.stringify(reviewed))).review?.reviewedBy, "reviewer");
  assert.ok(publicNetwork(reviewed).edges.length > 0);
  const edited = invalidateNetworkReview(reviewed);
  assert.equal(edited.review?.status, "proposed");
  assert.equal(edited.review?.reviewedBy, undefined);
  assert.equal(publicNetwork(edited).edges.length, 0);
  assert.equal(starter.review?.status, "proposed");
});

test("restricted polygons exclude touching paths and private polygons stay out of public output", () => {
  const graph = draftRouteNetwork(createCrameArterialNetwork());
  const edge = graph.edges.find((edge) => edge.coordinates.length === 2)!;
  const [x, y] = edge.coordinates[0];
  graph.restrictedAreas = [{ id: "fixture-zone", coordinates: [[x-0.00001,y-0.00001],[x+0.00001,y-0.00001],[x+0.00001,y+0.00001],[x-0.00001,y+0.00001],[x-0.00001,y-0.00001]] }];
  const filtered = publicNetwork(graph);
  assert.equal(filtered.edges.some((item) => item.id === edge.id), false);
  assert.equal(filtered.restrictedAreas, undefined);
  assert.ok(checkNetwork(graph).some((issue) => issue.message.includes("restricted area")));
});
