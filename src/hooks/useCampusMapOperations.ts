import { useEffect, useState } from "react";
import { buildFacilityCongestionIndex, parseFacilityCongestionPayload, parseRoadblockPayload } from "../features/navigation/civilianOperations";
import type { CampRoadblock, FacilityCongestionInfo } from "../contracts/runtimeOperations";

/** Operational overlays remain separate from the published route graph. */
export function useCampusMapOperations(enabled = true) {
  const [roadblocks, setRoadblocks] = useState<CampRoadblock[]>([]);
  const [congestion, setCongestion] = useState<Record<string, FacilityCongestionInfo>>({});
  const [now, setNow] = useState(Date.now);
  const [roadblockError, setRoadblockError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false, latestRequest = 0;
    const load = async () => {
      const current = ++latestRequest;
      const [facilities, closures] = await Promise.allSettled([
          fetch("/api/public/facility-congestion").then((response) => { if (!response.ok) throw new Error("Congestion unavailable"); return response.json(); }),
          fetch("/api/public/roadblocks", { cache: "no-store" }).then((response) => { if (!response.ok) throw new Error("Closure status unavailable"); return response.json(); }),
      ]);
      if (cancelled || current !== latestRequest) return;
      if (facilities.status === "fulfilled") setCongestion(buildFacilityCongestionIndex(parseFacilityCongestionPayload(facilities.value)));
      if (closures.status === "fulfilled") {
        const parsed = parseRoadblockPayload(closures.value);
        if (Array.isArray(closures.value?.roadblocks) && parsed.length === closures.value.roadblocks.length) {
          setRoadblocks(parsed);
          setRoadblockError(null);
        } else setRoadblockError("Closure status could not be refreshed. Any previously loaded closures remain in effect.");
      } else setRoadblockError("Closure status could not be refreshed. Any previously loaded closures remain in effect.");
      setNow(Date.now());
    };
    void load();
    window.addEventListener("campnavi:roadblocks-changed", load);
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("campnavi-roadblocks") : null;
    if (channel) channel.onmessage = () => void load();
    const poll = window.setInterval(load, 20_000), clock = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => { cancelled = true; channel?.close(); clearInterval(poll); clearInterval(clock); window.removeEventListener("campnavi:roadblocks-changed", load); };
  }, [enabled]);
  return { roadblocks, congestion, now, roadblockError };
}
