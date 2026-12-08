import assert from "node:assert/strict";
import test from "node:test";
import { createSimulationJournal, parseSimulationReplay, recordSimulationObservation, sampleSimulationRoute } from "./gpsSimulation";

test("simulated walking follows route distance and preserves simulated provenance", () => {
  const route: [number, number][] = [[121.053, 14.608], [121.0533, 14.608], [121.0533, 14.6077]];
  const sample = sampleSimulationRoute(route, 0, 2_000, 1, 5, 100_000);
  assert.equal(sample.offsetM, 2.4);
  assert.equal(sample.fix.source, "simulated");
  assert.equal(sample.fix.updatedAt, 100_000);
  assert.equal(sample.fix.accuracy, 5);
  assert.equal(sample.fix.point[1], 14.608);
  assert.ok(sample.fix.point[0] > 121.053 && sample.fix.point[0] < 121.0533);
  assert.equal(sample.finished, false);
});

test("vehicle playback uses the vehicle speed and the selected multiplier", () => {
  const route: [number, number][] = [[121.053, 14.608], [121.054, 14.608]];
  const drive = sampleSimulationRoute(route, 0, 3_600, 1, 5, 100_000, "vehicle");
  const acceleratedDrive = sampleSimulationRoute(route, drive.offsetM, 3_600, 3, 5, 103_600, "vehicle");
  assert.ok(Math.abs(drive.offsetM - 10) < 1e-9);
  assert.ok(Math.abs(acceleratedDrive.offsetM - 40) < 1e-9);
  assert.equal(acceleratedDrive.fix.source, "simulated");
});

test("local safety transitions require separate fresh observations and do not duplicate alerts", () => {
  const fix = (time: number) => ({ point: [121.058, 14.611] as [number, number], source: "simulated" as const, accuracy: 5, updatedAt: time });
  let journal = recordSimulationObservation(createSimulationJournal(), fix(100_000), 100_000);
  assert.equal(journal.state, "uncertain");
  journal = recordSimulationObservation(journal, fix(102_000), 102_000);
  assert.equal(journal.state, "outside");
  assert.equal(journal.events.length, 1);
  assert.equal(recordSimulationObservation(journal, fix(102_000), 102_000), journal);
  journal = recordSimulationObservation(journal, fix(104_000), 104_000);
  assert.equal(journal.events.length, 1);
  assert.throws(() => recordSimulationObservation(journal, { ...fix(106_000), source: "device" }, 106_000));
});

test("uncertain test-zone edges and stale fixes cannot establish a restricted breach", () => {
  const fix = { point: [121.05365, 14.608] as [number, number], source: "simulated" as const, accuracy: 5, updatedAt: 100_000 };
  let journal = recordSimulationObservation(createSimulationJournal(), fix, 100_000);
  assert.equal(journal.state, "uncertain");
  journal = recordSimulationObservation(journal, { ...fix, point: [121.0538, 14.608], updatedAt: 102_000 }, 102_000);
  journal = recordSimulationObservation(journal, { ...fix, point: [121.0538, 14.608], updatedAt: 104_000 }, 104_000);
  assert.equal(journal.state, "restricted");
  assert.equal(journal.events.length, 1);
  const stale = recordSimulationObservation(createSimulationJournal(), fix, 120_000);
  assert.equal(stale.state, "stale");
  assert.equal(stale.events.length, 0);
});

test("future observations cannot poison the local journal clock", () => {
  const fix = { point: [121.053, 14.608] as [number, number], source: "simulated" as const, accuracy: 5, updatedAt: 150_000 };
  assert.throws(() => recordSimulationObservation(createSimulationJournal(), fix, 100_000));
});

test("replay import accepts bounded simulated traces and rejects device or reordered observations", () => {
  const payload = { version: 1, provenance: "local-simulation", network: "synthetic-gps-fixture", observations: [100_000, 102_000].map(updatedAt => ({ fix: { point: [121.053, 14.608], accuracy: 5, source: "simulated", updatedAt } })) };
  const trace = parseSimulationReplay(JSON.stringify(payload));
  assert.equal(trace.length, 2); assert.equal(trace[1].updatedAt! - trace[0].updatedAt!, 2000);
  payload.observations[1].fix.source = "device";
  assert.throws(() => parseSimulationReplay(JSON.stringify(payload)));
  payload.observations[1].fix.source = "simulated";
  payload.observations[1].fix.updatedAt = 99_000;
  assert.throws(() => parseSimulationReplay(JSON.stringify(payload)));
  assert.throws(() => parseSimulationReplay('{"provenance":"live"}'));
});

test("replay clamps at the endpoint and rejects invalid observations", () => {
  const route: [number, number][] = [[121.053, 14.608], [121.0533, 14.608]];
  const before = JSON.stringify(route);
  const end = sampleSimulationRoute(route, 1_000, 1_000, 3, 5, 102_000);
  assert.deepEqual(end.fix.point, route[1]);
  assert.equal(end.finished, true);
  assert.equal(JSON.stringify(route), before);
  assert.throws(() => sampleSimulationRoute([], 0, 1000, 1, 5, 100_000));
  assert.throws(() => sampleSimulationRoute(route, 0, -1000, 1, 5, 100_000));
  assert.throws(() => sampleSimulationRoute(route, 0, 1000, 1, -5, 100_000));
  assert.throws(() => sampleSimulationRoute([[999, 14]], 0, 1000, 1, 5, 100_000));
});
