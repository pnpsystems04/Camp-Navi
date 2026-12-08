import { isStaffUser } from "../contracts/staffAccess";
import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import type { LiveCheckoutOperationV1, LiveSafetyV1 } from "../contracts/liveOperationsV1";
import { getHaversineDistance } from "../data";
import type { LeafletLatLng } from "../features/map/coordinates";
import { isFreshDeviceObservation } from "../features/location/geolocationState";
import { checkOutLiveSession, recordLiveLocation } from "../lib/liveOperations";
import { closeVisitorVisit } from "../lib/visitorAccess";
import type { CampNaviSupabaseClient } from "../lib/supabase";

export type LiveVisitState =
  | { status: "checking" | "waiting_gps" | "starting"; message: string; sessionId: null; safety: null }
  | { status: "demo" | "admin_blocked" | "role_blocked" | "error"; message: string; sessionId: null; safety: null }
  | { status: "active" | "updating"; message: string; sessionId: string; safety: LiveSafetyV1 }
  | { status: "checked_out" | "expired"; message: string; sessionId: string | null; safety: LiveSafetyV1 | null };

const initialState: LiveVisitState = {
  status: "checking",
  message: "Checking whether secure live visit tracking is available…",
  sessionId: null,
  safety: null,
};

const LOCATION_HEARTBEAT_MS = 15_000;
const MIN_LOCATION_MOVEMENT_METERS = 5;
const MIN_LOCATION_UPDATE_GAP_MS = 5_000;

export interface LiveSessionSnapshot {
  id: string;
  userId: string;
  safety: LiveSafetyV1;
}

export function createLiveVisitCheckoutController<TState extends {
  status: string;
  message: string;
  sessionId: string | null;
  safety: LiveSafetyV1 | null;
}>({
  getSession,
  clearSession,
  stopTracking,
  getStateStatus,
  setState,
}: {
  getSession: () => LiveSessionSnapshot | null;
  clearSession: () => void;
  stopTracking: () => void;
  getStateStatus: () => string;
  setState: (updater: TState | ((prev: TState) => TState)) => void;
}) {
  let inFlight: Promise<boolean> | null = null;
  let completedOperation: LiveCheckoutOperationV1 | null = null;

  function reset() {
    inFlight = null;
    completedOperation = null;
  }

  function isTrackingBlocked() {
    return inFlight !== null || completedOperation !== null;
  }

  function checkOut({
    authClient,
    initialSession,
    visitorVisitId,
  }: {
    authClient?: CampNaviSupabaseClient;
    initialSession?: LiveSessionSnapshot | null;
    visitorVisitId?: string;
  }): Promise<boolean> {
    if (inFlight) return inFlight;
    const active = getSession();
    if (!active) {
      const status = getStateStatus();
      return Promise.resolve(!initialSession || status === "checked_out" || status === "expired");
    }

    inFlight = (async () => {
      try {
        const operation = completedOperation
          ?? await checkOutLiveSession(active.id, active.userId, "client_exit", authClient);
        if (!completedOperation) {
          completedOperation = operation;
          stopTracking();
        }
        if (visitorVisitId) {
          await closeVisitorVisit(visitorVisitId, active.id, "client_exit", authClient);
        }
        clearSession();
        completedOperation = null;
        setState({
          status: operation.status === "expired" ? "expired" : "checked_out",
          message: "Live visit checked out. Current coordinates were cleared.",
          sessionId: operation.session_id,
          safety: active.safety,
        } as TState);
        return true;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to complete checkout.";
        setState((prev) => {
          if (prev.status === "active" || prev.status === "updating") {
            return { ...prev, message: `Checkout failed: ${message}. You can try checking out again.` };
          }
          return prev;
        });
        return false;
      } finally {
        inFlight = null;
      }
    })();

    return inFlight;
  }

  return { checkOut, isTrackingBlocked, reset };
}

export function useLiveVisitSession({
  userName,
  userType,
  gateCode,
  isDemo = false,
  position,
  positionSource,
  positionUpdatedAt,
  visitorVisitId,
  initialSession,
  client,
}: {
  userName: string;
  userType: "civilian";
  gateCode: string;
  isDemo?: boolean;
  position: LeafletLatLng;
  positionSource: "initial" | "device" | "fallback" | "simulated";
  positionUpdatedAt: number | null;
  visitorVisitId?: string;
  initialSession?: LiveSessionSnapshot;
  client?: CampNaviSupabaseClient;
}) {
  const [state, setState] = useState<LiveVisitState>(initialState);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const authClient = client;
  const sessionRef = useRef<LiveSessionSnapshot | null>(null);
  const adoptedInitialSessionRef = useRef<string | null>(null);
  const updateInFlightRef = useRef(false);
  const lastSentAtRef = useRef(0);
  const lastSentPositionRef = useRef<LeafletLatLng | null>(null);
  const mountedRef = useRef(true);
  const latestPositionRef = useRef({ position, positionSource, positionUpdatedAt });
  const stateStatusRef = useRef(state.status);
  stateStatusRef.current = state.status;
  const checkoutControllerRef = useRef<ReturnType<typeof createLiveVisitCheckoutController<LiveVisitState>> | null>(null);
  if (!checkoutControllerRef.current) {
    checkoutControllerRef.current = createLiveVisitCheckoutController<LiveVisitState>({
      getSession: () => sessionRef.current,
      clearSession: () => {
        sessionRef.current = null;
      },
      stopTracking: () => {
        lastSentAtRef.current = 0;
        lastSentPositionRef.current = null;
        setActiveSessionId(null);
      },
      getStateStatus: () => stateStatusRef.current,
      setState,
    });
  }

  useEffect(() => {
    latestPositionRef.current = { position, positionSource, positionUpdatedAt };
  }, [position, positionSource, positionUpdatedAt]);

  useEffect(() => {
    if (isDemo) { setAuthUser(null); return; }
    mountedRef.current = true;
    let subscription: { unsubscribe: () => void } | null = null;
    void (authClient ? Promise.resolve(authClient) : import("../lib/supabase").then((module) => module.typedSupabase)).then((resolvedClient) => {
      if (!mountedRef.current) return;
      void resolvedClient.auth.getUser().then(({ data }) => {
        if (mountedRef.current) setAuthUser(data.user);
      });
      const { data } = resolvedClient.auth.onAuthStateChange((_event, session) => {
        if (!mountedRef.current) return;
        setAuthUser(session?.user ?? null);
        if (!session) {
          checkoutControllerRef.current?.reset();
          sessionRef.current = null;
          lastSentAtRef.current = 0;
          lastSentPositionRef.current = null;
          setActiveSessionId(null);
        }
      });
      subscription = data.subscription;
    });
    return () => {
      mountedRef.current = false;
      subscription?.unsubscribe();
    };
  }, [authClient, isDemo]);

  useEffect(() => {
    if (isDemo || !authUser || !initialSession || authUser.id !== initialSession.userId || sessionRef.current
      || adoptedInitialSessionRef.current === initialSession.id) return;
    adoptedInitialSessionRef.current = initialSession.id;
    sessionRef.current = initialSession;
    lastSentAtRef.current = Date.now();
    lastSentPositionRef.current = position;
    setActiveSessionId(initialSession.id);
    setState({
      status: "active",
      message: "Secure live visit active · sampled location updates are enabled.",
      sessionId: initialSession.id,
      safety: initialSession.safety,
    });
  }, [authUser, initialSession, isDemo, position]);

  useEffect(() => {
    if (isDemo) {
      setState({ status: "demo", message: "Development preview: no live visit or location is stored.", sessionId: null, safety: null });
      return;
    }
    if (!authUser) {
      setState({
        status: "demo",
        message: isDemo
          ? "Connecting the anonymous demo to the protected admin live feed…"
          : "A civilian account is required for live visitor telemetry.",
        sessionId: null,
        safety: null,
      });
      return;
    }
    if (isStaffUser(authUser)) {
      setState({
        status: "admin_blocked",
        message: "Admin accounts cannot be registered as civilian live visits.",
        sessionId: null,
        safety: null,
      });
      return;
    }
    const configuredRole = authUser.app_metadata?.role;
    if (
      configuredRole !== undefined
      && configuredRole !== null
      && configuredRole !== ""
      && configuredRole !== "civilian"
    ) {
      setState({
        status: "role_blocked",
        message: "This account has an unsupported role. Use a civilian account for visitor navigation.",
        sessionId: null,
        safety: null,
      });
      return;
    }
    if (initialSession) return;
    setState({ status: "error", message: "QR_TOKEN_REQUIRED", sessionId: null, safety: null });
  }, [authUser, initialSession, isDemo]);

  const sendLocationUpdate = useCallback((reason: "movement" | "heartbeat") => {
    const active = sessionRef.current;
    const latest = latestPositionRef.current;
    if (
      !active
      || active.id !== activeSessionId
      || updateInFlightRef.current
      || checkoutControllerRef.current?.isTrackingBlocked()
    ) return;
    const now = Date.now();
    if (!isDemo && !isFreshDeviceObservation(latest.positionSource, latest.positionUpdatedAt, now)) return;
    const movementMeters = lastSentPositionRef.current
      ? getHaversineDistance(lastSentPositionRef.current, latest.position)
      : Number.POSITIVE_INFINITY;
    const movementIsMeaningful = movementMeters >= MIN_LOCATION_MOVEMENT_METERS;
    const heartbeatIsDue = now - lastSentAtRef.current >= LOCATION_HEARTBEAT_MS;
    if (reason === "movement" && !movementIsMeaningful) return;
    if (reason === "heartbeat" && !heartbeatIsDue) return;
    if (now - lastSentAtRef.current < MIN_LOCATION_UPDATE_GAP_MS) return;

    // Filter out impossible movement velocity (teleportation/spoofing > 25 m/s or 90 km/h)
    if (lastSentPositionRef.current && lastSentAtRef.current > 0) {
      const elapsedSeconds = (now - lastSentAtRef.current) / 1000;
      if (elapsedSeconds > 0 && movementMeters / elapsedSeconds > 25) {
        return;
      }
    }

    const sentPosition: LeafletLatLng = [latest.position[0], latest.position[1]];
    updateInFlightRef.current = true;
    lastSentAtRef.current = now;
    setState((current) => current.sessionId
      ? { ...current, status: "updating", message: "Updating your safety position…" }
      : current);

    void recordLiveLocation(
      active.id,
      active.userId,
      sentPosition[0],
      sentPosition[1],
      new Date(latest.positionUpdatedAt ?? now).toISOString(),
      authClient,
    )
      .then((operation) => {
        if (
          !mountedRef.current
          || sessionRef.current?.id !== active.id
          || checkoutControllerRef.current?.isTrackingBlocked()
        ) return;
        if (operation.status !== "active") {
          sessionRef.current = null;
          lastSentPositionRef.current = null;
          setActiveSessionId(null);
          setState({
            status: operation.status === "expired" ? "expired" : "checked_out",
            message: operation.status === "expired" ? "This live visit expired. Check in again at Gate 2." : "This live visit has ended.",
            sessionId: operation.session_id,
            safety: active.safety,
          });
          return;
        }
        lastSentPositionRef.current = sentPosition;
        const safety: LiveSafetyV1 = {
          is_within_geofence: operation.is_within_geofence ?? active.safety.is_within_geofence,
          is_in_restricted_zone: operation.is_in_restricted_zone ?? active.safety.is_in_restricted_zone,
          zone_id: operation.zone_id ?? null,
          map_canvas_id: operation.map_canvas_id ?? active.safety.map_canvas_id,
          map_version: operation.map_version ?? active.safety.map_version,
        };
        sessionRef.current = { ...active, safety };
        setState({
          status: "active",
          message: isDemo ? "Demo live telemetry is current." : "Secure live visit active · location history stores movement events only.",
          sessionId: active.id,
          safety,
        });
      })
      .catch((error: unknown) => {
        if (
          !mountedRef.current
          || sessionRef.current?.id !== active.id
          || checkoutControllerRef.current?.isTrackingBlocked()
        ) return;
        setState({
          status: "active",
          message: error instanceof Error ? `Location update delayed: ${error.message}` : "Location update delayed.",
          sessionId: active.id,
          safety: active.safety,
        });
      })
      .finally(() => { updateInFlightRef.current = false; });
  }, [activeSessionId, authClient, isDemo]);

  useEffect(() => {
    if (!activeSessionId) return;
    sendLocationUpdate("heartbeat");
    const timer = window.setInterval(() => sendLocationUpdate("heartbeat"), LOCATION_HEARTBEAT_MS);
    return () => window.clearInterval(timer);
  }, [activeSessionId, sendLocationUpdate]);

  useEffect(() => {
    if (!activeSessionId || (!isDemo && positionSource !== "device")) return;
    const lastSentPosition = lastSentPositionRef.current;
    if (lastSentPosition && getHaversineDistance(lastSentPosition, position) < MIN_LOCATION_MOVEMENT_METERS) return;
    sendLocationUpdate("movement");
  }, [activeSessionId, isDemo, position, positionSource, sendLocationUpdate]);

  const retry = useCallback(() => {
    // Recovery rechecks the existing visit; it never creates a QR-free session.
    if (initialSession) window.location.reload();
  }, [initialSession]);

  const checkOut = useCallback(
    () => checkoutControllerRef.current!.checkOut({ authClient, initialSession, visitorVisitId }),
    [authClient, initialSession, visitorVisitId],
  );

  return { state, retry, checkOut };
}
