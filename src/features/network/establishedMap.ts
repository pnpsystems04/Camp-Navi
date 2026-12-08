import { createCrameCampusNetwork } from "./crameCampusNetwork";
import { parseNetwork, publicNetwork } from "./graph";
import { draftRouteNetwork } from "./networkReview";
import type { NavigationNetwork } from "./types";
import type { CivilianDestinationOption } from "../navigation/publishedNavigation";

export interface BuilderSaveState { identity: string; cloud: boolean; cloudIdentity?: string; versionName?: string; mapVersion?: { id: string; name: string; revision: number; savedAt: string } }

/** Keep edits, including deleted paths, when moving between administrator screens. */
export function establishedBuilderNetwork(current: NavigationNetwork | null, cloud: NavigationNetwork | null, device: unknown): NavigationNetwork {
  return current ?? (cloud ? parseNetwork(cloud) : device ? parseNetwork(device) : createCrameCampusNetwork());
}

export function builderStorageKey(serverUrl: string, userId: string): string {
  return `campnavi:network:v1:${new URL(serverUrl).hostname}:${userId}`;
}

export function builderDemoDestinations(network: NavigationNetwork): CivilianDestinationOption[] {
  const visible = publicNetwork(draftRouteNetwork(network));
  return visible.places.flatMap((place) => {
    const entrance = visible.entrances.find((item) => item.placeId === place.id);
    const node = entrance && visible.nodes.find((item) => item.id === entrance.nodeId);
    return node ? [{ key: place.id, facilityId: null, kind: "facility" as const, source: "demo" as const,
      name: place.name, code: place.code, position: [node.point[1], node.point[0]] as [number, number],
      entranceLocationId: null, entranceName: entrance!.name }] : [];
  });
}

/** An old visit may carry a facility key. Match a unique recorded name, never a guessed location. */
export function resolveNetworkDestination(network: NavigationNetwork, key?: string, name?: string): string | undefined {
  const direct = key && network.places.find((place) => [place.id, place.code, `building:${place.id}`].includes(key));
  if (direct) return direct.id;
  if (!name?.trim()) return;
  const normalized = name.trim().toLocaleLowerCase();
  const matches = network.places.filter((place) => [place.name, place.code, ...place.aliases].some((value) => value.trim().toLocaleLowerCase() === normalized));
  return matches.length === 1 ? matches[0].id : undefined;
}
