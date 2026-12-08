import type { Json } from "../contracts/database.types";
import {
  DEFAULT_MAP_PRESENTATION_V1,
  MAP_PRESENTATION_LAYERS,
  MAP_PRESENTATION_VERSION,
  type MapPresentationLayer,
  type MapPresentationV1,
  type PublicMapPresentationV1,
} from "../contracts/mapPresentationV1";

/** PostgREST schema-cache or PostgreSQL undefined-function error only. */
export function isMissingPresentationRpc(error: { code?: string } | null): boolean {
  return error?.code === "PGRST202" || error?.code === "42883";
}

export function isDefaultMapPresentationV1(presentation: MapPresentationV1): boolean {
  const layers = presentation.public.layers;
  const defaults = DEFAULT_MAP_PRESENTATION_V1.public.layers;
  return presentation.public.style_token === DEFAULT_MAP_PRESENTATION_V1.public.style_token
    && layers.buildings === defaults.buildings
    && layers.facility_labels === defaults.facility_labels
    && layers.gates === defaults.gates
    && layers.entrances === defaults.entrances
    && layers.pathways === defaults.pathways
    && presentation.public.layer_order.length === DEFAULT_MAP_PRESENTATION_V1.public.layer_order.length
    && presentation.public.layer_order.every(
      (layer, index) => layer === DEFAULT_MAP_PRESENTATION_V1.public.layer_order[index],
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => key in value);
}

function isLayerOrder(value: unknown): value is MapPresentationLayer[] {
  return Array.isArray(value)
    && value.length === MAP_PRESENTATION_LAYERS.length
    && value.every((layer) => typeof layer === "string" && MAP_PRESENTATION_LAYERS.includes(layer as MapPresentationLayer))
    && new Set(value).size === MAP_PRESENTATION_LAYERS.length;
}

type LegacyPublicSettings = Omit<PublicMapPresentationV1["public"], "layer_order"> & {
  layer_order?: MapPresentationLayer[];
};

function isPublicSettings(value: unknown): value is LegacyPublicSettings {
  if (!isRecord(value)) return false;
  const keys = Object.keys(value);
  if (!keys.every((key) => key === "style_token" || key === "layers" || key === "layer_order")
    || !("style_token" in value)
    || !("layers" in value)) return false;
  if (value.style_token !== "standard" && value.style_token !== "high-contrast") return false;
  if (value.layer_order !== undefined && !isLayerOrder(value.layer_order)) return false;
  const layers = value.layers;
  return isRecord(layers)
    && hasOnlyKeys(layers, ["buildings", "facility_labels", "gates", "entrances", "pathways"])
    && typeof layers.buildings === "boolean"
    && typeof layers.facility_labels === "boolean"
    && layers.gates === true
    && layers.entrances === true
    && layers.pathways === true;
}

function normalizePublicSettings(value: LegacyPublicSettings): PublicMapPresentationV1["public"] {
  return {
    style_token: value.style_token,
    layers: { ...value.layers },
    layer_order: [...(value.layer_order ?? DEFAULT_MAP_PRESENTATION_V1.public.layer_order)],
  };
}

export function parsePublicMapPresentationV1(value: Json): PublicMapPresentationV1 {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ["version", "public"])
    || value.version !== MAP_PRESENTATION_VERSION
    || !isPublicSettings(value.public)) {
    throw new Error("Public map presentation is invalid or unsafe.");
  }
  return { version: MAP_PRESENTATION_VERSION, public: normalizePublicSettings(value.public) };
}

export function parseMapPresentationV1(value: Json): MapPresentationV1 {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ["version", "public"])
    || value.version !== MAP_PRESENTATION_VERSION
    || !isPublicSettings(value.public)) {
    throw new Error("Map presentation is invalid or contains an unapproved style or layer setting.");
  }
  return { version: MAP_PRESENTATION_VERSION, public: normalizePublicSettings(value.public) };
}

export function toPublicMapPresentationV1(presentation: MapPresentationV1): PublicMapPresentationV1 {
  const validated = parseMapPresentationV1(presentation as unknown as Json);
  return { version: 1, public: normalizePublicSettings(validated.public) };
}
