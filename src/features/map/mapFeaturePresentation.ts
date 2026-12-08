import type { MapPresentationV1 } from "../../contracts/mapPresentationV1";
import type { TwoDMapLocationKind } from "./twoDMap";
import { MAP_ROUTE_COLORS, type MapPathStyle } from "./routePresentation";

export type MapPointKind = Exclude<TwoDMapLocationKind, "label">;
type StyleToken = MapPresentationV1["public"]["style_token"];

/** App-owned values only; persisted records select an existing style token. */
export const TWO_D_MAP_STYLES = {
  boundary: { light: "#2563eb", dark: "#38bdf8" },
  building: { light: "#4338ca", dark: "#818cf8", fillLight: "#e0e7ff", fillDark: "#1e293b" },
  pathway: { light: "#2563eb", dark: "#38bdf8" },
  route: MAP_ROUTE_COLORS.standard,
  facility: "#4f46e5", entrance: "#059669", gate: "#047857",
} as const;

export const HIGH_CONTRAST_TWO_D_MAP_STYLES = {
  boundary: { light: "#000000", dark: "#ffffff" },
  building: { light: "#000000", dark: "#ffffff", fillLight: "#ffec00", fillDark: "#172554" },
  pathway: { light: "#111827", dark: "#ffffff" },
  route: MAP_ROUTE_COLORS["high-contrast"],
  facility: "#000000", entrance: "#005c3b", gate: "#004225",
} as const;

/** Selection changes presentation, never footprint coordinates or facility links. */
export function getMapBuildingPresentation({
  styleToken = "standard", isDarkMode = false, isSatellite = false, isSelected = false, isCampusView = false,
}: { styleToken?: StyleToken; isDarkMode?: boolean; isSatellite?: boolean; isSelected?: boolean; isCampusView?: boolean } = {}): MapPathStyle {
  const highContrast = styleToken === "high-contrast";
  const styles = highContrast ? HIGH_CONTRAST_TWO_D_MAP_STYLES : TWO_D_MAP_STYLES;
  const darkSurface = isDarkMode || isSatellite;
  const color = highContrast
    ? darkSurface ? styles.building.dark : styles.building.light
    : isSatellite ? "#38bdf8" : isDarkMode ? styles.building.dark : isCampusView ? "#466787" : styles.building.light;
  const fillColor = highContrast
    ? darkSurface ? styles.building.fillDark : styles.building.fillLight
    : isSatellite ? "#0284c7" : isDarkMode ? styles.building.fillDark : isCampusView ? "#d9e5f0" : styles.building.fillLight;
  return {
    className: `camp-public-building${isSelected ? " camp-public-building--selected" : ""}`,
    color: isSelected ? highContrast ? (darkSurface ? "#ffff00" : "#000000") : darkSurface ? "#fbbf24" : "#b45309" : color,
    fillColor: isSelected && !highContrast ? darkSurface ? "#78350f" : "#fef3c7" : fillColor,
    fillOpacity: isSelected || highContrast ? 1 : isSatellite ? 0.35 : 0.96,
    weight: isSelected ? 5 : 2.5,
    dashArray: isSelected ? "6 3" : undefined,
  };
}

/** Ground stays below artwork (350), public structure (420–500), route (540) and position (600). */
export const CAMPUS_GROUND_PANE_Z_INDEX = 300;
export const CAMPUS_BOUNDARY_PANE_Z_INDEX = 410;
export const MAP_SELECTED_LABEL_PANE_Z_INDEX = 520;

/** Overview declutters text only; selected names and navigation anchors remain available. */
export function shouldShowPermanentMapLabel(zoom: number, selected = false): boolean {
  return selected || zoom >= 17.25;
}

export function getCampusGroundPresentation({ isCampusView = false, isDarkMode = false, isSatellite = false }: {
  isCampusView?: boolean; isDarkMode?: boolean; isSatellite?: boolean;
} = {}): MapPathStyle {
  return {
    className: "camp-campus-ground",
    stroke: false,
    fillColor: isCampusView ? isDarkMode ? "#172638" : "#f6f4ec" : "#0284c7",
    fillOpacity: isCampusView ? 1 : isSatellite ? 0 : isDarkMode ? 0.08 : 0.04,
    interactive: false,
  };
}

const POINT_NAMES: Record<MapPointKind, string> = {
  facility: "Facility", entrance: "Public entrance", gate: "Civilian gate",
};

// Static, app-authored symbols share a 24-unit view box and two-unit strokes.
const POINT_PATHS: Record<MapPointKind, string> = {
  facility: '<path d="M5 21V3h14v18M3 21h18M9 7h1m4 0h1M9 11h1m4 0h1M10 21v-5h4v5"/>',
  entrance: '<path d="M13 3h7v18h-7M3 12h12m-4-4 4 4-4 4"/>',
  gate: '<path d="M3 21V7h4v14M17 21V7h4v14M7 9h10M9 9v12m3-12v12m3-12v12M3 4h4m10 0h4"/>',
};

function escapeMarkup(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
}

export function mapPointAccessibleName(kind: MapPointKind, name: string, code?: string | null, selected = false): string {
  return `${selected ? "Selected destination · " : ""}${POINT_NAMES[kind]} · ${code ? `${code} · ` : ""}${name}`;
}

export interface MapPointIconOptions {
  label?: string;
  selected?: boolean;
  interactive?: boolean;
}

interface MapPointFocusHost {
  readonly ownerDocument: { readonly activeElement: unknown };
  querySelector(selector: "button"): { focus(options: { preventScroll: boolean }): void } | null;
}

/** Refreshing marker contents keeps keyboard focus on the equivalent button. */
export function refreshMapPointIcon<T extends MapPointFocusHost>(oldIcon: T | undefined, renderIcon: () => T): T {
  const oldButton = oldIcon?.querySelector("button");
  const wasFocused = Boolean(oldButton && oldIcon?.ownerDocument.activeElement === oldButton);
  const icon = renderIcon();
  if (wasFocused) icon.querySelector("button")?.focus({ preventScroll: true });
  return icon;
}

/** HTML contains only static SVG and escaped text. No map-provided markup/CSS. */
export function createMapPointIconOptions(kind: MapPointKind, styleToken: StyleToken = "standard", {
  label = POINT_NAMES[kind], selected = false, interactive = false,
}: MapPointIconOptions = {}) {
  const colors = styleToken === "high-contrast" ? HIGH_CONTRAST_TWO_D_MAP_STYLES : TWO_D_MAP_STYLES;
  const name = escapeMarkup(label);
  const symbol = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${POINT_PATHS[kind]}</svg>`;
  const check = selected ? '<span class="camp-2d-point-check" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2"><path d="m2 6 3 3 5-6"/></svg></span>' : "";
  const tag = interactive ? "button" : "span";
  return {
    className: "camp-2d-point-wrap",
    html: `<${tag} class="camp-2d-point-target" ${interactive ? 'type="button"' : 'role="img"'} aria-label="${name}" title="${name}"${selected && interactive ? ' aria-current="location"' : ""}><span class="camp-2d-point camp-2d-point--${kind}" style="background:${colors[kind]}" aria-hidden="true">${symbol}</span>${check}</${tag}>`,
    iconSize: [44, 44] as [number, number],
    iconAnchor: [22, 22] as [number, number],
  };
}
