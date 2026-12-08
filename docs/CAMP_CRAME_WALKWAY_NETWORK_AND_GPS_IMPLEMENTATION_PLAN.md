# Camp Crame walkway, route, and GPS technical record

Updated for the current application: 26 October 2026, Asia/Manila.

This document preserves the technical requirements and implementation evidence of the October 21–22 network work. The [delivery plan](PROJECT_DELIVERY_PLAN.md) is the active roadmap and owns task order and acceptance. [PRODUCT.md](../PRODUCT.md) defines scope.

## Implemented foundation and evidence limits

Source-derived draft authoring, visible routes, device-location handling, structured guidance, progress, optional speech, and controlled rerouting have local implementation and test evidence.

The retained campus proposal contains 519 nodes and 560 segments. Its 547 open candidate segments connect to Gate 2. Thirteen segments in the disconnected oval loop and clipped EDSA footbridge remain closed. There are 168 catalogue access associations at 95 grouped interior listing locations, plus three outside-perimeter references.

These are proposal measurements. They do not establish surveyed sidewalks, physical doors, civilian access permission, approved crossings, or complete real-campus coverage. Shared/approximate catalogue coordinates do not prove that offices share one entrance. An access proposal can be about 59 metres from its listing reference.

The [22 October audit](CAMP_CRAME_INTERRUPTED_WORK_AUDIT_2026-10-22.md) records the measured source classifications, defects repaired, database checks, and limitations. Its local checks did not apply hosted migrations or approve a campus release.

## Geographic data and identity

The network records places, entrances, nodes, shaped edges, access, direction, closure state, and source evidence. Stable IDs connect destination inventory to entrance nodes and route stops.

Internal network coordinates use longitude/latitude. Presentation and visitor-session boundaries that require latitude/longitude convert explicitly. A screenshot or marker label is not geographic evidence.

The source fixture, source IDs, tags, licence, and regeneration command are retained in [scripts/fixtures/README.md](../scripts/fixtures/README.md). Road centreline and private-road geometry remains candidate material behind review.

The explicit expansion workflow preserves authored geometry, identities, entrance associations, closures, and access settings. Conflicting geometry fails atomically. Repeated expansion must not overwrite existing work or depend solely on one gate connector's presence.

## Routing semantics

- Draft tests can use the local solver; live routes use server policy and the published network identity.
- The route solver uses Dijkstra. An older commit described A*, and another described surveyed paths; the audit corrected both claims without rewriting history.
- Routing respects pedestrian direction, access, closed paths, restricted geometry, and approved entrance connections.
- Ordered itineraries retain their final destination and respect the route contract's stop limit. Rerouting removes reached intermediate stops.
- Gate 2 planning works without GPS. A GPS start requires a fresh, confident on-network match and must not silently fall back to the gate.
- Missing, disconnected, restricted, or unavailable destinations produce an honest unavailable-route result.
- Returned geometry, route identity, distance, and legs must match the request.
- Temporary roadblock advisories and routing exclusions are distinct. The current delivery plan includes durable closure state and reliable live exclusion/detour behavior.

A route demonstration must show a continuous gate-to-entrance line, direction cues, endpoints, distance, and Fit route across the supported backgrounds. It must also show the failure state for a blocked or disconnected connection.

## Location and guidance

Raw device fixes retain acquisition time and accuracy. Accepted path matches and displayed progress are separate values. Invalid, stale, out-of-order, simulated, or implausible observations cannot establish physical arrival.

Nearby parallel paths can be ambiguous. Guidance pauses when location is weak, stale, uncertain, off-network, or outside the boundary. Matching must not force a confident location from inadequate observations.

Progress and rerouting use the route's cumulative geometry. Deviation requires the existing confirmation/cooldown guards. Completed stops must not be repeated after rerouting.

Maneuvers carry route offsets and instructions. Speech remains optional, follows accepted route progress, and stops for unusable location or route conflicts. Screen wake behavior follows active guidance. A local route calculation does not establish full offline operational navigation or current closure data.

The signed-in civilian flow shares its existing device watcher and preserves visitor/session ownership, telemetry, alerts, and retention responsibilities. Standalone navigation owns its watcher. Phone-direction alignment changes bearing; it does not establish location.

## Review, publication, and privacy

Unreviewed source content stays outside the operational public projection. Publication requires applicable field/access evidence, reviewer identity/date, the exact cloud save, current validation, and a route test.

The local source-review correction recognizes retained source URLs and edge prefixes even when the original gate connector is absent. Public projection includes required endpoint and entrance nodes while withholding private metadata and restricted geometry.

Source-derived activation requires server policy version 3 or later. The relevant forward migrations are:

- [Navigation review and visibility](../supabase/migrations/20261021050911_navigation_review_and_visibility.sql)
- [Navigation source review guard](../supabase/migrations/20261021234833_navigation_source_review_guard.sql)

They passed isolated local PostGIS checks in the retained evidence. Verify the actual hosted ledger before publication. Review attestations do not replace per-location physical approval.

Keep the known-good active network and its normal recovery procedure available. Do not infer operational readiness from draft preview, a connected graph, a successful build, or a source-derived proposal count.

## Current implementation map

| Responsibility | Current source |
|---|---|
| Administrator authoring/review | [NetworkMapBuilder](../src/components/network/NetworkMapBuilder.tsx) and [NetworkReviewPanel](../src/components/network/NetworkReviewPanel.tsx) |
| Visitor screen and controls | [CivilianNetworkScreen](../src/components/civilian/CivilianNetworkScreen.tsx) and [CivilianNavigationView](../src/components/civilian/CivilianNavigationView.tsx) |
| Shared map presentation | [NetworkMap](../src/components/network/NetworkMap.tsx) |
| Network route/state integration | [useNetworkNavigation](../src/hooks/useNetworkNavigation.ts) and [navigationNetwork](../src/lib/navigationNetwork.ts) |
| GPS guidance | [useNetworkGuidance](../src/hooks/useNetworkGuidance.ts) and [networkGuidance](../src/features/navigation/networkGuidance.ts) |
| Visit ownership | [CivilianNavigation](../src/components/CivilianNavigation.tsx) and [useLiveVisitSession](../src/hooks/useLiveVisitSession.ts) |
| Campus expansion | [crameCampusNetwork](../src/features/network/crameCampusNetwork.ts) |
| Database parity/privacy verification | [verify-navigation-postgis](../scripts/verify-navigation-postgis.ts) |

## Retained evidence and remaining proof

- [Original six-destination acceptance](CAMP_CRAME_WALKWAY_GPS_ACCEPTANCE_2026-10-21.md) records the initial implementation and its limited timing observation.
- [Campus expansion record](CAMP_CRAME_CAMPUS_PATH_NETWORK_2026-10-21.md) records source coverage and visible draft-route checks.
- [Interrupted-work audit](CAMP_CRAME_INTERRUPTED_WORK_AUDIT_2026-10-22.md) records preservation, rerouting, public-node export, source-review, and naming corrections.
- [Facility catalogue](CAMP_CRAME_FACILITY_CATALOGUE_2026-10-21.md) and [research](CAMP_CRAME_FACILITY_RESEARCH_2026-10-21.md) preserve listing provenance and its limits.

The remaining proof covers approved destinations/entrances/paths, hosted policies and public access, current route/recovery behavior, real-phone GPS/compass/gesture checks, the managed visitor lifecycle, and operational handover. Track those outcomes in the delivery plan.
