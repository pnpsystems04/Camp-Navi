import { Plus } from "lucide-react";
import type { NetworkPlace } from "../../features/network/types";

export type BuildingTool = "place" | "entrance" | "footprint";

export default function NetworkBuildingToolControls({ tool, places, selectedPlace, disabled, onSelect, onAdd, onPlace }: {
  tool: BuildingTool;
  places: readonly NetworkPlace[];
  selectedPlace?: NetworkPlace;
  disabled: boolean;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onPlace: () => void;
}) {
  const needsPlacement = tool !== "place" && selectedPlace && !selectedPlace.point;
  const instruction = !selectedPlace
    ? tool === "place"
      ? "Click an empty map location to add a building, or choose an existing building to move its pin."
      : "Step 1: Choose a building below or click its blue building pin on the map."
    : needsPlacement
      ? `${selectedPlace.name} has no map position. Place this building before adding its entrance or outline.`
      : tool === "place"
        ? `Click the map to ${selectedPlace.point ? "move" : "place"} ${selectedPlace.name}. Edit its name and details in the side panel.`
        : tool === "entrance"
          ? `Step 2: Click the public doorway for ${selectedPlace.name}. Then connect the green entrance node with a path.`
          : `Step 2: Click at least three corners around ${selectedPlace.name}, then Finish outline. The outline draws its 2D shape and illustrative 3D model; add an entrance separately.`;
  return <div className="network-building-tool" role="group" aria-label="Building tool steps">
    <strong className="network-building-step-copy" role="status">{instruction}</strong>
    <label className="network-building-picker"><span className="network-building-picker-label">Building</span>
      <select aria-label="Building for current tool" value={selectedPlace?.id ?? ""} disabled={disabled} onChange={event => onSelect(event.currentTarget.value)}>
        <option value="">{tool === "place" ? "New building / choose existing" : "Choose a building"}</option>
        {places.map(place => <option key={place.id} value={place.id}>{place.name}{place.point ? "" : " · Unplaced"}</option>)}
      </select>
    </label>
    <button className="network-building-add" type="button" disabled={disabled} onClick={onAdd}><Plus size={15} aria-hidden="true" />Add new building</button>
    {needsPlacement && <button className="network-building-place" type="button" disabled={disabled} onClick={onPlace}>Place building first</button>}
  </div>;
}
