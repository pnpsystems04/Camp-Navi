export const SERVICE_ERROR_CODES = {
  NO_ACTIVE_MAP: "NO_ACTIVE_MAP",
  NO_USABLE_NETWORK: "NO_USABLE_NETWORK",
  SNAP_TOO_FAR: "SNAP_TOO_FAR",
  NO_SAFE_SNAP: "NO_SAFE_SNAP",
  NO_SAFE_ROUTE: "NO_SAFE_ROUTE",
  MAP_VERSION_CHANGED: "MAP_VERSION_CHANGED",
  OUTSIDE_ACTIVE_MAP: "OUTSIDE_ACTIVE_MAP",
  FACILITY_NOT_FOUND: "FACILITY_NOT_FOUND",
  NO_ACCESSIBLE_ENTRANCE: "NO_ACCESSIBLE_ENTRANCE",
} as const;

export type ServiceErrorCode =
  (typeof SERVICE_ERROR_CODES)[keyof typeof SERVICE_ERROR_CODES];

export const SERVICE_ERROR_MESSAGES: Record<ServiceErrorCode, string> = {
  NO_ACTIVE_MAP: "No published map is currently active.",
  NO_USABLE_NETWORK: "The active map has no usable pathway network.",
  SNAP_TOO_FAR: "A route endpoint is too far from the pathway network.",
  NO_SAFE_SNAP: "The pathway is nearby, but reaching it would cross a wall or restricted area.",
  NO_SAFE_ROUTE: "No safe route is available between the selected endpoints.",
  MAP_VERSION_CHANGED: "The active map changed while this route was being requested.",
  OUTSIDE_ACTIVE_MAP: "A route endpoint is outside the active map boundary.",
  FACILITY_NOT_FOUND: "The selected facility is not available on the active map.",
  NO_ACCESSIBLE_ENTRANCE: "The selected facility has no approved civilian entrance.",
};

export class CampNaviServiceError extends Error {
  readonly code: ServiceErrorCode;

  constructor(code: ServiceErrorCode, message = SERVICE_ERROR_MESSAGES[code]) {
    super(message);
    this.name = "CampNaviServiceError";
    this.code = code;
  }
}

type ServiceErrorLike = {
  message?: unknown;
  details?: unknown;
  hint?: unknown;
};

const SERVICE_ERROR_CODE_SET = new Set<ServiceErrorCode>(
  Object.values(SERVICE_ERROR_CODES),
);

export function parseServiceErrorCode(error: unknown): ServiceErrorCode | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as ServiceErrorLike;
  const fields = [candidate.message, candidate.details, candidate.hint]
    .filter((value): value is string => typeof value === "string");

  for (const field of fields) {
    for (const token of field.split(/[^A-Z_]+/)) {
      if (SERVICE_ERROR_CODE_SET.has(token as ServiceErrorCode)) {
        return token as ServiceErrorCode;
      }
    }
  }
  return null;
}

export function toServiceError(error: unknown): CampNaviServiceError | null {
  const code = parseServiceErrorCode(error);
  if (!code) return null;

  const candidate = error as ServiceErrorLike;
  const detail =
    typeof candidate.details === "string"
      ? candidate.details
      : SERVICE_ERROR_MESSAGES[code];
  return new CampNaviServiceError(code, detail);
}
