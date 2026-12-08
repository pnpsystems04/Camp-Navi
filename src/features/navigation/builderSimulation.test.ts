import assert from "node:assert/strict";
import test from "node:test";
import { builderSimulationContext } from "./builderSimulation";
import { createCrameCampusNetwork } from "../network/crameCampusNetwork";
import { builderRouteStarts } from "../network/builderRouteStarts";
import { calculateNetworkRoute } from "../../lib/navigationNetwork";
import { resolveDeviceRouteOrigin } from "./routeOrigin";
import { sampleSimulationRoute, parseSimulationReplay, recordSimulationObservation, createSimulationJournal } from "./gpsSimulation";
import { SIMULATION_ZONE } from "./gpsSimulationFixture";

test("builder simulator uses the actual campus routes in a detached snapshot", async () => {
  const source = createCrameCampusNetwork(), before = JSON.stringify(source);
  const context = builderSimulationContext(source);
  assert.ok(context.network.places.length > 100);
  assert.ok(!context.network.places.some(place => place.id === "test-clinic"));
  const route = await calculateNetworkRoute({ network: context.network, destinations: ["starter-feo"] });
  assert.ok(route.coordinates.length > 1);
  const start = builderRouteStarts(context.network).find(item => item.label === "PNP Museum");
  const point = context.network.nodes.find(node => node.id === start?.nodeId)?.point;
  assert.ok(point);
  const origin = resolveDeviceRouteOrigin(context.network, { point, accuracy: 5, updatedAt: 100_000, source: "simulated" }, 100_000, "simulation");
  assert.ok(origin);
  const selectedRoute = await calculateNetworkRoute({ network: context.network, startPoint: origin.point, destinations: ["starter-feo"] });
  assert.deepEqual(selectedRoute.coordinates[0], point);
  assert.notEqual(selectedRoute.distanceM, route.distanceM);
  const sample = sampleSimulationRoute(selectedRoute.coordinates, 0, 2000, 1, 5, 100_000);
  assert.equal(sample.fix.source, "simulated");
  assert.ok(sample.offsetM > 0);
  context.network.nodes[0].point[0] += 0.001;
  assert.equal(JSON.stringify(source), before);
  const changed = structuredClone(source); changed.edges[0].open = !changed.edges[0].open;
  assert.notEqual(builderSimulationContext(changed).replayKey, builderSimulationContext(source).replayKey);
});

test("builder replay cannot silently import a trace for another network", () => {
  const payload = { version: 1, provenance: "local-simulation", network: "builder-a", observations: [100_000, 102_000].map(updatedAt => ({fix:{point:[121.053,14.608],accuracy:5,updatedAt,source:"simulated"}})) };
  assert.equal(parseSimulationReplay(JSON.stringify(payload), "builder-a").length, 2);
  assert.throws(() => parseSimulationReplay(JSON.stringify(payload), "builder-b"));
});

test("actual-map safety checks do not inherit the fixture's synthetic restricted zone", () => {
  const fix = (updatedAt: number) => ({ point: [121.0538,14.608] as [number,number], accuracy: 5, updatedAt, source: "simulated" as const });
  let journal = recordSimulationObservation(createSimulationJournal(), fix(100_000), 100_000, []);
  journal = recordSimulationObservation(journal, fix(103_000), 103_000, []);
  assert.equal(journal.state, "safe");
  let restricted = recordSimulationObservation(createSimulationJournal(), fix(100_000), 100_000, [SIMULATION_ZONE]);
  restricted = recordSimulationObservation(restricted, fix(103_000), 103_000, [SIMULATION_ZONE]);
  assert.equal(restricted.state, "restricted");
});
