import type { LeafletLatLng } from "../map/coordinates";

export type GeolocationStatus =
  | "idle"
  | "requesting"
  | "tracking"
  | "denied"
  | "timed_out"
  | "unavailable"
  | "error"
  | "simulating";

export interface DeviceGeolocationState {
  position: LeafletLatLng;
  accuracy: number | null;
  lastUpdatedAt: number | null;
  status: GeolocationStatus;
  source: "initial" | "device" | "fallback" | "simulated";
  error: string | null;
}

/** A saved map position must not be re-sent as a new live device observation. */
export function isFreshDeviceObservation(source: DeviceGeolocationState["source"], updatedAt: number | null, now: number): boolean {
  return source === "device" && updatedAt !== null && Number.isFinite(updatedAt)
    && updatedAt <= now + 1000 && now - updatedAt <= 15_000;
}

export type DeviceGeolocationAction =
  | { type: "request" }
  | { type: "device_position"; position: LeafletLatLng; accuracy: number; updatedAt: number }
  | { type: "fallback"; position: LeafletLatLng; status: Exclude<GeolocationStatus, "idle" | "requesting" | "tracking" | "simulating">; message: string; afterFixTime?: number; now?: number }
  | { type: "simulate"; position: LeafletLatLng; updatedAt: number };

export function createInitialGeolocationState(
  position: LeafletLatLng,
): DeviceGeolocationState {
  return {
    position,
    accuracy: null,
    lastUpdatedAt: null,
    status: "idle",
    source: "initial",
    error: null,
  };
}

export function geolocationStateReducer(
  state: DeviceGeolocationState,
  action: DeviceGeolocationAction,
): DeviceGeolocationState {
  switch (action.type) {
    case "request":
      return { ...state, status: "requesting", error: null };
    case "device_position":
      if (!action.position.every(Number.isFinite) || Math.abs(action.position[0]) > 90 || Math.abs(action.position[1]) > 180
        || !Number.isFinite(action.accuracy) || action.accuracy < 0 || !Number.isFinite(action.updatedAt)) return state;
      if (state.source === "device" && state.lastUpdatedAt !== null && action.updatedAt <= state.lastUpdatedAt) {
        if (action.updatedAt === state.lastUpdatedAt && state.status === "requesting" && action.accuracy === state.accuracy
          && action.position[0] === state.position[0] && action.position[1] === state.position[1]) return { ...state, status: "tracking", error: null };
        return state;
      }
      return {
        position: action.position,
        accuracy: action.accuracy,
        lastUpdatedAt: action.updatedAt,
        status: "tracking",
        source: "device",
        error: null,
      };
    case "fallback":
      if (state.source === "device" && state.lastUpdatedAt !== null && (action.status === "timed_out" || action.status === "error")) {
        // An older one-shot request must not undo a newer fresh watch result.
        if (action.afterFixTime !== undefined && action.now !== undefined && state.lastUpdatedAt > action.afterFixTime
          && state.lastUpdatedAt <= action.now + 1000 && action.now - state.lastUpdatedAt <= 15_000) return state;
        return { ...state, status: action.status, error: action.message };
      }
      return {
        position: action.position,
        accuracy: null,
        lastUpdatedAt: state.lastUpdatedAt,
        status: action.status,
        source: "fallback",
        error: action.message,
      };
    case "simulate":
      return {
        position: action.position,
        accuracy: null,
        lastUpdatedAt: action.updatedAt,
        status: "simulating",
        source: "simulated",
        error: null,
      };
  }
}

export function classifyGeolocationError(
  code: number,
): { status: "denied" | "timed_out" | "error"; message: string } {
  if (code === 1) {
    return {
      status: "denied",
      message: "Location permission was denied. Allow location access in your browser, then retry.",
    };
  }
  if (code === 3) {
    return {
      status: "timed_out",
      message: "Your browser did not return a location. Check site and device location access, or try another browser, then retry.",
    };
  }
  return {
    status: "error",
    message: "Current location is unavailable. Check your device location settings and retry.",
  };
}
