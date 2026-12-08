import type { CivilianDestinationOption } from "./publishedNavigation";
import { isRestrictedCondoPlace } from "../network/graph";
import type { NavigationNetwork, NetworkRoute } from "../network/types";

export function civilianRouteStopIndex(route: NetworkRoute | null, offsetM: number): number {
  if (!route || !Number.isFinite(offsetM)) return 0;
  let traversed = 0, index = 0;
  for (const leg of route.legs.slice(0, -1)) {
    traversed += leg.distanceM;
    if (offsetM < traversed + 3) break;
    index++;
  }
  return index;
}

export function civilianNetworkDestinations(network: NavigationNetwork, demo = false): CivilianDestinationOption[] {
  return network.places.filter((place) => place.access === "public" && place.point && !isRestrictedCondoPlace(place)).map((place) => {
    const entrance = network.entrances.find((item) => item.placeId === place.id && item.approved);
    const point = network.nodes.find((node) => node.id === entrance?.nodeId)?.point ?? place.point!;
    return { key: place.id, name: place.name, code: place.code, facilityId: null, kind: "facility", source: demo ? "demo" : "published",
      position: [point[1], point[0]], entranceLocationId: null, entranceName: entrance?.name ?? null };
  });
}

export const civilianCategories = ["Gates", "Admin", "Medical", "Parking", "Restrooms", "ATMs"] as const;
const amenityNames: Record<string, RegExp> = {
  Gates: /gate|entrance|portal/i, Admin: /admin|nhq|headquarters|command|office|directorate/i,
  Medical: /hospital|clinic|medical|health|dental/i,
  Restrooms: /restroom|toilet|comfort room/i,
  ATMs: /\batm\b|bank/i, Parking: /parking|car park/i,
};
export function filterCivilianNetworkDestinations(destinations: CivilianDestinationOption[], query: string, amenity: string | null) {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return destinations.filter((place) => {
    const text = `${place.name} ${place.code}`;
    return terms.every((term) => text.toLocaleLowerCase().includes(term)) && (!amenity || Boolean(amenityNames[amenity === "Clinic" ? "Medical" : amenity]?.test(text)));
  });
}

/** A display filter never removes routing data or the visitor's planned stops. */
export function civilianVisiblePlaceIds(results: CivilianDestinationOption[], selected: string | null, stops: readonly string[]) {
  return [...new Set([...results.filter(place => place.kind === "facility").map(place => place.key), ...stops, ...(selected ? [selected] : [])])];
}
