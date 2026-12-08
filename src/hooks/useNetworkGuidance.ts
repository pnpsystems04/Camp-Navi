import { useEffect, useState } from "react";
import { advanceNetworkProgress, initialNetworkProgress, locationQuality, type GuidanceMode, type NetworkFix } from "../features/navigation/networkGuidance";
import type { NavigationNetwork, NetworkRoute } from "../features/network/types";

export function useNetworkGuidance(network: NavigationNetwork, route: NetworkRoute | null, fix: NetworkFix | null, enabled: boolean, mode: GuidanceMode = "operational") {
  const [now, setNow] = useState(Date.now);
  const [progress, setProgress] = useState(initialNetworkProgress);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, []);
  useEffect(() => { setProgress((previous) => ({ ...initialNetworkProgress(), lastRerouteAt: previous.lastRerouteAt })); }, [route, enabled, network]);
  useEffect(() => {
    if (route && fix && enabled && document.visibilityState === "visible") setProgress((previous) => advanceNetworkProgress(network, route, fix, previous, Date.now(), mode));
  }, [network, route, fix, enabled, mode]);
  return { progress, quality: locationQuality(fix, now), now };
}
