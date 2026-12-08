import assert from "node:assert/strict";
import test from "node:test";
import { isTileInCampBounds, latToTileY, lonToTileX } from "../../server/tileSecurity";

test("isTileInCampBounds accepts valid coordinates inside Camp Crame envelope", () => {
  // Camp Crame center: [14.6064, 121.0560]
  const zoom = 17;
  const x = lonToTileX(121.0560, zoom);
  const y = latToTileY(14.6064, zoom);

  assert.equal(isTileInCampBounds(zoom, x, y), true);

  // Gate 2 (Boni Serrano) entrance area: [14.6104, 121.0531]
  const gateX = lonToTileX(121.0531, zoom);
  const gateY = latToTileY(14.6104, zoom);
  assert.equal(isTileInCampBounds(zoom, gateX, gateY), true);
});

test("isTileInCampBounds rejects coordinates outside Camp Crame bounding box", () => {
  const zoom = 17;

  // Manila Bay: [14.5800, 120.9500] (outside Crame)
  const bayX = lonToTileX(120.9500, zoom);
  const bayY = latToTileY(14.5800, zoom);
  assert.equal(isTileInCampBounds(zoom, bayX, bayY), false);

  // London: [51.5074, -0.1278] (completely distant)
  const londonX = lonToTileX(-0.1278, zoom);
  const londonY = latToTileY(51.5074, zoom);
  assert.equal(isTileInCampBounds(zoom, londonX, londonY), false);

  // Cebu City: [10.3157, 123.8854]
  const cebuX = lonToTileX(123.8854, zoom);
  const cebuY = latToTileY(10.3157, zoom);
  assert.equal(isTileInCampBounds(zoom, cebuX, cebuY), false);
});

test("isTileInCampBounds rejects out-of-range zoom levels", () => {
  // Zoom too far out (z < 12)
  assert.equal(isTileInCampBounds(5, 10, 10), false);
  // Zoom too deep (z > 20)
  assert.equal(isTileInCampBounds(21, 1000, 1000), false);
});
