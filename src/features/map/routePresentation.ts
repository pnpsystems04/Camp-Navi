import type { MapPresentationV1 } from "../../contracts/mapPresentationV1";

/** App-owned vector style values; independent of a map engine. */
export interface MapPathStyle {
  className?: string;
  color?: string;
  weight?: number;
  opacity?: number;
  dashArray?: string;
  fillColor?: string;
  fillOpacity?: number;
  stroke?: boolean;
  interactive?: boolean;
}

/** App-owned colors shared by the catalog, published map and fallback route. */
export const MAP_ROUTE_COLORS = {
  standard: { light: "#0ea5e9", dark: "#22d3ee" },
  "high-contrast": { light: "#0000ff", dark: "#00ffff" },
} as const;

/** Route priority retained for geographic presentation compatibility. */
export const MAP_ROUTE_PANE_Z_INDEX = 540;

interface MapRoutePresentationOptions {
  styleToken?: MapPresentationV1["public"]["style_token"];
  isDarkMode?: boolean;
  isSatellite?: boolean;
  routeHasRoadblock?: boolean;
}

/** Presentation only: never accepts, calculates or changes route coordinates. */
export function getMapRoutePresentation({
  styleToken = "standard",
  isDarkMode = false,
  isSatellite = false,
  routeHasRoadblock = false,
}: MapRoutePresentationOptions = {}): {
  casing: MapPathStyle;
  line: MapPathStyle;
  label: string;
} {
  const colors = MAP_ROUTE_COLORS[styleToken];
  const darkSurface = isDarkMode || isSatellite;
  return {
    casing: {
      className: "camp-active-route-casing",
      color: darkSurface ? "#0f172a" : "#ffffff",
      weight: 10,
      opacity: 0.94,
      interactive: false,
    },
    line: {
      className: `camp-active-route${routeHasRoadblock ? " camp-active-route--roadblock" : ""}`,
      color: routeHasRoadblock ? "#e11d48" : darkSurface ? colors.dark : colors.light,
      weight: 6,
      opacity: 1,
      dashArray: routeHasRoadblock ? "5 7" : "10 8",
    },
    label: routeHasRoadblock
      ? "Temporary closure intersects this route · do not enter the marked area"
      : "Approved restriction-safe route",
  };
}
