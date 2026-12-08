import { useRef } from "react";
import { Box, ChevronDown, Layers, Satellite } from "lucide-react";
import type { NetworkView } from "../../features/network/types";
import { networkViewMode, networkViewOptions } from "../../features/network/viewMode";

export function CivilianViewToggle({ view, onChange }: {
  view: NetworkView; onChange: (view: NetworkView) => void;
}) {
  const satellite = networkViewOptions(view).satellite;
  const action = satellite ? "Switch to 2D map" : "Switch to 3D satellite view";
  return <button type="button" className="civilian-map-action text-xs font-bold" data-map-occlusion data-current-view={satellite ? "3d" : "2d"}
    aria-label={action} title={action} onClick={() => onChange(satellite ? "2d" : "satellite")}>{satellite ? "2D" : "3D"}</button>;
}

export default function NetworkViewPicker({ view, onChange, disabled = false, mapLabel = "Map" }: {
  view: NetworkView; onChange: (view: NetworkView) => void; disabled?: boolean; mapLabel?: string;
}) {
  const options = networkViewOptions(view);
  return <div className="network-views" role="group" aria-label="Map view">
    <button type="button" aria-pressed={!options.satellite} disabled={disabled} onClick={() => onChange(networkViewMode({ ...options, satellite: false }))}><Layers size={16} aria-hidden="true" />{mapLabel}</button>
    <button type="button" aria-pressed={options.satellite} disabled={disabled} onClick={() => onChange(networkViewMode({ ...options, satellite: true }))}><Satellite size={16} aria-hidden="true" />Satellite</button>
    <button type="button" aria-pressed={options.tilted} aria-label="Tilt map" title="Tilt the current background. Building volumes use authored outlines." disabled={disabled} onClick={() => onChange(networkViewMode({ ...options, tilted: !options.tilted }))}><Box size={16} aria-hidden="true" />Tilt</button>
  </div>;
}

export function NetworkMonitorViewPicker({ view, onChange }: {
  view: NetworkView; onChange: (view: NetworkView) => void;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  function close(restoreFocus: boolean) {
    if (disclosure.current) disclosure.current.open = false;
    if (restoreFocus) trigger.current?.focus();
  }

  return <details ref={disclosure} className="network-monitor-view" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) close(false);
  }} onKeyDown={event => {
    if (event.key !== "Escape" || !event.currentTarget.open) return;
    event.preventDefault();
    close(true);
  }}>
    <summary ref={trigger} className="network-button">
      <Layers size={16} aria-hidden="true" />Layers<ChevronDown size={13} aria-hidden="true" />
    </summary>
    <div className="network-header-popover network-monitor-view-popover">
      <NetworkViewPicker view={view} mapLabel="2D" onChange={next => { onChange(next); close(true); }} />
    </div>
  </details>;
}
