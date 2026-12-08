import assert from "node:assert/strict";
import test from "node:test";
import {
  canvasToLatLng,
  latLngToCanvas,
  calibrateFromControlPoints,
  parseCampusAlignment,
  reprojectDraftLayout,
  campusAlignmentBounds,
} from "./campusGeoreference";

const alignment = {
  version: 1 as const, canvasW: 900, canvasH: 680,
  georef: { anchor: { lat: 0, lng: 0 }, metersPerUnit: 1, bearingDeg: 0 },
};

test("canvas centre is the anchor and clockwise bearings rotate north toward east", () => {
  assert.deepEqual(canvasToLatLng({ x: 450, y: 340 }, alignment), { lat: 0, lng: 0 });
  const north = canvasToLatLng({ x: 450, y: 240 }, alignment);
  assert.ok(Math.abs(north.lat - 0.000898311174991) < 1e-12);
  assert.equal(north.lng, 0);
  const east = canvasToLatLng({ x: 450, y: 240 }, {
    ...alignment, georef: { ...alignment.georef, bearingDeg: 90 },
  });
  assert.ok(Math.abs(east.lat) < 1e-12);
  assert.ok(Math.abs(east.lng - 0.000898311174991) < 1e-12);
});

test("projected GPS fixes recover canvas points across bearings and calibrated scales", () => {
  for (const bearingDeg of [0, 30, 90, 180, 270, 359.5]) {
    for (const metersPerUnit of [0.22, 1, 3.5]) {
      const frame = { ...alignment, georef: { anchor: { lat: 14.61, lng: 121.05 }, metersPerUnit, bearingDeg } };
      for (const point of [{ x: 0, y: 0 }, { x: 900, y: 680 }, { x: 123.45, y: 678.9 }]) {
        const actual = latLngToCanvas(canvasToLatLng(point, frame), frame);
        assert.ok(Math.hypot(actual.x - point.x, actual.y - point.y) < 0.01);
      }
    }
  }
});

test("two surveyed points solve anchor, scale and bearing without moving authored coordinates", () => {
  const result = calibrateFromControlPoints(alignment,
    [{ x: 400, y: 340 }, { x: 500, y: 340 }],
    [{ lat: 0, lng: 0 }, { lat: -0.001796622349982, lng: 0 }],
  );
  assert.ok(Math.abs(result.georef.metersPerUnit - 2) < 1e-8);
  assert.ok(Math.abs(result.georef.bearingDeg - 90) < 1e-8);
  assert.ok(Math.abs(result.georef.anchor.lat + 0.000898311174991) < 1e-12);
  for (const [point, expected] of [
    [{ x: 400, y: 340 }, { lat: 0, lng: 0 }],
    [{ x: 500, y: 340 }, { lat: -0.001796622349982, lng: 0 }],
  ] as const) {
    const actual = canvasToLatLng(point, result);
    assert.ok(Math.hypot(actual.lat - expected.lat, actual.lng - expected.lng) < 1e-10);
  }
});

test("alignment rejects degenerate calibration and unsafe public metadata", () => {
  for (const invalid of [
    { ...alignment, canvasW: 0 },
    { ...alignment, georef: { ...alignment.georef, metersPerUnit: 0 } },
    { ...alignment, georef: { ...alignment.georef, bearingDeg: Infinity } },
    { ...alignment, georef: { ...alignment.georef, anchor: { lat: 90, lng: 0 } } },
    { ...alignment, georef: { ...alignment.georef, anchor: { lat: 85, lng: 0 } } },
    { ...alignment, restricted_zones: [] },
  ]) assert.throws(() => parseCampusAlignment(invalid), /alignment/i);
  assert.throws(() => calibrateFromControlPoints(alignment,
    [{ x: 0, y: 0 }, { x: 0, y: 0 }], [{ lat: 0, lng: 0 }, { lat: 0, lng: 0.001 }]), /distinct/i);
});

test("realigning a draft preserves local geometry and properties in every structural layer", () => {
  const next = { ...alignment, georef: { ...alignment.georef, anchor: { lat: 14.61, lng: 121.05 }, bearingDeg: 90 } };
  const polygon = [[[0, 0], [0.0001, 0], [0.0001, 0.0001], [0, 0]]];
  const layout = {
    bounds: campusAlignmentBounds(alignment), locations: [{ type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [0, 0] }, properties: { id: "gate", name: "Gate 2" } }],
    pathways: [{ type: "Feature" as const, geometry: { type: "LineString" as const,
      coordinates: [[0, 0], [0.0001, 0]] }, properties: { id: "walk" } }],
    facility_buildings: [{ type: "Feature" as const, geometry: { type: "Polygon" as const, coordinates: polygon },
      properties: { id: "building", code: "CLINIC" } }],
    restricted_zones: [{ type: "Feature" as const, geometry: { type: "Polygon" as const, coordinates: polygon },
      properties: { id: "private-zone", description: "Admin only" } }],
  };
  const moved = reprojectDraftLayout(layout, alignment, next);
  assert.deepEqual(moved.locations[0].geometry.coordinates, [121.05, 14.61]);
  assert.equal(moved.locations[0].properties.id, "gate");
  assert.deepEqual(moved.facility_buildings[0].geometry, moved.restricted_zones[0].geometry);
  assert.equal(moved.restricted_zones[0].properties.id, "private-zone");
  const [lng, lat] = moved.pathways[0].geometry.coordinates[1];
  assert.ok(lat < 14.61);
  assert.ok(Math.abs(lng - 121.05) < 1e-10);
  const restored = reprojectDraftLayout(moved, next, alignment);
  assert.ok(Math.abs(restored.pathways[0].geometry.coordinates[1][0] - 0.0001) < 1e-10);
  assert.deepEqual(layout.locations[0].geometry.coordinates, [0, 0]);
});
