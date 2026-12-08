import assert from "node:assert/strict";
import test from "node:test";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReferenceFacilityList from "../../src/components/network/ReferenceFacilityList";
import { REFERENCE_BUILDING_LABELS, searchReferenceBuildingLabels, type ReferenceBuildingLabel } from "../../src/features/network/referenceBuildingLabels";

test("the facility directory exposes every reference name with no arbitrary result cap", () => {
  const facilities = searchReferenceBuildingLabels("");
  const html = renderToStaticMarkup(createElement(ReferenceFacilityList, {
    facilities, total: REFERENCE_BUILDING_LABELS.length, selectedId: null, onLocate: () => {},
  }));
  assert.equal((html.match(/<button/g) ?? []).length, facilities.length);
  assert.ok(html.includes("Find a facility"));
  assert.ok(html.includes("PNP DPRM Building"));
  assert.ok(html.includes("Civil Security Group (CSG)"));
  assert.ok(html.includes("Camp Crame Elementary School"));
  assert.ok(html.includes("Perimeter reference"));
});

test("locating a reference delegates the exact identity without modifying its coordinates or creating a network place", () => {
  const facility = searchReferenceBuildingLabels("FEO")[0];
  const before = structuredClone(facility);
  let located: ReferenceBuildingLabel | null = null;
  const tree = ReferenceFacilityList({ facilities: [facility], total: REFERENCE_BUILDING_LABELS.length, selectedId: facility.id, onLocate: (value) => { located = value; } });
  function clickReference(node: ReactNode): boolean {
    if (Array.isArray(node)) return node.some(clickReference);
    if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return false;
    if (node.type === "button") { node.props.onClick?.(); return true; }
    return clickReference(node.props.children);
  }
  assert.equal(clickReference(tree), true);
  assert.equal(located, facility);
  assert.deepEqual(facility, before);
  assert.ok(renderToStaticMarkup(tree).includes('aria-pressed="true"'));
});

test("the reference list has an honest empty state and safely renders full long facility names", () => {
  const empty = renderToStaticMarkup(createElement(ReferenceFacilityList, {
    facilities: [], total: REFERENCE_BUILDING_LABELS.length, selectedId: null, onLocate: () => {},
  }));
  assert.ok(empty.includes("No reference facilities match this search."));
  const facility: ReferenceBuildingLabel = { id: "test", name: 'Facility <img src=x> & "Office"', point: [121.053, 14.608], aliases: [] };
  const html = renderToStaticMarkup(createElement(ReferenceFacilityList, { facilities: [facility], total: 1, selectedId: null, onLocate: () => {} }));
  assert.ok(!html.includes("<img src=x>"));
  assert.ok(html.includes("&lt;img src=x&gt;"));
  assert.ok(html.includes("&amp;"));
});
