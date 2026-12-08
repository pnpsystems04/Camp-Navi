/** Only app-owned rendering tokens may be stored with a published map version. */
export const MAP_PRESENTATION_VERSION = 1 as const;

/** Back-to-front order for public-safe vector layers. */
export const MAP_PRESENTATION_LAYERS = [
  "pathways",
  "buildings",
  "facility_labels",
  "entrances",
  "gates",
] as const;

export type MapPresentationLayer = (typeof MAP_PRESENTATION_LAYERS)[number];

export interface MapPresentationV1 {
  version: typeof MAP_PRESENTATION_VERSION;
  public: {
    style_token: "standard" | "high-contrast";
    layers: {
      buildings: boolean;
      facility_labels: boolean;
      gates: true;
      entrances: true;
      pathways: true;
    };
    /** Every public layer exactly once, ordered from the back of the map to the front. */
    layer_order: MapPresentationLayer[];
  };
}

export type PublicMapPresentationV1 = MapPresentationV1;

export const DEFAULT_MAP_PRESENTATION_V1: MapPresentationV1 = {
  version: 1,
  public: {
    style_token: "standard",
    layers: {
      buildings: true,
      facility_labels: true,
      gates: true,
      entrances: true,
      pathways: true,
    },
    layer_order: [...MAP_PRESENTATION_LAYERS],
  },
};
