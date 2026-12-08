// Validators for retained geographic publication RPC contracts.
// The active map builder sends requests through navigationNetwork.ts.
import type { Json } from "../contracts/database.types";
import type {
  MapLayoutValidationV1,
  MapPublicationHistoryV1,
  MapPublicationOperationAction,
  MapPublicationOperationV1,
  MapValidationFeatureKind,
  MapValidationIssueV1,
  MapValidationSeverity,
  MapVersionStatus,
} from "../contracts/mapPublicationV1";
import {
  MAP_PUBLICATION_CONTRACT_VERSION,
  MAP_PUBLICATION_ERROR_CODES,
  MAP_VALIDATION_ISSUE_CODES,
} from "../contracts/mapPublicationV1";

type JsonRecord = { [key: string]: Json | undefined };

const operationActions = new Set<MapPublicationOperationAction>([
  "create_draft",
  "publish",
  "activate",
  "rollback",
]);
const auditActions = new Set(["publish", "activate", "rollback"]);
const statuses = new Set<MapVersionStatus>(["draft", "published"]);
const severities = new Set<MapValidationSeverity>(["error", "warning"]);
const featureKinds = new Set<MapValidationFeatureKind>([
  "layout",
  "location",
  "pathway",
  "facility_building",
  "restricted_zone",
]);
const validationIssueCodes = new Set<string>(
  Object.values(MAP_VALIDATION_ISSUE_CODES),
);
const publicationErrorCodes = new Set<string>(
  Object.values(MAP_PUBLICATION_ERROR_CODES),
);

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function hasOptionalString(record: JsonRecord, key: string): boolean {
  return record[key] === undefined || typeof record[key] === "string";
}

function hasOptionalNumber(record: JsonRecord, key: string): boolean {
  return record[key] === undefined || isFiniteNumber(record[key]);
}

function hasOptionalBoolean(record: JsonRecord, key: string): boolean {
  return record[key] === undefined || typeof record[key] === "boolean";
}

function isCountRecord(
  value: unknown,
  keys: readonly string[],
): value is JsonRecord {
  return isRecord(value) && keys.every(
    (key) => Number.isInteger(value[key]) && (value[key] as number) >= 0,
  );
}

function isValidationIssue(value: unknown): value is MapValidationIssueV1 {
  if (!isRecord(value)) return false;
  return (
    typeof value.code === "string"
    && validationIssueCodes.has(value.code)
    && typeof value.severity === "string"
    && severities.has(value.severity as MapValidationSeverity)
    && typeof value.feature_kind === "string"
    && featureKinds.has(value.feature_kind as MapValidationFeatureKind)
    && isNullableString(value.feature_id)
    && typeof value.message === "string"
    && value.details !== undefined
  );
}

export function parseMapLayoutValidationV1(
  value: Json,
): MapLayoutValidationV1 {
  if (
    !isRecord(value)
    || value.contract_version !== MAP_PUBLICATION_CONTRACT_VERSION
    || value.kind !== "campnavi.map-layout-validation"
    || typeof value.valid !== "boolean"
    || !isCountRecord(value.summary, ["errors", "warnings"])
    || !isRecord(value.limits)
    || !(
      value.limits.minimum_path_length_m === null
      || isFiniteNumber(value.limits.minimum_path_length_m)
    )
    || !(
      value.limits.endpoint_tolerance_m === null
      || isFiniteNumber(value.limits.endpoint_tolerance_m)
    )
    || !isCountRecord(value.stats, [
      "locations",
      "pathways",
      "facility_buildings",
      "restricted_zones",
      "reachable_public_facilities",
    ])
    || !Array.isArray(value.issues)
    || !value.issues.every(isValidationIssue)
    || !hasOptionalString(value, "canvas_id")
    || !hasOptionalNumber(value, "version")
    || (
      value.status !== undefined
      && (
        typeof value.status !== "string"
        || !statuses.has(value.status as MapVersionStatus)
      )
    )
  ) {
    throw new Error("Map validation payload does not match contract version 1.");
  }

  const errorCount = value.issues.filter(
    (issue) => isRecord(issue) && issue.severity === "error",
  ).length;
  const warningCount = value.issues.filter(
    (issue) => isRecord(issue) && issue.severity === "warning",
  ).length;
  if (
    value.summary.errors !== errorCount
    || value.summary.warnings !== warningCount
    || value.valid !== (errorCount === 0)
  ) {
    throw new Error("Map validation summary is inconsistent with its issues.");
  }

  return value as unknown as MapLayoutValidationV1;
}

export function parseMapPublicationOperationV1(
  value: Json,
): MapPublicationOperationV1 {
  if (
    !isRecord(value)
    || value.contract_version !== MAP_PUBLICATION_CONTRACT_VERSION
    || value.kind !== "campnavi.map-publication-operation"
    || typeof value.ok !== "boolean"
    || typeof value.action !== "string"
    || !operationActions.has(value.action as MapPublicationOperationAction)
    || !hasOptionalString(value, "canvas_id")
    || !hasOptionalNumber(value, "version")
    || !hasOptionalBoolean(value, "is_active")
    || !hasOptionalBoolean(value, "unchanged")
    || !hasOptionalString(value, "source_canvas_id")
    || !hasOptionalNumber(value, "source_version")
    || !hasOptionalNumber(value, "locations")
    || !hasOptionalNumber(value, "pathways")
    || !hasOptionalNumber(value, "facility_buildings")
    || !hasOptionalNumber(value, "restricted_zones")
    || (
      value.status !== undefined
      && (
        typeof value.status !== "string"
        || !statuses.has(value.status as MapVersionStatus)
      )
    )
  ) {
    throw new Error("Map publication result does not match contract version 1.");
  }

  if (value.validation !== undefined) {
    parseMapLayoutValidationV1(value.validation);
  }

  if (value.ok) {
    if (value.error !== undefined) {
      throw new Error("A successful map publication result cannot contain an error.");
    }
  } else if (
    !isRecord(value.error)
    || typeof value.error.code !== "string"
    || !publicationErrorCodes.has(value.error.code)
    || typeof value.error.message !== "string"
    || !hasOptionalString(value.error, "sqlstate")
  ) {
    throw new Error("A failed map publication result requires a stable error.");
  }

  return value as unknown as MapPublicationOperationV1;
}

export function parseMapPublicationHistoryV1(
  value: Json,
): MapPublicationHistoryV1 {
  if (
    !isRecord(value)
    || value.contract_version !== MAP_PUBLICATION_CONTRACT_VERSION
    || value.kind !== "campnavi.map-publication-history"
    || !Array.isArray(value.versions)
    || !Array.isArray(value.audit)
  ) {
    throw new Error("Map publication history does not match contract version 1.");
  }

  for (const version of value.versions) {
    if (
      !isRecord(version)
      || typeof version.id !== "string"
      || !isFiniteNumber(version.version)
      || typeof version.name !== "string"
      || typeof version.status !== "string"
      || !statuses.has(version.status as MapVersionStatus)
      || typeof version.is_active !== "boolean"
      || !isNullableString(version.source_canvas_id)
      || !isNullableString(version.created_by)
      || typeof version.created_at !== "string"
      || !isNullableString(version.validated_at)
      || !isNullableString(version.published_by)
      || !isNullableString(version.published_at)
      || !isCountRecord(version.counts, [
        "locations",
        "pathways",
        "facility_buildings",
        "restricted_zones",
      ])
    ) {
      throw new Error("Map publication history contains an invalid version.");
    }
    if (version.validation !== null) {
      parseMapLayoutValidationV1(version.validation);
    }
  }

  for (const audit of value.audit) {
    if (
      !isRecord(audit)
      || !isFiniteNumber(audit.id)
      || typeof audit.action !== "string"
      || !auditActions.has(audit.action)
      || !isNullableString(audit.actor_id)
      || !isNullableString(audit.source_canvas_id)
      || !(
        audit.source_version === null
        || isFiniteNumber(audit.source_version)
      )
      || !isNullableString(audit.target_canvas_id)
      || !(
        audit.target_version === null
        || isFiniteNumber(audit.target_version)
      )
      || (audit.result !== "success" && audit.result !== "failure")
      || !isNullableString(audit.error_code)
      || !isNullableString(audit.error_message)
      || !isRecord(audit.details)
      || typeof audit.created_at !== "string"
      || (
        audit.result === "success"
        && (audit.error_code !== null || audit.error_message !== null)
      )
      || (
        audit.result === "failure"
        && (audit.error_code === null || audit.error_message === null)
      )
    ) {
      throw new Error("Map publication history contains an invalid audit item.");
    }
  }

  return value as unknown as MapPublicationHistoryV1;
}
