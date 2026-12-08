import assert from "node:assert/strict";
import test from "node:test";
import {
  CampNaviServiceError,
  SERVICE_ERROR_CODES,
  parseServiceErrorCode,
  toServiceError,
} from "../../src/contracts/serviceErrors";

test("all stable routing service error codes are exported", () => {
  assert.deepEqual(Object.values(SERVICE_ERROR_CODES), [
    "NO_ACTIVE_MAP",
    "NO_USABLE_NETWORK",
    "SNAP_TOO_FAR",
    "NO_SAFE_SNAP",
    "NO_SAFE_ROUTE",
    "MAP_VERSION_CHANGED",
    "OUTSIDE_ACTIVE_MAP",
    "FACILITY_NOT_FOUND",
    "NO_ACCESSIBLE_ENTRANCE",
  ]);
});

test("PostgREST errors map to typed service errors without matching prose", () => {
  const serviceError = toServiceError({
    code: "P0001",
    message: "NO_SAFE_ROUTE",
    details: "No safe route is available between the selected endpoints.",
  });

  assert.equal(serviceError instanceof CampNaviServiceError, true);
  assert.equal(serviceError?.code, "NO_SAFE_ROUTE");
  assert.equal(
    serviceError?.message,
    "No safe route is available between the selected endpoints.",
  );
});

test("unknown database errors do not become stable service errors", () => {
  assert.equal(parseServiceErrorCode({ message: "permission denied" }), null);
  assert.equal(toServiceError(new Error("network unavailable")), null);
});
