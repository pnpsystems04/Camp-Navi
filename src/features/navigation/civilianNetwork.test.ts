import assert from "node:assert/strict";
import test from "node:test";
import { createCrameCampusNetwork } from "../network/crameCampusNetwork";
import { publicNetwork } from "../network/graph";
import { draftRouteNetwork } from "../network/networkReview";
import { civilianNetworkDestinations, filterCivilianNetworkDestinations, civilianRouteStopIndex, civilianVisiblePlaceIds, civilianCategories } from "./civilianNetwork";
import type { NetworkRoute } from "../network/types";

test("civilian search and directions keep the established place and approved entrance identities", () => {
  const network = publicNetwork(draftRouteNetwork(createCrameCampusNetwork()));
  const destinations = civilianNetworkDestinations(network);
  assert.equal(destinations.length, 166);
  for (const destination of destinations) {
    const entrance = network.entrances.find((item) => item.placeId === destination.key && item.approved)!;
    const node = network.nodes.find((item) => item.id === entrance.nodeId)!;
    assert.deepEqual(destination.position, [node.point[1], node.point[0]]);
    assert.equal(destination.source, "published");
  }
  assert.ok(civilianNetworkDestinations(network, true).every((destination) => destination.source === "demo"));
});

test("amenity filtering searches real public records and does not invent locations", () => {
  const network = draftRouteNetwork(createCrameCampusNetwork()), first = network.places[0];
  const destinations = civilianNetworkDestinations({ ...network, places: network.places.map((place) => place.id === first.id ? { ...place, access: "personnel" as const } : place) });
  assert.ok(!destinations.some((destination) => destination.key === first.id));
  const hospitals = filterCivilianNetworkDestinations(destinations, "CRAME HOSPITAL", "Clinic");
  assert.ok(hospitals.length > 0 && hospitals.every((place) => /hospital/i.test(place.name)));
  assert.deepEqual(filterCivilianNetworkDestinations(destinations, "not-a-recorded-facility", null), []);
  const atms = filterCivilianNetworkDestinations(destinations, "", "ATMs");
  assert.ok(atms.length > 0 && atms.every((place) => /atm|bank/i.test(place.name)));
});

test("multiple-stop progress identifies the correct stop at final arrival", () => {
  const route: NetworkRoute = { status: "found", networkId: null, distanceM: 300, coordinates: [], edgeIds: [], stops: ["first", "second", "third"],
    legs: ["first", "second", "third"].map((placeId) => ({ placeId, distanceM: 100, coordinates: [] })) };
  assert.equal(civilianRouteStopIndex(route, 99), 0);
  assert.equal(civilianRouteStopIndex(route, 103), 1);
  assert.equal(civilianRouteStopIndex(route, 203), 2);
  assert.equal(civilianRouteStopIndex(route, 300), 2);
  assert.equal(civilianRouteStopIndex(null, 300), 0);
  assert.equal(civilianRouteStopIndex(route, NaN), 0);
});

test("shared categories combine query matching with medical aliases and preserve planned pin identities", () => {
  const destinations = civilianNetworkDestinations(draftRouteNetwork(createCrameCampusNetwork()));
  assert.deepEqual(civilianCategories, ["Gates", "Admin", "Medical", "Parking", "Restrooms", "ATMs"]);
  const medical = filterCivilianNetworkDestinations(destinations, "hospital", "Medical");
  assert.ok(medical.length > 0 && medical.every(place => /hospital/i.test(place.name)));
  assert.deepEqual(filterCivilianNetworkDestinations(destinations, "hospital", "Parking"), []);
  assert.deepEqual(filterCivilianNetworkDestinations(destinations, "hospital", "Clinic"), medical);
  const retained = civilianVisiblePlaceIds(medical, "selected-office", ["planned-office", "selected-office", "@gate"]);
  assert.ok(retained.includes("selected-office") && retained.includes("planned-office") && retained.includes("@gate"));
  assert.equal(new Set(retained).size, retained.length);
  assert.deepEqual(civilianVisiblePlaceIds([], null, []), []);
});

test("civilian destinations exclude restricted condos even in un-migrated drafts", () => {
  const network = draftRouteNetwork(createCrameCampusNetwork());
  const withCondo = {
    ...network,
    places: [
      ...network.places,
      { id: "legacy-condo", name: "CONDO 6", code: "", aliases: [], point: [121.051976, 14.606775] as [number, number], access: "public" as const },
      { id: "legacy-condo-alias", name: "Officer Housing", code: "", aliases: ["Officer Condominium"], point: [121.05237, 14.6048618] as [number, number], access: "public" as const },
    ],
  };
  const destinations = civilianNetworkDestinations(withCondo);
  assert.equal(destinations.some(place => place.key === "legacy-condo" || place.key === "legacy-condo-alias"), false);
});
