import type { Coordinate, NavigationNetwork } from "../network/types";

export const SIMULATION_GATE: Coordinate = [121.053, 14.608];
export const SIMULATION_ZONE: Coordinate[] = [[121.05365, 14.60785], [121.05395, 14.60785], [121.05395, 14.60815], [121.05365, 14.60815], [121.05365, 14.60785]];
const turn: Coordinate = [121.0533, 14.608], clinic: Coordinate = [121.0533, 14.6077], office: Coordinate = [121.0527, 14.608], parallel: Coordinate = [121.0533, 14.60806];

/** Synthetic paths, destinations and no-go area. Never an operational publication. */
export const GPS_SIMULATION_NETWORK: NavigationNetwork = {
  version: 1, name: "Synthetic GPS test network", entryNodeId: "gate",
  nodes: [{ id: "gate", point: SIMULATION_GATE }, { id: "turn", point: turn }, { id: "clinic", point: clinic }, { id: "office", point: office }, { id: "parallel", point: parallel }],
  edges: [
    { id: "gate-turn", source: "gate", target: "turn", coordinates: [SIMULATION_GATE, turn], open: true, access: "public", direction: "both" },
    { id: "turn-clinic", source: "turn", target: "clinic", coordinates: [turn, clinic], open: true, access: "public", direction: "both" },
    { id: "gate-office", source: "gate", target: "office", coordinates: [SIMULATION_GATE, office], open: true, access: "public", direction: "both" },
    { id: "parallel-path", source: "gate", target: "parallel", coordinates: [SIMULATION_GATE, [121.053, 14.60806], parallel], open: true, access: "public", direction: "both" },
  ],
  places: [
    { id: "test-clinic", name: "Test Clinic", code: "TEST MED", aliases: [], point: clinic, access: "public" },
    { id: "test-office", name: "Test Administration Office", code: "TEST ADMIN", aliases: [], point: office, access: "public" },
  ],
  entrances: [{ id: "clinic-door", placeId: "test-clinic", nodeId: "clinic", name: "Test entrance", approved: true }, { id: "office-door", placeId: "test-office", nodeId: "office", name: "Test entrance", approved: true }],
  restrictedAreas: [{ id: "synthetic-zone", coordinates: SIMULATION_ZONE }],
};

export const GPS_SIMULATION_SCENARIOS = [
  { id: "gate", name: "Gate 2 test start", point: SIMULATION_GATE, accuracy: 5, expected: "Safe after two fresh observations" },
  { id: "boundary", name: "Boundary uncertainty", point: [121.053093, 14.610426] as Coordinate, accuracy: 20, expected: "Uncertain; no confirmed boundary breach" },
  { id: "outside", name: "Outside campus", point: [121.058, 14.611] as Coordinate, accuracy: 5, expected: "Outside after two fresh observations" },
  { id: "restricted", name: "Inside test no-go area", point: [121.0538, 14.608] as Coordinate, accuracy: 5, expected: "Restricted after two fresh observations" },
  { id: "zone-edge", name: "Test-zone uncertainty", point: [121.05365, 14.608] as Coordinate, accuracy: 5, expected: "Uncertain; no confirmed restricted breach" },
  { id: "parallel", name: "Parallel-path ambiguity", point: [121.05315, 14.60803] as Coordinate, accuracy: 5, expected: "Walkway match refused" },
  { id: "weak", name: "Weak GPS", point: SIMULATION_GATE, accuracy: 80, expected: "Weak; guidance paused" },
  { id: "stale", name: "Stale GPS", point: SIMULATION_GATE, accuracy: 5, expected: "Stale; guidance paused" },
  { id: "teleport", name: "Implausible jump", point: [121.055, 14.608] as Coordinate, accuracy: 5, expected: "Active guidance refuses the jump" },
] as const;
