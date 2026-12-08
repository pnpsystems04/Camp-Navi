import assert from "node:assert/strict";
import test from "node:test";
import type { Json } from "../../src/contracts/database.types";
import type {
  ActiveMapMetadataV1,
  CivilianActiveMapLayoutV1,
} from "../../src/contracts/mapLayoutV1";
import {
  destinationToLeaflet,
  findCivilianFacilityDestination,
  parseActiveMapMetadataV1,
  parseCivilianActiveMapLayoutV1,
  shouldReuseCivilianLayout,
} from "../../src/lib/mapLayout";

const metadata: ActiveMapMetadataV1 = {
  contract_version: 1,
  kind: "campnavi.active-map-metadata",
  id: "canvas-1",
  version: 12,
  published_at: "2026-08-17T10:00:00.000Z",
  cache_key: "civilian-layout:v1:canvas-1:12:123",
};

const layout: CivilianActiveMapLayoutV1 = {
  contract_version: 1,
  kind: "campnavi.civilian-active-layout",
  id: "canvas-1",
  version: 12,
  name: "Published campus",
  storage_path: "canvas-1/layout.svg",
  published_at: "2026-08-17T10:00:00.000Z",
  cache: {
    key: metadata.cache_key,
    version: 12,
    published_at: metadata.published_at,
    max_age_seconds: 15,
  },
  bounds: {
    south_west: [14.59, 121.03],
    north_east: [14.62, 121.06],
  },
  approved_civilian_gate_id: 100,
  locations: [],
  pathways: [],
  facility_buildings: [],
  destinations: [
    {
      facility_id: 200,
      facility_name: "Public facility",
      facility_code: "PUBLIC",
      entrance_location_id: 201,
      entrance_name: "Public entrance",
      entrance_geojson: {
        type: "Point",
        coordinates: [121.042, 14.6],
      },
    },
  ],
  safety: {
    restricted_areas_enforced: true,
    restricted_area_disclosure: "hidden",
  },
};

function asJson(value: unknown): Json {
  return value as Json;
}

test("versioned active-map metadata is parsed strictly", () => {
  assert.deepEqual(parseActiveMapMetadataV1(asJson(metadata)), metadata);
  assert.equal(parseActiveMapMetadataV1(null), null);
  assert.throws(
    () => parseActiveMapMetadataV1(asJson({ ...metadata, contract_version: 2 })),
    /contract version 1/,
  );
});

test("civilian layout v1 accepts the privacy-safe contract", () => {
  assert.deepEqual(parseCivilianActiveMapLayoutV1(asJson(layout)), layout);
});

test("civilian layout rejects restricted-zone disclosure", () => {
  assert.throws(
    () => parseCivilianActiveMapLayoutV1(asJson({
      ...layout,
      restricted_zones: [{ properties: { name: "Secret zone" } }],
    })),
    /contract version 1/,
  );
});

test("civilian layout rejects malformed entrance coordinates", () => {
  assert.throws(
    () => parseCivilianActiveMapLayoutV1(asJson({
      ...layout,
      destinations: [{
        ...layout.destinations[0],
        entrance_geojson: { type: "Point", coordinates: ["121.0", 14.6] },
      }],
    })),
    /invalid facility entrance/,
  );
});

test("cache reuse requires map ID, version, and cache key to match", () => {
  const cached = { metadata, layout };
  assert.equal(shouldReuseCivilianLayout(metadata, cached), true);
  assert.equal(
    shouldReuseCivilianLayout({ ...metadata, version: 13 }, cached),
    false,
  );
  assert.equal(
    shouldReuseCivilianLayout({ ...metadata, cache_key: "changed" }, cached),
    false,
  );
  assert.equal(shouldReuseCivilianLayout(metadata, null), false);
});

test("facility selection resolves the approved entrance in Leaflet order", () => {
  const destination = findCivilianFacilityDestination(layout, 200);
  assert.ok(destination);
  assert.equal(destination.entrance_location_id, 201);
  assert.deepEqual(destinationToLeaflet(destination), [14.6, 121.042]);
  assert.equal(findCivilianFacilityDestination(layout, 999), null);
});

test("civilian layout preserves operating hours and access level on destinations", () => {
  const layoutWithHours: CivilianActiveMapLayoutV1 = {
    ...layout,
    destinations: [
      {
        ...layout.destinations[0],
        access_level: "public",
        operating_hours: {
          open_time: "08:00",
          close_time: "17:00",
          days: "Mon-Fri",
          timezone: "Asia/Manila",
        },
      },
    ],
  };

  const parsed = parseCivilianActiveMapLayoutV1(asJson(layoutWithHours));
  assert.equal(parsed.destinations[0].access_level, "public");
  assert.equal(parsed.destinations[0].operating_hours?.open_time, "08:00");
  assert.equal(parsed.destinations[0].operating_hours?.close_time, "17:00");
});

