import assert from "node:assert/strict";
import test from "node:test";
import type { Json } from "../../src/contracts/database.types";
import { parseAdminMapLayoutVersionV1, parseCivilianActiveMapLayoutV1 } from "../../src/lib/mapLayout";
import { campusAlignmentBounds } from "../../src/features/map/campusGeoreference";

const alignment = { version: 1 as const, canvasW: 900, canvasH: 680,
  georef: { anchor: { lat: 14.61, lng: 121.05 }, metersPerUnit: 0.5, bearingDeg: 30 } };

test("published layout reads reject invalid alignment", () => {
  const invalid = { ...alignment, georef: { ...alignment.georef, metersPerUnit: 0 } };
  assert.throws(() => parseAdminMapLayoutVersionV1({ contract_version: 1, kind: "campnavi.admin-map-layout-version",
    id: "map", version: 2, locations: [], pathways: [], facility_buildings: [], restricted_zones: [], alignment: invalid,
  } as unknown as Json), /alignment/i);
});

test("civilian alignment accepts calibration but rejects geometry concealed inside it", () => {
  const publicLayout = {
    contract_version: 1, kind: "campnavi.civilian-active-layout", id: "map", version: 2,
    name: "Camp", storage_path: "test/base.png", cache: { key: "map:2", version: 2 },
    bounds: campusAlignmentBounds(alignment), locations: [], pathways: [], facility_buildings: [], destinations: [],
    safety: { restricted_areas_enforced: true, restricted_area_disclosure: "hidden" }, alignment,
  };
  assert.deepEqual(parseCivilianActiveMapLayoutV1(publicLayout as unknown as Json)?.alignment, alignment);
  assert.throws(() => parseCivilianActiveMapLayoutV1({ ...publicLayout,
    alignment: { ...alignment, private_floor_plan: {} },
  } as unknown as Json), /alignment/i);
});
