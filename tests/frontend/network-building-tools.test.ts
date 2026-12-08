import assert from "node:assert/strict";
import test from "node:test";
import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NetworkBuildingToolControls from "../../src/components/network/NetworkBuildingToolControls";
import type { NetworkPlace } from "../../src/features/network/types";

const building: NetworkPlace = { id: "hospital", name: "Hospital <A>", code: "", aliases: [], access: "public", point: [121.053, 14.608] };
const noop = () => {};

test("building tools expose each prerequisite in the map controls", () => {
  const props = { places: [building], disabled: false, onSelect: noop, onAdd: noop, onPlace: noop };
  const place = renderToStaticMarkup(NetworkBuildingToolControls({ ...props, tool: "place" }));
  assert.match(place, /Click an empty map location to add a building/);
  assert.match(place, /Building for current tool/);
  assert.match(place, /Hospital &lt;A&gt;/);
  assert.match(place, /Add new building/);
  for (const tool of ["entrance", "footprint"] as const) {
    const waiting = renderToStaticMarkup(NetworkBuildingToolControls({ ...props, tool }));
    assert.match(waiting, /Step 1: Choose a building/);
    const unplaced = renderToStaticMarkup(NetworkBuildingToolControls({ ...props, tool, selectedPlace: { ...building, point: null } }));
    assert.match(unplaced, /has no map position/);
    assert.match(unplaced, /Place building first/);
    assert.doesNotMatch(unplaced, /Step 2:/);
  }
  const entrance = renderToStaticMarkup(NetworkBuildingToolControls({ ...props, tool: "entrance", selectedPlace: building }));
  assert.match(entrance, /Step 2: Click the public doorway/);
  const footprint = renderToStaticMarkup(NetworkBuildingToolControls({ ...props, tool: "footprint", selectedPlace: building }));
  assert.match(footprint, /at least three corners/);
  assert.match(footprint, /add an entrance separately/);
});

test("tool building selection, creation, and placement remain distinct commands", () => {
  const commands: string[] = [];
  const tree = NetworkBuildingToolControls({ tool: "entrance", places: [building], selectedPlace: { ...building, point: null }, disabled: false,
    onSelect: id => commands.push(id), onAdd: () => commands.push("new"), onPlace: () => commands.push("place") });
  function visit(node: ReactNode): void {
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (!isValidElement<{ children?: ReactNode; onClick?: () => void; onChange?: (event: { currentTarget: { value: string } }) => void }>(node)) return;
    if (node.type === "select") node.props.onChange?.({ currentTarget: { value: building.id } });
    if (node.type === "button") node.props.onClick?.();
    visit(node.props.children);
  }
  visit(tree);
  assert.deepEqual(commands, [building.id, "new", "place"]);
  const disabled = renderToStaticMarkup(NetworkBuildingToolControls({ tool: "entrance", places: [building], selectedPlace: { ...building, point: null }, disabled: true,
    onSelect: noop, onAdd: noop, onPlace: noop }));
  assert.equal((disabled.match(/disabled=""/g) ?? []).length, 3);
});
