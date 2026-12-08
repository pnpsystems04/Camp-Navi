import { distanceMeters, edgeLength, projectToSegment } from "../network/graph";
import { pointInPolygon } from "../network/networkGeometry";
import type { Coordinate, TravelMode } from "../network/types";
import { travelMetresPerMinute } from "../network/travelMode";
import { classifyNetworkBoundary, locationQuality, type NetworkFix } from "./networkGuidance";
import { SIMULATION_ZONE } from "./gpsSimulationFixture";

/** Samples local replay at the route's travel speed times the playback multiplier. */
export function sampleSimulationRoute(points: readonly Coordinate[], offsetM: number, elapsedMs: number, speed: number, accuracy: number, observedAt: number, mode: TravelMode = "walk") {
  if (!points.length || points.some((p) => p.length !== 2 || !p.every(Number.isFinite) || Math.abs(p[0]) > 180 || Math.abs(p[1]) > 90)
    || ![offsetM, elapsedMs, speed, accuracy, observedAt].every(Number.isFinite) || offsetM < 0 || elapsedMs < 0 || speed <= 0 || speed > 10 || accuracy < 0) throw new Error("Invalid simulation sample");
  const route = points.map((point) => [...point] as Coordinate);
  const length = edgeLength(route);
  const offset = Math.min(length, offsetM + elapsedMs / 60_000 * travelMetresPerMinute(mode) * speed);
  let walked = 0;
  let point = route.at(-1)!;
  for (let i = 1; i < route.length; i++) {
    const segment = distanceMeters(route[i - 1], route[i]);
    if (walked + segment >= offset) {
      const fraction = segment ? (offset - walked) / segment : 0;
      point = [route[i - 1][0] + (route[i][0] - route[i - 1][0]) * fraction, route[i - 1][1] + (route[i][1] - route[i - 1][1]) * fraction];
      break;
    }
    walked += segment;
  }
  return { offsetM: offset, finished: offset >= length, fix: { point, source: "simulated", accuracy, updatedAt: observedAt } satisfies NetworkFix };
}

export type SimulationSafety = "safe" | "uncertain" | "outside" | "restricted" | "weak" | "stale";
type ConfirmedSafety = "safe" | "outside" | "restricted";
export interface SimulationEntry { id: number; fix: NetworkFix; receivedAt: number; state: SimulationSafety }
export interface SimulationJournal {
  state: SimulationSafety; confirmed: ConfirmedSafety | null; candidate: ConfirmedSafety | null; candidateSince: number; count: number; lastObservedAt: number;
  entries: SimulationEntry[]; events: Array<{ id: number; state: ConfirmedSafety; observedAt: number }>;
}
export const createSimulationJournal = (): SimulationJournal => ({ state: "uncertain", confirmed: null, candidate: null, candidateSince: 0, count: 0, lastObservedAt: -Infinity, entries: [], events: [] });

/** Only the simulator's bounded synthetic export format is accepted. No device data is relabelled. */
export function parseSimulationReplay(text: string, networkKey = "synthetic-gps-fixture"): NetworkFix[] {
  if (text.length > 512_000) throw new Error("Replay file is too large");
  const value = JSON.parse(text);
  if (value?.version !== 1 || value?.provenance !== "local-simulation" || value?.network !== networkKey || !Array.isArray(value.observations) || value.observations.length < 2 || value.observations.length > 120) throw new Error("Use a simulator export with 2–120 observations");
  let previous = -Infinity;
  const result: NetworkFix[] = value.observations.map((entry: { fix?: NetworkFix }) => {
    const fix = entry?.fix;
    if (!fix || fix.source !== "simulated" || !Array.isArray(fix.point) || typeof fix.accuracy !== "number" || typeof fix.updatedAt !== "number" || !Number.isFinite(new Date(fix.updatedAt).getTime()) || fix.updatedAt <= previous) throw new Error("Replay observations must be valid, simulated and in time order");
    sampleSimulationRoute([fix.point], 0, 0, 1, fix.accuracy, fix.updatedAt);
    previous = fix.updatedAt;
    return { point: [...fix.point] as Coordinate, accuracy: fix.accuracy, updatedAt: fix.updatedAt, source: "simulated" };
  });
  if (result.at(-1)!.updatedAt! - result[0].updatedAt! > 300_000) throw new Error("Replay duration must be at most five minutes");
  return result;
}

/** Local synthetic safety preview; never writes or asserts a server-confirmed breach. */
export function recordSimulationObservation(previous: SimulationJournal, fix: NetworkFix, receivedAt: number, zones: readonly Coordinate[][] = [SIMULATION_ZONE]): SimulationJournal {
  if (fix.source !== "simulated") throw new Error("The simulation journal only accepts simulated observations");
  sampleSimulationRoute([fix.point], 0, 0, 1, fix.accuracy!, fix.updatedAt!);
  if (!Number.isFinite(receivedAt) || fix.updatedAt! > receivedAt + 1000) throw new Error("Invalid receipt time or future observation");
  if (fix.updatedAt! <= previous.lastObservedAt) return previous;
  const quality = locationQuality(fix, receivedAt);
  let candidate: SimulationSafety = quality === "stale" ? "stale" : quality !== "simulated" ? "weak" : "safe";
  if (candidate === "safe") {
    const boundary = classifyNetworkBoundary(fix);
    const uncertainZone = zones.some(zone => Math.min(...zone.slice(1).map((p, i) => projectToSegment(fix.point, zone[i], p).distance)) <= fix.accuracy!);
    candidate = boundary === "outside" ? "outside" : boundary === "uncertain" || uncertainZone ? "uncertain" : zones.some(zone => pointInPolygon(fix.point, zone)) ? "restricted" : "safe";
  }
  const geometric = candidate === "safe" || candidate === "outside" || candidate === "restricted" ? candidate : null;
  const count = geometric && previous.candidate === geometric ? previous.count + 1 : geometric ? 1 : 0;
  const since = geometric && previous.candidate === geometric ? previous.candidateSince : fix.updatedAt!;
  const confirmed = geometric && count >= 2 && fix.updatedAt! - since >= 2000 ? geometric : previous.confirmed;
  const state = geometric ? confirmed === geometric ? geometric : "uncertain" : candidate;
  const id = (previous.entries.at(-1)?.id ?? 0) + 1;
  const events = confirmed && confirmed !== previous.confirmed && (confirmed !== "safe" || previous.confirmed)
    ? [...previous.events, { id, state: confirmed, observedAt: fix.updatedAt! }].slice(-100) : previous.events;
  return { state, confirmed, candidate: geometric, count, candidateSince: since, lastObservedAt: fix.updatedAt!, events,
    entries: [...previous.entries, { id, fix: { ...fix, point: [...fix.point] as Coordinate }, receivedAt, state }].slice(-120) };
}
