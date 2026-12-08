import assert from "node:assert/strict";
import test from "node:test";
import type { Json } from "../../src/contracts/database.types";
import type {
  MapLayoutValidationV1,
  MapPublicationHistoryV1,
  MapPublicationOperationV1,
} from "../../src/contracts/mapPublicationV1";
import {
  MAP_PUBLICATION_ERROR_CODES,
  MAP_VALIDATION_ISSUE_CODES,
} from "../../src/contracts/mapPublicationV1";
import {
  parseMapLayoutValidationV1,
  parseMapPublicationHistoryV1,
  parseMapPublicationOperationV1,
} from "../../src/lib/mapPublication";

const validValidation: MapLayoutValidationV1 = {
  contract_version: 1,
  kind: "campnavi.map-layout-validation",
  valid: true,
  summary: { errors: 0, warnings: 0 },
  limits: {
    minimum_path_length_m: 1,
    endpoint_tolerance_m: 1.5,
  },
  stats: {
    locations: 2,
    pathways: 1,
    facility_buildings: 1,
    restricted_zones: 0,
    reachable_public_facilities: 1,
  },
  issues: [],
};

function asJson(value: unknown): Json {
  return value as Json;
}

test("map validation v1 accepts a consistent safe layout report", () => {
  assert.deepEqual(
    parseMapLayoutValidationV1(asJson(validValidation)),
    validValidation,
  );
});

test("map validation issues retain map feature identity and severity", () => {
  const invalidValidation: MapLayoutValidationV1 = {
    ...validValidation,
    valid: false,
    summary: { errors: 1, warnings: 0 },
    issues: [{
      code: MAP_VALIDATION_ISSUE_CODES.PATH_ENDPOINT_DISCONNECTED,
      severity: "error",
      feature_kind: "pathway",
      feature_id: "walkway-west",
      message: "Path endpoint is disconnected.",
      details: { endpoint: "end", tolerance_m: 1.5 },
    }],
  };

  const parsed = parseMapLayoutValidationV1(asJson(invalidValidation));
  assert.equal(parsed.valid, false);
  assert.deepEqual(parsed.issues[0], invalidValidation.issues[0]);
});

test("map validation v1 rejects a summary that disagrees with issues", () => {
  assert.throws(
    () => parseMapLayoutValidationV1(asJson({
      ...validValidation,
      valid: false,
    })),
    /summary is inconsistent/,
  );
});

test("publication operations parse expected failures without throwing them", () => {
  const failure: MapPublicationOperationV1 = {
    contract_version: 1,
    kind: "campnavi.map-publication-operation",
    ok: false,
    action: "publish",
    canvas_id: "canvas-draft",
    version: 14,
    status: "draft",
    error: {
      code: MAP_PUBLICATION_ERROR_CODES.MAP_TOPOLOGY_FAILED,
      message: "The previous active version was preserved.",
    },
    validation: validValidation,
  };

  const parsed = parseMapPublicationOperationV1(asJson(failure));
  assert.equal(parsed.ok, false);
  if (!parsed.ok) {
    assert.equal(parsed.error.code, "MAP_TOPOLOGY_FAILED");
  }
});

test("publication operations reject unknown stable error codes", () => {
  assert.throws(
    () => parseMapPublicationOperationV1(asJson({
      contract_version: 1,
      kind: "campnavi.map-publication-operation",
      ok: false,
      action: "publish",
      error: { code: "UNKNOWN_FAILURE", message: "Unknown" },
    })),
    /requires a stable error/,
  );
});

test("publication history v1 validates versions and audit result shape", () => {
  const history: MapPublicationHistoryV1 = {
    contract_version: 1,
    kind: "campnavi.map-publication-history",
    versions: [{
      id: "canvas-14",
      version: 14,
      name: "Published campus",
      status: "published",
      is_active: true,
      source_canvas_id: "canvas-13",
      created_by: "admin-user",
      created_at: "2026-08-17T10:00:00.000Z",
      validated_at: "2026-08-17T10:01:00.000Z",
      published_by: "admin-user",
      published_at: "2026-08-17T10:02:00.000Z",
      validation: {
        ...validValidation,
        canvas_id: "canvas-14",
        version: 14,
        status: "published",
      },
      counts: {
        locations: 2,
        pathways: 1,
        facility_buildings: 1,
        restricted_zones: 0,
      },
    }],
    audit: [{
      id: 40,
      action: "activate",
      actor_id: "admin-user",
      source_canvas_id: "canvas-13",
      source_version: 13,
      target_canvas_id: "canvas-14",
      target_version: 14,
      result: "success",
      error_code: null,
      error_message: null,
      details: { via_publish: true },
      created_at: "2026-08-17T10:02:00.000Z",
    }],
  };

  assert.deepEqual(parseMapPublicationHistoryV1(asJson(history)), history);
  assert.throws(
    () => parseMapPublicationHistoryV1(asJson({
      ...history,
      audit: [{
        ...history.audit[0],
        error_code: "SHOULD_BE_NULL",
      }],
    })),
    /invalid audit item/,
  );
});
