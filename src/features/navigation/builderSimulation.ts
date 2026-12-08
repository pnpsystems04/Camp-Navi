import type { NavigationNetwork } from "../network/types";
import { draftRouteNetwork } from "../network/networkReview";
import { publicNetwork } from "../network/graph";

/** Detached builder snapshot: simulation can never edit or publish the source. */
export function builderSimulationContext(source: NavigationNetwork) {
  const snapshot = structuredClone(draftRouteNetwork(source));
  const { reference: _reference, ...geometry } = snapshot;
  let hash = 2166136261;
  for (const char of JSON.stringify(geometry)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  const network = publicNetwork(snapshot);
  const gate = network.nodes.find(node => node.id === network.entryNodeId);
  if (!gate) throw new Error("Map Builder has no starting gate. Open Map Builder to repair the network.");
  return { network: { ...network, restrictedAreas: snapshot.restrictedAreas }, gate: gate.point,
    replayKey: `builder-${(hash >>> 0).toString(16)}`,
    zones: snapshot.restrictedAreas?.map(area => area.coordinates) ?? [] };
}
