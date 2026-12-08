import { Trash2 } from "lucide-react";
import { edgeLength } from "../../features/network/graph";
import type { NetworkEdge } from "../../features/network/types";

export default function NetworkPathControls({ mode, paths, selectedPath, selectedPaths, disabled, onModeChange, onSelectPath, onRemove, onClearSelection }: {
  mode: "draw" | "remove";
  paths: readonly NetworkEdge[];
  selectedPath?: NetworkEdge;
  selectedPaths?: readonly NetworkEdge[];
  disabled: boolean;
  onModeChange: (mode: "draw" | "remove") => void;
  onSelectPath: (id: string) => void;
  onRemove: () => void;
  onClearSelection?: () => void;
}) {
  const chosen = selectedPaths ?? (selectedPath ? [selectedPath] : []);
  const latestPath = chosen.at(-1);
  const totalMeters = chosen.reduce((sum, item) => sum + edgeLength(item.coordinates), 0);
  const statusText = chosen.length === 0
    ? "Click anywhere along a path line to select its whole segment. Click multiple segments to remove them together. Endpoints do not need to be selected."
    : chosen.length === 1
      ? `${chosen[0].name || "Unnamed path"} · ${Math.round(edgeLength(chosen[0].coordinates))} m selected in purple`
      : `${chosen.length} path segments · ${Math.round(totalMeters)} m selected in purple`;

  return <div className="network-path-controls" role="group" aria-label="Path actions">
    <div className="network-path-commands" role="group" aria-label="Path commands">
      <button type="button" aria-pressed={mode === "draw"} disabled={disabled} onClick={() => onModeChange("draw")}>Draw path</button>
      <button type="button" aria-pressed={mode === "remove"} disabled={disabled} onClick={() => onModeChange("remove")}>Remove path</button>
      {mode === "remove" && <button type="button" className="network-path-remove" disabled={disabled || chosen.length === 0} onClick={onRemove}><Trash2 size={15} aria-hidden="true" />{chosen.length > 1 ? `Remove selected paths (${chosen.length})` : "Remove selected path"}</button>}
      {mode === "remove" && chosen.length > 1 && onClearSelection && <button type="button" disabled={disabled} onClick={onClearSelection}>Clear selection</button>}
    </div>
    {mode === "draw" && <span className="network-path-hint">Point, drag, and release to add a path. Or click each bend and choose Finish path. Escape cancels.</span>}
    {mode === "remove" && <>
      <span className="network-path-hint">Click multiple paths to highlight them together, or drag across lines to erase on release. Escape cancels; Undo restores the whole batch.</span>
      <label className="network-existing-path"><span className="network-existing-path-label">Existing path</span>
        <select aria-label="Existing path" disabled={disabled || paths.length === 0} value={latestPath?.id ?? ""} onChange={(event) => onSelectPath(event.currentTarget.value)}>
          <option value="">Choose from {paths.length} network paths</option>
          {paths.map((path, index) => <option key={path.id} value={path.id}>{index + 1}. {path.name || "Unnamed path"} · {Math.round(edgeLength(path.coordinates))} m{path.open ? "" : " · Closed"}</option>)}
        </select>
      </label>
      <span className="network-path-note">Preloaded, saved, and newly drawn network paths can all be removed. Background map roads are reference imagery.</span>
      <span className="network-path-status" role="status">{statusText}</span>
      <span className="network-path-note">{chosen.length > 1 ? "Undo restores removed segments." : "Undo restores a removed segment."}</span>
    </>}
  </div>;
}
