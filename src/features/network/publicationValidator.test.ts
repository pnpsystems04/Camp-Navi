import assert from "node:assert/strict";
import test from "node:test";
import { validatePublication, type PublicationContext } from "./publicationValidator";
import { createCrameCampusNetwork } from "./crameCampusNetwork";
import type { NavigationNetwork, TravelMode } from "./types";

const ok: PublicationContext = { canPublish: true, archived: false, newerRevision: false, lifecycleReady: true };
const square = (lng: number, lat: number, d = 0.00002) => [[lng - d, lat - d], [lng + d, lat - d], [lng + d, lat + d], [lng - d, lat + d], [lng - d, lat - d]] as [number, number][];
function fixture(modes: TravelMode[] = ["walk", "vehicle"]): NavigationNetwork {
  return { version: 1, name: "Validator fixture", entryNodeId: "gate",
    nodes: [{ id: "gate", point: [121.053, 14.608] }, { id: "door", point: [121.0531, 14.608] }],
    edges: [{ id: "road", source: "gate", target: "door", coordinates: [[121.053, 14.608], [121.0531, 14.608]], access: "public", open: true, direction: "both", pathType: "road", modes: ["walk", "vehicle"] }],
    places: [{ id: "place", name: "Destination", code: "", aliases: [], point: [121.0531, 14.608], access: "public" }],
    entrances: [{ id: "entry", placeId: "place", nodeId: "door", name: "Main entrance", approved: true, modes }] };
}
const errors = (network: NavigationNetwork, context = ok) => validatePublication(network, context).findings.filter(f => f.severity === "error").map(f => f.id);

test("a connected map has no blocking findings and full coverage", () => {
  const result = validatePublication(fixture(), ok);
  assert.equal(result.blocking, false);
  assert.deepEqual(result.coverage, { walk: { routable: 1, total: 1 }, vehicle: { routable: 1, total: 1 } });
});

test("version state blocks publication (E1)", () => {
  for (const [change, id] of [[{ archived: true }, "version-archived"], [{ newerRevision: true }, "version-newer"], [{ canPublish: false }, "version-owner"], [{ lifecycleReady: false }, "version-setup"]] as const) {
    assert.ok(errors(fixture(), { ...ok, ...change }).includes(id));
  }
});

test("no public destination blocks publication (E2)", () => {
  assert.ok(errors({ ...fixture(), entrances: [] }).includes("no-destinations"));
});

test("multiple disconnected public paths group into a single finding", () => {
  const network = fixture();
  network.nodes.push({ id: "a", point: [121.0532, 14.608] }, { id: "b", point: [121.0533, 14.608] }, { id: "c", point: [121.0534, 14.608] });
  network.edges.push(
    { id: "island-1", source: "a", target: "b", coordinates: [[121.0532, 14.608], [121.0533, 14.608]], access: "public", open: true, direction: "both" },
    { id: "island-2", source: "b", target: "c", coordinates: [[121.0533, 14.608], [121.0534, 14.608]], access: "public", open: true, direction: "both" },
  );
  const findings = validatePublication(network, ok).findings.filter(f => f.id === "disconnected-paths");
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /2 open public path segments are disconnected/);
  assert.ok(findings[0].point);
});

test("unreachable buildings are deduplicated into one finding per building across modes", () => {
  const network = fixture(["walk", "vehicle"]);
  network.edges[0].open = false;
  const result = validatePublication(network, ok);
  const routeErrors = result.findings.filter(f => f.severity === "error" && f.targetId === "place");
  assert.equal(routeErrors.length, 1);
  assert.equal(routeErrors[0].id, "route-unreachable-place");
  assert.match(routeErrors[0].message, /\(walk and vehicle\)/);
});

test("automatic route checks are per mode", () => {
  const network = fixture();
  network.edges[0].modes = ["walk"];
  const result = validatePublication(network, ok);
  assert.ok(result.findings.some(f => f.id === "route-unreachable-place" && /by vehicle/.test(f.message)));
  assert.deepEqual(result.coverage.vehicle, { routable: 0, total: 1 });
  assert.deepEqual(result.coverage.walk, { routable: 1, total: 1 });
});

test("one-way return traps emit non-blocking warnings and group when more than 3 destinations are affected", () => {
  const network = fixture();
  network.edges[0].vehicleDirection = "forward";
  const single = validatePublication(network, ok);
  assert.equal(single.blocking, false);
  assert.ok(single.findings.some(f => f.severity === "warning" && f.id === "return-vehicle-place"));

  for (let i = 2; i <= 4; i++) {
    network.places.push({ id: `place-${i}`, name: `Destination ${i}`, code: "", aliases: [], point: [121.0531, 14.608], access: "public" });
    network.entrances.push({ id: `entry-${i}`, placeId: `place-${i}`, nodeId: "door", name: `Door ${i}`, approved: true, modes: ["vehicle"] });
  }
  const grouped = validatePublication(network, ok);
  assert.equal(grouped.blocking, false);
  const warnings = grouped.findings.filter(f => f.id.startsWith("return-vehicle"));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].id, "return-vehicle-many");
  assert.match(warnings[0].message, /4 vehicle destinations have no allowed return route/);
});

test("public destinations and entrances inside restricted areas block publication (E8)", () => {
  const ids = errors({ ...fixture(), restrictedAreas: [{ id: "zone", coordinates: square(121.0531, 14.608) }] });
  assert.ok(ids.includes("restricted-place-place"));
  assert.ok(ids.includes("restricted-entrance-entry"));
});

test("external active canvas restricted zones block crossing paths and downstream destinations", () => {
  const externalRestrictedAreas = [{ id: "canvas-zone-1", name: "Camp Core Restricted", coordinates: square(121.05305, 14.608) }];
  const result = validatePublication(fixture(["walk"]), { ...ok, externalRestrictedAreas });
  assert.equal(result.blocking, true);
  assert.ok(result.findings.some(f => f.id === "restricted-paths" && f.severity === "error"));
  assert.ok(result.findings.some(f => f.id === "route-unreachable-place" && f.severity === "error"));
});

test("warnings do not block: proposed entrances, distance, dead ends (W2, W3, W5)", () => {
  const network = fixture();
  network.entrances[0].name = "Proposed access · verify doorway";
  network.places[0].point = [121.0536, 14.608];
  network.nodes.push({ id: "tip", point: [121.0531, 14.6082] });
  network.edges.push({ id: "spur", source: "door", target: "tip", coordinates: [[121.0531, 14.608], [121.0531, 14.6082]], access: "public", open: true, direction: "both" });
  const result = validatePublication(network, ok);
  const warnings = result.findings.filter(f => f.severity === "warning").map(f => f.id);
  assert.ok(warnings.includes("proposed-entrances"));
  assert.ok(warnings.includes("far-entry"));
  assert.ok(warnings.includes("dead-ends"));
  assert.equal(result.blocking, false);
});

test("live map comparison reports removed destinations (I1)", () => {
  const live = { ...fixture(), places: [...fixture().places, { id: "gone", name: "Old office", code: "OO", aliases: [], point: [121.0531, 14.608] as [number, number], access: "public" as const }] };
  const findings = validatePublication(fixture(), { ...ok, live }).findings;
  assert.ok(findings.some(f => f.id === "change-removed" && /OO/.test(f.message)));
  assert.ok(findings.some(f => f.id === "change-destinations"));
});

test("campus network validates quickly and its route coverage ignores the proposed review flag", () => {
  const network = createCrameCampusNetwork();
  const started = performance.now();
  const result = validatePublication(network, ok);
  const elapsed = performance.now() - started;
  assert.ok((result.coverage.walk?.total ?? 0) > 50);
  assert.equal(result.coverage.walk?.routable, result.coverage.walk?.total);
  assert.ok(elapsed < 1500, `validation took ${Math.round(elapsed)} ms`);
});
