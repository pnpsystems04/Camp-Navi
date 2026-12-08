import type { Feature, LineString, Point, Polygon } from "geojson";
import type { Json } from "./database.types";
import type { MapPresentationV1 } from "./mapPresentationV1";
import type { CampusAlignmentV1 } from "./campusAlignmentV1";
import type {
  MapAccessLevel,
  MapLayoutBounds,
  PublishedLocationType,
} from "./mapLayoutV1";

export const MAP_PUBLICATION_CONTRACT_VERSION = 1 as const;

export const MAP_VALIDATION_ISSUE_CODES = {
  ANNOTATIONS_MUST_BE_ARRAYS: "ANNOTATIONS_MUST_BE_ARRAYS",
  APPROVED_GATE_2_REQUIRED: "APPROVED_GATE_2_REQUIRED",
  APPROVED_GATE_MUST_BE_GATE_2: "APPROVED_GATE_MUST_BE_GATE_2",
  DUPLICATE_CODE: "DUPLICATE_CODE",
  ENTRANCE_BUILDING_NOT_FOUND: "ENTRANCE_BUILDING_NOT_FOUND",
  FEATURE_OUTSIDE_CAMP_BOUNDARY: "FEATURE_OUTSIDE_CAMP_BOUNDARY",
  GATE_2_NOT_CONNECTED: "GATE_2_NOT_CONNECTED",
  GEOMETRY_INVALID: "GEOMETRY_INVALID",
  GEOMETRY_TYPE_MISMATCH: "GEOMETRY_TYPE_MISMATCH",
  INVALID_ACCESS_LEVEL: "INVALID_ACCESS_LEVEL",
  INVALID_CAMP_BOUNDARY: "INVALID_CAMP_BOUNDARY",
  INVALID_ENDPOINT_TOLERANCE: "INVALID_ENDPOINT_TOLERANCE",
  INVALID_FEATURE_PROPERTIES: "INVALID_FEATURE_PROPERTIES",
  INVALID_GEOJSON: "INVALID_GEOJSON",
  INVALID_LOCATION_TYPE: "INVALID_LOCATION_TYPE",
  INVALID_MINIMUM_PATH_LENGTH: "INVALID_MINIMUM_PATH_LENGTH",
  INVALID_PRIMARY_ENTRANCE: "INVALID_PRIMARY_ENTRANCE",
  MULTIPLE_APPROVED_CIVILIAN_GATES: "MULTIPLE_APPROVED_CIVILIAN_GATES",
  MULTIPLE_PRIMARY_ENTRANCES: "MULTIPLE_PRIMARY_ENTRANCES",
  NO_CIVILIAN_ROUTE_FROM_GATE_2: "NO_CIVILIAN_ROUTE_FROM_GATE_2",
  PATH_ENDPOINT_DISCONNECTED: "PATH_ENDPOINT_DISCONNECTED",
  PATH_INTERSECTION_REQUIRES_SPLIT: "PATH_INTERSECTION_REQUIRES_SPLIT",
  PATH_INTERSECTS_RESTRICTED_ZONE: "PATH_INTERSECTS_RESTRICTED_ZONE",
  PATH_SELF_INTERSECTION_REQUIRES_SPLIT: "PATH_SELF_INTERSECTION_REQUIRES_SPLIT",
  PATH_TOO_SHORT: "PATH_TOO_SHORT",
  PATHWAY_REQUIRED: "PATHWAY_REQUIRED",
  PUBLIC_ENTRANCE_REQUIRED: "PUBLIC_ENTRANCE_REQUIRED",
  PUBLIC_ENTRANCE_UNREACHABLE: "PUBLIC_ENTRANCE_UNREACHABLE",
  PUBLIC_FACILITY_CODE_REQUIRED: "PUBLIC_FACILITY_CODE_REQUIRED",
} as const;

export type MapValidationIssueCode =
  (typeof MAP_VALIDATION_ISSUE_CODES)[keyof typeof MAP_VALIDATION_ISSUE_CODES];

export const MAP_PUBLICATION_ERROR_CODES = {
  DRAFT_CREATE_FAILED: "DRAFT_CREATE_FAILED",
  DRAFT_METADATA_INVALID: "DRAFT_METADATA_INVALID",
  MAP_ACTIVATION_FAILED: "MAP_ACTIVATION_FAILED",
  MAP_LAYOUT_INVALID: "MAP_LAYOUT_INVALID",
  MAP_LAYOUT_INVALID_AFTER_TOPOLOGY: "MAP_LAYOUT_INVALID_AFTER_TOPOLOGY",
  MAP_PUBLISH_FAILED: "MAP_PUBLISH_FAILED",
  MAP_PRESENTATION_INVALID: "MAP_PRESENTATION_INVALID",
  MAP_ALIGNMENT_INVALID: "MAP_ALIGNMENT_INVALID",
  MAP_ROLLBACK_FAILED: "MAP_ROLLBACK_FAILED",
  MAP_TOPOLOGY_FAILED: "MAP_TOPOLOGY_FAILED",
  MAP_VERSION_NOT_DRAFT: "MAP_VERSION_NOT_DRAFT",
  MAP_VERSION_NOT_FOUND: "MAP_VERSION_NOT_FOUND",
  MAP_VERSION_NOT_PUBLISHED: "MAP_VERSION_NOT_PUBLISHED",
  NO_ACTIVE_MAP: "NO_ACTIVE_MAP",
  ROLLBACK_TARGET_NOT_OLDER: "ROLLBACK_TARGET_NOT_OLDER",
  SOURCE_MAP_VERSION_NOT_FOUND: "SOURCE_MAP_VERSION_NOT_FOUND",
} as const;

export type MapPublicationErrorCode =
  (typeof MAP_PUBLICATION_ERROR_CODES)[keyof typeof MAP_PUBLICATION_ERROR_CODES];

export type MapVersionStatus = "draft" | "published";
export type MapPublicationAuditAction = "publish" | "activate" | "rollback";
export type MapPublicationOperationAction =
  | "create_draft"
  | MapPublicationAuditAction;
export type MapPublicationResult = "success" | "failure";
export type MapValidationSeverity = "error" | "warning";
export type MapValidationFeatureKind =
  | "layout"
  | "location"
  | "pathway"
  | "facility_building"
  | "restricted_zone";

export interface MapDraftLocationPropertiesV1 {
  id?: string | number;
  name?: string;
  code?: string;
  location_type?: PublishedLocationType;
  access_level?: MapAccessLevel;
  is_public?: boolean;
  facility_building_code?: string;
  is_primary_entrance?: boolean;
  is_approved_civilian_gate?: boolean;
  survey_accuracy_m?: number;
  survey_sample_count?: number;
  survey_captured_at?: string;
}

export interface MapDraftPathwayPropertiesV1 {
  id?: string | number;
  name?: string;
  code?: string;
}

export interface MapDraftFacilityPropertiesV1 {
  id?: string | number;
  name?: string;
  code?: string;
  description?: string;
  is_public?: boolean;
  access_level?: MapAccessLevel;
}

export interface MapDraftRestrictedZonePropertiesV1 {
  id?: string | number;
  name?: string;
  code?: string;
  description?: string;
}

export interface MapDraftLayoutV1 {
  presentation?: MapPresentationV1;
  alignment?: CampusAlignmentV1;
  bounds: MapLayoutBounds;
  locations: Feature<Point, MapDraftLocationPropertiesV1>[];
  pathways: Feature<LineString, MapDraftPathwayPropertiesV1>[];
  facility_buildings: Feature<Polygon, MapDraftFacilityPropertiesV1>[];
  restricted_zones: Feature<Polygon, MapDraftRestrictedZonePropertiesV1>[];
}

export interface MapLayoutValidationRequestV1 extends MapDraftLayoutV1 {
  minimum_path_length_m?: number;
  endpoint_tolerance_m?: number;
}

export interface CreateMapDraftRequestV1 extends MapDraftLayoutV1 {
  name: string;
  storage_path: string;
  original_filename: string;
  mime_type: "image/png" | "image/jpeg" | "image/svg+xml";
  source_canvas_id?: string | null;
}

export interface MapValidationIssueV1 {
  code: MapValidationIssueCode;
  severity: MapValidationSeverity;
  feature_kind: MapValidationFeatureKind;
  feature_id: string | null;
  message: string;
  details: Json;
}

export interface MapLayoutValidationV1 {
  contract_version: typeof MAP_PUBLICATION_CONTRACT_VERSION;
  kind: "campnavi.map-layout-validation";
  valid: boolean;
  canvas_id?: string;
  version?: number;
  status?: MapVersionStatus;
  summary: {
    errors: number;
    warnings: number;
  };
  limits: {
    minimum_path_length_m: number | null;
    endpoint_tolerance_m: number | null;
  };
  stats: {
    locations: number;
    pathways: number;
    facility_buildings: number;
    restricted_zones: number;
    reachable_public_facilities: number;
  };
  issues: MapValidationIssueV1[];
}

export interface MapPublicationOperationErrorV1 {
  code: MapPublicationErrorCode;
  message: string;
  sqlstate?: string;
}

interface MapPublicationOperationBaseV1 {
  contract_version: typeof MAP_PUBLICATION_CONTRACT_VERSION;
  kind: "campnavi.map-publication-operation";
  action: MapPublicationOperationAction;
  canvas_id?: string;
  version?: number;
  status?: MapVersionStatus;
  is_active?: boolean;
  unchanged?: boolean;
  source_canvas_id?: string;
  source_version?: number;
  locations?: number;
  pathways?: number;
  facility_buildings?: number;
  restricted_zones?: number;
  validation?: MapLayoutValidationV1;
}

export type MapPublicationOperationV1 =
  | (MapPublicationOperationBaseV1 & {
      ok: true;
      error?: never;
    })
  | (MapPublicationOperationBaseV1 & {
      ok: false;
      error: MapPublicationOperationErrorV1;
    });

export interface MapVersionHistoryItemV1 {
  id: string;
  version: number;
  name: string;
  status: MapVersionStatus;
  is_active: boolean;
  source_canvas_id: string | null;
  created_by: string | null;
  created_at: string;
  validated_at: string | null;
  published_by: string | null;
  published_at: string | null;
  validation: MapLayoutValidationV1 | null;
  counts: {
    locations: number;
    pathways: number;
    facility_buildings: number;
    restricted_zones: number;
  };
}

export interface MapPublicationAuditItemV1 {
  id: number;
  action: MapPublicationAuditAction;
  actor_id: string | null;
  source_canvas_id: string | null;
  source_version: number | null;
  target_canvas_id: string | null;
  target_version: number | null;
  result: MapPublicationResult;
  error_code: string | null;
  error_message: string | null;
  details: Json;
  created_at: string;
}

export interface MapPublicationHistoryV1 {
  contract_version: typeof MAP_PUBLICATION_CONTRACT_VERSION;
  kind: "campnavi.map-publication-history";
  versions: MapVersionHistoryItemV1[];
  audit: MapPublicationAuditItemV1[];
}
