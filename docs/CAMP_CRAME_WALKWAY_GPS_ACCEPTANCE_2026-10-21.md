# Camp Crame walkway and GPS implementation acceptance - 21 October 2026

This is a dated technical evidence record. Current implementation priorities and release criteria are in the [delivery plan](PROJECT_DELIVERY_PLAN.md).

**Later expansion:** The six-destination implementation below is retained as the original acceptance record. The [campus-wide expansion](CAMP_CRAME_CAMPUS_PATH_NETWORK_2026-10-21.md) now supplies 560 mapped segments and 168 proposed facility access points, with updated verification and explicit connection gaps.

**Scope:** Software implementation of the [walkway, visible-route, and GPS plan](CAMP_CRAME_WALKWAY_NETWORK_AND_GPS_IMPLEMENTATION_PLAN.md). This record distinguishes local software checks from hosted deployment and physical field acceptance.

## Delivered software

- An explicit starter preview adds 86 nodes, 85 proposed path segments, and six facility access proposals while preserving current work. Undo restores the previous draft; redo restores the starter.
- Initial destinations: NHQ, CSG, Saint Joseph Pro-Cathedral, Hospital, FEO, and SOSIA. Existing aliases remain searchable. Other catalogue references remain separate from navigable destinations.
- OpenStreetMap road and footway geometry supplies candidate corridors. The snapshot is limited to the connections needed by those six destinations.
- Proposed drafts remain excluded from the public projection. Administrative review records include evidence, reviewer identity, and date; later edits invalidate review.
- Publication requires field review where applicable, the current cloud save, a route test, validation, and the server policy version. There is no automatic activation.
- Routes have contrasting casing, directional arrows, start/entrance symbols, and Fit route. Completed progress uses a separate line treatment.
- Map geometry, route/progress, and device position have separate sources. Position-only updates do not rebuild the network and facility labels.
- Standalone navigation owns its device watcher. The signed-in visitor flow shares its existing watcher and retains the existing session, telemetry, alerts, and retention owners.
- Fixes retain acquisition time. Invalid, stale, out-of-order, simulated, and implausible observations cannot establish a real arrival.
- Raw location, accuracy, and accepted path matches remain separate. Nearby parallel paths can produce an uncertain state instead of an arbitrary match.
- Structured maneuvers carry geometry and route offsets. Progress is monotonic within the expected route neighborhood; deviation requires sustained observations and a reroute cooldown.
- Guidance pauses for weak, stale, ambiguous, off-network, or outside states. Gate 2 is an explicit alternative rather than a silent replacement for GPS.
- Voice is optional and uses the existing deduplication/reset manager. Planned Gate 2 directions do not announce a physical arrival.
- Live routes use the current server policy; local draft route tests remain available independently of live-route network latency.

## Source and content limitations

Source geometry was fetched on 21 October 2026 from the [OpenStreetMap map API](https://www.openstreetmap.org/api/0.6/map?bbox=121.0501,14.6045,121.0567,14.6108). Individual source way links remain in the starter data. Credit belongs to [OpenStreetMap contributors under ODbL](https://www.openstreetmap.org/copyright); attribution remains visible in satellite view as well as street view.

Some source roads are tagged private. Those tags do not establish civilian walking permission. Starter geometry is a proposal and stays behind the field-review/publication boundary.

The Hospital proposal uses the mapped [hospital entrance node](https://www.openstreetmap.org/node/2088373757), with a proposed connector to the candidate corridor. That source does not replace a current field check. The other five access points are proposed nearest-path connections from the existing facility references; they are not claims that a physical door exists at those coordinates. Their names explicitly request doorway verification.

No physical survey, approved site register, real-device walk, or operational publication was performed during this implementation.

## Automated verification

| Check | Result |
|---|---|
| `npm run lint` | Passed. |
| `npm test` | 331 tests passed, zero failures. Backend HTTP tests ran with localhost access. |
| `npm run build` | Passed. Existing mixed static/dynamic Supabase import and large-chunk warnings remain. |
| `git diff --check` | Passed; Git reports LF/CRLF normalization notices for existing working files. |
| Focused route/GPS tests | Covered six starter round trips, import isolation, review invalidation, restricted geometry, interior-vertex projection, quality/freshness, parallel paths, small movements, loops, arrival, and reroute cooldown. |
| `node --import tsx scripts/verify-navigation-postgis.ts` | Passed against actual local PostGIS/pgRouting in a disposable database. Fixtures rolled back and the temporary database was removed. |

The PostGIS check applies the four existing navigation migrations and the new forward migration in isolation. It checks route parity for all six destinations and return legs, GPS projection at an interior polyline vertex, proposal isolation, activation/version guards, private metadata removal, anonymous public access, and both draft and active operational restriction filtering. It never connects to a hosted project.

## Browser verification

Browser: Brave, running the development app at `http://localhost:5174/`.

| Scenario | Observation |
|---|---|
| Starter preview | Accessible application dialog describes proposals, existing-work preservation, and publication limits. |
| Starter import | Footer changes from zero paths to six placed facilities, 85 paths, and six access points. |
| Undo/redo | Undo restored `0 buildings / 0 paths / 0 entrances`; redo restored `6 / 85 / 6`. |
| Gate 2 to Hospital | Visible proposed route of approximately 183 m with arrows, endpoint markers, and Fit route. |
| Gate 2 to FEO | Visible proposed route of approximately 628 m over satellite imagery. |
| View switching | The selected route remained visible in 2D, satellite, and pitched 3D. The 3D renderer uses camera pitch/building extrusions, not an elevation terrain source. |
| Visitor preview | Six proposed destinations are selectable; structured walking directions appear with the map route. The FEO return leg produced approximately 1,256 m total. |
| Publication guard | Make available to visitors remained disabled for the unreviewed, unsaved starter. No publish action was attempted. |
| Responsive layout | Requested viewport sizes 360x800 and 1280x900 were checked. Browser zoom produced CSS widths 327 and 1164 respectively; document scroll width matched client width, with no horizontal overflow. |
| Browser logs | No errors or warnings were captured during the route-view checks. |

Screenshot evidence is saved with this Codex task as `walkway-route-2d.png`, `walkway-route-3d.png`, `walkway-route-satellite.png`, `walkway-feo-satellite.png`, `walkway-route-desktop.png`, `walkway-visitor-preview.png`, and `walkway-final-visitor-preview.png`. Screenshots demonstrate proposed draft behavior, not operational approval.

## Limited solver timing observation

Environment: Windows desktop, Node v25.2.1. After 20 warm-up samples, 100 timed samples each calculated the six initial draft routes over the 86-node/85-edge graph. Median elapsed time per six-route sample was 0.230 ms; p95 was 0.341 ms.

This observation excludes map rendering, DOM labels, GPS acquisition, server calls, and network I/O. It is not a mobile performance guarantee or a claim about end-to-end navigation latency.

## Hosted deployment and operational acceptance still pending

1. Review and apply [the forward migration](../supabase/migrations/20261021050911_navigation_review_and_visibility.sql) to the intended hosted environment. The local verification does not prove hosted migration state or hosted advisory results.
2. Confirm the current perimeter, civilian Gate 2 position, pedestrian permissions, crossings, and each facility's physical doorway. Move the proposed points and redraw paths where required.
3. Confirm that retained operational restrictions belong to the active approved campus layout; add or update draft restriction polygons through the validated network data where necessary.
4. Record the authorized field/content review, save the exact draft, and test all intended destination and return routes before making it available.
5. Walk the route on representative Android/iOS devices. Check actual acquisition accuracy, nearby-path ambiguity, turn timing, speech availability, screen lock/resume, and explicit arrival.
6. Run an authorized real-visit acceptance exercise for check-in, destination restrictions, live monitoring, alerts, retention, and exit. Unit tests and preview navigation do not replace that exercise.

The existing active hosted map, cloud workspace contents, and visitor sessions were not changed by the implementation verification.
