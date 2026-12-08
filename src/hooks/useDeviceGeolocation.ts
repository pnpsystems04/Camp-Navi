import { useCallback, useEffect, useReducer, useRef } from "react";
import type { LeafletLatLng } from "../features/map/coordinates";
import {
  classifyGeolocationError,
  createInitialGeolocationState,
  geolocationStateReducer,
} from "../features/location/geolocationState";

export interface UseDeviceGeolocationOptions {
  initialPosition: LeafletLatLng;
  fallbackPosition?: LeafletLatLng;
  autoStart?: boolean;
  watchOptions?: PositionOptions;
  onDevicePosition?: (position: LeafletLatLng, accuracy: number) => void;
}

const defaultWatchOptions: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 30_000,
  maximumAge: 3_000,
};

export function useDeviceGeolocation({
  initialPosition,
  fallbackPosition = initialPosition,
  autoStart = true,
  watchOptions = defaultWatchOptions,
  onDevicePosition,
}: UseDeviceGeolocationOptions) {
  const [state, dispatch] = useReducer(
    geolocationStateReducer,
    initialPosition,
    createInitialGeolocationState,
  );
  const watchIdRef = useRef<number | null>(null);
  const generationRef = useRef(0);
  const pendingRecenterRef = useRef<Promise<LeafletLatLng | null> | null>(null);
  const lastFixTimeRef = useRef(-Infinity);
  const onDevicePositionRef = useRef(onDevicePosition);
  const fallbackRef = useRef(fallbackPosition);

  useEffect(() => {
    onDevicePositionRef.current = onDevicePosition;
  }, [onDevicePosition]);

  useEffect(() => {
    fallbackRef.current = fallbackPosition;
  }, [fallbackPosition]);

  const applyBrowserError = useCallback((error: GeolocationPositionError, afterFixTime?: number) => {
    const classified = classifyGeolocationError(error.code);
    dispatch({
      type: "fallback",
      position: fallbackRef.current,
      status: classified.status,
      message: classified.message,
      afterFixTime,
      now: Date.now(),
    });
  }, []);

  const stopTracking = useCallback(() => {
    generationRef.current++;
    pendingRecenterRef.current = null;
    if (watchIdRef.current !== null && typeof navigator !== "undefined" && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const startTracking = useCallback(() => {
    stopTracking();
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      dispatch({
        type: "fallback",
        position: fallbackRef.current,
        status: "unavailable",
        message: "This browser does not support location. Open Camp-Navi in a browser with location access.",
      });
      return;
    }

    dispatch({ type: "request" });
    const generation = generationRef.current;
    watchIdRef.current = navigator.geolocation.watchPosition(
      ({ coords, timestamp }) => {
        if (generation !== generationRef.current || !Number.isFinite(timestamp) || timestamp <= lastFixTimeRef.current || timestamp > Date.now() + 1000 || Date.now() - timestamp > 15_000
          || !Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude) || Math.abs(coords.latitude) > 90 || Math.abs(coords.longitude) > 180 || !Number.isFinite(coords.accuracy) || coords.accuracy < 0) return;
        lastFixTimeRef.current = timestamp;
        const position: LeafletLatLng = [coords.latitude, coords.longitude];
        dispatch({ type: "device_position", position, accuracy: coords.accuracy, updatedAt: timestamp });
        onDevicePositionRef.current?.(position, coords.accuracy);
      },
      (error) => { if (generation === generationRef.current) applyBrowserError(error); },
      watchOptions,
    );
  }, [applyBrowserError, stopTracking, watchOptions]);

  const recenter = useCallback((): Promise<LeafletLatLng | null> => {
    if (pendingRecenterRef.current) return pendingRecenterRef.current;
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      const position = fallbackRef.current;
      dispatch({
        type: "fallback",
        position,
        status: "unavailable",
        message: "This browser does not support location. Open Camp-Navi in a browser with location access.",
      });
      return Promise.resolve(null);
    }

    dispatch({ type: "request" });
    const generation = generationRef.current;
    const afterFixTime = lastFixTimeRef.current;
    const request = new Promise<LeafletLatLng | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        ({ coords, timestamp }) => {
          const position: LeafletLatLng = [coords.latitude, coords.longitude];
          if (generation !== generationRef.current || !Number.isFinite(timestamp) || timestamp < lastFixTimeRef.current || timestamp > Date.now() + 1000 || Date.now() - timestamp > 15_000
            || !position.every(Number.isFinite) || Math.abs(coords.latitude) > 90 || Math.abs(coords.longitude) > 180 || !Number.isFinite(coords.accuracy) || coords.accuracy < 0) { resolve(null); return; }
          lastFixTimeRef.current = timestamp;
          dispatch({ type: "device_position", position, accuracy: coords.accuracy, updatedAt: timestamp });
          onDevicePositionRef.current?.(position, coords.accuracy);
          resolve(position);
        },
        (error) => {
          if (generation === generationRef.current) applyBrowserError(error, afterFixTime);
          resolve(null);
        },
        // Acquire an available device estimate first; the high-accuracy watch keeps refining it.
        { ...watchOptions, enableHighAccuracy: Date.now() - afterFixTime <= 15_000 ? watchOptions.enableHighAccuracy : false, maximumAge: 0 },
      );
    });
    const pending = request.finally(() => { if (pendingRecenterRef.current === pending) pendingRecenterRef.current = null; });
    pendingRecenterRef.current = pending;
    return pending;
  }, [applyBrowserError, watchOptions]);

  const setSimulatedPosition = useCallback((position: LeafletLatLng) => {
    dispatch({ type: "simulate", position, updatedAt: Date.now() });
  }, []);

  useEffect(() => {
    if (autoStart) startTracking();
    return stopTracking;
  }, [autoStart, startTracking, stopTracking]);

  return {
    ...state,
    startTracking,
    stopTracking,
    recenter,
    setSimulatedPosition,
  };
}
