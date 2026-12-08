import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NetworkBuilderExitDialog from "../../src/components/network/NetworkBuilderExitDialog";
import NetworkBuilderHeader from "../../src/components/network/NetworkBuilderHeader";
import NetworkPathControls from "../../src/components/network/NetworkPathControls";
import NetworkVersionNameDialog from "../../src/components/network/NetworkVersionNameDialog";
import TravelModePicker from "../../src/components/network/TravelModePicker";
import { BUILDER_TOOL_GROUPS, getBuilderStepBadge } from "../../src/components/network/builderToolConfig";

test("BUILDER_TOOL_GROUPS organizes canvas tools into Navigate, Buildings, and Paths with distinct icons", () => {
  assert.deepEqual(
    BUILDER_TOOL_GROUPS.map((group) => group.id),
    ["navigate", "buildings", "paths"],
  );
  assert.deepEqual(
    BUILDER_TOOL_GROUPS.map((group) => group.items.map((item) => item.label)),
    [
      ["Select", "Pan"],
      ["Building", "Entrance", "Outline"],
      ["Draw", "Erase", "Junction"],
    ],
  );

  const navigate = BUILDER_TOOL_GROUPS[0].items;
  assert.equal(navigate[0].shortcut, "V");
  assert.equal(navigate[1].shortcut, "H");

  const buildings = BUILDER_TOOL_GROUPS[1].items;
  const place = buildings.find((item) => item.id === "place")!;
  const outline = buildings.find((item) => item.id === "footprint")!;
  assert.equal(outline.iconName, "Pentagon");
  assert.notEqual(outline.iconName, place.iconName);
  assert.notEqual(outline.icon, place.icon);

  const paths = BUILDER_TOOL_GROUPS[2].items;
  const erase = paths.find((item) => item.id === "remove-path")!;
  assert.equal(erase.tone, "danger");
});

test("getBuilderStepBadge returns neutral, active step-aware, and danger badges", () => {
  assert.deepEqual(getBuilderStepBadge("select"), { label: "Select mode", tone: "neutral" });
  assert.deepEqual(getBuilderStepBadge("pan"), { label: "Pan mode", tone: "neutral" });
  assert.deepEqual(getBuilderStepBadge("path"), { label: "Draw path", tone: "active" });
  assert.deepEqual(getBuilderStepBadge("remove-path"), { label: "Erase path", tone: "danger" });

  assert.deepEqual(getBuilderStepBadge("entrance"), { label: "Entrance · Step 1/2", tone: "active" });
  assert.deepEqual(getBuilderStepBadge("entrance", { point: null }), { label: "Entrance · Place first", tone: "active" });
  assert.deepEqual(getBuilderStepBadge("entrance", { point: [121.053, 14.608] }), { label: "Entrance · Step 2/2", tone: "active" });

  assert.deepEqual(getBuilderStepBadge("footprint"), { label: "Outline · Step 1/2", tone: "active" });
  assert.deepEqual(getBuilderStepBadge("footprint", { point: null }), { label: "Outline · Place first", tone: "active" });
  assert.deepEqual(getBuilderStepBadge("footprint", { point: [121.053, 14.608] }), { label: "Outline · Step 2/2", tone: "active" });
});

test("Mockup A NetworkBuilderHeader renders compact Exit, Edit layer switcher, quick actions, and trailing Save CTA", () => {
  const html = renderToStaticMarkup(
    createElement(NetworkBuilderHeader, {
      name: "Camp Crame Main",
      view: "2d",
      drawing: false,
      canSave: true,
      saving: false,
      saveStatus: "Saved to cloud · Revision 3",
      saveStatusTone: "saved",
      travelModePicker: createElement(TravelModePicker, { mode: "walk", onChange() {} }),
      showNames: true,
      showReference: false,
      referenceTrigger: null,
      onExitEditor() {},
      onView() {},
      onNames() {},
      onReference() {},
      onPreview() {},
      onOpen() {},
      onSave() {},
      onHelp() {},
    }),
  );

  assert.match(html, /aria-label="Exit editor"/);
  assert.match(html, /<b class="network-map-title">Map Builder<\/b>/);
  assert.match(html, /data-status="saved">Saved to cloud · Revision 3/);
  assert.match(html, /Edit layer/);
  assert.match(html, />Walk<\/button>/);
  assert.match(html, />Vehicle<\/button>/);
  assert.match(html, />Names<\/button>/);
  assert.match(html, />Preview<\/button>/);
  assert.match(html, />Versions<\/button>/);
  assert.match(html, /Map management/);
  assert.match(html, /Google Maps reference/);
  assert.match(html, /Visitor view/);
  assert.match(html, /Builder help/);

  const moreIndex = html.indexOf("More builder actions");
  const saveIndex = html.indexOf('aria-label="Save network"');
  assert.ok(moreIndex > -1 && saveIndex > moreIndex, "Primary Save button must follow More builder actions");
});

test("NetworkBuilderExitDialog renders structured header, body, footer, and unfinished-drawing warning", () => {
  const clean = renderToStaticMarkup(
    createElement(NetworkBuilderExitDialog, { unfinishedDrawing: false, onStay() {}, onExit() {} }),
  );
  assert.match(clean, /class="network-dialog-head"/);
  assert.match(clean, /class="network-dialog-body"/);
  assert.match(clean, /class="network-dialog-footer"/);
  assert.match(clean, /Exit the map editor\?/);
  assert.match(clean, />Exit without saving</);
  assert.match(clean, />Keep editing</);
  assert.doesNotMatch(clean, /network-dialog-callout/);

  const drawing = renderToStaticMarkup(
    createElement(NetworkBuilderExitDialog, { unfinishedDrawing: true, onStay() {}, onExit() {} }),
  );
  assert.match(drawing, /class="network-dialog-callout"/);
  assert.match(drawing, /unfinished drawing will be cleared/);
});

test("NetworkVersionNameDialog renders structured header, field, and action footer", () => {
  const html = renderToStaticMarkup(
    createElement(NetworkVersionNameDialog, {
      name: "Campus map copy",
      source: "Create a separate version from your current working map.",
      onName() {},
      onCreate() {},
      onClose() {},
    }),
  );
  assert.match(html, /class="network-dialog-head"/);
  assert.match(html, /Name map version/);
  assert.match(html, /value="Campus map copy"/);
  assert.match(html, />Cancel</);
  assert.match(html, />Create version</);
});

test("NetworkPathControls exposes semantic class hooks for card layout without breaking remove semantics", () => {
  const html = renderToStaticMarkup(
    createElement(NetworkPathControls, {
      mode: "remove",
      paths: [{
        id: "edge-1",
        name: "Access road",
        source: "a",
        target: "b",
        coordinates: [[121.053, 14.608], [121.0531, 14.608]],
        access: "public",
        open: true,
        direction: "both",
      }],
      disabled: false,
      onModeChange() {},
      onSelectPath() {},
      onRemove() {},
    }),
  );
  assert.match(html, /class="network-path-hint"/);
  assert.match(html, /class="network-existing-path-label"/);
  assert.match(html, /class="network-path-note"/);
  assert.match(html, /class="network-path-status"/);
});
