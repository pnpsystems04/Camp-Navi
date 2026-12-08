import assert from "node:assert/strict";
import test from "node:test";
import {
  geoJsonLineToLeaflet,
  geoJsonPointToLeaflet,
  geoJsonPolygonToLeaflet,
  leafletPointToGeoJson,
} from "./coordinates";

test("converts GeoJSON [longitude, latitude] to Leaflet [latitude, longitude]", () => {
  assert.deepEqual(
    geoJsonPointToLeaflet([121.053093, 14.610426]),
    [14.610426, 121.053093],
  );
});

test("converts Leaflet [latitude, longitude] back to GeoJSON order", () => {
  assert.deepEqual(
    leafletPointToGeoJson([14.609198, 121.055585]),
    [121.055585, 14.609198],
  );
});

test("converts every position in lines and polygon rings", () => {
  assert.deepEqual(
    geoJsonLineToLeaflet([
      [121.053093, 14.610426],
      [121.055585, 14.609198],
    ]),
    [
      [14.610426, 121.053093],
      [14.609198, 121.055585],
    ],
  );

  assert.deepEqual(
    geoJsonPolygonToLeaflet([[
      [121.050085, 14.609657],
      [121.054872, 14.61076],
      [121.050085, 14.609657],
    ]]),
    [[
      [14.609657, 121.050085],
      [14.61076, 121.054872],
      [14.609657, 121.050085],
    ]],
  );
});
