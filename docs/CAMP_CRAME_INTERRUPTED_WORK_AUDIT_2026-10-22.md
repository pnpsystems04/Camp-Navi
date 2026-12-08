# Interrupted walkway and GPS implementation audit — 22 October 2026

This is a dated technical evidence record. Current implementation priorities and release criteria are in the [delivery plan](PROJECT_DELIVERY_PLAN.md).

## Scope and conclusion

Reviewed the committed walkway/GPS increment between `a65c51db9b6880d06ad4526c5dfc4972953c40d0` and `0c0665fa2ba1fcdf05502ee191b40b99f3af51cd`, the implementation plan, retained source fixture, generated campus network, backup, and affected interfaces. The working tree was clean when this audit began. The interruption left an unfinished browser acceptance paragraph, rather than uncommitted partial source files.

The implementation contains useful working draft authoring and routing, but its completion claims were too broad. It is a source-derived road/path proposal with catalogue access projections. It is not a surveyed, authorized pedestrian network. Camp-Navi's goal remains helping visitors reach approved civilian entrances while preserving visitor management, monitoring, privacy, and restricted-area rules. A mathematically connected graph alone does not meet that goal.

Two independent reviewers checked standards/runtime behavior and specification/source fidelity. Concrete defects were fixed; speculative refactoring was avoided. Concurrent voice and screen-wake edits appeared during the audit. They were preserved and included in the full checks, without treating them as evidence of real-device acceptance.

## Standards and runtime findings

| Finding | Evidence and correction |
|---|---|
| Existing child paths could be overwritten during expansion | The merge looked up the old parent ID instead of an existing generated child ID. Regression tests reproduced lost geometry and lost closure/access settings. Expansion now rejects conflicting child geometry atomically and retains explicit child settings. |
| Deleting the Gate connector made an existing campus draft appear unimported | Detection relied only on one edge. It now also recognizes retained campus source metadata, and repeat expansion is refused without mutating the draft. |
| A moved or unplaced authored record received an unrelated catalogue access point | Expansion retained the authored pin but added the original listing's projected entrance. It now adds that proposal only to compatible source locations or newly enriched inventory records. Existing authored entrances and refusal states remain intact. |
| GPS rerouting repeated completed itinerary stops | The next route request reused every original stop. Rerouting now removes reached intermediate stops using cumulative leg geometry, while retaining the final destination for separate arrival confirmation. Tests cover return stops, zero-length legs, invalid progress, and replacement routes. |
| Return-to-Gate action could exceed the 20-stop contract | The return action is disabled when it would create 21 stops. Existing return stops can still be repositioned. |
| Duplicated RPC validation | Two near-identical invocation/response-validation branches were consolidated. The local draft shortcut and live server routing contract remain separate at the existing boundary. This was a maintenance smell, not proof that routes were previously incorrect. |
| Generator assigned a specific bridge name to every unknown disconnected component | Naming now recognizes the two known source-way IDs and uses a generic connection-review label for any other disconnected source path. Regeneration of the current fixture is unchanged. |
| Gate 2 label could clip above the map | Its bottom anchor disagreed with the placement code's top-anchor offsets. The marker now uses the same top anchor as the other authored labels. Route padding and route geometry are unchanged. |

The four new expansion regressions were observed failing against the old code before the fixes. No additional GPS freshness/state-machine failure was established by this audit. Synthetic tests cannot certify device GPS performance.

## Specification and evidence findings

| Finding | Evidence and correction |
|---|---|
| Missing review metadata could bypass campus publication protection | The old SQL fallback recognized only the original starter connector. Campus expansion renames that edge. A new forward migration recognizes retained source URLs and source-edge prefixes, even after the connector is removed. Public projection withholds unreviewed source content and activation rejects it. Client activation requires server policy version 3 or later. |
| Public map projection omitted required nodes | Unqualified SQL aliases resolved to inner edge/entrance records. A synthetic query reproduced an `a → b` path with only node `a` exported. Explicitly correlated aliases fix the projection. Actual PostGIS checks now require all exported path endpoints and entrance nodes to be present. Earlier checks only established that the edge array was nonempty. |
| Shared listing coordinates acquired misleading facility names | Forty co-located records could be represented as a firing range because of arbitrary representative-name priority. Unfocused shared points now say **Shared listing location (N names)**. Selecting a specific record exposes its full name; all names remain searchable. This does not certify that those offices physically share a building or doorway. |
| Proposal counts sounded like verified building/entrance counts | Builder coverage now says catalogue destinations and identifies fixed source-snapshot counts. Visitor preview identifies proposed access points. Current connectivity remains calculated from the edited draft. |
| Commit descriptions exceeded the evidence | `be057c6` says “surveyed,” although no survey occurred; `9899439` says “A*,” although the client implementation uses Dijkstra. History was preserved. These descriptions should not be cited as technical or field evidence. |
| Browser acceptance paragraph was unfinished | The expansion record now distinguishes historical checks from this audit's fresh browser verification. |

## What the retained source actually supports

| Measurement | Result |
|---|---:|
| Nodes / total segments | 519 / 560 |
| Open proposed segments connected to Gate 2 | 547 |
| Closed segments in two unresolved source features | 13 |
| Interior catalogue records / proposed access associations | 168 / 168 |
| Grouped interior listing locations | 95 |
| Searchable references / outside-perimeter references | 171 / 3 |
| Open segments derived from ways tagged `access=private` | 487 |
| Open segments derived from `footway`, `pedestrian`, `path`, or `steps` | 36 |

The two tag counts describe overlapping source classifications, not counts of verified safe sidewalks. They were calculated by joining each open edge's `sourceUrl` to `https://www.openstreetmap.org/way/${way.id}` in `scripts/fixtures/camp-crame-paths-2026-10-21.json`, then inspecting the retained tags. Private roads remain candidate geometry behind proposal review. The original raw-source coverage test still verifies every eligible source segment inside the configured perimeter without duplicate overlays; it does not establish completeness against every real campus path.

Catalogue positions are public listing references, often shared or approximate. Proposed access points can be about 59 m from those references. The oval inner loop and clipped EDSA footbridge remain closed because no verified physical connection was supplied. The existing perimeter also needs authorized validation.

## Verification on 22 October 2026

- `npm run lint`: passed.
- `npm test`: **355 passed, zero failures**, including concurrent voice/screen-wake changes present at verification.
- `npm run build`: passed. Existing Supabase static/dynamic import and large-chunk warnings remain.
- `git diff --check`: passed; Git reports routine LF/CRLF normalization notices.
- `node --import tsx scripts/verify-navigation-postgis.ts --campus`: passed against a disposable local PostGIS/pgRouting database. Coverage includes all 168 outbound/return calculations, client/server distance parity, missing-review cases with and without Gate connectors, complete public node export, restrictions, release identity, and anonymous access. The disposable database was removed.
- Regeneration remains deterministic: SHA-256 `E8C65D756F981FA30EB58078261A5FBAD7FDEC1B5689B52228C090E65358C943` before and after regeneration.
- The root `camp-crame-navigation.campnavi-network.json` backup parses successfully, matches the proposed factory network, and was preserved without modification.

Browser proof and exact observations are recorded in the updated [campus expansion record](CAMP_CRAME_CAMPUS_PATH_NETWORK_2026-10-21.md).

## Deployment and physical acceptance remain open

Deploy both `20261021050911_navigation_review_and_visibility.sql` and the forward correction `20261021234833_navigation_source_review_guard.sql` through the normal migration workflow before publishing these source-derived drafts. This audit tested them locally; it did not apply hosted migrations, save a hosted workspace, activate a network, or change visitor sessions.

Authorized site personnel still need to establish civilian destinations, physical entrances, pedestrian permission, crossings, restrictions, and the perimeter. Record that evidence, review the exact edited draft, save and test it, then complete actual phone/GPS walking and operational visit checks. The global proposal guard is not a substitute for per-location physical review. The software draft is testable; a complete verified campus walkway release has not been demonstrated.
