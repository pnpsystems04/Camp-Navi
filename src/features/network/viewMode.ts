import type { NetworkView } from "./types";

export function defaultNetworkView(audience: "builder" | "admin" | "civilian"): NetworkView {
  return audience === "builder" ? "2d" : "satellite";
}

export function networkViewOptions(view: NetworkView) {
  return { satellite: view === "satellite" || view === "satellite-3d", tilted: view === "3d" || view === "satellite-3d" };
}

export function networkViewMode({ satellite, tilted }: { satellite: boolean; tilted: boolean }): NetworkView {
  return satellite ? tilted ? "satellite-3d" : "satellite" : tilted ? "3d" : "2d";
}
