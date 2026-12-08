# Camp-Navi current delivery plan

Updated: 5 November 2026, Asia/Manila.

This is the active roadmap. [PRODUCT.md](../PRODUCT.md) defines the purpose and scope; [DESIGN.md](../DESIGN.md) defines the current interface. Dated technical records preserve evidence rather than a separate execution order.

## Intended first release

An authorized civilian checks in, chooses an approved public office, follows a permitted outdoor walking route to its correct entrance, returns through the approved civilian gate, and completes checkout. Administrator records agree throughout the journey.

Start with 3–5 destinations selected with authorized PNP personnel. These destinations and the Gate 2 configuration must receive field/content approval. Expand coverage after the initial journey is demonstrated reliably.

## Current baseline

### Administrator facility names — 5 November 2026

The user approved clearer facility names and then explicitly corrected the presentation to reserve dots for civilian GPS. Monitoring now starts with Facilities enabled and shows compact 10px text without app-owned facility/gate point symbols or label cards. Saved footprint bounds anchor names above their screen-top edge; point-only facilities use the mapped point. Names avoid other names, known footprint bounds, GPS hit targets and controls, and hide when space is unavailable. Tilted illustrative volumes receive conservative extra clearance. Map Builder and civilian presentation rules remain separate.

The current 168-record campus proposal contains no saved footprints. Its raster background building shapes cannot be used as geometry for these collision checks; exact roof placement and universal avoidance of those shapes remain dependent on reviewed outlines. No outlines were invented or saved. Final lint, all **418 tests**, production build and whitespace checks passed. Browser checks used the actual empty dashboard plus synthetic GPS/outlines: final dashboard had 28 visible names with zero measured label/label or label/control overlaps; synthetic GPS remained selectable and Facilities hid facility labels without removing it. Desktop, requested 390px phone, satellite, tilt and dark cases were checked. Crowded phone/tilted cases can hide all facility names. Evidence is under `.system_generated/qa/monitor-labels/`; final `*-names-only*` captures supersede the earlier exploratory facility-dot/card captures. Existing build warnings and the unapplied saved-roadblocks migration remain.

### Export placement and accuracy — 5 November 2026

The user approved moving the general export into Analytics beside visitor records. Desktop, collapsed-sidebar and mobile-menu export shortcuts are removed. Export current snapshot describes all loaded sessions and activity events across dates; the dialog gives separate counts and explains session versus event reference times. Reports, generation times and filenames use Asia/Manila. Session last activity is no longer labelled as a check-in, recorded events retain their actual labels, and reported GPS is identified with its observation time instead of described as a current location.

Activity Stream retains Export filtered activity, with a note that only loaded events matching its date/search/category are included. Its existing older-record loading remains available. Lint, all **415 tests**, production build and whitespace checks passed. Browser checks covered actual Analytics placement, all navigation variants, synthetic empty/dark/short-phone states, completed CSV and Word-compatible downloads with content comparison, and a filtered Activity CSV containing exactly one matching event. PDF still uses the existing browser print flow; final PDF output and native Word/Google Docs rendering were not certified. Evidence is in `.system_generated/qa/export-polish/`. No schema changes, migrations or new visitor records were created.

### Dashboard restoration — 5 November 2026

The approved full-server restart removed a competing standalone Vite listener and stale optimized React dependencies. A separate actual-browser regression reduced the monitoring map to zero height when MapLibre CSS loaded later; a narrow positioning-selector fix restores its visible basemap. A longer live check reproduced a backend crash when a pending retry reused a recovered Supabase subscription. The separately approved reconnect fix cancels recovered retries, removes failed channels before replacement, ignores obsolete callbacks, contains cleanup failures and waits for in-flight shutdown cleanup. Four local SDK regression cases cover those paths.

Authenticated WebSocket connection and tile responses succeeded after the corrections. Activity Stream loaded 0 events for 5 November and 3 retained events for 29 October without the earlier history error. Read-only checks found no unexpired active visits, so no live civilian dots was the expected result. SQL confirmed `public.camp_roadblocks` is absent on the configured target; the prepared saved-roadblocks migration remains unapplied. No new visitor records or schema changes were made. The user authorized the normal live-feed expiry routine during dashboard verification. Lint, all 412 tests, production build and whitespace checks passed. Evidence is retained in `.system_generated/qa/dashboard-restoration/`. Use only the full server on port 5174 for dashboard work; standalone Vite checks must not compete for that port or its active optimized-dependency cache.

### UI annotation increment — 5 November 2026

The latest user correction makes civilian origins GPS-only. Manual map-start selection, its hook methods and its recovery prompts have been removed. Permission guidance and Retry remain available; fresh coarse observations can still plan estimated routes, while live progress and arrival retain their existing accuracy and accepted-fix guards. Theme switching appears only in the civilian More menu. Landing, administrator and drawer logo imports embed the existing PNG instead of requiring a separate image URL; this increases the main JavaScript chunk while removing the separate logo request.

Administrator monitoring now prioritizes civilian location dots, distinguishes recent from older/undated GPS using the acquisition timestamp, hides ended visits and authoring geometry, and offers optional facility context. Tactical Roadblocks supports click/tap placement, dragging, keyboard movement, radius, Philippine-time expiry, Save/Cancel, editing and clearing. Failed saves preserve the draft; optimistic revisions reject stale edits. The database-backed store replaces memory defaults and requires `20261105045152_saved_tactical_roadblocks.sql`, which has not been applied to a shared/client database. Active closures pause intersecting guidance; automatic detours are not implemented.

Verification passed lint, all **408 tests** (zero failures/skips/cancellations), production build and whitespace checks. Isolated PostgreSQL/PGlite checks executed the migration, reopened stored data and checked access, constraints and local HTTP behavior through a PostgREST fixture. Browser checks used only synthetic records at 417×775 and 1286×775: denied GPS, ±97 m estimated preview, More-only theme, decoded inline logo, monitoring dots/selection, empty state, facility-context toggle, placement/drag/keyboard movement, successful create/edit, failed save, cancel and modal focus. No horizontal overflow was measured. Evidence is in `.system_generated/qa/annotation-polish/`. Existing bundle/import warnings remain; physical-phone load performance and real GPS still require acceptance.

Another process committed and merged this batch as PR #52 during verification; observed merged HEAD was `9c08692`. This agent did not commit, push or merge. The checks do not establish hosted Supabase/PostgREST acceptance or a client deployment.

The MapLibre builder, public visitor map, civilian directions, GPS and compass handling, visitor onboarding/session code, admin monitoring, and visitor activity records exist.

The campus source proposal has 560 segments and 168 access proposals at 95 grouped listing locations. It is not a complete verified campus release.

The last full baseline before this cleanup passed TypeScript, 423 tests, and production build. Historical counts apply to the code state in which they ran. The cleanup removes retired interface tests; its final count must be recorded separately.

Voice guidance was removed at the user's request on 4 November 2026. Dated increment records below describe their original verification state.

## Current-location planning increment — 4 November 2026

Civilian routes now use the current reported device position, including a fresh coarse reading, with an explicit estimated-route caption when live GPS cannot qualify. Planning projects onto an open public path within the observation's accuracy radius (with an 8 m minimum), refuses ambiguous parallel paths, and never draws an unverified connector from the reported dot. Route selection and Gate 2 return refresh the device origin. Gate 2 remains the entrance and return destination; its origin shortcuts were removed.

Directions and recovery controls offer explicit map selection when GPS is denied, stale, ambiguous or unavailable. A tap selects a nearby open path, and confirmation creates a clearly labelled planning-only origin. This does not manufacture GPS observations, advance progress or confirm arrival. My location returns to device-based routing. Vehicle controls and their unused presentation branches were removed; outdoor walking remains the supported mode.

Local automated verification passed TypeScript, all 406 tests, and the production build. Existing bundle-size and mixed-import warnings remain. No server route policy, database migration, hosted deployment or physical field acceptance is included in this increment.

The interruption audit on 5 November re-ran those checks against merged HEAD `d9800de`: all 406 tests passed with no failures/skips. Browser verification completed denied-GPS map selection and confirmation (482 m / 7 min route), cancellation without replacing the confirmed origin, and a synthetic ±97 m estimated preview (66 m / 1 min). At 393×777, neither view had horizontal overflow. Evidence is in `.system_generated/qa/interrupted-audit/`. These are local demo/simulation results, not physical GPS or hosted acceptance. The existing session handoff now records this checkpoint and the user's decision to finish system polish before preparing the client deployment package.

## Completed cleanup increment — 26 October 2026

Removed 47 retired source modules, 23 retired-flow test files, 20 superseded documents, 22 old screenshots, obsolete metadata, disposable outputs, and one identical draft copy. Two proposed client deletions were reduced to contract validators to preserve database compatibility checks. Six unused direct dependencies were removed.

Verification passed: TypeScript, 316 retained tests, and production build. The 107-test reduction retires old interface/request-wrapper coverage; current routing, privacy, lifecycle, publication, and frontend-boundary checks remain. Browser preview checks covered facility search, a proposed route, background switching, and the current builder at 390px width with no captured console errors or page overflow. These previews used proposal/test data and did not establish field or hosted acceptance.

Database history, active network/visitor code, source evidence, and unique user data were preserved. Existing large JavaScript chunk warnings remain.

Completing cleanup does not complete the behavior fixes or operational gates below.

## Completed civilian UI Phase 2 increment — 26 October 2026

Implemented the Explore, walking Route Preview, and Active Guidance top HUD. Shared category chips filter public search and app-owned pins/labels while retaining Gate 2 and planned context. GO waits for usable device GPS and its corresponding route; cancelled or superseded responses cannot activate guidance. Active instructions pause when location or route state is unusable. Overview returns to Preview, Search temporarily replaces the HUD, and Phase 1 session notices remain available.

The existing Directions sheet still owns GO and route details. Confirming arrival clears directions without visit checkout. A single-point already-there route now uses the same repeated accepted-fix arrival rule. No backend, database, RPC, routing policy, or session-contract change was added for Phase 2. The separate Phase 1 takeover migration remains pending hosted deployment.

Verification passed: TypeScript, 340 tests, production build, and whitespace checks. Controlled browser fixtures exercised real civilian components with local route replies and GPS inputs: category filtering, Gate 2 preview, GPS wait, denied/simulated/weak/stale fixes, fresh recovery, route-failure retry, cancelled starts, superseded replies, maneuver progress, repeated-fix arrival, Overview, More, and Search/Escape focus restoration. Layout checks covered 320px/390px phones, 667px short landscape, desktop rail expansion/collapse, both themes, and a long destination name. These fixtures did not write hosted visitor records or establish field GPS accuracy. Existing bundle-size and mixed-import warnings remain.

## Completed civilian UI Phase 3 increment — 26 October 2026

Implemented compact mode-based visitor map controls. Explore and Route Preview group Locate, view, and compass; Active Guidance exposes supported voice guidance and the existing Overview action. Visitor zoom controls remain available with 44px targets. Overview still pauses guidance and returns to Preview, with keyboard focus returned to the Preview destination control.

Improved visitor satellite pathway contrast with dark casings and pale path centers, and strengthened the cased blue route. Facility names remain outlined text without background boxes, with stronger satellite contrast. A route-anchored walking time/distance callout appears only for a ready Route Preview while its marker stays within the visible map and clear of overlapping controls or panels. It uses the current route estimate at 72 metres per minute and does not change route geometry or routing policy.

Verification passed on the final Phase 3 source: TypeScript, 343 tests with 0 failures, production build, whitespace checks, and three focused route-midpoint cases (including single-coordinate and invalid geometry). Controlled browser acceptance covered 320px/390px phones, 740×360 short landscape, and 1280×800 desktop; both themes and street/satellite views; callout creation, route replacement, clear and one-point routes; expanded desktop Directions controls; voice safety for weak/stale/fresh positions and unsupported speech; and Overview focus restoration. Review captures are in `.system_generated/qa/phase-three/`. Existing mixed-import and bundle-size warnings remain. No hosted visitor or database actions were involved.

## Civilian UI Phase 4 increment — bottom drawer — implemented locally

The collapsed mobile drawer now follows the existing Explore, Route Preview, and Active Guidance state. Explore presents quick destinations from the current filtered public results. Route Preview presents the walking estimate, route description, GPS-gated GO, and pending/failure recovery. Active Guidance presents remaining route distance, walking time, and a Camp Crame local arrival clock only while current device guidance is usable; paused guidance hides these live estimates. Confirmed arrival uses the existing repeated accepted-fix state.

The collapsed drawer separates expand from GO and End Route controls. The desktop Directions rail exposes the same mode-specific estimate, GO/recovery, and a single End/Done action; expanded details show the active remaining-trip summary and preserve recovery. End Route remains behind the existing confirmation and clears directions without checking out the visitor. The top Active banner no longer duplicates End Route; Voice and Overview remain in the Phase 3 map controls. The confirmation dialog contains keyboard focus and restores focus to its opener or the appropriate Explore/search control.

Local Phase 4 verification passed: `npm run lint`, `npm test` (345 passed, 0 failed), production build, `git diff --check`, and focused drawer/HUD tests (14 passed across 2 files). Independent browser acceptance covered light/dark themes at 320px/390px phones, 740×360 short landscape, and 1280×800 desktop; quick-destination filtering; GO, pending GPS wait/retry/cancel and late-response cancellation; live remaining-distance/ETA recovery and paused states; desktop rail and expanded controls; End Route and accepted one-point arrival; keyboard focus and Escape layering; and notice, Browse-control, session-pill, and drawer clearance. End Route and arrival returned to Explore without visitor checkout. Existing mixed-import and bundle-size build warnings remain. No route geometry, GPS start gating, arrival/session behavior, backend, database, or hosted state was changed. These presentation increments do not complete the operational release gates.

## Milestone 1: trustworthy visit and closure behavior

Priority: first implementation work.

- Checkout failures remain visible and retryable. Successful checkout consistently closes the visit/session and stops tracking.
- Active closures have durable state. Live route calculation excludes the affected area or returns an unavailable route. Guidance must not resume through a known closure.
- The emergency-exit action describes its actual behavior. A return route does not imply that staff received an assistance request.
- Keep office arrival, clearing directions, return routing, and visit checkout distinct.

Done when failure/retry cases and successful completion leave the civilian screen and administrator records consistent.

## Milestone 2: approved first-release map content

Start immediately alongside software work.

Confirm the public destination names/aliases, gate location and permission, physical entrances, pedestrian paths, crossings, restrictions, and return routes with authorized site personnel. Record reviewer, date, source evidence, and the exact reviewed network.

Keep other catalogue records and unverified connections as proposals. Do not open the disconnected oval/footbridge features without physical connection evidence.

Done when each selected route can be walked from the approved gate to the correct entrance and back, matching the saved network.

## Milestone 3: clear walking guidance

- The Phase 2 top HUD now exposes the immediate maneuver and distance while Directions is collapsed. Validate it with representative visitors; remaining trip estimates and the bottom trip bar belong to the next drawer increment.
- Show the approved destination and entrance together, using verified descriptions and hours only when supplied.
- Improve approved aliases/abbreviations and unsuccessful-search recovery. Existing categories do not need duplicate filter controls.
- Support deliberate route framing and manual map browsing.
- Explain denied/weak GPS, connection failures, unavailable routes, and recovery actions honestly.

Done when representative visitors can find an approved office, understand the next action, recognize its entrance, and finish the visit without an explanation of the interface.

## Milestone 4: deployed end-to-end acceptance

Verify the target environment's actual migration ledger and navigation policy before publication. The retained 22 October evidence records local checks of:

- 20261021050911_navigation_review_and_visibility.sql
- 20261021234833_navigation_source_review_guard.sql

That evidence does not establish their current hosted deployment state. Preserve the older geographic schema/migrations still used by onboarding, visit records, and compatibility checks.

Exercise real registration/QR/session activation, published destination selection, routing, telemetry, admin monitoring, safety events, return, checkout, and history. Include failed checkout, denied GPS, connection loss, closures, expiration, map-version changes, and recovery.

Verify administrator/visitor roles, session ownership, protected-profile access, public API projection, and the approved retention/purge process. Investigate current evidence before assigning a vulnerability count or claiming a fix.

Done when the actual target records consistent results for the complete visit and its recovery cases.

## Milestone 5: physical-phone pilot and handover

Use representative Android and iPhone devices over HTTPS. Record actual GPS acquisition/freshness, nearby-path ambiguity, heading accuracy, touch gestures, daylight readability, lock/resume, and arrival behavior.

Measure performance on the intended phones, graph, network, and server before committing to latency or concurrency targets. Review the existing bundle warning against measured behavior.

Prepare concise guard/admin instructions, operating responsibilities, deployment steps, monitoring, retention ownership, and backup/restore evidence.

Done when the initial inventory passes the agreed field cases and responsible staff can operate and recover the system.

## Scheduling context

The prior schedule identified Week 9 as October 26–November 1, Week 10 as November 2–8, and a target handover in Week 11, November 9–15, 2026. Treat these dates as provisional planning targets dependent on approved content, environment readiness, staff availability, and field results.

Earlier assignment context records IDTMS work during August 31–September 10 and the PNP survey assignment during September 11–October 9. This scheduling context does not certify historical feature acceptance.

## Evidence rules and completion

Distinguish built locally, deployed, field-tested, and accepted. Retain the exact environment/build, fixture/network identity, observed result, and relevant evidence.

Local draft routing does not establish full offline operational navigation. Connected source paths do not prove public access. Simulated compass/GPS checks do not establish hardware accuracy. Checkout follows the configured data policy; it does not promise immediate deletion of all history/media.

Run npm run lint, npm test, and npm run build for implementation increments. Preserve current routing, privacy, visitor lifecycle, and publication coverage when retiring obsolete interface tests.

Technical references: [network audit](CAMP_CRAME_INTERRUPTED_WORK_AUDIT_2026-10-22.md), [campus source coverage](CAMP_CRAME_CAMPUS_PATH_NETWORK_2026-10-21.md), [original walkway acceptance](CAMP_CRAME_WALKWAY_GPS_ACCEPTANCE_2026-10-21.md), and [UX recommendations](CAMP_NAVI_MAP_UX_BENCHMARK_ASSESSMENT_2026-10-24.md).
