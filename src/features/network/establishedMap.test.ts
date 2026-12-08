import assert from "node:assert/strict";
import test from "node:test";
import { createCrameCampusNetwork } from "./crameCampusNetwork";
import { builderDemoDestinations, builderStorageKey, establishedBuilderNetwork, resolveNetworkDestination } from "./establishedMap";
import { deleteSelection, publicNetwork } from "./graph";
import { draftRouteNetwork } from "./networkReview";
import { visitorMapMarkers } from "./visitorMarkers";
import { loadNavigationNetwork, type RpcClient } from "../../lib/navigationNetwork";
import type { ActiveSession } from "../../types";

test("switching builder, monitor, and civilian preview preserves a deleted existing path", () => {
  const seed = createCrameCampusNetwork(), removed = seed.edges.find((edge) => edge.open)!;
  const edited = deleteSelection(seed, { kind: "edge", id: removed.id });
  const monitor = establishedBuilderNetwork(edited, seed, seed);
  assert.equal(monitor, edited);
  assert.equal(monitor.edges.length, seed.edges.length - 1);
  const preview = publicNetwork(draftRouteNetwork(monitor));
  assert.ok(!preview.edges.some((edge) => edge.id === removed.id));
  assert.equal(seed.edges.length, 559);
  assert.equal(preview.places.length, 166);
});

test("saved sources retain their geometry without re-seeding removed paths", () => {
  const seed = createCrameCampusNetwork(), edited = { ...seed, edges: seed.edges.slice(1) };
  assert.deepEqual(establishedBuilderNetwork(null, edited, seed), edited);
  assert.deepEqual(establishedBuilderNetwork(null, null, edited), edited);
  assert.equal(establishedBuilderNetwork(null, null, null).edges.length, 559);
  assert.throws(() => establishedBuilderNetwork(null, null, { version: 1 }));
  assert.notEqual(builderStorageKey("https://example.supabase.co", "admin-a"), builderStorageKey("https://example.supabase.co", "admin-b"));
});

test("demo check-in destinations use the builder's entrance IDs and public filtering", () => {
  const seed = createCrameCampusNetwork(), first = seed.places[0];
  const network = { ...seed, places: seed.places.map((place) => place.id === first.id ? { ...place, access: "restricted" as const } : place) };
  const destinations = builderDemoDestinations(network);
  assert.equal(destinations.length, 165);
  assert.ok(!destinations.some((place) => place.key === first.id));
  for (const destination of destinations) {
    const entrance = network.entrances.find((item) => item.placeId === destination.key)!;
    const point = network.nodes.find((node) => node.id === entrance.nodeId)!.point;
    assert.deepEqual(destination.position, [point[1], point[0]]);
    assert.equal(resolveNetworkDestination(network, destination.key), destination.key);
  }
  assert.equal(publicNetwork(seed).edges.length, 0, "a proposed draft is still unavailable for live routing");
});

test("check-in handoff resolves recorded identities and rejects ambiguous names", () => {
  const network = createCrameCampusNetwork(), first = network.places[0];
  assert.equal(resolveNetworkDestination(network, `building:${first.id}`), first.id);
  assert.equal(resolveNetworkDestination(network, "facility:123", first.name.toUpperCase()), first.id);
  const duplicated = { ...network, places: [first, { ...first, id: "second-record" }] };
  assert.equal(resolveNetworkDestination(duplicated, "facility:123", first.name), undefined);
  assert.equal(resolveNetworkDestination(network, "missing", "not a recorded place"), undefined);
});

test("private draft and public loading keep their distinct RPC scopes and absence states", async () => {
  const network = createCrameCampusNetwork(), calls: unknown[] = [];
  const client: RpcClient = { rpc: async (name, args) => {
    calls.push([name, args]);
    return { data: args.p_draft ? { network, networkId: null, savedAt: "2026-10-22T00:00:00Z" } : null, error: null };
  } };
  assert.equal((await loadNavigationNetwork(true, client))!.network.edges.length, 559);
  assert.equal(await loadNavigationNetwork(false, client), null);
  assert.deepEqual(calls, [["get_navigation_network_v1", { p_draft: true }], ["get_navigation_network_v1", { p_draft: false }]]);
});

test("visitor markers preserve live positions, status precedence, and exact selection identities", () => {
  const session: ActiveSession = { sessionId: "visit-1", userId: "user", userName: "Visitor <name>", userType: "civilian", gateId: "gate", gateCode: "GATE_BONI_2", createdAt: "", lastActive: "", latitude: 14.607, longitude: 121.054, isGeofenced: true, isInRestrictedZone: false };
  assert.deepEqual(visitorMapMarkers([session]), [{ id: "visit-1", name: "Visitor <name>", point: [121.054, 14.607], state: "inside", freshness: "unknown", reportedAt: null, stationarySince: null }]);
  assert.equal(visitorMapMarkers([{ ...session, isGeofenced: false }])[0].state, "outside");
  assert.equal(visitorMapMarkers([{ ...session, isGeofenced: false, isInRestrictedZone: true }])[0].state, "restricted");
  for (const latitude of [undefined, NaN, Infinity, 91]) assert.deepEqual(visitorMapMarkers([{ ...session, latitude }]), []);
  for (const longitude of [undefined, NaN, Infinity, 181]) assert.deepEqual(visitorMapMarkers([{ ...session, longitude }]), []);
  const now = Date.now();
  assert.equal(visitorMapMarkers([{ ...session, lastActive: new Date(now).toISOString(), lastLocationAt: new Date(now - 300_000).toISOString() }], now)[0].freshness, "stale");
  assert.equal(visitorMapMarkers([{ ...session, lastLocationAt: new Date(now).toISOString() }], now)[0].freshness, "fresh");
  assert.equal(visitorMapMarkers([{ ...session, lastLocationAt: new Date(now + 5000).toISOString() }], now)[0].freshness, "unknown");
  for (const status of ["checked_out", "expired"] as const) assert.deepEqual(visitorMapMarkers([{ ...session, status }]), []);
});
