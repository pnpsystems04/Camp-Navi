import assert from "node:assert/strict";
import test from "node:test";
import type { CampRoadblock } from "../../contracts/runtimeOperations";
import {
  buildFacilityCongestionIndex,
  buildRoadblockAdvisory,
  isRoadblockActiveAt,
  parseFacilityCongestionPayload,
  parseRoadblockPayload,
  routeIntersectsRoadblock,
} from "./civilianOperations";

const NOW = Date.parse("2026-10-13T04:00:00.000Z");

function roadblock(overrides: Partial<CampRoadblock> = {}): CampRoadblock {
  return {
    id: "roadblock-1",
    title: "Temporary crossing closure",
    reason: "maintenance",
    locationName: "Central Avenue",
    description: "Follow posted marshal instructions.",
    center: [14.605, 121.0501],
    radiusMeters: 20,
    isActive: true,
    startsAt: "2026-10-13T03:00:00.000Z",
    expiresAt: "2026-10-13T05:00:00.000Z",
    ...overrides,
  };
}

test("roadblocks are active only inside their declared operating window", () => {
  assert.equal(isRoadblockActiveAt(roadblock(), NOW), true);
  assert.equal(isRoadblockActiveAt(roadblock({ isActive: false }), NOW), false);
  assert.equal(isRoadblockActiveAt(roadblock({ startsAt: "2026-10-13T04:30:00.000Z" }), NOW), false);
  assert.equal(isRoadblockActiveAt(roadblock({ expiresAt: "2026-10-13T03:30:00.000Z" }), NOW), false);
  assert.equal(isRoadblockActiveAt(roadblock({ expiresAt: "not-a-date" }), NOW), false);
});

test("route intersection is based on the visible route geometry and closure radius", () => {
  const route: [number, number][] = [
    [14.6, 121.05],
    [14.61, 121.05],
  ];

  assert.equal(routeIntersectsRoadblock(route, roadblock()), true);
  assert.equal(routeIntersectsRoadblock(route, roadblock({ center: [14.605, 121.055] })), false);
  assert.equal(routeIntersectsRoadblock([], roadblock()), false);
});

test("roadblock advisories distinguish route conflicts from campus-wide notices", () => {
  const route: [number, number][] = [
    [14.6, 121.05],
    [14.61, 121.05],
  ];
  const routeConflict = buildRoadblockAdvisory([
    roadblock(),
    roadblock({ id: "roadblock-2", center: [14.605, 121.055] }),
  ], route, NOW);

  assert.equal(routeConflict.kind, "route_conflict");
  assert.deepEqual(routeConflict.routeRoadblocks.map((item) => item.id), ["roadblock-1"]);
  assert.match(routeConflict.message ?? "", /crosses a temporary closure/i);
  assert.doesNotMatch(routeConflict.message ?? "", /diverts around/i);

  const campusNotice = buildRoadblockAdvisory([roadblock()], [], NOW);
  assert.equal(campusNotice.kind, "campus_advisory");
  assert.match(campusNotice.message ?? "", /marked on the map/i);
});

test("public operations payloads reject malformed map and congestion records", () => {
  const roadblocks = parseRoadblockPayload({
    roadblocks: [
      roadblock(),
      roadblock({ id: "bad-center", center: [Number.NaN, 121.05] }),
      roadblock({ id: "bad-radius", radiusMeters: -1 }),
    ],
  });
  assert.deepEqual(roadblocks.map((item) => item.id), ["roadblock-1"]);

  const facilities = parseFacilityCongestionPayload({
    facilities: [
      {
        facilityId: 101,
        name: "One-Stop Shop",
        code: "OSS",
        activeCount: 12,
        level: "moderate",
        label: "Moderate Queue",
        estimatedWaitMinutes: 17,
      },
      {
        name: "Bad facility",
        code: "BAD",
        activeCount: -4,
        level: "unknown",
        label: "Unknown",
        estimatedWaitMinutes: -1,
      },
    ],
  });
  assert.equal(facilities.length, 1);
  const index = buildFacilityCongestionIndex(facilities);
  assert.equal(index.oss, facilities[0]);
  assert.equal(index["one-stop shop"], facilities[0]);
});
