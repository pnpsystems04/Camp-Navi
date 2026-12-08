import type { Feature, LineString, Point, Polygon } from "geojson";
import type {
  CivilianActiveMapLayoutV1,
  CivilianFacilityPropertiesV1,
  CivilianLocationPropertiesV1,
  CivilianPathwayPropertiesV1,
  MapLayoutBounds,
} from "../../contracts/mapLayoutV1";
import type {
  MapDraftFacilityPropertiesV1,
  MapDraftLayoutV1,
  MapDraftLocationPropertiesV1,
  MapDraftPathwayPropertiesV1,
} from "../../contracts/mapPublicationV1";
import { DEFAULT_MAP_PRESENTATION_V1 } from "../../contracts/mapPresentationV1";
import {
  geoJsonLineToLeaflet,
  geoJsonPointToLeaflet,
  geoJsonPolygonToLeaflet,
  type LeafletLatLng,
} from "./coordinates";

const MAX_MERCATOR_LATITUDE = 85.05112878;

function mercatorY(latitude: number): number {
  const radians = Math.max(
    -MAX_MERCATOR_LATITUDE,
    Math.min(MAX_MERCATOR_LATITUDE, latitude),
  ) * Math.PI / 180;
  return Math.log(Math.tan(Math.PI / 4 + radians / 2));
}

/**
 * Project a geographic point onto the calibrated image overlay.
 * Leaflet's default CRS uses Web Mercator, so latitude must be projected
 * before computing the vertical image position.
 */
export function coordinateToCanvasPoint(
  [latitude, longitude]: LeafletLatLng,
  bounds: MapLayoutBounds,
): { xPercent: number; yPercent: number } {
  const [south, west] = bounds.south_west;
  const [north, east] = bounds.north_east;
  const projectedNorth = mercatorY(north);
  const projectedSouth = mercatorY(south);
  if (
    !Number.isFinite(latitude)
    || !Number.isFinite(longitude)
    || !Number.isFinite(south)
    || !Number.isFinite(west)
    || !Number.isFinite(north)
    || !Number.isFinite(east)
    || east <= west
    || projectedNorth <= projectedSouth
  ) {
    throw new RangeError("The 2D map needs ordered, finite geographic bounds.");
  }
  return {
    xPercent: ((longitude - west) / (east - west)) * 100,
    yPercent: ((projectedNorth - mercatorY(latitude)) / (projectedNorth - projectedSouth)) * 100,
  };
}

export type TwoDMapSource = CivilianActiveMapLayoutV1 | MapDraftLayoutV1;
export type TwoDMapLocationKind = "facility" | "entrance" | "gate" | "label";

export function supportsPublicCanvasPath(path: string): boolean {
  return /\.(png|jpe?g)$/i.test(path);
}

export interface TwoDMapModel {
  bounds: MapLayoutBounds;
  showFacilityLabels: boolean;
  locations: Array<{
    id: string;
    name: string;
    code: string | null;
    kind: TwoDMapLocationKind;
    position: LeafletLatLng;
    facilityId: number | null;
  }>;
  pathways: Array<{ id: string; positions: LeafletLatLng[] }>;
  buildings: Array<{
    id: string;
    name: string;
    code: string | null;
    facilityId: number | null;
    positions: LeafletLatLng[][];
    labelPosition: LeafletLatLng;
  }>;
}

type SourceLocation = Feature<Point, CivilianLocationPropertiesV1 | MapDraftLocationPropertiesV1>;
type SourcePathway = Feature<LineString, CivilianPathwayPropertiesV1 | MapDraftPathwayPropertiesV1>;
type SourceBuilding = Feature<Polygon, CivilianFacilityPropertiesV1 | MapDraftFacilityPropertiesV1>;

function isInsideCanvas(position: LeafletLatLng, bounds: MapLayoutBounds): boolean {
  const { xPercent, yPercent } = coordinateToCanvasPoint(position, bounds);
  return xPercent >= 0 && xPercent <= 100 && yPercent >= 0 && yPercent <= 100;
}

function isCivilianLocation(feature: SourceLocation, draft: boolean): boolean {
  const props = feature.properties;
  const type = props.location_type;
  if (type !== "facility" && type !== "facility_entrance" && type !== "civilian_gate" && type !== "label") return false;
  if (type === "civilian_gate" && !props.is_approved_civilian_gate) return false;
  if (!draft) return true;
  return "is_public" in props && props.is_public === true && props.access_level === "civilian";
}

function isCivilianBuilding(feature: SourceBuilding, draft: boolean): boolean {
  const props = feature.properties;
  if (draft) return "is_public" in props && props.is_public === true && props.access_level === "civilian";
  return props.access_level === undefined || props.access_level === "public";
}

/** Presentation-only projection. Publication validation and routing remain server-owned. */
export function prepareTwoDMap(source: TwoDMapSource): TwoDMapModel {
  const draft = !("kind" in source);
  const locations: SourceLocation[] = source.locations;
  const pathways: SourcePathway[] = source.pathways;
  const buildings: SourceBuilding[] = source.facility_buildings;
  const bounds = source.bounds;
  const layers = source.presentation?.public.layers ?? DEFAULT_MAP_PRESENTATION_V1.public.layers;

  return {
    bounds,
    showFacilityLabels: layers.facility_labels,
    locations: locations.flatMap((feature, index) => {
      if (!isCivilianLocation(feature, draft)) return [];
      const position = geoJsonPointToLeaflet(feature.geometry.coordinates);
      if (!isInsideCanvas(position, bounds)) return [];
      const props = feature.properties;
      if (props.location_type === "label" && !layers.facility_labels) return [];
      const kind: TwoDMapLocationKind = props.location_type === "civilian_gate"
        ? "gate"
        : props.location_type === "facility_entrance"
          ? "entrance"
          : props.location_type === "label" ? "label" : "facility";
      return [{
        id: String(props.id ?? `location-${index}`),
        name: props.name ?? "Unnamed location",
        code: props.code ?? null,
        kind,
        position,
        facilityId: "facility_building_id" in props ? props.facility_building_id ?? null : null,
      }];
    }),
    pathways: pathways.flatMap((feature, index) => {
      const positions = geoJsonLineToLeaflet(feature.geometry.coordinates);
      return positions.length >= 2 && positions.every((position) => isInsideCanvas(position, bounds))
        ? [{ id: String(feature.properties.id ?? `pathway-${index}`), positions }]
        : [];
    }),
    buildings: buildings.flatMap((feature, index) => {
      if (!layers.buildings) return [];
      if (!isCivilianBuilding(feature, draft)) return [];
      const positions = geoJsonPolygonToLeaflet(feature.geometry.coordinates);
      if (!positions.length || !positions.every((ring) => ring.length >= 4 && ring.every((point) => isInsideCanvas(point, bounds)))) return [];
      const props = feature.properties;
      return [{
        id: String(props.id ?? `building-${index}`),
        name: props.name ?? "Public facility",
        code: props.code ?? null,
        facilityId: typeof props.id === "number" && !draft ? props.id : null,
        positions,
        labelPosition: positions[0].reduce(
          (center, point) => [center[0] + point[0] / positions[0].length, center[1] + point[1] / positions[0].length] as LeafletLatLng,
          [0, 0] as LeafletLatLng,
        ),
      }];
    }),
  };
}
