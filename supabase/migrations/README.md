# Recovered migration history

## Path roadblocks and automatic detours (2026-11-07, development deployed)

`20261107090000_roadblock_path_detours.sql` adds nullable path references to saved roadblocks and filters active closures before GPS projection and pgRouting. It depends on the walking/vehicle routing migration below. Temporary closures do not alter publication validation, saved network geometry, table grants or release activation. Existing radius-based records remain supported; new editor placements close selected path segments. Removing a roadblock marks it inactive and retains its history.

The connected project `gzfugtvtxoqerfauurod` applied this change as `20261107075056_roadblock_path_detours`; routing policy version 5 reports `roadblockDetours: true`. Reconcile the remote ledger rather than replaying the source filename. Hosted rollback-only verification passed for walking/vehicle detours, later segment splits, junction-only crossings, removal, expiry, legacy closure support and explicit no-route failures. It left no test records or active releases behind. The local isolated PostGIS/pgRouting test additionally confirmed public routing without exposing closure table access. The temporary container was removed afterward.

## Walking and vehicle networks (2026-11-07, development deployed)

`20261107073000_navigation_travel_modes.sql` adds mode-specific path and entrance permissions, path types, and independent vehicle direction. Missing permissions retain the existing walking-only meaning. Vehicles cannot use pedestrian paths, crossings or steps. The V2 route RPC filters the graph before GPS projection and shortest-path solving, and echoes the requested mode. The original V1 route RPC now delegates to walking mode so older clients cannot combine vehicle-only roads into walking routes.

Apply the following dependency chain in order after reconciling the target ledger:

1. `20261021050911_navigation_review_and_visibility.sql`
2. `20261021234833_navigation_source_review_guard.sql`
3. `20261107073000_navigation_travel_modes.sql`

The connected project `gzfugtvtxoqerfauurod` received all three changes with explicit user approval as one atomic migration: `20261107071942_navigation_travel_modes_bundle`. The first two prerequisites were previously missing. Do not replay the three source files individually on this project or bulk-push unrelated historical migrations. The exact combined application script and pre-change function definitions are retained under `.system_generated/verification/`.

The complete dependency chain passed in an isolated local PostGIS/pgRouting container, including walking/vehicle route separation, vehicle one-way rules, mode-specific GPS projection, monument walking access, public routing, legacy walking compatibility and admin-only draft isolation. The container was removed afterward. Repository tests also execute the new permission validator/filter in PostgreSQL and validate mode-specific client routes and UI copy.

Hosted rollback-only verification also passed for mode separation, one-way rules and GPS filtering using synthetic geometry outside the retained operational restrictions. Policy version 4 is installed; the internal filter has no anonymous execute privilege. The project still has no active navigation release, and its saved workspace was retained.

The campus source draft classifies existing mapped sidewalks and crossings, adds west/east pedestrian access at existing source nodes near General Rafael Crame Monument, and excludes its circular carriageway from walking routes. These remain proposals until the normal field/access review and publication steps are completed. The migration neither replaces a workspace nor activates a release.

## Saved tactical roadblocks (2026-11-05, pending deployment)

`20261105045152_saved_tactical_roadblocks.sql` creates the server-managed `camp_roadblocks` table. Reconcile the target ledger and apply this migration before deploying the accompanying server code. Do not bulk-push historical migrations. This implementation did not apply SQL to a shared/client database.

The table enables RLS and revokes direct browser-role access; only the server service role receives select/insert/update grants. Administrator HTTP routes verify the current administrator role before writing. Saved rows include creator/editor identifiers and a revision for stale-edit rejection. Public HTTP/WebSocket projections omit editor identifiers. No sample roadblocks are seeded, and the previous process-memory defaults are retired. Missing setup or database failures return explicit unavailability rather than falling back to temporary memory.

Local PGlite verification executes the migration, reopens a database directory to verify persistence, checks table privileges and constraints, and exercises the real store through a PostgREST transport fixture plus local HTTP routes. This is not hosted Supabase/PostgREST acceptance. After authorized deployment, verify create/edit/clear, simultaneous-admin conflict handling, expiry, restart persistence and civilian closure warnings. Roadblocks do not calculate automatic detours.

## Pre-launch session and media integrity (2026-11-04, pending deployment)

`20261104004837_prelaunch_session_media_integrity.sql` is a forward migration for installations that already have the Cycle 6 live lifecycle, Cycle 8 visitor access, and two-app-role migrations. Reconcile the target migration ledger and these dependencies before applying it; do not replay the schema snapshot or push all historical files blindly. No shared or production database was changed during implementation.

The migration rejects null session-owner IDs; requires a QR-linked, owned submitted visit with actual verification objects before session creation; enforces exact-path, unexpired draft-only photo writes; checks stored object MIME/size at record and admission; ignores stale/equal GPS captures without changing safety, alerts, history, or position; and skips referenced or reservation-locked QR challenges during cleanup. `last_location_at` now advances on every accepted position, while history remains sampled. Existing restrictive foreign keys and post-submission media immutability are preserved.

The Node gateway binds an existing admitted visitor session instead of creating one on WebSocket registration. Administrator deliveries revalidate the current role, and idle connections close on authorization change at the periodic check. Development map demos are previews with no live telemetry or anonymous-account creation.

Hosting is not selected. Leave `TRUSTED_PROXY_CIDRS` empty for direct-server operation. After selecting ingress, configure only its real IP addresses/CIDRs, require it to overwrite forwarding headers, and prevent direct origin access. HTTP and WebSocket rate limits share that resolver. Express and standalone Vite both use the same bounded, canonical tile handlers. Gate Advisory remains unavailable; no broadcast service was introduced.

Verification: `tests/backend/prelaunch-integrity-sql.test.ts` executes production functions and Storage RLS using disposable PGlite tables/spatial stand-ins. `scripts/verify-prelaunch-local.ts` additionally verifies real local Supabase Auth, Storage, PostGIS distance, overlapping update/cleanup transactions, HTTP recovery, connected-admin demotion, and checkout against isolated application fixtures. It accepts only the separately named `campnavi-prelaunch-20261104` local stack and localhost API on port 54321. This fixture does not replace a staging deployment of the complete migration history or physical GPS/device acceptance.

To reproduce the service-level checks, initialize a disposable Supabase project under `.system_generated/prelaunch-local`, set its `project_id` to `campnavi-prelaunch-20261104`, enable anonymous sign-ins, and start its Auth, REST, Storage, gateway and database services. Save `supabase status --workdir .system_generated/prelaunch-local --output json` to `.system_generated/prelaunch-local/status.json`, then run `npx tsx scripts/verify-prelaunch-local.ts`. Never point this fixture at a linked/shared project. Run `npm run lint`, `npm test`, and `npm run build` for repository verification.

## Explicit live-session recovery (2026-10-26, pending deployment)

`20261026040000_live_session_takeover.sql` adds an authenticated, owner-checked RPC that ends the caller's active sessions through normal checkout before an explicit start retry on this screen. The existing checkout records exit events, clears current position/zone, and uses the existing visitor-visit synchronization trigger. The operation does not reactivate a registration or reuse a QR pass.

The civilian recovery notice invokes this only after **Use here** is selected. Ordinary failures use the existing retry path. Accounts with administrator/unsupported application roles cannot impersonate a civilian owner. Anonymous database-role callers have no execute grant.

The PGlite test runs the current actor function from the Cycle 8 role migration, checkout from Cycle 6, the real visit synchronization trigger from Cycle 8, and this migration. It checks ownership, grants, position clearing, linked visit status, exit events, repeat calls, and atomic rollback. Its minimal tables do not certify production RLS, QR activation, or hosted deployment. Apply this single forward migration through the normal reviewed workflow; do not replay the schema snapshot.

## New navigation network builder (2026-10-17, development deployed)

The replacement builder uses its own private workspaces and immutable network releases. The connected development project `gzfugtvtxoqerfauurod` has these applied migrations, with filenames matching its migration ledger:

1. `20261017064654_navigation_network_builder.sql` — graph validation, private workspace/release records, public-safe projection, and pgRouting Dijkstra RPCs.
2. `20261017064744_navigation_pgrouting_search_path.sql` — trusted extension lookup needed by installed pgRouting 3.4.1.
3. `20261017070144_navigation_entry_coordinate.sql` — preserves the supplied Gate 2 position just outside the approximate quadrilateral without moving it.
4. `20261017070407_navigation_public_projection.sql` — qualified JSON correlations preserve the public graph's entrance and node relationships.

Run `supabase/tests/014_navigation_network.test.sql` against real PostGIS/pgRouting for transactional acceptance. It rolls back workspace and activation writes and checks shortest routes, edge orientation, closures, restricted/one-way edges, disconnected entrances, GPS partial-edge starts, itineraries, private projection, administrator isolation, public/draft parity, and stale-release rejection. No new navigation network was left active by verification. The older property-mapping extension below is separate and is not a dependency of this new editor.

## Property mapping workspaces (2026-10-16, pending deployment)

`20261016062222_property_mapping_workspaces.sql` adds owner-isolated administrator workspaces and an admin-only draft-route RPC. Incomplete work is JSON authoring data, separate from immutable validated publication snapshots. Existing map versions, geometry, and activation are preserved. The draft RPC uses the existing V2 routing implementation through a transaction-local, JWT-admin-gated canvas selector and restores that selector after success or failure.

Local PostgreSQL tests exercise workspace ownership/RLS, incomplete saves, stale/invalid draft refusal, and selector restoration using a routing provider stand-in. They do not execute PostGIS or pgRouting. The connected project passed a read-only dependency preflight (active map v70, 16 map versions, 102 pathways). Automatic approval review rejected persistent remote application because explicit authorization for this project/migration and production isolation were not established. Do not claim this extension is deployed. Apply only after that approval, then run the rollback-only verification below against real PostGIS/pgRouting. Do not bulk-push the unreconciled historical ledger.

Post-approval verification: confirm active canvas/version/counts; save and read incomplete work as two different admin identities inside a transaction; test anon/civilian denials; create a validated draft clone, run `calculate_draft_route_v1` to a public entrance, compare its geometry with V2 rules and confirm the active canvas is unchanged; test stale/invalid snapshot refusal and selector restoration; roll back all test data; rerun security advisors and compare with the preflight baseline.

## Current development deployment (2026-10-15)

The connected, user-confirmed development project `gzfugtvtxoqerfauurod` now has
Cycles 9–11 applied. Public/admin presentation reads and nine rollback-only
PostGIS/RLS/lifecycle checks pass. Active version 70 and prior map data remain
unchanged. [Deployment evidence](../operations/MAP_PRESENTATION_DEPLOYMENT_2026-10-15.md)
records the remote timestamps, local SQL hashes, dependency review and recovery.
Those remote timestamps differ from local filenames; do not blindly `db push`
or repair the ledger without reconciling them. Earlier Cycle 8/security migrations
remain absent and require separate operational review. Their session/privacy
changes were not silently included in this scoped development map API repair.

The sections below retain historical checkpoints. Their statements that map
extensions had not been deployed are superseded for this development project by
the dated evidence above, not for production or any other environment.

## Local Leaflet alignment extension (2026-10-14)

`20261014000000_cycle_11_campus_alignment.sql` adds optional canvas calibration
to immutable map versions, envelope validation, safe legacy clone inheritance,
and the transactional `create_map_draft_with_alignment_v1` RPC. It follows
Cycles 9 and 10 and preserves geographic V1 routing. The migration has **not**
been applied to a live Supabase project from this workspace. Run the migration
and `../tests/014_cycle_11_campus_alignment.test.sql` in staging before enabling
calibrated draft saves. Existing maps and uncalibrated draft saves keep their
V1 behavior; calibrated saves explicitly require this migration.

The renderer receives only public-safe calibration metadata. The remaining
masterplan phases refine Camp-Navi's existing builder and map presentation.
The user clarified that PLV is a design reference; a full editor/graph port,
private floor system and V2 authoring database are outside the current scope.

Local recovery verification executes the actual Cycle 9–11 migrations in an
isolated in-memory PostgreSQL harness (`tests/backend/map-alignment-sql.test.ts`).
It verifies calibration validation, clone behavior, transactional rollback,
RPC authorization, and the existing published-canvas immutability function.
Preexisting V1 geometry RPCs are fixture stand-ins, so this does not replace
the complete Supabase/pgTAP/PostGIS staging suite. The recovery fix also makes
SQL reject a canvas whose full envelope exceeds the supported map limits,
matching the frontend parser.

The connected Supabase project (`campNaviProject`, ref
`gzfugtvtxoqerfauurod`) originally reported these nine recovered baseline
migrations, in this order:

1. `20260809110101_campnavi_canvas_routing_and_rbac`
2. `20260809110313_campnavi_rbac_policy_hardening`
3. `20260810072453_campnavi_survey_location_metadata`
4. `20260810072551_campnavi_publish_survey_metadata`
5. `20260810072620_campnavi_survey_layout_payloads`
6. `20260810072644_campnavi_publish_feature_survey_metadata`
7. `20260810073557_campnavi_admin_survey_drafts`
8. `20260810073835_campnavi_survey_service_access`
9. `20260810094551_make_pathway_topology_rebuild_resilient`

The original SQL bodies were not present in the repository. Cycle 0 therefore
uses `supabase/schema.sql` as the recovered final snapshot. The first migration
replays that snapshot; the remaining files preserve the deployed ledger names
and order as explicit no-op markers. This is a reproducibility bridge, not a
claim that the original migration bodies have been recovered byte-for-byte.

When the Supabase CLI is available, run a clean reset and the verification SQL
from the repository root. Do not apply this reconstructed history directly to
the existing production project; its migration ledger is already populated.

Cycle 2 resumes normal forward-only migrations after the recovered ledger:

10. `20260817222757_cycle_2_service_contracts` adds the missing
    `alerts(session_id)` index and stable safe-route service errors. Deployed
    to the connected project on 2026-08-24.

11. `20260817224108_cycle_3_published_map_source_of_truth` adds versioned
    civilian/admin DTOs, cache metadata, approved civilian gates, same-canvas
    facility entrance links, privacy-safe RLS/grants, and facility-ID routing.
    Deployed after migration 10 to the connected project on 2026-08-24.

12. `20260817231448_cycle_4_map_publication_safety` adds feature-addressable
    layout validation, immutable draft/published snapshots, transactional
    topology and activation, rollback, and actor/source/result/error audit
    history. Deployed after migration 11 to the connected project on
    2026-08-24.

13. `20260817235209_cycle_5_safe_routing` adds edge-based configurable GPS
    snapping, connector wall/restriction checks, connected-candidate routing,
    version/request-pinned route metadata, and publish-time rejection of
    unsplit path intersections. Deployed after migration 12 to the connected
    project on 2026-08-24.

14. `20260818000000_cycle_5_validation_safeupdate_compat` adds explicit
    `WHERE true` clauses to the two intentional all-row updates on temporary
    validation tables. This keeps non-empty map validation compatible with
    Supabase `safeupdate`. Deployed to the connected project on 2026-08-24.

15. `20260820100000_cycle_6_live_operations_privacy` adds authenticated live
    session lifecycle and expiry, signed single-use QR challenges, active-map
    geofence/restricted-state evaluation, persisted alert actions, paginated
    administrator feeds, and bounded retention cleanup. Apply it after
    migration 14. Deployed to the connected project on 2026-08-24.

16. `20260824060000_cycle_7_live_analytics` adds the administrator-managed
    facility-area configuration table, the versioned live analytics snapshot
    RPC, and the Realtime publication entries used by the Node server's
    sanitized WebSocket bridge. Deployed to the connected project on
    2026-08-24.

The deployment and verification evidence for migrations 10-16 is recorded in
`../operations/MIGRATION_DEPLOYMENT_2026-08-24.md`.

17. `20260825100000_cycle_8_civilian_visitor_access` adds the temporary,
    one-visit civilian onboarding record, private ID/current-photo Storage
    objects, terms/privacy acknowledgements, destination selection, visitor-to
    live-session linkage, admin profile-access audit events, and retention
    cleanup integration. It also changes the default live-session TTL to eight
    hours, clears current coordinates on checkout/expiry, replaces the
    five-second history sampler with first-fix/movement-over-10-metres/zone or
    safety-transition sampling, and queues deletion of the underlying
    anonymous Auth identity after the visit data is gone. The migration is
    present in this branch and was applied to the connected project on
    2026-11-09, together with the prelaunch media-integrity prerequisites.

18. `20260826010109_cycle_8_two_app_roles` and
    `20260923000000_lockdown_restricted_zones_rls` are subsequent additive
    security migrations. Confirm they are applied before the Phase 2 map
    presentation migration; this README does not assert their deployment.

19. `20261012000000_cycle_9_map_presentation` adds a public-safe presentation
    document to each map version, strict token/visibility validation, and
    presentation-aware read/draft RPCs. It preserves the V1 RPCs and gives
    historical versions a safe default. Apply the migration before deploying
    a frontend that calls the new RPCs; run `012_cycle_9_map_presentation.test.sql`
    against a non-production database. This migration has not been applied
    from this workspace.

20. `20261013000000_cycle_10_admin_builder_presentation` extends the same
    allowlisted presentation document with a complete back-to-front public
    layer order. Legacy Phase 2 documents remain valid and clients normalize
    them to the safe default. Apply it after migration 19 and run
    `013_cycle_10_admin_builder_presentation.test.sql` before enabling the
    Phase 3 administrator appearance controls. This migration has not been
    applied from this workspace.

During a staggered rollout, the new frontend falls back to legacy reads and
legacy draft creation only when the new RPC is missing. It refuses to save a
non-default presentation through the legacy draft RPC, so custom styling is
never silently lost. Other RPC errors are not hidden by this fallback.

If the updated frontend must be rolled back, deploy the prior frontend and
leave this additive database migration in place. Existing V1 clients and map
versions continue to work. Published presentation is protected by the existing
map-version immutability trigger, and activation/rollback switches the complete
canvas version, not a separate style record. Do not remove the new column while
clients or historical versions may still use it.

## Visitor visit lifecycle consistency (11 November 2026)

Apply `20261111090000_visitor_visit_lifecycle_consistency.sql` after `20261109053002_staff_roles_and_visitor_arrivals.sql` and `20261109054824_staff_operational_permissions.sql`. It updates `activate_visitor_navigation_v1` to record the initial `'checkin'` alert in `public.alerts` (so Activity Stream, Visitor Ledger, and Analytics reflect newly admitted visitors immediately), ensures `close_visitor_visit_v1` delegates active session closure to `check_out_live_session_v1` (clearing coordinates and recording a single `'exit'` alert), and broadens `sync_visitor_visit_session_status_v1` to match linked `session_id` rows as well as `visitor_visit_id`.

Apply `20261111100000_visitor_sos_notifications.sql` before deploying the SOS UI. The migration records SOS alerts for active owned visits and keeps acknowledgements per recipient. Gate officers receive alerts through the gate-officer roster. Lobby delivery uses up to three distinct accounts ranked by their closest assigned facility on the active map release. Alerts without a reported location from the last two minutes reach the gate roster. The dashboard listens for receipt changes and polls while open.

## Staff roles and visitor arrivals (9 November 2026)

Apply the civilian visitor-access and prelaunch media-integrity prerequisites before
`20261109053002_staff_roles_and_visitor_arrivals.sql`, then apply
`20261109054824_staff_operational_permissions.sql`. Staff roles and lobby facility
assignments live in server-managed Auth `app_metadata`; SQL authorization reads
current metadata rather than relying on stale JWT role claims. Map-writing RPCs
remain admin-only. The new admission RPC activates the authored network visit,
GPS session and durable lobby arrival in one transaction.

The connected project `gzfugtvtxoqerfauurod` has these migration bodies installed
through MCP under these hosted history versions:

| Local migration | Hosted version |
| --- | --- |
| `20260825100000_cycle_8_civilian_visitor_access.sql` | `20261109054728` |
| `20261104004837_prelaunch_session_media_integrity.sql` | `20261109054731` |
| `20261109053002_staff_roles_and_visitor_arrivals.sql` | `20261109054734` |
| `20261109054824_staff_operational_permissions.sql` | `20261109055607` |

Reconcile this existing hosted/local history difference before using an automatic
CLI push; do not replay these already-installed bodies against that project.
Fresh databases should apply the checked-in files in dependency order.

Verification includes PostgreSQL permission/activation tests and a hosted PostGIS
transaction proving atomic admission, repeat activation, one arrival, GPS update,
and officer denial of draft-map access. That transaction was rolled back; it did
not publish a visitor map or leave synthetic visitors/photos. A real reviewed
visitor map still needs publication before production admission can start.
