import { edgeLength } from "../network/graph";
import type { NetworkRoute } from "../network/types";

/** Retain the current/final stop when replacing a GPS route after a deviation. */
export function remainingNetworkRouteStops(route: NetworkRoute, offsetM: number): string[] {
  if (!Number.isFinite(offsetM) || offsetM < 0) return [...route.stops];
  let completed = 0;
  let endOffsetM = 0;
  // Final arrival has its own consecutive-fix confirmation; passing an earlier
  // leg boundary must not silently complete the final destination as well.
  const intermediateCount = Math.min(route.legs.length, route.stops.length) - 1;
  for (let index = 0; index < intermediateCount; index++) {
    endOffsetM += edgeLength(route.legs[index].coordinates);
    if (offsetM < endOffsetM) break;
    completed++;
  }
  return route.stops.slice(completed);
}
