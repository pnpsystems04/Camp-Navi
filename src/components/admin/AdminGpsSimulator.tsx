import { useMemo } from "react";
import type { NavigationNetwork } from "../../features/network/types";
import { builderSimulationContext } from "../../features/navigation/builderSimulation";
import GpsFieldSimulator from "../development/GpsFieldSimulator";

export default function AdminGpsSimulator({
  network,
  loading,
  error,
  onOpenBuilder,
  isDarkMode = false,
}: {
  network: NavigationNetwork | null;
  loading: boolean;
  error: string | null;
  onOpenBuilder?: () => void;
  isDarkMode?: boolean;
}) {
  const context = useMemo(() => (network ? builderSimulationContext(network) : null), [network]);
  if (!context) {
    return (
      <section className="p-6">
        <h1 className="text-lg font-semibold">GPS Simulator</h1>
        <p role="status">
          {error ||
            (loading
              ? "Loading your Map Builder network…"
              : onOpenBuilder
                ? "Load or create your network in Map Builder to simulate its routes."
                : "No published visitor map is available to simulate yet.")}
        </p>
        {onOpenBuilder && (
          <button
            type="button"
            className="mt-4 min-h-11 rounded-xl bg-indigo-700 px-4 text-white"
            onClick={onOpenBuilder}
          >
            Open Map Builder
          </button>
        )}
      </section>
    );
  }
  return <GpsFieldSimulator key={context.replayKey} context={context} onBack={onOpenBuilder} initialDark={isDarkMode} />;
}
