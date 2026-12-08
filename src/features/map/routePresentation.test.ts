import assert from "node:assert/strict";
import test from "node:test";
import { getMapRoutePresentation, MAP_ROUTE_PANE_Z_INDEX } from "./routePresentation";

const expectedColors = {
  standard: { light: "#0ea5e9", dark: "#22d3ee" },
  "high-contrast": { light: "#0000ff", dark: "#00ffff" },
} as const;

for (const styleToken of ["standard", "high-contrast"] as const) {
  for (const isDarkMode of [false, true]) {
    for (const isSatellite of [false, true]) {
      test(`route presentation: ${styleToken}, dark=${isDarkMode}, satellite=${isSatellite}`, () => {
        const result = getMapRoutePresentation({ styleToken, isDarkMode, isSatellite });
        const darkSurface = isDarkMode || isSatellite;
        assert.equal(result.line.color, darkSurface ? expectedColors[styleToken].dark : expectedColors[styleToken].light);
        assert.deepEqual(result.casing, {
          className: "camp-active-route-casing", color: darkSurface ? "#0f172a" : "#ffffff",
          weight: 10, opacity: 0.94, interactive: false,
        });
        assert.equal(result.line.weight, 6);
        assert.equal(result.line.opacity, 1);
        assert.equal(result.line.dashArray, "10 8");
        assert.equal(result.line.className, "camp-active-route");
        assert.equal(result.label, "Approved restriction-safe route");
      });
    }
  }
}

test("closure warning overrides every route palette with text and a distinct dash pattern", () => {
  for (const styleToken of ["standard", "high-contrast"] as const) {
    for (const isDarkMode of [false, true]) {
      for (const isSatellite of [false, true]) {
        const options = { styleToken, isDarkMode, isSatellite };
        const result = getMapRoutePresentation({ ...options, routeHasRoadblock: true });
        assert.equal(result.line.color, "#e11d48");
        assert.equal(result.line.dashArray, "5 7");
        assert.equal(result.line.className, "camp-active-route camp-active-route--roadblock");
        assert.equal(result.label, "Temporary closure intersects this route · do not enter the marked area");
        assert.deepEqual(result.casing, getMapRoutePresentation(options).casing);
      }
    }
  }
});

test("legacy defaults remain standard and fresh style objects do not share mutations", () => {
  const result = getMapRoutePresentation();
  assert.equal(result.line.color, "#0ea5e9");
  assert.equal(result.casing.color, "#ffffff");
  result.line.weight = 99;
  result.casing.weight = 99;
  const next = getMapRoutePresentation();
  assert.equal(next.line.weight, 6);
  assert.equal(next.casing.weight, 10);
});
