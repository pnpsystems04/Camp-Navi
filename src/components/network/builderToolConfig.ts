import {
  Building2,
  DoorOpen,
  Eraser,
  GitFork,
  Hand,
  MousePointer2,
  Pentagon,
  Route,
  type LucideIcon,
} from "lucide-react";
import type { NetworkPlace } from "../../features/network/types";

export type BuilderTool =
  | "select"
  | "pan"
  | "place"
  | "entrance"
  | "path"
  | "remove-path"
  | "junction"
  | "footprint"
  | "move"
  | "align";

export interface BuilderToolItem {
  id: BuilderTool;
  label: string;
  ariaLabel: string;
  icon: LucideIcon;
  iconName: string;
  shortcut?: string;
  tone?: "danger";
}

export interface BuilderToolGroup {
  id: "navigate" | "buildings" | "paths";
  label: string;
  items: readonly BuilderToolItem[];
}

/** Ordered tool groups rendered in the Mockup A floating canvas toolbar. */
export const BUILDER_TOOL_GROUPS: readonly BuilderToolGroup[] = [
  {
    id: "navigate",
    label: "Navigate",
    items: [
      { id: "select", label: "Select", ariaLabel: "Select", icon: MousePointer2, iconName: "MousePointer2", shortcut: "V" },
      { id: "pan", label: "Pan", ariaLabel: "Pan", icon: Hand, iconName: "Hand", shortcut: "H" },
    ],
  },
  {
    id: "buildings",
    label: "Buildings",
    items: [
      { id: "place", label: "Building", ariaLabel: "Building", icon: Building2, iconName: "Building2" },
      { id: "entrance", label: "Entrance", ariaLabel: "Entrance", icon: DoorOpen, iconName: "DoorOpen" },
      { id: "footprint", label: "Outline", ariaLabel: "Outline", icon: Pentagon, iconName: "Pentagon" },
    ],
  },
  {
    id: "paths",
    label: "Paths",
    items: [
      { id: "path", label: "Draw", ariaLabel: "Draw path", icon: Route, iconName: "Route" },
      { id: "remove-path", label: "Erase", ariaLabel: "Erase path", icon: Eraser, iconName: "Eraser", tone: "danger" },
      { id: "junction", label: "Junction", ariaLabel: "Junction", icon: GitFork, iconName: "GitFork" },
    ],
  },
];

export const BUILDER_TOOL_DESCRIPTIONS: Record<BuilderTool, string> = {
  select: "Select a building, path, or node. Drag a node to move its connected paths.",
  pan: "Drag to move around Camp Crame.",
  place: "Add a building pin or choose an existing building to move it.",
  entrance: "Mark where visitors enter a building, then connect that entrance to a permitted path.",
  path: "Click along a walkable path. Snap its ends to a node or path, then choose Finish path.",
  "remove-path": "Click one or more path lines to select them together, or drag across paths to erase them in one step.",
  junction: "Junction joins paths at a real crossing so routes can turn between them. Click where paths meet, then test a route. Use only crossings allowed for the selected travel mode.",
  footprint: "Draw the selected building’s outline for its 2D shape and illustrative 3D model. Click at least three corners, then Finish outline. Add its entrance separately.",
  move: "Click the selected node’s new location. Its connected paths will move with it.",
  align: "Click the image’s top-left, top-right, bottom-right, and bottom-left positions on the map.",
};

export interface BuilderStepBadge {
  label: string;
  tone: "neutral" | "active" | "danger";
}

/** Returns the contextual badge label and visual tone for the active builder tool. */
export function getBuilderStepBadge(tool: BuilderTool, selectedPlace?: Pick<NetworkPlace, "point">): BuilderStepBadge {
  switch (tool) {
    case "select":
      return { label: "Select mode", tone: "neutral" };
    case "pan":
      return { label: "Pan mode", tone: "neutral" };
    case "place":
      return { label: "Building", tone: "active" };
    case "entrance":
      return {
        label: !selectedPlace
          ? "Entrance · Step 1/2"
          : !selectedPlace.point
            ? "Entrance · Place first"
            : "Entrance · Step 2/2",
        tone: "active",
      };
    case "footprint":
      return {
        label: !selectedPlace
          ? "Outline · Step 1/2"
          : !selectedPlace.point
            ? "Outline · Place first"
            : "Outline · Step 2/2",
        tone: "active",
      };
    case "path":
      return { label: "Draw path", tone: "active" };
    case "remove-path":
      return { label: "Erase path", tone: "danger" };
    case "junction":
      return { label: "Junction", tone: "active" };
    case "move":
      return { label: "Move node", tone: "active" };
    case "align":
      return { label: "Align plan", tone: "active" };
  }
}
