import assert from "node:assert/strict";
import test from "node:test";
import { CAMPUS_BOUNDARY_PANE_Z_INDEX, CAMPUS_GROUND_PANE_Z_INDEX, MAP_SELECTED_LABEL_PANE_Z_INDEX, getCampusGroundPresentation, getMapBuildingPresentation, shouldShowPermanentMapLabel } from "../../src/features/map/mapFeaturePresentation";
import { MAP_ROUTE_PANE_Z_INDEX } from "../../src/features/map/routePresentation";

test("campus surface is opaque in both themes, while context views retain their imagery", () => {
  for (const isDarkMode of [false, true]) {
    const campus = getCampusGroundPresentation({ isCampusView: true, isDarkMode });
    assert.equal(campus.fillOpacity, 1);
    assert.equal(campus.stroke, false);
    assert.equal(campus.interactive, false);
    assert.equal(campus.fillColor, isDarkMode ? "#172638" : "#f6f4ec");
    assert.ok(getCampusGroundPresentation({ isDarkMode }).fillOpacity! < 0.1);
    assert.equal(getCampusGroundPresentation({ isSatellite: true, isDarkMode }).fillOpacity, 0);
  }
  assert.ok(CAMPUS_GROUND_PANE_Z_INDEX < 350); // Existing calibrated artwork pane.
  assert.ok(CAMPUS_BOUNDARY_PANE_Z_INDEX < 420); // First structural pane.
  assert.ok(CAMPUS_BOUNDARY_PANE_Z_INDEX < MAP_ROUTE_PANE_Z_INDEX);
  assert.ok(MAP_SELECTED_LABEL_PANE_Z_INDEX > 500); // Above reorderable structural markers.
  assert.ok(MAP_SELECTED_LABEL_PANE_Z_INDEX < MAP_ROUTE_PANE_Z_INDEX);
  assert.ok(MAP_ROUTE_PANE_Z_INDEX < 600); // Existing position marker pane.
});

test("campus building treatment preserves selected and high-contrast cues", () => {
  assert.equal(getMapBuildingPresentation({ isCampusView: true }).fillColor, "#d9e5f0");
  for (const isDarkMode of [false, true]) {
    for (const styleToken of ["standard", "high-contrast"] as const) {
      const current = getMapBuildingPresentation({ isCampusView: true, isSelected: true, isDarkMode, styleToken });
      const previous = getMapBuildingPresentation({ isSelected: true, isDarkMode, styleToken });
      assert.deepEqual(current, previous);
    }
  }
});

test("overview label density never removes the selected destination's full name", () => {
  for (const zoom of [14, 16, 17, 17.25, 18, 20]) {
    assert.equal(shouldShowPermanentMapLabel(zoom, true), true);
    assert.equal(shouldShowPermanentMapLabel(zoom), zoom >= 17.25);
  }
});
