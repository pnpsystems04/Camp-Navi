import assert from "node:assert/strict";
import test from "node:test";
import { createMapPointIconOptions, getMapBuildingPresentation, mapPointAccessibleName, refreshMapPointIcon } from "./mapFeaturePresentation";

test("public symbols are distinct app-owned SVGs with centered 44 px hit targets", () => {
  const symbols = new Set<string>();
  for (const kind of ["facility", "entrance", "gate"] as const) {
    const result = createMapPointIconOptions(kind);
    assert.deepEqual(result.iconSize, [44, 44]);
    assert.deepEqual(result.iconAnchor, [22, 22]);
    assert.ok(result.html.includes('<svg width="18" height="18"'));
    assert.ok(result.html.includes('role="img"'));
    assert.ok(!result.html.includes("<button"));
    assert.ok(!result.html.includes("tabindex"));
    symbols.add(result.html.match(/<path[^>]+\/>/)![0]);
  }
  assert.equal(symbols.size, 3);
});

test("selectable symbols expose a named native button and non-color selected state", () => {
  const label = mapPointAccessibleName("entrance", "Clinic north entrance", "CL", true);
  const selected = createMapPointIconOptions("entrance", "high-contrast", { label, interactive: true, selected: true });
  assert.ok(selected.html.startsWith("<button"));
  assert.ok(selected.html.includes('type="button"'));
  assert.ok(selected.html.includes('aria-current="location"'));
  assert.ok(selected.html.includes('aria-label="Selected destination · Public entrance · CL · Clinic north entrance"'));
  assert.ok(selected.html.includes('class="camp-2d-point-check"'));
  assert.ok(selected.html.includes("background:#005c3b"));
  const unselected = createMapPointIconOptions("entrance", "standard", { label, interactive: true });
  assert.ok(!unselected.html.includes("aria-current"));
  assert.ok(!unselected.html.includes("camp-2d-point-check"));
});

test("marker names retain full Unicode text without introducing record-supplied HTML or attributes", () => {
  const name = '施設 🏥 مدخل <script>alert(1)</script> " onfocus="alert(2)';
  const code = "CL'&<>";
  const label = mapPointAccessibleName("facility", name, code);
  assert.ok(label.endsWith(name));
  const result = createMapPointIconOptions("facility", "standard", { label, interactive: true });
  assert.ok(result.html.includes("施設 🏥 مدخل"));
  assert.ok(result.html.includes("&lt;script&gt;"));
  assert.ok(result.html.includes("&quot; onfocus=&quot;"));
  assert.ok(result.html.includes("CL&#39;&amp;&lt;&gt;"));
  assert.ok(!result.html.includes("<script>"));
  assert.ok(!result.html.includes('" onfocus="'));
  assert.equal((result.html.match(/style="/g) ?? []).length, 1);
});

test("standard building defaults remain compatible while high contrast overrides satellite colors", () => {
  assert.deepEqual(getMapBuildingPresentation(), {
    className: "camp-public-building", color: "#4338ca", fillColor: "#e0e7ff",
    fillOpacity: 0.96, weight: 2.5, dashArray: undefined,
  });
  assert.equal(getMapBuildingPresentation({ isSatellite: true }).color, "#38bdf8");
  for (const isDarkMode of [false, true]) {
    for (const isSatellite of [false, true]) {
      const result = getMapBuildingPresentation({ styleToken: "high-contrast", isDarkMode, isSatellite });
      const darkSurface = isDarkMode || isSatellite;
      assert.equal(result.color, darkSurface ? "#ffffff" : "#000000");
      assert.equal(result.fillColor, darkSurface ? "#172554" : "#ffec00");
      assert.equal(result.fillOpacity, 1);
    }
  }
});

test("selection has a thicker dashed outline in every palette without mutating options", () => {
  for (const styleToken of ["standard", "high-contrast"] as const) {
    for (const isDarkMode of [false, true]) {
      for (const isSatellite of [false, true]) {
        const options = Object.freeze({ styleToken, isDarkMode, isSatellite, isSelected: true });
        const result = getMapBuildingPresentation(options);
        assert.equal(result.weight, 5);
        assert.equal(result.dashArray, "6 3");
        assert.equal(result.fillOpacity, 1);
        assert.ok(result.className?.includes("--selected"));
        assert.equal(getMapBuildingPresentation({ ...options, isSelected: false }).weight, 2.5);
      }
    }
  }
});

test("fixed selected/high-contrast colors have a mathematical 3:1 stroke/fill contrast", () => {
  // Token math is not a measurement of composited or rendered browser contrast.
  const luminance = (hex: string) => {
    const values = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255)
      .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
  };
  for (const styleToken of ["standard", "high-contrast"] as const) {
    for (const isDarkMode of [false, true]) {
      for (const isSelected of [false, true]) {
        if (styleToken === "standard" && !isSelected) continue;
        const options = getMapBuildingPresentation({ styleToken, isDarkMode, isSelected });
        const stroke = luminance(options.color!);
        const fill = luminance(options.fillColor!);
        assert.ok((Math.max(stroke, fill) + 0.05) / (Math.min(stroke, fill) + 0.05) >= 3);
      }
    }
  }
});

test("icon refresh restores only its own focused button and never steals outside focus", () => {
  const focusOptions: Array<{ preventScroll: boolean }> = [];
  const button = { focus: (options: { preventScroll: boolean }) => { focusOptions.push(options); } };
  const documentState: { activeElement: unknown } = { activeElement: button };
  const oldIcon = { ownerDocument: documentState, querySelector: () => button };
  const nextIcon = { ownerDocument: documentState, querySelector: () => button };
  assert.equal(refreshMapPointIcon(oldIcon, () => nextIcon), nextIcon);
  assert.deepEqual(focusOptions, [{ preventScroll: true }]);
  documentState.activeElement = {};
  refreshMapPointIcon(oldIcon, () => nextIcon);
  refreshMapPointIcon(undefined, () => nextIcon);
  assert.equal(focusOptions.length, 1);
  documentState.activeElement = button;
  refreshMapPointIcon(oldIcon, () => ({ ...nextIcon, querySelector: () => null }));
  assert.equal(focusOptions.length, 1);
});
