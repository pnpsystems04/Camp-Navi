import assert from "node:assert/strict";
import test from "node:test";
import type { MapDraftLayoutV1 } from "../../contracts/mapPublicationV1";
import type { CivilianActiveMapLayoutV1 } from "../../contracts/mapLayoutV1";
import { DEFAULT_MAP_PRESENTATION_V1 } from "../../contracts/mapPresentationV1";
import { coordinateToCanvasPoint, prepareTwoDMap, supportsPublicCanvasPath } from "./twoDMap";

test("calibrated canvas corners follow Leaflet image-overlay orientation", () => {
  const bounds = {
    south_west: [10, 100] as [number, number],
    north_east: [20, 120] as [number, number],
  };

  assert.deepEqual(coordinateToCanvasPoint([20, 100], bounds), {
    xPercent: 0,
    yPercent: 0,
  });
  assert.deepEqual(coordinateToCanvasPoint([10, 120], bounds), {
    xPercent: 100,
    yPercent: 100,
  });
  assert.deepEqual(coordinateToCanvasPoint([20, 110], bounds), {
    xPercent: 50,
    yPercent: 0,
  });
});

test("canvas projection follows Web Mercator and rejects unusable bounds", () => {
  const bounds = {
    south_west: [0, 100] as [number, number],
    north_east: [60, 120] as [number, number],
  };
  assert.ok(coordinateToCanvasPoint([30, 110], bounds).yPercent > 50);
  assert.throws(
    () => coordinateToCanvasPoint([30, 110], { south_west: [60, 100], north_east: [0, 120] }),
    RangeError,
  );
});

test("draft visitor projection includes only civilian-safe features within the canvas", () => {
  const draft: MapDraftLayoutV1 = {
    bounds: { south_west: [10, 100], north_east: [20, 120] },
    locations: [
      { type: "Feature", geometry: { type: "Point", coordinates: [110, 15] }, properties: { id: "gate", name: "Gate 2", location_type: "civilian_gate", is_approved_civilian_gate: true, is_public: true, access_level: "civilian" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [111, 15] }, properties: { id: "entrance", name: "Public entrance", location_type: "facility_entrance", is_public: true, access_level: "civilian" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [112, 15] }, properties: { id: "personnel", name: "Personnel gate", location_type: "personnel_gate", is_public: false, access_level: "personnel" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [113, 15] }, properties: { id: "unapproved", name: "Unapproved gate", location_type: "civilian_gate", is_public: true, access_level: "civilian" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [130, 15] }, properties: { id: "outside", name: "Outside point", location_type: "facility", is_public: true, access_level: "civilian" } },
    ],
    pathways: [
      { type: "Feature", geometry: { type: "LineString", coordinates: [[110, 15], [111, 15]] }, properties: { id: "walk" } },
    ],
    facility_buildings: [
      { type: "Feature", geometry: { type: "Polygon", coordinates: [[[110, 14], [111, 14], [111, 16], [110, 14]]] }, properties: { id: "public-building", name: "Public building", is_public: true, access_level: "civilian" } },
      { type: "Feature", geometry: { type: "Polygon", coordinates: [[[112, 14], [113, 14], [113, 16], [112, 14]]] }, properties: { id: "private-building", name: "Private building", is_public: false, access_level: "restricted" } },
    ],
    restricted_zones: [
      { type: "Feature", geometry: { type: "Polygon", coordinates: [[[114, 14], [115, 14], [115, 16], [114, 14]]] }, properties: { id: "restricted", name: "Restricted zone" } },
    ],
  };

  const model = prepareTwoDMap(draft);
  assert.deepEqual(model.locations.map((location) => location.id), ["gate", "entrance"]);
  assert.deepEqual(model.buildings.map((building) => building.id), ["public-building"]);
  assert.deepEqual(model.pathways.map((pathway) => pathway.id), ["walk"]);
  assert.equal(model.locations[0].kind, "gate");
  assert.equal(model.locations[1].kind, "entrance");
  assert.equal("restricted_zones" in model, false);
});

test("published visitor projection keeps approved public features and excludes legacy SVG canvases", () => {
  const location = (id: number, type: "civilian_gate" | "personnel_gate", approved: boolean) => ({
    type: "Feature" as const,
    geometry: { type: "Point" as const, coordinates: [110, 15] },
    properties: {
      id,
      name: `Gate ${id}`,
      code: null,
      location_type: type,
      facility_building_id: null,
      is_primary_entrance: false,
      is_approved_civilian_gate: approved,
    },
  });
  const published: CivilianActiveMapLayoutV1 = {
    contract_version: 1,
    kind: "campnavi.civilian-active-layout",
    id: "map-1",
    version: 1,
    name: "Published map",
    storage_path: "published/map.png",
    published_at: null,
    cache: { key: "map-1:1", version: 1, published_at: null, max_age_seconds: 30 },
    bounds: { south_west: [10, 100], north_east: [20, 120] },
    approved_civilian_gate_id: 2,
    locations: [location(2, "civilian_gate", true), location(3, "personnel_gate", false), location(4, "civilian_gate", false)],
    pathways: [],
    facility_buildings: [
      { type: "Feature", geometry: { type: "Polygon", coordinates: [[[110, 14], [111, 14], [111, 16], [110, 14]]] }, properties: { id: 10, name: "Clinic", code: "CL", access_level: "public" } },
      { type: "Feature", geometry: { type: "Polygon", coordinates: [[[112, 14], [113, 14], [113, 16], [112, 14]]] }, properties: { id: 11, name: "Private office", code: null, access_level: "personnel" } },
    ],
    destinations: [],
    safety: { restricted_areas_enforced: true, restricted_area_disclosure: "hidden" },
  };
  const model = prepareTwoDMap(published);
  assert.deepEqual(model.locations.map((item) => item.id), ["2"]);
  assert.deepEqual(model.buildings.map((item) => item.name), ["Clinic"]);
  assert.equal(model.buildings[0].facilityId, 10);
  assert.equal(supportsPublicCanvasPath(published.storage_path), true);
  assert.equal(supportsPublicCanvasPath("legacy/map.svg"), false);
});

test("optional presentation visibility hides labels and footprints but never navigation anchors", () => {
  const draft: MapDraftLayoutV1 = {
    presentation: {
      ...DEFAULT_MAP_PRESENTATION_V1,
      public: {
        ...DEFAULT_MAP_PRESENTATION_V1.public,
        layers: { ...DEFAULT_MAP_PRESENTATION_V1.public.layers, buildings: false, facility_labels: false },
      },
    },
    bounds: { south_west: [10, 100], north_east: [20, 120] },
    locations: [
      { type: "Feature", geometry: { type: "Point", coordinates: [110, 15] }, properties: { id: "gate", name: "Gate 2", location_type: "civilian_gate", is_approved_civilian_gate: true, is_public: true, access_level: "civilian" } },
      { type: "Feature", geometry: { type: "Point", coordinates: [111, 15] }, properties: { id: "label", name: "Plaza", location_type: "label", is_public: true, access_level: "civilian" } },
    ],
    pathways: [{ type: "Feature", geometry: { type: "LineString", coordinates: [[110, 15], [111, 15]] }, properties: { id: "path" } }],
    facility_buildings: [{ type: "Feature", geometry: { type: "Polygon", coordinates: [[[110, 14], [111, 14], [111, 16], [110, 14]]] }, properties: { id: "building", name: "Clinic", is_public: true, access_level: "civilian" } }],
    restricted_zones: [],
  };
  const model = prepareTwoDMap(draft);
  assert.equal(model.showFacilityLabels, false);
  assert.deepEqual(model.locations.map((location) => location.id), ["gate"]);
  assert.deepEqual(model.pathways.map((pathway) => pathway.id), ["path"]);
  assert.deepEqual(model.buildings, []);
});
