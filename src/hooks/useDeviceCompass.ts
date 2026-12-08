import { useCallback, useEffect, useRef, useState } from "react";
import { compassReadingFromEvent, deviceCompassHeading, needsCompassPermissionGesture, requestCompassPermission, smoothCompassHeading, type CompassPermissionSource } from "../features/navigation/deviceCompass";

export interface DeviceCompassState {
  heading: number | null;
  isHeadsUp: boolean;
  isManual: boolean;
  isSupported: boolean;
  status: "off" | "requesting" | "waiting" | "following" | "error";
  error: string | null;
  toggleHeadsUp: () => void;
  resetNorthUp: () => void;
  requestPermission: () => Promise<boolean>;
}

export function useDeviceCompass(options: { autoStart?: boolean } = {}): DeviceCompassState {
  const { autoStart = false } = options;
  const [heading, setHeading] = useState<number | null>(null);
  const [isHeadsUp, setIsHeadsUp] = useState<boolean>(false);
  const [isManual, setIsManual] = useState<boolean>(false);
  const [isSupported, setIsSupported] = useState<boolean>(false);
  const [status, setStatus] = useState<DeviceCompassState["status"]>("off");
  const [error, setError] = useState<string | null>(null);
  const smoothedHeadingRef = useRef<number | null>(null);
  const requestId = useRef(0);
  const enabled = useRef(false);
  const requesting = useRef(false);
  const userDisabledRef = useRef(false);
  const manualRef = useRef(false);
  const permissionGrantedRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const hasOrientation = window.isSecureContext && "DeviceOrientationEvent" in window;
    setIsSupported(hasOrientation);
    return () => { requestId.current++; enabled.current = false; requesting.current = false; };
  }, []);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (typeof window === "undefined" || !window.isSecureContext) return false;

    // iOS 13+ requires explicit permission request via DeviceOrientationEvent.requestPermission
    return requestCompassPermission(window.DeviceOrientationEvent as unknown as CompassPermissionSource | undefined);
  }, []);

  const activateListening = useCallback((manual: boolean) => {
    enabled.current = true;
    manualRef.current = manual;
    smoothedHeadingRef.current = null;
    setIsManual(manual);
    setIsHeadsUp(true);
    setStatus("waiting");
    setError(null);
  }, []);

  useEffect(() => {
    if (!autoStart || !isSupported || typeof window === "undefined") return;
    if (userDisabledRef.current || enabled.current || requesting.current) return;

    const source = window.DeviceOrientationEvent as unknown as CompassPermissionSource | undefined;
    if (!needsCompassPermissionGesture(source)) {
      permissionGrantedRef.current = true;
      activateListening(false);
      return;
    }
    if (permissionGrantedRef.current) {
      activateListening(false);
      return;
    }

    let active = true;
    const cleanup = () => {
      window.removeEventListener("pointerdown", handleFirstGesture, true);
      window.removeEventListener("click", handleFirstGesture, true);
    };
    const handleFirstGesture = () => {
      cleanup();
      if (!active || userDisabledRef.current || enabled.current || requesting.current) return;
      const current = ++requestId.current;
      requesting.current = true;
      void requestPermission().then((granted) => {
        if (!active || current !== requestId.current) return;
        requesting.current = false;
        if (granted) {
          permissionGrantedRef.current = true;
          if (!userDisabledRef.current) activateListening(false);
        }
      });
    };
    window.addEventListener("pointerdown", handleFirstGesture, true);
    window.addEventListener("click", handleFirstGesture, true);
    return () => {
      active = false;
      cleanup();
    };
  }, [autoStart, isSupported, activateListening, requestPermission]);

  useEffect(() => {
    if (!isHeadsUp || typeof window === "undefined") return;

    let lastUpdate = 0;
    // A stationary phone may stop emitting events after its first valid reading.
    const timeout = window.setTimeout(() => {
      enabled.current = false;
      setIsHeadsUp(false);
      setHeading(null);
      if (manualRef.current) {
        setStatus("error");
        setError("Phone direction is unavailable. Allow motion access and try again on your phone.");
      } else {
        setStatus("off");
        setError(null);
      }
      manualRef.current = false;
      setIsManual(false);
    }, 10_000);
    const applyReading = (raw: number | null) => {
      if (!enabled.current || raw === null) return;
      window.clearTimeout(timeout);
      const now = Date.now();
      smoothedHeadingRef.current = smoothCompassHeading(smoothedHeadingRef.current, raw);
      if (now - lastUpdate < 100) return;
      lastUpdate = now;
      setHeading(Math.round(smoothedHeadingRef.current) % 360);
      setStatus("following");
    };
    const handleAbsoluteOrientation = (event: DeviceOrientationEvent) => {
      const screenAngle = window.screen.orientation?.angle ?? window.orientation ?? 0;
      applyReading(deviceCompassHeading(compassReadingFromEvent(event, true), screenAngle));
    };
    const handleOrientation = (event: DeviceOrientationEvent) => {
      const screenAngle = window.screen.orientation?.angle ?? window.orientation ?? 0;
      applyReading(deviceCompassHeading(compassReadingFromEvent(event, false), screenAngle));
    };
    // Listen to both: Android emits deviceorientationabsolute while Safari supplies webkitCompassHeading on deviceorientation.
    window.addEventListener("deviceorientationabsolute", handleAbsoluteOrientation, true);
    window.addEventListener("deviceorientation", handleOrientation, true);

    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("deviceorientationabsolute", handleAbsoluteOrientation, true);
      window.removeEventListener("deviceorientation", handleOrientation, true);
    };
  }, [isHeadsUp]);

  const resetNorthUp = useCallback(() => {
    requestId.current++;
    enabled.current = false;
    requesting.current = false;
    userDisabledRef.current = true;
    manualRef.current = false;
    setIsManual(false);
    setIsHeadsUp(false);
    setHeading(null);
    setStatus("off");
    setError(null);
    smoothedHeadingRef.current = null;
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        requestId.current++;
        enabled.current = false;
        requesting.current = false;
        manualRef.current = false;
        setIsManual(false);
        setIsHeadsUp(false);
        setHeading(null);
        setStatus("off");
        smoothedHeadingRef.current = null;
      } else if (autoStart && isSupported && !userDisabledRef.current && !enabled.current && !requesting.current) {
        const source = window.DeviceOrientationEvent as unknown as CompassPermissionSource | undefined;
        if (!needsCompassPermissionGesture(source) || permissionGrantedRef.current) {
          activateListening(false);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [autoStart, isSupported, activateListening]);

  const toggleHeadsUp = useCallback(async () => {
    if (!enabled.current && !requesting.current) {
      if (!isSupported) {
        setStatus("error");
        setError(window.isSecureContext ? "This device cannot provide a compass direction. Try a phone with motion sensors." : "Phone direction needs a secure connection. Open this site using HTTPS.");
        return;
      }
      userDisabledRef.current = false;
      const current = ++requestId.current;
      requesting.current = true;
      manualRef.current = true;
      setIsManual(true);
      setStatus("requesting");
      setError(null);
      const granted = await requestPermission();
      if (current !== requestId.current) return;
      requesting.current = false;
      if (granted) {
        permissionGrantedRef.current = true;
        activateListening(true);
      } else {
        manualRef.current = false;
        setIsManual(false);
        setStatus("error");
        setError("Motion access was not allowed. Enable it in your browser settings, then try again.");
      }
    } else {
      resetNorthUp();
    }
  }, [isSupported, requestPermission, resetNorthUp, activateListening]);

  return {
    heading,
    isHeadsUp,
    isManual,
    isSupported,
    status,
    error,
    toggleHeadsUp,
    resetNorthUp,
    requestPermission,
  };
}
