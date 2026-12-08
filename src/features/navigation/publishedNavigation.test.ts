import assert from "node:assert/strict";
import test from "node:test";
import type { CivilianActiveMapLayoutV1 } from "../../contracts/mapLayoutV1";
import {
  civilianGateDestination,
  createNavigationCatalog,
  demoCivilianGate,
  filterCivilianDestinations,
  findApprovedCivilianGate,
  publishedDestinations,
  resolveCivilianGate,
} from "./publishedNavigation";

function layoutFixture(): CivilianActiveMapLayoutV1 {
  return {
    contract_version: 1,
    kind: "campnavi.civilian-active-layout",
    id: "canvas-1",
    version: 3,
    name: "Camp Crame Public Map",
    storage_path: "blank-campus-canvas.svg",
    published_at: "2026-08-21T00:00:00Z",
    cache: { key: "canvas-1:3", version: 3, published_at: null, max_age_seconds: 15 },
    bounds: { south_west: [14.604571, 121.050085], north_east: [14.61076, 121.056697] },
    approved_civilian_gate_id: 22,
    locations: [{
      type: "Feature",
      geometry: { type: "Point", coordinates: [121.053093, 14.610426] },
      properties: {
        id: 22,
        name: "Gate 2",
        code: "GATE_2",
        location_type: "civilian_gate",
        facility_building_id: null,
        is_primary_entrance: false,
        is_approved_civilian_gate: true,
      },
    }],
    pathways: [],
    facility_buildings: [],
    destinations: [{
      facility_id: 41,
      facility_name: "Health Service",
      facility_code: "HS",
      entrance_location_id: 42,
      entrance_name: "Health Service public entrance",
      entrance_geojson: { type: "Point", coordinates: [121.0532, 14.607] },
    }],
    safety: { restricted_areas_enforced: true, restricted_area_disclosure: "hidden" },
  };
}

test("published facilities use stable facility IDs and approved entrance coordinates", () => {
  const [destination] = publishedDestinations(layoutFixture());
  assert.deepEqual(destination, {
    key: "facility:41",
    facilityId: 41,
    kind: "facility",
    source: "published",
    name: "Health Service",
    code: "HS",
    position: [14.607, 121.0532],
    entranceLocationId: 42,
    entranceName: "Health Service public entrance",
  });
});

test("published destinations map operating hours and clearance access level when present", () => {
  const layout = layoutFixture();
  layout.destinations[0].access_level = "restricted";
  layout.destinations[0].operating_hours = {
    open_time: "08:00",
    close_time: "17:00",
    days: "Mon-Fri",
  };

  const [destination] = publishedDestinations(layout);
  assert.equal(destination.accessLevel, "restricted");
  assert.equal(destination.operatingHours, "08:00 - 17:00 · Mon-Fri");
  assert.equal(typeof destination.isOpenNow, "boolean");
});

test("a non-null published layout never falls back to static destinations", () => {
  const layout = layoutFixture();
  layout.destinations = [];
  const catalog = createNavigationCatalog(layout, "ready");
  assert.equal(catalog.source, "published");
  assert.deepEqual(catalog.destinations, []);
  assert.match(catalog.message, /no facilities/i);
});

test("real navigation never substitutes sample facilities when a map is missing", () => {
  assert.equal(createNavigationCatalog(null, "loading").source, "loading");
  for (const status of ["empty", "error", "ready"] as const) {
    const catalog = createNavigationCatalog(null, status);
    assert.equal(catalog.source, status === "error" ? "error" : "empty");
    assert.deepEqual(catalog.destinations, []);
    assert.match(catalog.message, /unavailable/i);
    assert.doesNotMatch(catalog.message, /demo/i);
  }
});

test("sample destinations require an explicit development-demo opt in", () => {
  const catalog = createNavigationCatalog(null, "empty", true);
  assert.equal(catalog.source, "demo");
  assert.ok(catalog.destinations.length > 0);
  assert.ok(catalog.destinations.every((destination) => destination.source === "demo"));
  assert.match(catalog.message, /development demo/i);
  assert.deepEqual(createNavigationCatalog(null, "loading", true).destinations, []);
  const published = createNavigationCatalog(layoutFixture(), "error", true);
  assert.equal(published.source, "published");
  assert.ok(published.destinations.every((destination) => destination.source === "published"));
});

test("a failed refresh retains real destinations from the last loaded map", () => {
  const layout = layoutFixture();
  const catalog = createNavigationCatalog(layout, "error");
  assert.equal(catalog.source, "published");
  assert.deepEqual(catalog.destinations, publishedDestinations(layout));
});

test("real gate resolution fails closed and never invents an approved gate", () => {
  assert.equal(resolveCivilianGate(null), null);
  assert.equal(resolveCivilianGate(null, false), null);
  assert.equal(resolveCivilianGate(null, true)?.source, "demo");
  assert.deepEqual(resolveCivilianGate(layoutFixture()), findApprovedCivilianGate(layoutFixture()));
  const missingGate = layoutFixture();
  missingGate.locations = [];
  assert.equal(resolveCivilianGate(missingGate), null);
  assert.equal(resolveCivilianGate(missingGate, true), null);
  const unapprovedGate = layoutFixture();
  unapprovedGate.locations[0].properties.is_approved_civilian_gate = false;
  assert.equal(resolveCivilianGate(unapprovedGate), null);
});

test("only the explicitly approved civilian gate is returned", () => {
  const gate = findApprovedCivilianGate(layoutFixture());
  assert.deepEqual(gate, {
    id: 22,
    name: "Gate 2",
    code: "GATE_2",
    position: [14.610426, 121.053093],
    source: "published",
  });
});

test("published destination search includes facility code and entrance name", () => {
  const destinations = publishedDestinations(layoutFixture());
  assert.equal(filterCivilianDestinations(destinations, "HS").length, 1);
  assert.equal(filterCivilianDestinations(destinations, "public entrance").length, 1);
  assert.equal(filterCivilianDestinations(destinations, "personnel").length, 0);
});

test("Gate 2 is exposed as the searchable civilian entrance and exit", () => {
  const destination = civilianGateDestination(demoCivilianGate());
  assert.equal(destination.kind, "civilian_gate");
  assert.equal(destination.facilityId, null);
  assert.equal(destination.name, "Gate 2 – Civilian Entrance/Exit");
  assert.equal(filterCivilianDestinations([destination], "Gate 2").length, 1);
  assert.equal(filterCivilianDestinations([destination], "civilian").length, 1);
  assert.equal(filterCivilianDestinations([destination], "exit").length, 1);
});
