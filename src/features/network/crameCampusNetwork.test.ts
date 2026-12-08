import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CAMPUS_COUNTS, CAMPUS_REFERENCE_COVERAGE, createCrameCampusNetwork, hasCrameCampusNetwork, mergeCrameCampusNetwork } from "./crameCampusNetwork";
import { createCrameArterialNetwork } from "./crameArterialNetwork";
import { checkNetwork, createNavigationNetwork, deleteSelection, distanceMeters, moveNode, parseNetwork, projectToSegment, publicNetwork, reachableNodes, searchPlaces, withinCamp } from "./graph";
import { draftRouteNetwork } from "./networkReview";
import { REFERENCE_BUILDING_LABELS, groupReferenceBuildingLabels } from "./referenceBuildingLabels";
import { solveClientNavigationRoute } from "./clientRouteSolver";
import { CAMPUS_LEGACY_EDGE_PARENTS } from "./crameCampusData";

test("campus snapshot connects every interior reference and every open path to Gate 2", () => {
  const campus = createCrameCampusNetwork(), reached = reachableNodes(campus);
  assert.equal(CAMPUS_COUNTS.connectedReferences, 166);
  assert.equal(CAMPUS_COUNTS.perimeterReferences, 3);
  assert.equal(campus.entrances.length, 168);
  assert.ok(campus.edges.length > 500);
  assert.deepEqual(checkNetwork(campus).filter((issue) => issue.kind === "error"), []);
  for (const place of campus.places) {
    assert.doesNotMatch(place.name, /\bcondo\b/i);
    assert.ok(!["campus-reference-5f706ee3b367bd6b", "campus-reference-4913a4292cccdfdc"].includes(place.id));
  }
  for (const edge of campus.edges.filter((item) => item.open)) assert.ok(reached.has(edge.source) && reached.has(edge.target), edge.id);
  for (const item of CAMPUS_REFERENCE_COVERAGE) {
    const reference = REFERENCE_BUILDING_LABELS.find((entry) => entry.id === item.referenceId)!;
    if (item.status === "perimeter_reference") { assert.equal(withinCamp(reference.point), false); continue; }
    const place = campus.places.find((entry) => entry.id === item.placeId)!;
    assert.deepEqual(place.point, reference.point);
    const access = campus.nodes.find((node) => node.id === campus.entrances.find((entry) => entry.id === item.entranceId)!.nodeId)!;
    assert.ok(reached.has(access.id), reference.name);
    assert.ok(Math.abs(distanceMeters(reference.point, access.point) - item.offsetM) <= 0.1);
    assert.ok(searchPlaces(campus, reference.name).some((entry) => entry.id === place.id), reference.name);
  }
});

test("preloaded open and closed source paths can be removed and stay removed in a saved backup", () => {
  for (const open of [true, false]) {
    const campus = createCrameCampusNetwork(), before = structuredClone(campus);
    const edge = campus.edges.find((item) => item.open === open && item.sourceUrl)!;
    const changed = deleteSelection(campus, { kind: "edge", id: edge.id });
    const restored = parseNetwork(JSON.parse(JSON.stringify(changed)));
    assert.equal(restored.edges.length, 558);
    assert.ok(!restored.edges.some((item) => item.id === edge.id));
    assert.deepEqual(restored.edges, before.edges.filter((item) => item.id !== edge.id));
    assert.deepEqual(restored.nodes, before.nodes);
    assert.deepEqual(restored.places, before.places);
    assert.deepEqual(restored.entrances, before.entrances);
    assert.deepEqual(campus, before);
  }
});

test("all 166 proposed destinations have forward and return routes without closed geometry", () => {
  const campus = createCrameCampusNetwork(), draft = draftRouteNetwork(campus);
  const closed = new Set(campus.edges.filter((edge) => !edge.open).map((edge) => edge.id));
  for (const place of campus.places.filter(place => place.point)) {
    const route = solveClientNavigationRoute({ network: draft, destinations: [place.id, "@gate"], travelMode: "walk" });
    assert.equal(route.legs.length, 2, place.id);
    assert.deepEqual(route.coordinates[0], route.coordinates.at(-1));
    assert.ok(route.distanceM > 0);
    assert.ok(route.edgeIds.every((id) => !closed.has(id)));
    const allowedEntrances = campus.entrances.filter(entrance => entrance.placeId === place.id && (entrance.modes ?? ["walk"]).includes("walk"));
    assert.ok(allowedEntrances.some(entrance => JSON.stringify(campus.nodes.find(node => node.id === entrance.nodeId)!.point) === JSON.stringify(route.legs[0].coordinates.at(-1))), place.id);
  }
});

test("source gaps remain closed and banned road access never enters the proposed network", () => {
  const campus = createCrameCampusNetwork();
  const ways = JSON.parse(readFileSync("scripts/fixtures/camp-crame-paths-2026-10-21.json", "utf8")) as Array<{ id: string; nodes: string[]; tags: Record<string, string> }>;
  const banned = new Set(ways.filter((way) => way.tags.foot === "no" || way.tags.access === "no").map((way) => `https://www.openstreetmap.org/way/${way.id}`));
  assert.ok(campus.edges.every((edge) => !banned.has(edge.sourceUrl ?? "")));
  const sourceNodes = new Map(ways.map((way) => [`https://www.openstreetmap.org/way/${way.id}`, new Set(way.nodes.map((id) => `osm-${id}`))]));
  for (const edge of campus.edges.filter((item) => item.sourceUrl)) for (const node of [edge.source, edge.target].filter((id) => id.startsWith("osm-"))) assert.ok(sourceNodes.get(edge.sourceUrl!)?.has(node), `Unmapped source junction ${edge.id}/${node}`);
  const closed = campus.edges.filter((edge) => !edge.open);
  assert.equal(closed.length, 13);
  assert.ok(closed.every((edge) => /loop|footbridge/.test(edge.name!)));
  assert.equal(campus.review?.status, "proposed");
  assert.equal(publicNetwork(campus).edges.length, 0);
});

test("the campus draft retains every eligible mapped segment without duplicate overlays", () => {
  const campus = createCrameCampusNetwork();
  const ways = JSON.parse(readFileSync("scripts/fixtures/camp-crame-paths-2026-10-21.json", "utf8")) as Array<{ id: string; coordinates: [number, number][]; tags: Record<string, string> }>;
  const eligible = new Set(["unclassified", "service", "footway", "pedestrian", "residential", "path", "living_street", "steps"]);
  let checked = 0;
  for (const way of ways.filter((item) => eligible.has(item.tags.highway) && item.tags.foot !== "no" && item.tags.access !== "no" && item.tags.area !== "yes")) {
    for (let i = 1; i < way.coordinates.length; i++) {
      const a = way.coordinates[i - 1], b = way.coordinates[i];
      if (!withinCamp(a) || !withinCamp(b) || distanceMeters(a, b) < 0.1) continue;
      const intervals: [number, number][] = [];
      for (const edge of campus.edges.filter((item) => item.sourceUrl === `https://www.openstreetmap.org/way/${way.id}`)) for (let j = 1; j < edge.coordinates.length; j++) {
        const left = projectToSegment(edge.coordinates[j - 1], a, b), right = projectToSegment(edge.coordinates[j], a, b);
        if (left.distance < 0.05 && right.distance < 0.05 && Math.abs(left.fraction - right.fraction) > 1e-7) intervals.push([Math.min(left.fraction, right.fraction), Math.max(left.fraction, right.fraction)]);
      }
      intervals.sort((left, right) => left[0] - right[0]);
      let end = 0, total = 0;
      for (const interval of intervals) { assert.ok(interval[0] <= end + 1e-5, `Missing source segment ${way.id}/${i}`); end = Math.max(end, interval[1]); total += interval[1] - interval[0]; }
      assert.ok(end >= 1 - 1e-5, `Incomplete source segment ${way.id}/${i}`);
      assert.ok(total <= 1 + 1e-5, `Duplicate source segment ${way.id}/${i}`);
      checked++;
    }
  }
  assert.ok(checked > 450);
});

test("full campus import preserves custom work and expands the unchanged six-destination draft", () => {
  const seed = createCrameArterialNetwork();
  seed.places.push({ id: "custom-private", name: "Private authored record", code: "PRIVATE", aliases: [], point: [121.053, 14.608], access: "restricted" });
  const before = structuredClone(seed), expanded = mergeCrameCampusNetwork(seed);
  assert.deepEqual(seed, before);
  assert.equal(expanded.places.filter((place) => place.point).length, 167);
  assert.deepEqual(expanded.places.find((place) => place.id === "custom-private"), before.places.at(-1));
  assert.equal(expanded.entrances.length, 168);
  assert.equal(hasCrameCampusNetwork(expanded), true);
  assert.deepEqual(checkNetwork(expanded).filter((issue) => issue.kind === "error"), []);
  assert.throws(() => mergeCrameCampusNetwork(expanded), /already in this draft/);
  const empty = mergeCrameCampusNetwork(createNavigationNetwork());
  assert.equal(empty.places.filter((place) => place.point).length, 166);
});

test("campus expansion retains closures and refused entrances instead of bypassing their state", () => {
  const seed = createCrameArterialNetwork();
  const parent = Object.values(CAMPUS_LEGACY_EDGE_PARENTS).find((id, _, all) => all.filter((entry) => entry === id).length > 1)!;
  const edge = seed.edges.find((item) => item.id === parent)!; edge.open = false; edge.access = "personnel";
  seed.entrances[0].approved = false;
  const expanded = mergeCrameCampusNetwork(seed);
  for (const [child, owner] of Object.entries(CAMPUS_LEGACY_EDGE_PARENTS)) if (owner === parent) {
    assert.equal(expanded.edges.find((item) => item.id === child)!.open, false);
    assert.equal(expanded.edges.find((item) => item.id === child)!.access, "personnel");
  }
  assert.deepEqual(expanded.entrances.filter((item) => item.placeId === seed.entrances[0].placeId), [seed.entrances[0]]);
});

test("moved source nodes reject expansion atomically and snapshot factories remain isolated", () => {
  let seed = createCrameArterialNetwork(); seed = moveNode(seed, seed.nodes[1].id, [seed.nodes[1].point[0] + 0.0001, seed.nodes[1].point[1]]);
  const before = structuredClone(seed);
  assert.throws(() => mergeCrameCampusNetwork(seed), /moved/);
  assert.deepEqual(seed, before);
  const first = createCrameCampusNetwork(), second = createCrameCampusNetwork();
  first.nodes[1].point[0] += 0.00001;
  assert.notDeepEqual(first.nodes[1], second.nodes[1]);
  assert.equal(groupReferenceBuildingLabels(second.places.filter((place) => place.point).map((place) => ({ ...place, point: place.point! }))).length, 93);
});

test("removing the campus gate connector does not allow a second expansion", () => {
  const campus = createCrameCampusNetwork();
  campus.edges = campus.edges.filter((edge) => edge.id !== "campus-gate-connection");
  assert.equal(hasCrameCampusNetwork(campus), true);
  const before = structuredClone(campus);
  assert.throws(() => mergeCrameCampusNetwork(campus), /already in this draft/);
  assert.deepEqual(campus, before);
});

test("partial campus child ID conflicts fail without overwriting authored geometry", () => {
  const seed = createCrameArterialNetwork(), campus = createCrameCampusNetwork();
  const child = campus.edges.find((edge) => CAMPUS_LEGACY_EDGE_PARENTS[edge.id] && edge.id !== CAMPUS_LEGACY_EDGE_PARENTS[edge.id] && edge.id !== "campus-gate-connection")!;
  for (const id of [child.source, child.target]) if (!seed.nodes.some((node) => node.id === id)) seed.nodes.push(campus.nodes.find((node) => node.id === id)!);
  const edited = structuredClone(child);
  edited.coordinates.splice(1, 0, [edited.coordinates[0][0] + 0.00003, edited.coordinates[0][1]]);
  seed.edges.push(edited);
  const before = structuredClone(seed);
  assert.throws(() => mergeCrameCampusNetwork(seed), /conflicts/);
  assert.deepEqual(seed, before);
});

test("expansion does not attach catalogue access points to relocated or unplaced authored records", () => {
  for (const point of [[121.053, 14.608] as [number, number], null]) {
    const seed = createCrameArterialNetwork(), place = seed.places.find((item) => item.point)!;
    place.point = point;
    seed.entrances = seed.entrances.filter((entrance) => entrance.placeId !== place.id);
    const expanded = mergeCrameCampusNetwork(seed);
    assert.deepEqual(expanded.places.find((item) => item.id === place.id)?.point, point);
    assert.equal(expanded.entrances.some((entrance) => entrance.placeId === place.id), false);
  }
});

test("expansion preserves explicit states on an existing campus child edge", () => {
  const seed = createCrameArterialNetwork(), campus = createCrameCampusNetwork();
  const child = structuredClone(campus.edges.find((edge) => CAMPUS_LEGACY_EDGE_PARENTS[edge.id] && edge.id !== CAMPUS_LEGACY_EDGE_PARENTS[edge.id] && edge.id !== "campus-gate-connection")!);
  for (const id of [child.source, child.target]) if (!seed.nodes.some((node) => node.id === id)) seed.nodes.push(campus.nodes.find((node) => node.id === id)!);
  child.open = false; child.access = "restricted";
  seed.edges.push(child);
  const expanded = mergeCrameCampusNetwork(seed);
  assert.equal(expanded.edges.find((edge) => edge.id === child.id)?.open, false);
  assert.equal(expanded.edges.find((edge) => edge.id === child.id)?.access, "restricted");
});
