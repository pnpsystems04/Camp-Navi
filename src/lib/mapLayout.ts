import type { Json } from "../contracts/database.types";
import type { CampNaviSupabaseClient } from "./supabase";
import type {
  ActiveMapMetadataV1,
  AdminMapLayoutVersionV1,
  CivilianActiveMapLayoutV1,
  CivilianFacilityDestinationV1,
} from "../contracts/mapLayoutV1";
import { MAP_LAYOUT_CONTRACT_VERSION } from "../contracts/mapLayoutV1";
import { isMissingPresentationRpc, parseMapPresentationV1, parsePublicMapPresentationV1 } from "./mapPresentation";
import { parseCampusAlignment } from "../features/map/campusGeoreference";

type JsonRecord = { [key: string]: Json | undefined };

type CachedCivilianLayout = {
  metadata: ActiveMapMetadataV1;
  layout: CivilianActiveMapLayoutV1;
};

let cachedCivilianLayout: CachedCivilianLayout | null = null;

async function getDatabaseClient(client?: CampNaviSupabaseClient) {
  if (client) return client;
  const { typedSupabase } = await import("./supabase");
  return typedSupabase;
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteCoordinatePair(value: unknown): value is [number, number] {
  return (
    Array.isArray(value)
    && value.length >= 2
    && typeof value[0] === "number"
    && Number.isFinite(value[0])
    && typeof value[1] === "number"
    && Number.isFinite(value[1])
  );
}

function hasGeoJsonType(value: unknown, type: string): boolean {
  return isRecord(value) && value.type === type && Array.isArray(value.coordinates);
}

export function parseActiveMapMetadataV1(value: Json): ActiveMapMetadataV1 | null {
  if (value === null) return null;
  if (
    !isRecord(value)
    || value.contract_version !== MAP_LAYOUT_CONTRACT_VERSION
    || value.kind !== "campnavi.active-map-metadata"
    || typeof value.id !== "string"
    || typeof value.version !== "number"
    || typeof value.cache_key !== "string"
    || (value.published_at !== null && typeof value.published_at !== "string")
  ) {
    throw new Error("Active-map metadata does not match contract version 1.");
  }
  return value as unknown as ActiveMapMetadataV1;
}

export function parseCivilianActiveMapLayoutV1(
  value: Json,
): CivilianActiveMapLayoutV1 | null {
  if (value === null) return null;
  if (
    !isRecord(value)
    || value.contract_version !== MAP_LAYOUT_CONTRACT_VERSION
    || value.kind !== "campnavi.civilian-active-layout"
    || typeof value.id !== "string"
    || typeof value.version !== "number"
    || typeof value.name !== "string"
    || typeof value.storage_path !== "string"
    || !isRecord(value.cache)
    || typeof value.cache.key !== "string"
    || value.cache.version !== value.version
    || !isRecord(value.bounds)
    || !isFiniteCoordinatePair(value.bounds.south_west)
    || !isFiniteCoordinatePair(value.bounds.north_east)
    || !Array.isArray(value.locations)
    || !Array.isArray(value.pathways)
    || !Array.isArray(value.facility_buildings)
    || !Array.isArray(value.destinations)
    || !isRecord(value.safety)
    || value.safety.restricted_areas_enforced !== true
    || value.safety.restricted_area_disclosure !== "hidden"
    || "restricted_zones" in value
  ) {
    throw new Error("Civilian active-layout payload does not match contract version 1.");
  }

  const destinationsAreValid = value.destinations.every(
    (destination) =>
      isRecord(destination)
      && typeof destination.facility_id === "number"
      && typeof destination.facility_name === "string"
      && typeof destination.entrance_location_id === "number"
      && typeof destination.entrance_name === "string"
      && hasGeoJsonType(destination.entrance_geojson, "Point")
      && isRecord(destination.entrance_geojson)
      && isFiniteCoordinatePair(destination.entrance_geojson.coordinates),
  );
  if (!destinationsAreValid) {
    throw new Error("Civilian layout contains an invalid facility entrance destination.");
  }

  const presentation = value.presentation === undefined ? undefined : parsePublicMapPresentationV1(value.presentation);
  if (value.alignment !== undefined) parseCampusAlignment(value.alignment);

  return { ...value, ...(presentation ? { presentation } : {}) } as unknown as CivilianActiveMapLayoutV1;
}

export function parseAdminMapLayoutVersionV1(value: Json): AdminMapLayoutVersionV1 {
  if (
    !isRecord(value)
    || value.contract_version !== MAP_LAYOUT_CONTRACT_VERSION
    || value.kind !== "campnavi.admin-map-layout-version"
    || typeof value.id !== "string"
    || typeof value.version !== "number"
    || !Array.isArray(value.locations)
    || !Array.isArray(value.pathways)
    || !Array.isArray(value.facility_buildings)
    || !Array.isArray(value.restricted_zones)
  ) {
    throw new Error("Admin map-layout payload does not match contract version 1.");
  }
  const presentation = value.presentation === undefined ? undefined : parseMapPresentationV1(value.presentation);
  if (value.alignment !== undefined) parseCampusAlignment(value.alignment);
  return { ...value, ...(presentation ? { presentation } : {}) } as unknown as AdminMapLayoutVersionV1;
}

export function shouldReuseCivilianLayout(
  metadata: ActiveMapMetadataV1,
  cached: CachedCivilianLayout | null,
): boolean {
  return Boolean(
    cached
    && cached.metadata.id === metadata.id
    && cached.metadata.version === metadata.version
    && cached.metadata.cache_key === metadata.cache_key,
  );
}

export function clearCivilianLayoutCache(): void {
  cachedCivilianLayout = null;
}

export async function fetchActiveMapMetadataV1(
  client?: CampNaviSupabaseClient,
): Promise<ActiveMapMetadataV1 | null> {
  const typedSupabase = await getDatabaseClient(client);
  const { data, error } = await typedSupabase.rpc("get_active_map_metadata_v1");
  if (error) throw new Error(error.message);
  return parseActiveMapMetadataV1(data);
}

export async function fetchCivilianActiveMapLayoutV1(
  options: { force?: boolean; client?: CampNaviSupabaseClient } = {},
): Promise<CivilianActiveMapLayoutV1 | null> {
  const metadata = await fetchActiveMapMetadataV1(options.client);
  if (!metadata) {
    cachedCivilianLayout = null;
    return null;
  }

  if (!options.force && shouldReuseCivilianLayout(metadata, cachedCivilianLayout)) {
    return cachedCivilianLayout!.layout;
  }

  const typedSupabase = await getDatabaseClient(options.client);
  let { data, error } = await typedSupabase.rpc("get_active_map_layout_with_presentation_v1");
  if (isMissingPresentationRpc(error)) {
    ({ data, error } = await typedSupabase.rpc("get_active_map_layout_v1"));
  }
  if (error) throw new Error(error.message);
  const layout = parseCivilianActiveMapLayoutV1(data);
  if (!layout) {
    cachedCivilianLayout = null;
    return null;
  }
  if (
    layout.id !== metadata.id
    || layout.version !== metadata.version
    || layout.cache.key !== metadata.cache_key
  ) {
    throw new Error("The active map changed while its layout was loading.");
  }

  cachedCivilianLayout = { metadata, layout };
  return layout;
}

export async function fetchAdminMapLayoutVersionV1(
  canvasId: string,
  client?: CampNaviSupabaseClient,
): Promise<AdminMapLayoutVersionV1 | null> {
  const typedSupabase = await getDatabaseClient(client);
  let { data, error } = await typedSupabase.rpc("get_admin_map_layout_with_presentation_v1", {
    p_canvas_id: canvasId,
  });
  if (isMissingPresentationRpc(error)) {
    ({ data, error } = await typedSupabase.rpc("get_admin_map_layout_version_v1", { p_canvas_id: canvasId }));
  }
  if (error) throw new Error(error.message);
  return data === null ? null : parseAdminMapLayoutVersionV1(data);
}

export function findCivilianFacilityDestination(
  layout: CivilianActiveMapLayoutV1,
  facilityId: number,
): CivilianFacilityDestinationV1 | null {
  return layout.destinations.find(
    (destination) => destination.facility_id === facilityId,
  ) ?? null;
}

export function destinationToLeaflet(
  destination: CivilianFacilityDestinationV1,
): [latitude: number, longitude: number] {
  const [longitude, latitude] = destination.entrance_geojson.coordinates;
  return [latitude, longitude];
}
