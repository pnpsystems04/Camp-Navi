import { MapPin } from "lucide-react";
import type { ReferenceBuildingLabel } from "../../features/network/referenceBuildingLabels";

export default function ReferenceFacilityList({ facilities, total, selectedId, onLocate }: {
  facilities: readonly ReferenceBuildingLabel[];
  total: number;
  selectedId: string | null;
  onLocate: (facility: ReferenceBuildingLabel) => void;
}) {
  return <section className="network-section network-reference-section" aria-label="Campus facility reference">
    <h3>Find a facility</h3>
    <p className="network-muted">Select a name to find it on the map.</p>
    <p className="network-reference-count" role="status">{facilities.length} of {total} facility and office names</p>
    <div className="network-inventory network-reference-inventory">
      {facilities.length ? facilities.map((facility) => <button key={facility.id} type="button"
        aria-pressed={selectedId === facility.id} onClick={() => onLocate(facility)}>
        <MapPin size={18} aria-hidden="true" /><span><strong>{facility.name}</strong><small>{facility.context === "perimeter" ? "Perimeter reference" : "Locate on map"}</small></span>
      </button>) : <p className="network-muted">No reference facilities match this search.</p>}
    </div>
  </section>;
}
