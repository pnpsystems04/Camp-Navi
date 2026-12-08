import { CircleHelp } from "lucide-react";
import { LIVE_REPORTED_MOVEMENT_METERS, LIVE_REPORTED_MOVEMENT_SECONDS, LIVE_STATIONARY_RADIUS_METERS, LIVE_STATIONARY_SECONDS } from "../../contracts/liveTiming";
import type { VisitorMovementCounts, VisitorMovementFilter } from "../../features/live/visitorMovement";

export default function VisitorMovementFilter({ value, counts, ready, onChange }: {
  value: VisitorMovementFilter;
  counts: VisitorMovementCounts;
  ready: boolean;
  onChange: (value: VisitorMovementFilter) => void;
}) {
  const options = [
    { value: "all", label: "All visitors", count: counts.all },
    { value: "moving", label: "Moving", count: counts.moving },
    { value: "stationary", label: "Stationary", count: counts.stationary },
  ] as const;
  const note = !ready ? "Movement status unavailable" : counts.unknown ? `${counts.unknown} unclassified · roster only` : null;
  return <div className="admin-visitor-motion">
    <div className="admin-visitor-motion-options" role="group" aria-label="Filter visitor roster by reported movement">
      {options.map(option => <button key={option.value} type="button" disabled={!ready} aria-pressed={value === option.value}
        onClick={() => onChange(option.value)}><span>{option.label}</span><strong>{ready ? option.count : "—"}</strong></button>)}
    </div>
    <div className="admin-visitor-motion-note" data-empty={note === null ? "true" : undefined}>
      {note && <span>{note}</span>}
      <details>
        <summary aria-label="How visitor movement is estimated"><CircleHelp size={14} aria-hidden="true" /></summary>
        <p>Moving means a reported position changed by more than {LIVE_REPORTED_MOVEMENT_METERS} metres within the last {LIVE_REPORTED_MOVEMENT_SECONDS} seconds. GPS drift can affect this estimate. Stationary requires GPS reports within {LIVE_STATIONARY_RADIUS_METERS} metres for at least {LIVE_STATIONARY_SECONDS / 60} minutes. Visitors without enough evidence are unclassified. The map continues to show all live visitors.</p>
      </details>
    </div>
  </div>;
}
