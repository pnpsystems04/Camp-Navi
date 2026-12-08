# Cycle 3 published-map compatibility plan

## Decision

The versioned GIS tables are the new navigation source of truth:

- `map_canvases`
- `locations`
- `facility_buildings`
- `pathways`
- `restricted_zones`

The browser contract is `get_active_map_layout_v1()` through
`src/lib/mapLayout.ts`. New civilian code must not query the legacy
`departments`, `gates`, or `restricted_areas` tables directly.

## Expand phase implemented in Cycle 3

- Added versioned civilian and administrator layout DTOs.
- Added lightweight active-version metadata and cache keys.
- Added a same-canvas building-to-entrance relationship.
- Added one approved civilian gate per canvas.
- Added facility-ID routing through an approved public/civilian entrance.
- Backfilled the current `GATE_BONI_2` location as the approved civilian gate.
- Kept the old `get_active_map_layout()` and `get_map_layout_version()` names as
  compatibility wrappers around the safe versioned DTOs.
- Marked legacy tables as deprecated with database comments.
- Removed anonymous access to both restricted-zone sources.

No facility entrance was inferred from a centroid or nearby point. Existing
published buildings remain visible when public/civilian, but they are omitted
from `destinations` until an administrator explicitly links and republishes a
primary civilian entrance.

## Consumer migration

DEV-1 should migrate in this order:

1. Load `fetchCivilianActiveMapLayoutV1()` once at the navigation boundary.
2. Share that payload between map rendering and search.
3. Search `destinations` by `facility_id`; do not select by name or centroid.
4. Route with `fetchSafeRouteToFacility(start, facilityId)`.
5. Render only the DTO's `locations`, `facility_buildings`, and approved gate.
6. Remove direct use of `CAMP_DEPARTMENTS`, `CAMP_GATES`, and
   `RESTRICTED_ZONES` after production map data has complete entrance links.

The static data may remain as a visibly labelled demo fallback during this
consumer phase. It must not silently override a non-null published DTO.

## Restricted-area disclosure

Cycle 3 uses the conservative policy `hidden`:

- civilian DTOs contain no restricted names, descriptions, or polygons;
- anonymous table access is revoked;
- database routing still excludes every active restricted polygon;
- admin DTOs retain the full restricted metadata.

The integrator/project owner may later choose a generic warning or visible
polygon policy. That decision requires a new contract version rather than
adding sensitive fields to DTO version 1.

## Contract phase-out

After DEV-1 has shipped the versioned provider and staging confirms there are
no legacy consumers:

1. remove the demo fallback from the active navigation flow;
2. stop reading `/api/config` for map search/routing;
3. make `departments` and `gates` server/admin-only or archive them;
4. retain a data export for audit/rollback;
5. remove compatibility RPCs only in a later breaking migration.

Do not drop or rewrite legacy tables in the first release of the replacement.

## Rollback

Application rollback can continue calling the compatibility RPCs. If the
Cycle 3 migration itself must be compensated, restore the previous RLS/grants
and RPC definitions with a new forward migration. Do not drop the new columns
while any published version or client may contain entrance relationships.
