import type {
  Feature,
  LineString,
  Point,
  Polygon,
} from "geojson";
import type { MapPresentationV1, PublicMapPresentationV1 } from "./mapPresentationV1";
import type { CampusAlignmentV1 } from "./campusAlignmentV1";

export const MAP_LAYOUT_CONTRACT_VERSION = 1 as const;

export type MapAccessLevel = "civilian" | "personnel" | "restricted";

export type PublishedLocationType =
  | "facility"
  | "civilian_gate"
  | "personnel_gate"
  | "facility_entrance"
  | "path_intersection"
  | "control_point"
  | "label"
  | "other";

export interface MapLayoutBounds {
  /** Latitude/longitude order for Leaflet. */
  south_west: [number, number];
  /** Latitude/longitude order for Leaflet. */
  north_east: [number, number];
}

export interface MapLayoutCacheMetadata {
  key: string;
  version: number;
  published_at: string | null;
  max_age_seconds: number;
}

export interface ActiveMapMetadataV1 {
  contract_version: typeof MAP_LAYOUT_CONTRACT_VERSION;
  kind: "campnavi.active-map-metadata";
  id: string;
  version: number;
  published_at: string | null;
  cache_key: string;
}

export interface CivilianLocationPropertiesV1 {
  id: number;
  name: string;
  code: string | null;
  location_type: PublishedLocationType;
  facility_building_id: number | null;
  is_primary_entrance: boolean;
  is_approved_civilian_gate: boolean;
}

export interface FacilityOperatingHoursV1 {
  open_time: string;
  close_time: string;
  days: string;
  timezone?: string;
}

export type FacilityAccessLevelV1 = "public" | "restricted" | "personnel";

export interface CivilianPathwayPropertiesV1 {
  id: number;
}

export interface CivilianFacilityPropertiesV1 {
  id: number;
  name: string;
  code: string | null;
  access_level?: FacilityAccessLevelV1;
  operating_hours?: FacilityOperatingHoursV1 | null;
}

export interface CivilianFacilityDestinationV1 {
  facility_id: number;
  facility_name: string;
  facility_code: string | null;
  entrance_location_id: number;
  entrance_name: string;
  /** GeoJSON coordinate order: [longitude, latitude]. */
  entrance_geojson: Point;
  access_level?: FacilityAccessLevelV1;
  operating_hours?: FacilityOperatingHoursV1 | null;
}

export interface CivilianActiveMapLayoutV1 {
  contract_version: typeof MAP_LAYOUT_CONTRACT_VERSION;
  kind: "campnavi.civilian-active-layout";
  id: string;
  version: number;
  name: string;
  storage_path: string;
  published_at: string | null;
  cache: MapLayoutCacheMetadata;
  /** Additive V1 extension; absent only in older read payloads. */
  presentation?: PublicMapPresentationV1;
  alignment?: CampusAlignmentV1;
  bounds: MapLayoutBounds;
  approved_civilian_gate_id: number | null;
  locations: Feature<Point, CivilianLocationPropertiesV1>[];
  pathways: Feature<LineString, CivilianPathwayPropertiesV1>[];
  facility_buildings: Feature<Polygon, CivilianFacilityPropertiesV1>[];
  destinations: CivilianFacilityDestinationV1[];
  safety: {
    restricted_areas_enforced: true;
    restricted_area_disclosure: "hidden";
  };
}

export interface AdminLocationPropertiesV1 {
  id: number;
  name: string;
  code: string | null;
  location_type: PublishedLocationType;
  access_level: MapAccessLevel;
  is_public: boolean;
  facility_building_id: number | null;
  facility_building_code: string | null;
  is_primary_entrance: boolean;
  is_approved_civilian_gate: boolean;
  survey_accuracy_m: number | null;
  survey_sample_count: number | null;
  survey_captured_at: string | null;
}

export interface AdminPathwayPropertiesV1 {
  id: number;
  name: string | null;
  source: number | null;
  target: number | null;
  length_m: number;
}

export interface AdminFacilityPropertiesV1 {
  id: number;
  name: string;
  code: string | null;
  description: string | null;
  is_public: boolean;
  access_level: MapAccessLevel;
}

export interface AdminRestrictedZonePropertiesV1 {
  id: number;
  name: string;
  description: string | null;
  is_active: boolean;
}

export interface AdminMapLayoutVersionV1 {
  contract_version: typeof MAP_LAYOUT_CONTRACT_VERSION;
  kind: "campnavi.admin-map-layout-version";
  id: string;
  version: number;
  name: string;
  storage_path: string;
  original_filename: string;
  mime_type: string;
  is_active: boolean;
  created_at: string;
  published_at: string | null;
  cache: {
    key: string;
    version: number;
  };
  /** Additive V1 extension; absent only in older read payloads. */
  presentation?: MapPresentationV1;
  alignment?: CampusAlignmentV1;
  bounds: MapLayoutBounds;
  locations: Feature<Point, AdminLocationPropertiesV1>[];
  pathways: Feature<LineString, AdminPathwayPropertiesV1>[];
  facility_buildings: Feature<Polygon, AdminFacilityPropertiesV1>[];
  restricted_zones: Feature<Polygon, AdminRestrictedZonePropertiesV1>[];
}
