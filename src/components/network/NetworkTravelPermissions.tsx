import type { NetworkEdge, TravelMode } from "../../features/network/types";
import { travelModes } from "../../features/network/travelMode";

export default function NetworkTravelPermissions({ path, onChange }: { path: NetworkEdge; onChange: (path: NetworkEdge) => void }) {
  const modes = travelModes(path);
  function toggle(mode: TravelMode, checked: boolean) {
    const next = checked ? [...modes, mode] : modes.filter(value => value !== mode);
    if (next.length) onChange({ ...path, modes: next, pathType: path.pathType ?? "footway" });
  }
  return <fieldset className="network-form"><legend>Path use</legend>
    <label>Path type<select value={path.pathType ?? "footway"} onChange={event => {
      const pathType = event.currentTarget.value as NonNullable<NetworkEdge["pathType"]>;
      onChange({ ...path, pathType, modes: pathType === "road" ? [...modes] : ["walk"] });
    }}><option value="road">Road / shared road</option><option value="footway">Pedestrian path / sidewalk</option><option value="crossing">Pedestrian crossing</option><option value="steps">Steps</option></select></label>
    <label className="network-check"><input type="checkbox" checked={modes.includes("walk")} disabled={modes.length === 1 && modes.includes("walk")} onChange={event => toggle("walk", event.currentTarget.checked)} />Allow walking</label>
    <label className="network-check"><input type="checkbox" checked={modes.includes("vehicle")} disabled={path.pathType !== "road" || (modes.length === 1 && modes.includes("vehicle"))} onChange={event => toggle("vehicle", event.currentTarget.checked)} />Allow vehicles</label>
    {modes.includes("vehicle") && <label>Vehicle direction<select value={path.vehicleDirection ?? path.direction} onChange={event => onChange({ ...path, vehicleDirection: event.currentTarget.value as NetworkEdge["direction"] })}><option value="both">Both ways</option><option value="forward">Start to end only</option><option value="reverse">End to start only</option></select></label>}
    <p className="network-muted">Uncheck Allow walking on roads civilians cannot walk along. Footpaths, crossings and steps exclude vehicles.</p>
  </fieldset>;
}
