import assert from "node:assert/strict";
import test from "node:test";
import {
  createFallbackCampConfig,
  defaultFallbackGate,
  findFallbackGate,
} from "../../server/catalog";

test("server runtime catalog preserves the expected Gate 2 fallback without importing frontend data", () => {
  const gate = defaultFallbackGate();
  assert.equal(gate.code, "GATE_BONI_2");
  assert.equal(findFallbackGate("GATE_BONI_2")?.id, "gate_2");
  assert.equal(findFallbackGate("UNKNOWN_GATE"), null);
});

test("runtime catalog returns isolated fallback copies", () => {
  const first = createFallbackCampConfig();
  const second = createFallbackCampConfig();
  first.gates[0].name = "Mutated local copy";
  first.geofencePolygon[0][0] = 0;

  assert.notEqual(second.gates[0].name, "Mutated local copy");
  assert.notEqual(second.geofencePolygon[0][0], 0);
});
