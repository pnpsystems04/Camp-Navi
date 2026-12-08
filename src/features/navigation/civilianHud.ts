import type { NavigationNetwork, NetworkRoute, TravelMode } from "../network/types";
import { travelMinutes } from "../network/travelMode";
import { ACTIVITY_TIME_ZONE } from "../../contracts/activityHistory";
import { canDisplayNetworkPosition, classifyNetworkBoundary, guidanceQualityUsable, matchNetworkPosition, projectOnRoute, type GuidanceMode, type LocationQuality, type NetworkFix, type NetworkManeuver, type NetworkProgress } from "./networkGuidance";

const tripArrivalClock = new Intl.DateTimeFormat("en-PH", {
  timeZone: ACTIVITY_TIME_ZONE,
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

export interface CivilianActiveTripSummary {
  remainingDistanceM: number;
  remainingMinutes: number;
  arrivalTime: string | null;
  arrived: boolean;
}

/** Build an active trip estimate only from a current, usable guidance state. */
export function createCivilianActiveTripSummary(input: {
  available: boolean;
  routeLengthM: number;
  progressM: number;
  arrived: boolean;
  now: number;
  travelMode?: TravelMode;
}): CivilianActiveTripSummary | null {
  if (!input.available || !Number.isFinite(input.routeLengthM) || input.routeLengthM < 0 ||
    !Number.isFinite(input.progressM) || input.progressM < 0 || !Number.isFinite(input.now)) return null;

  const remaining = Math.max(0, input.routeLengthM - input.progressM);
  if (!input.arrived && remaining === 0) return null;
  if (input.arrived) return { remainingDistanceM: 0, remainingMinutes: 0, arrivalTime: null, arrived: true };

  const remainingMinutes = travelMinutes(remaining, input.travelMode);
  return {
    remainingDistanceM: Math.round(remaining),
    remainingMinutes,
    arrivalTime: tripArrivalClock.format(new Date(input.now + remainingMinutes * 60_000)),
    arrived: false,
  };
}

export type CivilianHud =
  | { mode: "explore" }
  | { mode: "preview"; origin: string; destination: string; distanceM: number | null; minutes: number | null; pending: boolean; canRetry: boolean; message: string | null }
  | { mode: "active"; destination: string; paused: string | null; arrived: boolean; maneuver: NetworkManeuver | null; distanceM: number; following: string | null };

export interface CivilianGuidanceInput {
  network: NavigationNetwork; route: NetworkRoute | null; routeCurrent: boolean; gpsMode: boolean;
  fix: NetworkFix | null; quality: LocationQuality; locationError: string | null | undefined;
  busy: boolean; error: string | null; closureConflict: boolean; progress: NetworkProgress;
  guidanceMode?: GuidanceMode;
  planningMessage?: string | null;
  travelMode?: TravelMode;
}

/** Shared by automatic start and the banner: a displayed turn must be safe to use. */
export function civilianGuidanceIssue(input: CivilianGuidanceInput): string | null {
  const walking = input.travelMode === "vehicle" ? "Vehicle" : "Walking", path = input.travelMode === "vehicle" ? "vehicle road" : "walkway";
  if (input.closureConflict) return "A temporary closure intersects this route. Do not enter the marked area.";
  if (input.locationError) return input.locationError;
  if (!input.gpsMode || input.quality === "waiting") return "Waiting for your device location. Live guidance has not started.";
  if (input.quality === "simulated" && input.guidanceMode !== "simulation") return "A real device location is required for live guidance.";
  if (input.quality === "weak") return canDisplayNetworkPosition(input.fix, Date.now(), input.guidanceMode) && input.fix.accuracy !== null && input.fix.accuracy > 25
    ? `Location found (±${Math.ceil(input.fix.accuracy)} m). ${walking} guidance needs 25 m accuracy or better. Move to an open area or retry.`
    : "Location is not accurate enough. Move to an open area and retry.";
  if (input.quality === "stale") return "Location is out of date. Waiting for a fresh GPS fix.";
  if (!input.fix || classifyNetworkBoundary(input.fix) === "outside") return "Your location is outside the campus. Ask gate personnel for help.";
  if (!matchNetworkPosition(input.network, input.fix, input.progress.match, input.guidanceMode)) return `Your location cannot be matched confidently to an open ${path}.`;
  if (input.error) return input.error;
  if (input.busy || !input.routeCurrent) return `Updating the ${walking.toLowerCase()} route from your location…`;
  if (!input.route) return `A ${walking.toLowerCase()} route is unavailable. Retry or choose another destination.`;
  const projection = projectOnRoute(input.fix.point, input.route.coordinates);
  if (!projection || projection.distanceM > Math.max(8, input.fix.accuracy ?? 0) || input.progress.status !== "tracking") {
    return `Guidance is paused. Return to a mapped ${path} or retry your route.`;
  }
  return null;
}

export function createCivilianHud(input: CivilianGuidanceInput & {
  planned: boolean; active: boolean; pending: boolean; origin: string; destination: string;
  maneuvers: readonly NetworkManeuver[]; nextManeuver: NetworkManeuver | undefined;
}): CivilianHud {
  if (!input.planned) return { mode: "explore" };
  const issue = civilianGuidanceIssue(input);
  if (!input.active) {
    const distanceM = input.route && input.routeCurrent ? Math.round(input.route.distanceM) : null;
    const approximate = input.gpsMode && !input.locationError && input.quality === "weak" && canDisplayNetworkPosition(input.fix, Date.now(), input.guidanceMode);
    const planningIssue = input.planningMessage ?? (approximate
      ? input.routeCurrent && input.route
        ? `Estimated route from your reported location · GPS accuracy ±${Math.ceil(input.fix!.accuracy!)} m. Live progress waits for a reliable walkway match.`
        : issue
      : issue);
    return { mode: "preview", origin: input.origin, destination: input.destination, distanceM,
      minutes: distanceM === null ? null : travelMinutes(input.route!.distanceM, input.travelMode), pending: input.pending, canRetry: Boolean(input.error || input.closureConflict || (input.gpsMode && (input.locationError || !canDisplayNetworkPosition(input.fix, Date.now(), input.guidanceMode)))),
      message: input.closureConflict ? issue : input.error || (input.pending ? issue : input.busy ? `Calculating ${input.travelMode === "vehicle" ? "vehicle" : "walking"} route…` : !input.gpsMode || approximate || input.planningMessage || !guidanceQualityUsable(input.quality, input.guidanceMode) ? planningIssue : null) };
  }
  const arrived = !issue && input.progress.arrived;
  const maneuver = arrived ? input.maneuvers.filter(step => step.kind === "arrival").at(-1) ?? null : input.nextManeuver ?? null;
  const nextIndex = maneuver ? input.maneuvers.indexOf(maneuver) : -1;
  return { mode: "active", destination: input.destination, paused: issue, arrived, maneuver,
    distanceM: maneuver ? Math.max(0, Math.round(maneuver.offsetM - input.progress.offsetM)) : 0,
    following: !arrived && nextIndex >= 0 ? input.maneuvers[nextIndex + 1]?.instruction ?? null : null };
}
