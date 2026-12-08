import assert from "node:assert/strict";
import test from "node:test";
import { getReferenceBuildingLabels, groupReferenceBuildingLabels, searchReferenceBuildingLabels, REFERENCE_BUILDING_LABELS } from "./referenceBuildingLabels";
import { createNavigationNetwork, withinCamp } from "./graph";
import { CAMP_CRAME_CANVAS_BOUNDS } from "../../data";
import type { NetworkPlace } from "./types";

test("unplaced directory names keep their reference labels without becoming authored buildings", () => {
  const network = createNavigationNetwork();
  const before = JSON.stringify(network);
  const labels = getReferenceBuildingLabels(network.places);
  assert.equal(labels.length, REFERENCE_BUILDING_LABELS.length);
  assert.ok(labels.some((label) => label.id === "nhq"));
  assert.equal(JSON.stringify(network), before);
});

test("placed names, codes, and aliases take priority over matching reference labels", () => {
  for (const detail of [
    { name: "Saint Joseph Pro-Cathedral, Camp Crame", code: "", aliases: [] },
    { name: "Headquarters building", code: "nhq", aliases: [] },
    { name: "Gymnasium", code: "", aliases: ["PNP GYM"] },
  ]) {
    const place: NetworkPlace = { id: "authored", point: [121.053, 14.608], access: "personnel", ...detail };
    const labels = getReferenceBuildingLabels([place]);
    assert.equal(labels.length, REFERENCE_BUILDING_LABELS.length - 1);
    assert.ok(labels.some((label) => label.id === "hospital"));
  }
});

test("the expanded facility catalogue uses unique, finite campus or explicitly marked perimeter references", () => {
  const ids = REFERENCE_BUILDING_LABELS.map((label) => label.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const label of REFERENCE_BUILDING_LABELS) {
    assert.ok(label.point.every(Number.isFinite), label.name);
    if (label.context === "perimeter") {
      const [longitude, latitude] = label.point, { southWest, northEast } = CAMP_CRAME_CANVAS_BOUNDS;
      assert.ok(longitude >= southWest[1] && longitude <= northEast[1] && latitude >= southWest[0] && latitude <= northEast[0], label.name);
      assert.ok(label.sourceUrl, label.name);
    } else assert.ok(withinCamp(label.point), label.name);
    if (label.sourceUrl) {
      assert.equal(new URL(label.sourceUrl).hostname, "www.google.com");
      const coordinate = [...label.sourceUrl.matchAll(/!3d([\d.-]+)!4d([\d.-]+)/g)].at(-1);
      assert.ok(coordinate, label.name);
      assert.deepEqual(label.point, [Number(coordinate[2]), Number(coordinate[1])], label.name);
    }
  }
  for (const id of ["di-clearance", "crime-laboratory", "firearms-identification", "st-isidore", "dna-laboratory"]) {
    assert.ok(ids.includes(id));
  }
  const labels = getReferenceBuildingLabels([{
    id: "mapped-dna", name: "Mapped laboratory", code: "", aliases: ["DNA Laboratory"],
    point: [121.0531937, 14.6080459], access: "restricted",
  }]);
  assert.ok(!labels.some((label) => label.id === "dna-laboratory"));
});

test("camp-wide search finds missing southern facilities, schools, banks, and office aliases", () => {
  for (const [query, expectedName] of [
    ["FEO", "Firearm Explosive Office"],
    ["DICTM", "PNP Directorate for Information and Communication Techonology Management"],
    ["PSSLAI", "PSSLAI Camp Crame"],
    ["Kiangan Hall", "PSSLAI Camp Crame"],
    ["Camp Crame Elementary", "Camp Crame Elementary School"],
    ["DPRM", "PNP DPRM Building"],
    ["logistics", "Directorate for Logistics"],
    ["child development", "PNP CHILD DEVELOPMENT CENTER"],
    ["land bank", "Land Bank of the Philippines - Camp Crame Branch"],
  ]) assert.ok(searchReferenceBuildingLabels(query).some((label) => label.name === expectedName), query);
  const before = REFERENCE_BUILDING_LABELS.map((label) => label.id);
  assert.equal(searchReferenceBuildingLabels("").length, REFERENCE_BUILDING_LABELS.length);
  assert.equal(searchReferenceBuildingLabels("condo").length, 0);
  for (const id of ["reference-5f706ee3b367bd6b", "reference-4913a4292cccdfdc"]) {
    assert.equal(REFERENCE_BUILDING_LABELS.some((label) => label.id === id), false);
  }
  assert.equal(searchReferenceBuildingLabels("does not exist 9173").length, 0);
  assert.deepEqual(REFERENCE_BUILDING_LABELS.map((label) => label.id), before);
});

test("shared office pins preserve every name and prioritize the specifically located office", () => {
  const labels = [
    { id: "a", name: "Office A", point: [121.053292, 14.6091275] as [number, number], aliases: [] },
    { id: "b", name: "Office B", point: [121.053292, 14.6091277] as [number, number], aliases: [] },
    { id: "c", name: "Separate building", point: [121.054, 14.608] as [number, number], aliases: [] },
  ];
  const before = structuredClone(labels);
  assert.equal(groupReferenceBuildingLabels(labels)[0].id, "c");
  const grouped = groupReferenceBuildingLabels(labels, "b");
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].id, "b");
  assert.equal(grouped[0].sharedCount, 2);
  assert.equal(grouped[0].displayName, "Office B");
  assert.equal(groupReferenceBuildingLabels(labels).find((label) => label.sharedCount === 2)?.displayName, "Shared listing location (2 names)");
  assert.deepEqual(grouped[0].point, labels[1].point);
  assert.deepEqual(labels, before);
  const placed: NetworkPlace = { id: "mapped", name: "Philippine National Police Headquarters", point: labels[0].point, code: "", aliases: [], access: "restricted" };
  assert.equal(getReferenceBuildingLabels([placed]).some((label) => label.id === "nhq"), false);
  assert.equal(getReferenceBuildingLabels([placed], "nhq").some((label) => label.id === "nhq"), true);
});
