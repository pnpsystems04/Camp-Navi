import { Car, Footprints } from "lucide-react";
import type { TravelMode } from "../../features/network/types";

export default function TravelModePicker({ mode, onChange, disabled = false }: {
  mode: TravelMode | null; onChange: (mode: TravelMode) => void; disabled?: boolean;
}) {
  return <div className="network-travel-modes" role="group" aria-label="Travel mode">
    <button type="button" aria-pressed={mode === "walk"} disabled={disabled} onClick={() => onChange("walk")}><Footprints size={17} aria-hidden="true" />Walk</button>
    <button type="button" aria-pressed={mode === "vehicle"} disabled={disabled} onClick={() => onChange("vehicle")}><Car size={17} aria-hidden="true" />Vehicle</button>
  </div>;
}
