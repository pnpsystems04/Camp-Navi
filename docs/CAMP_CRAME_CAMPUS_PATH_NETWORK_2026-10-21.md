# Camp Crame campus-wide path draft - 21 October 2026

This is a dated technical evidence record. Current implementation priorities and release criteria are in the [delivery plan](PROJECT_DELIVERY_PLAN.md).

## Scope and result

The Map Builder now opens with the full mapped campus draft rather than an empty network or the original six-destination seed. It covers the eligible source roads and footways inside the application's existing perimeter. This is software authoring coverage, not a claim that every real sidewalk or doorway has been surveyed.

| Item | Current source-backed draft |
|---|---:|
| Network nodes | 519 |
| Total path segments | 560 |
| Open proposed segments connected to Gate 2 | 547 |
| Closed segments retained in two connection-review gaps | 13 |
| Placed facility / office records | 168 |
| Linked proposed access points | 168 |
| Searchable source references | 171 |
| References outside the configured perimeter | 3 |
| Shared map-location groups for interior records | 95 |
| Disconnected open path fragments | 0 |

All 168 interior references have a proposed path access point with a route from Gate 2 and a return route. The records cover the north, west, center, south, and east of the configured campus: Hospital, NHQ, Cathedral, CSG, FEO, SOSIA, the gym and grandstand, schools, laboratories, service offices, parking, and the other existing interior catalogue entries.

The [generated reference coverage](../src/features/network/crameCampusData.ts) lists every source name, mapped place/entrance ID, and facility-reference-to-access offset. Some names share a source coordinate; that does not certify a shared physical entrance or a distinct building. The largest current reference-to-path offset is about 59 m. The builder displays the selected access point's offset and asks for a physical doorway check. Routes end at the path access proposal rather than drawing straight lines through roofs from road to centroid.

## Source and topology

The retained [source fixture](../scripts/fixtures/camp-crame-paths-2026-10-21.json) contains 146 highway ways with at least one point inside the configured perimeter. It came from the [OpenStreetMap map API](https://www.openstreetmap.org/api/0.6/map?bbox=121.0501,14.6045,121.0567,14.6108), fetched on 21 October 2026. Source way and node IDs remain available, and individual paths retain their source-way links.

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The source and derived road geometry are available under [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). Facility references come from the existing catalogue as a separate input. Nothing was submitted to OpenStreetMap.

The generator:

- Retains the original six-destination seed and its established Gate 2/Hospital proposals.
- Includes every eligible mapped segment with both endpoints inside the configured perimeter, including side paths, loops, spurs, and alternative road corridors.
- Excludes `foot=no`, `access=no`, and highway areas. It keeps source roads marked private as unreviewed candidate geometry behind the global proposal/publication guard.
- Uses shared source node identities for road junctions. Equal coordinates or crossing lines alone do not join different OSM nodes or bridge levels.
- Splits path geometry at proposed access nodes without duplicating overlapping source segments.
- Honors explicit pedestrian one-way tags when present. Vehicle one-way tags alone do not establish walking direction.

Rebuild with `node --import tsx scripts/generate-crame-campus-network.ts`. Repeated regeneration produced an identical SHA-256 file hash during verification. See the [fixture notes](../scripts/fixtures/README.md).

## Deliberate connection gaps and perimeter exclusions

| Feature | Treatment and remaining evidence |
|---|---|
| Oval inner loop | Its 12 source segments have no mapped connection to the main network. They remain visible in red and closed for routing. Verify an actual entrance/crossing before drawing a connector. |
| EDSA footbridge fragment | One clipped source segment remains visible and closed. Its grade-separated geometry and an outside stair route do not establish a campus entrance. |
| Camp Crame Evangelical Church | Retained in the facility reference search; its coordinate is outside the current perimeter. |
| Erks | Retained as a perimeter reference; excluded from authored campus routing. |
| PNP Training Service Building | Retained as a perimeter reference; excluded until its location and boundary relationship are reviewed. |

The grandstand and oval-area facility references still have proposed routes along the connected road network; the isolated inner loop is a separate feature. The builder's **Coverage and connection gaps** section can locate each closed feature for review. No artificial connector was added across a fence, bridge level, or unmapped gap merely to make the graph connected.

## Builder behavior and existing work

- A fresh Map Builder session loads the full proposed draft immediately. This removes the hidden starter-import step that previously left the canvas at zero paths.
- Existing saved drafts remain available through **Resume saved work** or the existing cloud/backup flow. They are not overwritten automatically.
- An older or empty draft can use **Preview full campus network → Add campus paths to draft**. Import is undoable and does not save or activate automatically.
- Expansion preserves custom records, existing entrance approvals, closures, and access settings. Replaced seed segments inherit their prior status. Conflicting moved nodes or edited paths that need new junctions fail atomically with an explanation.
- Selecting an authored facility exposes **Show route from Gate 2**. The existing route tester and visitor preview also support every available draft destination.
- Facility names group shared source locations, use collision-aware placement, and remain searchable individually. Detail nodes appear when zoomed in; the campus overview keeps the path lines readable.
- Review metadata remains proposed. Current connectivity counts reflect edits to the actual draft rather than repeating the original snapshot's count.

No hosted workspace, active visitor map, or visitor session was changed as part of this expansion.

## Verification record

| Check | Result |
|---|---|
| `npm run lint` | Passed. |
| `npm test` | 339 tests passed, zero failures. |
| `npm run build` | Passed. Existing Supabase import/chunk-size warnings remain. |
| Full source-segment coverage | Every eligible source segment inside the configured perimeter is represented, without duplicate overlays. |
| Client round trips | All 168 proposed destinations have outbound and return routes that avoid the 13 closed segments. |
| Local PostGIS/pgRouting | `node --import tsx scripts/verify-navigation-postgis.ts --campus` passed for all 168 round trips, client/server distance parity, review isolation, publication guards, restrictions, and anonymous-access rules. The disposable local database was removed. |
| Deterministic regeneration | Rebuilding the snapshot produced an identical file hash. |

## Browser acceptance and later audit

The 21 October browser checks exercised default draft loading, the 799 m / 38-segment Gate 2 to Camp Crame Elementary School route in 2D, satellite, and 3D, facility-name controls, connection-gap inspection, and the Anti-Cybercrime Group visitor-preview return itinerary. Those were software draft checks, not field or live-visit acceptance.

On 22 October, the interrupted-work audit reopened the running builder, confirmed all 560 segments and 168 catalogue destinations, searched the school, and calculated the same 799 m / 38-segment route. It also exercised the map view controls after correcting proposal wording and shared-location labels. The [audit record](CAMP_CRAME_INTERRUPTED_WORK_AUDIT_2026-10-22.md) documents reproduced defects, fixes, source-confidence limits, 355 passing tests, and the corrected local PostGIS verification. The earlier 339-test result above is retained as a historical result.

## Operational release still pending

Confirm the perimeter, sidewalks, safe crossings, authorized civilian destinations, physical entrances, private-road permissions, and current restrictions with the responsible site personnel. Then record the authorized review, save and test the exact draft, deploy both the review/visibility migration and `20261021234833_navigation_source_review_guard.sql` (server policy 3), and complete real-device walking/visit acceptance before activation. The [earlier acceptance record](CAMP_CRAME_WALKWAY_GPS_ACCEPTANCE_2026-10-21.md) retains the GPS and operational test scope.
