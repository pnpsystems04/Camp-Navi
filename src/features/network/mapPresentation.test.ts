import assert from "node:assert/strict";
import test from "node:test";
import { createCrameCampusNetwork } from "./crameCampusNetwork";
import { draftRouteNetwork } from "./networkReview";
import { networkMapFeatures, networkPlaceVisible } from "./mapPresentation";
import { publicNetwork } from "./graph";
import { solveClientNavigationRoute } from "./clientRouteSolver";

test("monitoring reserves dots for civilians and keeps only optional outlines and restricted areas", () => {
  const network = draftRouteNetwork(createCrameCampusNetwork());
  const before = JSON.stringify(network);
  const features = networkMapFeatures(network, null, false, true, "monitor", undefined, false);
  assert.ok(features.every(item => item.properties?.kind === "restricted-area"));
  const withOutline = { ...network, places: [{ ...network.places[0], footprint: [[121.05,14.60],[121.051,14.60],[121.051,14.601],[121.05,14.60]] as [number,number][] }] };
  const context = networkMapFeatures(withOutline, null, false, true, "monitor", undefined, true);
  assert.ok(context.some(item => item.properties?.kind === "footprint"));
  assert.ok(!context.some(item => item.geometry.type === "Point" || ["node", "edge", "entrance", "place", "gate"].includes(item.properties?.kind)));
  assert.equal(JSON.stringify(network), before);
});

test("civilian rendering uses established geometry and hides editing nodes, closed paths, and authoring metadata", () => {
  const network = draftRouteNetwork(createCrameCampusNetwork()), before = JSON.stringify(network);
  const features = networkMapFeatures(network, null, false, false, "visitor");
  assert.equal(features.filter((feature) => feature.properties?.kind === "gate").length, 1);
  assert.equal(features.filter((feature) => feature.properties?.kind === "place").length, 166);
  assert.ok(!features.some((feature) => ["entrance", "node", "restricted-area"].includes(feature.properties?.kind)));
  const paths = features.filter((feature) => feature.properties?.kind === "edge");
  assert.equal(paths.length, publicNetwork(network).edges.filter((edge) => edge.open).length);
  for (const feature of paths) {
    const edge = network.edges.find((edge) => edge.id === feature.properties?.id)!;
    assert.ok(edge.open && edge.access === "public");
    assert.equal(feature.properties?.proposed, false);
    assert.ok(!("sourceUrl" in feature.properties!) && !("name" in feature.properties!));
    assert.deepEqual(feature.geometry, { type: "LineString", coordinates: edge.coordinates });
  }
  assert.equal(JSON.stringify(network), before);
});

test("administrator rendering retains closed paths and selectable nodes", () => {
  const network = createCrameCampusNetwork();
  const features = networkMapFeatures(network, { kind: "edge", id: network.edges[0].id }, true, true, "network");
  assert.equal(features.filter((feature) => feature.properties?.kind === "edge").length, 559);
  assert.ok(features.some((feature) => feature.properties?.kind === "entrance"));
  assert.ok(features.some((feature) => feature.properties?.kind === "node"));
  assert.ok(features.some((feature) => feature.properties?.kind === "edge" && !feature.properties.open));
  assert.ok(features.some((feature) => feature.properties?.id === network.edges[0].id && feature.properties?.selected));
});

test("visitor presentation cannot reveal proposed or personnel records even when editing flags are passed", () => {
  const proposed = createCrameCampusNetwork();
  assert.equal(networkMapFeatures(proposed, null, true, true, "visitor").length, 1);
  const network = draftRouteNetwork(proposed), place = network.places[0];
  const privateNetwork = { ...network, places: network.places.map((item) => item.id === place.id ? { ...item, access: "personnel" as const } : item) };
  assert.ok(!networkMapFeatures(privateNetwork, { kind: "place", id: place.id }, true, true, "visitor").some((feature) => feature.properties?.id === place.id));
});

test("the clean visitor map still routes through the established entrances and open paths", () => {
  const network = publicNetwork(draftRouteNetwork(createCrameCampusNetwork()));
  const destination = network.places.find((place) => network.entrances.some((entrance) => entrance.placeId === place.id))!;
  const route = solveClientNavigationRoute({ network, destinations: [destination.id] });
  const entrance = network.entrances.find((item) => item.placeId === destination.id)!;
  assert.deepEqual(route.coordinates.at(-1), network.nodes.find((node) => node.id === entrance.nodeId)!.point);
  const renderedPaths = new Set(networkMapFeatures(network, null, false, false, "visitor").filter((feature) => feature.properties?.kind === "edge").map((feature) => feature.properties?.id));
  assert.ok(route.edgeIds.length > 0 && route.edgeIds.every((id) => renderedPaths.has(id)));
});

test("visitor categories filter pins and their hit eligibility without removing paths, footprints, or the gate", () => {
  const network = draftRouteNetwork(createCrameCampusNetwork());
  const selected = network.places[0].id;
  const original = networkMapFeatures(network, null, false, false, "visitor");
  const filtered = networkMapFeatures(network, null, false, false, "visitor", [selected]);
  assert.deepEqual(filtered.filter(feature => feature.properties?.kind === "place").map(feature => feature.properties?.id), [selected]);
  assert.deepEqual(filtered.filter(feature => feature.properties?.kind !== "place"), original.filter(feature => feature.properties?.kind !== "place"));
  assert.equal(networkPlaceVisible(network.places[1].id, "visitor", [selected]), false);
  assert.equal(networkPlaceVisible(selected, "visitor", [selected]), true);
  assert.deepEqual(networkMapFeatures(network, null, false, false, "network", []), networkMapFeatures(network, null, false, false, "network"));
  assert.equal(networkPlaceVisible(selected, "network", []), true);
});

test("network audience honors showFacilities toggle while retaining paths, gate, and restricted areas", () => {
  const network = createCrameCampusNetwork();
  const withOutline = {
    ...network,
    places: [
      {
        ...network.places[0],
        footprint: [[121.05, 14.60], [121.051, 14.60], [121.051, 14.601], [121.05, 14.60]] as [number, number][],
      },
      ...network.places.slice(1),
    ],
  };

  const visible = networkMapFeatures(withOutline, null, false, true, "network", undefined, true);
  assert.ok(visible.some(feature => feature.properties?.kind === "place"));
  assert.ok(visible.some(feature => feature.properties?.kind === "footprint"));
  assert.ok(visible.some(feature => feature.properties?.kind === "edge"));
  assert.ok(visible.some(feature => feature.properties?.kind === "gate"));

  const hidden = networkMapFeatures(withOutline, null, false, true, "network", undefined, false);
  assert.ok(!hidden.some(feature => feature.properties?.kind === "place"));
  assert.ok(!hidden.some(feature => feature.properties?.kind === "footprint"));
  assert.ok(hidden.some(feature => feature.properties?.kind === "edge"));
  assert.ok(hidden.some(feature => feature.properties?.kind === "gate"));
});

test("network audience highlights multiple selected edges simultaneously while visitor remains unhighlighted", () => {
  const network = draftRouteNetwork(createCrameCampusNetwork());
  const firstTwo = network.edges.slice(0, 2).map(edge => edge.id);
  const features = networkMapFeatures(network, null, true, false, "network", undefined, true, firstTwo);
  const highlighted = features.filter(feature => feature.properties?.kind === "edge" && feature.properties?.selected).map(feature => feature.properties?.id);
  assert.deepEqual(highlighted, firstTwo);
  const visitorFeatures = networkMapFeatures(network, null, false, false, "visitor", undefined, true, firstTwo);
  assert.equal(visitorFeatures.some(feature => feature.properties?.selected), false);
});

test("network audience highlights multiple selected nodes simultaneously while visitor remains unhighlighted", () => {
  const network = draftRouteNetwork(createCrameCampusNetwork());
  const firstTwoNodes = network.nodes.filter(node => node.id !== network.entryNodeId).slice(0, 2).map(node => node.id);
  const features = networkMapFeatures(network, null, true, false, "network", undefined, true, undefined, firstTwoNodes);
  const highlightedNodes = features
    .filter(feature => ["node", "entrance", "gate"].includes(String(feature.properties?.kind)) && feature.properties?.selected)
    .map(feature => feature.properties?.id);
  assert.deepEqual(highlightedNodes, firstTwoNodes);
  const visitorFeatures = networkMapFeatures(network, null, false, false, "visitor", undefined, true, undefined, firstTwoNodes);
  assert.equal(visitorFeatures.some(feature => feature.properties?.selected), false);
});

test("visitor and monitor map audiences exclude restricted condos from un-migrated drafts", () => {
  const network = draftRouteNetwork(createCrameCampusNetwork());
  const withCondo = {
    ...network,
    places: [
      ...network.places,
      {
        id: "campus-reference-5f706ee3b367bd6b",
        name: "CONDO 6",
        code: "",
        aliases: [],
        point: [121.051976, 14.606775] as [number, number],
        footprint: [[121.0519, 14.6067], [121.052, 14.6067], [121.052, 14.6068], [121.0519, 14.6067]] as [number, number][],
        access: "public" as const,
      },
    ],
  };
  for (const audience of ["visitor", "monitor"] as const) {
    const features = networkMapFeatures(withCondo, null, false, true, audience, undefined, true);
    assert.equal(features.some(feature => feature.properties?.id === "campus-reference-5f706ee3b367bd6b"), false, audience);
  }
});
