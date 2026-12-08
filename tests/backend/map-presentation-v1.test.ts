import assert from "node:assert/strict";
import test from "node:test";
import type { Json } from "../../src/contracts/database.types";
import type { CampNaviSupabaseClient } from "../../src/lib/supabase";
import { DEFAULT_MAP_PRESENTATION_V1 } from "../../src/contracts/mapPresentationV1";
import {
  parseMapPresentationV1,
  parsePublicMapPresentationV1,
  toPublicMapPresentationV1,
} from "../../src/lib/mapPresentation";
import {
  clearCivilianLayoutCache,
  fetchActiveMapMetadataV1,
  fetchCivilianActiveMapLayoutV1,
  parseAdminMapLayoutVersionV1,
  parseCivilianActiveMapLayoutV1,
} from "../../src/lib/mapLayout";

const asJson = (value: unknown): Json => value as Json;

const baseLayout = {
  contract_version: 1,
  kind: "campnavi.civilian-active-layout",
  id: "canvas-1",
  version: 7,
  name: "Camp Crame",
  storage_path: "canvas-1/base.png",
  published_at: "2026-10-12T00:00:00Z",
  cache: { key: "canvas-1:7", version: 7, published_at: "2026-10-12T00:00:00Z", max_age_seconds: 15 },
  bounds: { south_west: [14.59, 121.03], north_east: [14.62, 121.06] },
  locations: [], pathways: [], facility_buildings: [], destinations: [],
  safety: { restricted_areas_enforced: true, restricted_area_disclosure: "hidden" },
};

test("presentation accepts only versioned app-owned tokens and safe visibility", () => {
  assert.deepEqual(parseMapPresentationV1(asJson(DEFAULT_MAP_PRESENTATION_V1)), DEFAULT_MAP_PRESENTATION_V1);
  assert.deepEqual(parseMapPresentationV1(asJson({
    ...DEFAULT_MAP_PRESENTATION_V1,
    public: {
      ...DEFAULT_MAP_PRESENTATION_V1.public,
      layer_order: ["buildings", "pathways", "facility_labels", "entrances", "gates"],
    },
  })).public.layer_order, ["buildings", "pathways", "facility_labels", "entrances", "gates"]);
  assert.throws(() => parseMapPresentationV1(asJson({
    ...DEFAULT_MAP_PRESENTATION_V1,
    public: { ...DEFAULT_MAP_PRESENTATION_V1.public, style_token: "<style>unsafe</style>" },
  })), /presentation/i);
  assert.throws(() => parseMapPresentationV1(asJson({
    ...DEFAULT_MAP_PRESENTATION_V1,
    public: { ...DEFAULT_MAP_PRESENTATION_V1.public, layers: { ...DEFAULT_MAP_PRESENTATION_V1.public.layers, gates: false } },
  })), /presentation/i);
  assert.throws(() => parseMapPresentationV1(asJson({
    ...DEFAULT_MAP_PRESENTATION_V1,
    public: { ...DEFAULT_MAP_PRESENTATION_V1.public, layers: { ...DEFAULT_MAP_PRESENTATION_V1.public.layers, custom_html: true } },
  })), /presentation/i);
  assert.throws(() => parseMapPresentationV1(asJson({
    ...DEFAULT_MAP_PRESENTATION_V1,
    public: {
      ...DEFAULT_MAP_PRESENTATION_V1.public,
      layer_order: ["pathways", "buildings", "buildings", "entrances", "gates"],
    },
  })), /presentation/i);
  assert.throws(() => parseMapPresentationV1(asJson({
    ...DEFAULT_MAP_PRESENTATION_V1,
    public: {
      ...DEFAULT_MAP_PRESENTATION_V1.public,
      layer_order: ["pathways", "buildings", "facility_labels", "entrances", "custom"],
    },
  })), /presentation/i);
});

test("legacy presentation payloads receive the safe default layer order", () => {
  const legacy = {
    version: 1,
    public: {
      style_token: "standard",
      layers: DEFAULT_MAP_PRESENTATION_V1.public.layers,
    },
  };

  assert.deepEqual(
    parseMapPresentationV1(asJson(legacy)).public.layer_order,
    DEFAULT_MAP_PRESENTATION_V1.public.layer_order,
  );
});

test("layout readers normalize retained presentation without mutating the payload", () => {
  const legacy = { version: 1, public: { style_token: "standard", layers: DEFAULT_MAP_PRESENTATION_V1.public.layers } };
  const publicInput = { ...baseLayout, presentation: legacy };
  const civilian = parseCivilianActiveMapLayoutV1(asJson(publicInput))!;
  const admin = parseAdminMapLayoutVersionV1(asJson({ ...publicInput,
    kind: "campnavi.admin-map-layout-version", restricted_zones: [] }));
  for (const parsed of [civilian, admin]) {
    assert.deepEqual(parsed.presentation!.public.layer_order, DEFAULT_MAP_PRESENTATION_V1.public.layer_order);
  }
  assert.equal("layer_order" in legacy.public, false, "Parsing must not mutate the immutable read payload.");
});

test("public projection excludes administrator-only presentation", () => {
  const publicPresentation = toPublicMapPresentationV1(DEFAULT_MAP_PRESENTATION_V1);
  assert.deepEqual(Object.keys(publicPresentation).sort(), ["public", "version"]);
  assert.deepEqual(parsePublicMapPresentationV1(asJson(publicPresentation)), publicPresentation);
  assert.throws(() => parsePublicMapPresentationV1(asJson({
    ...DEFAULT_MAP_PRESENTATION_V1,
    admin: { restricted_zone_style: "fill" },
  })), /presentation/i);
});

test("civilian layout accepts only public presentation, admin layout retains full presentation", () => {
  const publicPresentation = toPublicMapPresentationV1(DEFAULT_MAP_PRESENTATION_V1);
  const civilian = parseCivilianActiveMapLayoutV1(asJson({ ...baseLayout, presentation: publicPresentation }));
  assert.deepEqual(civilian?.presentation, publicPresentation);
  assert.throws(() => parseCivilianActiveMapLayoutV1(asJson({
    ...baseLayout, presentation: { ...DEFAULT_MAP_PRESENTATION_V1, admin: { restricted_zone_style: "fill" } },
  })), /presentation/i);

  const admin = parseAdminMapLayoutVersionV1(asJson({
    ...baseLayout,
    kind: "campnavi.admin-map-layout-version",
    restricted_zones: [],
    presentation: DEFAULT_MAP_PRESENTATION_V1,
  }));
  assert.deepEqual(admin.presentation, DEFAULT_MAP_PRESENTATION_V1);
});

test("active-map loading uses the presentation-aware RPC and preserves the version check", async () => {
  clearCivilianLayoutCache();
  const calls: string[] = [];
  const client = {
    rpc: async (name: string) => {
      calls.push(name);
      if (name === "get_active_map_metadata_v1") return {
        data: { contract_version: 1, kind: "campnavi.active-map-metadata", id: "canvas-1", version: 7, published_at: baseLayout.published_at, cache_key: baseLayout.cache.key },
        error: null,
      };
      if (name === "get_active_map_layout_with_presentation_v1") return {
        data: { ...baseLayout, presentation: toPublicMapPresentationV1(DEFAULT_MAP_PRESENTATION_V1) },
        error: null,
      };
      throw new Error(`Unexpected RPC: ${name}`);
    },
  } as unknown as CampNaviSupabaseClient;
  const metadata = await fetchActiveMapMetadataV1(client);
  assert.equal(metadata?.version, 7);
  const layout = await fetchCivilianActiveMapLayoutV1({ force: true, client });
  assert.deepEqual(layout?.presentation, DEFAULT_MAP_PRESENTATION_V1);
  assert.deepEqual(calls, [
    "get_active_map_metadata_v1",
    "get_active_map_metadata_v1",
    "get_active_map_layout_with_presentation_v1",
  ]);
  clearCivilianLayoutCache();
});

test("new client can read an older backend without masking other errors", async () => {
  clearCivilianLayoutCache();
  const calls: string[] = [];
  const client = {
    rpc: async (name: string) => {
      calls.push(name);
      if (name === "get_active_map_metadata_v1") return {
        data: { contract_version: 1, kind: "campnavi.active-map-metadata", id: "canvas-1", version: 7, published_at: baseLayout.published_at, cache_key: baseLayout.cache.key },
        error: null,
      };
      if (name === "get_active_map_layout_with_presentation_v1") return { data: null, error: { code: "PGRST202", message: "RPC not found" } };
      if (name === "get_active_map_layout_v1") return { data: baseLayout, error: null };
      throw new Error(`Unexpected RPC: ${name}`);
    },
  } as unknown as CampNaviSupabaseClient;
  const layout = await fetchCivilianActiveMapLayoutV1({ force: true, client });
  assert.equal(layout?.presentation, undefined);
  assert.deepEqual(calls, [
    "get_active_map_metadata_v1",
    "get_active_map_layout_with_presentation_v1",
    "get_active_map_layout_v1",
  ]);
  clearCivilianLayoutCache();
});
