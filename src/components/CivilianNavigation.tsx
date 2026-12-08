import { useMemo } from "react";
import type { LiveSafetyV1 } from "../contracts/liveOperationsV1";
import type { NavigationNetwork } from "../features/network/types";
import { createCrameCampusNetwork } from "../features/network/crameCampusNetwork";
import { CAMP_CRAME_CENTER } from "../data";
import { useDeviceGeolocation } from "../hooks/useDeviceGeolocation";
import { useLiveVisitSession } from "../hooks/useLiveVisitSession";
import { useNavigationNetwork } from "../hooks/useNavigationNetwork";
import { civilianDemoSupabase, typedSupabase } from "../lib/supabase";
import { describeLiveSessionError } from "../features/navigation/liveSessionNotice";
import type { RpcClient } from "../lib/navigationNetwork";
import CivilianNetworkScreen from "./civilian/CivilianNetworkScreen";
import { sendVisitorSos } from "../lib/visitorSos";

export interface CivilianNavigationProps {
  userName?: string;
  gateCode?: string;
  isDemo?: boolean;
  onLogout?: () => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  visitorVisitId?: string;
  initialSession?: { id: string; userId: string; safety: LiveSafetyV1 };
  initialDestinationKey?: string;
  initialDestinationName?: string;
  demoNetwork?: NavigationNetwork | null;
}

/** Civilian controls own the screen; only the visitor presentation of the established map is embedded. */
export default function CivilianNavigation({ userName = "Civilian visitor", gateCode = "GATE_BONI_2", isDemo = false,
  isDarkMode = false, onToggleDarkMode, visitorVisitId, initialSession, initialDestinationKey, initialDestinationName, demoNetwork,
}: CivilianNavigationProps) {
  const isDevelopmentDemo = Boolean(import.meta.env.DEV && isDemo);
  const civilianClient = isDevelopmentDemo ? civilianDemoSupabase : typedSupabase;
  const rpcClient = civilianClient as unknown as RpcClient;
  const authoredNetwork = useNavigationNetwork(!isDevelopmentDemo, rpcClient);
  const preview = useMemo(() => isDevelopmentDemo ? demoNetwork ?? createCrameCampusNetwork() : undefined, [isDevelopmentDemo, demoNetwork]);
  const source = preview ?? authoredNetwork.value?.network;
  const gate = source?.nodes.find((node) => node.id === source.entryNodeId);
  const gatePosition: [number, number] = gate ? [gate.point[1], gate.point[0]] : CAMP_CRAME_CENTER;
  const gps = useDeviceGeolocation({ initialPosition: gatePosition, fallbackPosition: gatePosition });
  const currentCoords = gps.source === "device" || gps.source === "simulated" ? gps.position : gatePosition;
  const { state: liveVisitState, retry: retryLiveSession } = useLiveVisitSession({
    userName, userType: "civilian", gateCode, isDemo: isDevelopmentDemo, position: currentCoords,
    positionSource: gps.source === "device" && (gps.error || gps.status !== "tracking") ? "fallback" : gps.source,
    positionUpdatedAt: gps.lastUpdatedAt, visitorVisitId, initialSession, client: civilianClient,
  });
  const safety = liveVisitState.safety;
  const liveNotice = safety && !safety.is_within_geofence
    ? "You are outside the campus boundary. Ask gate personnel for assistance."
    : safety?.is_in_restricted_zone ? "Return to a marked civilian pathway and follow Gate 2 guidance."
      : liveVisitState.status === "role_blocked" ? liveVisitState.message : null;
  // Session failures render as a dismissible status pill with readable copy, never raw backend codes.
  const sessionNotice = useMemo(() => {
    if (liveVisitState.status === "expired") return { ...describeLiveSessionError("SESSION_EXPIRED"), key: "expired" };
    if (liveVisitState.status === "checked_out") return { ...describeLiveSessionError("SESSION_ENDED"), key: "ended" };
    if (liveVisitState.status !== "error") return null;
    return { ...describeLiveSessionError(liveVisitState.message), key: liveVisitState.message };
  }, [liveVisitState.status, liveVisitState.message]);
  return <>
    <CivilianNetworkScreen draft={preview} live={authoredNetwork} client={rpcClient} demo={isDevelopmentDemo} gateCode={gateCode}
      isDarkMode={isDarkMode} onToggleDarkMode={onToggleDarkMode}
      initialDestinationKey={initialDestinationKey} initialDestinationName={initialDestinationName} liveNotice={liveNotice}
      sessionNotice={sessionNotice} onRetrySession={retryLiveSession}
      onSendSos={!isDevelopmentDemo && visitorVisitId && liveVisitState.sessionId && (liveVisitState.status === "active" || liveVisitState.status === "updating")
        ? () => sendVisitorSos(visitorVisitId) : undefined}
      positionManaged positionError={gps.error} onRequestPosition={() => { void gps.recenter(); }}
      position={gps.source === "device" ? { point: [currentCoords[1], currentCoords[0]], accuracy: gps.accuracy, updatedAt: gps.lastUpdatedAt } : undefined} />

  </>;
}
