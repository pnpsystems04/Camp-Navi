import assert from "node:assert/strict";
import test from "node:test";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NetworkViewPicker, { CivilianViewToggle } from "../../src/components/network/NetworkViewPicker";
import SecurityLedgerPagination from "../../src/components/admin/SecurityLedgerPagination";
import type { NetworkView } from "../../src/features/network/types";
import { networkViewMode, networkViewOptions } from "../../src/features/network/viewMode";

function buttons(node: ReactNode): Array<{ onClick: () => void; disabled?: boolean }> {
  if (Array.isArray(node)) return node.flatMap(buttons);
  if (!isValidElement<{ children?: ReactNode; onClick: () => void; disabled?: boolean }>(node)) return [];
  return node.type === "button" ? [node.props] : buttons(node.props.children);
}

test("map backgrounds and tilt retain all four combinations independently", () => {
  for (const view of ["2d", "satellite", "3d", "satellite-3d"] as const) {
    assert.equal(networkViewMode(networkViewOptions(view)), view);
    const commands: NetworkView[] = [];
    const tree = NetworkViewPicker({ view, onChange: (next) => commands.push(next) });
    const options = networkViewOptions(view);
    const [map, satellite, tilt] = buttons(tree);
    map.onClick(); satellite.onClick(); tilt.onClick();
    assert.deepEqual(commands, [networkViewMode({ ...options, satellite: false }), networkViewMode({ ...options, satellite: true }), networkViewMode({ ...options, tilted: !options.tilted })]);
    const html = renderToStaticMarkup(tree);
    assert.match(html, /aria-label="Tilt map"/);
    assert.doesNotMatch(html, />3D<\/button>/);
  }
  assert.ok(buttons(NetworkViewPicker({ view: "satellite-3d", disabled: true, onChange() {} })).every((button) => button.disabled));
});

test("civilian view button switches directly to the opposite background with 3D retaining satellite imagery", () => {
  for (const view of ["2d", "satellite", "3d", "satellite-3d"] as const) {
    const commands: NetworkView[] = [];
    const tree = CivilianViewToggle({ view, onChange: (next) => commands.push(next) });
    const choices = buttons(tree);
    assert.equal(choices.length, 1);
    choices[0].onClick();
    const satellite = networkViewOptions(view).satellite;
    assert.deepEqual(commands, [satellite ? "2d" : "satellite"]);
    const html = renderToStaticMarkup(tree);
    assert.match(html, new RegExp(`aria-label="${satellite ? "Switch to 2D map" : "Switch to 3D satellite view"}"`));
    assert.match(html, new RegExp(`>${satellite ? "2D" : "3D"}</button>`));
    assert.doesNotMatch(html, /Tilt map|role="group"|<details/);
  }
});

test("security pagination bounds navigation and forwards a specific page", () => {
  const selected: number[] = [];
  const props = { page: 1, totalPages: 3, total: 23, first: 1, last: 10, onPageChange: (page: number) => selected.push(page) };
  const [previous, next] = buttons(SecurityLedgerPagination(props));
  assert.equal(previous.disabled, true);
  assert.equal(next.disabled, false);
  next.onClick();
  assert.deepEqual(selected, [2]);
  const last = buttons(SecurityLedgerPagination({ ...props, page: 3, first: 21, last: 23 }));
  assert.equal(last[1].disabled, true);
  const html = renderToStaticMarkup(SecurityLedgerPagination(props));
  assert.match(html, /1–10 of 23 events · Page 1 of 3/);
});
