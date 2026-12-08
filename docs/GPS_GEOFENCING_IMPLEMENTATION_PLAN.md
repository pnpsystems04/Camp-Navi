# GPS and geofencing — reviewed implementation plan

Reviewed: 28 October 2026, Asia/Manila.

Status: **Phase 1 local implementation authorized by the user's subsequent “proceed”; Phase 0 local inventory recorded; later phases remain planned.** The initial review itself did not authorize deployment. This is a corrected repository copy of the supplied six-phase overhaul blueprint. The external source plan remains unchanged. [PROJECT_DELIVERY_PLAN.md](PROJECT_DELIVERY_PLAN.md) remains the active delivery roadmap; [PRODUCT.md](../PRODUCT.md) and [DESIGN.md](../DESIGN.md) retain their behavioral and publication contracts.

Execution record, 29 October 2026: the development-only, isolated GPS simulator is implemented. See [usage and acceptance evidence](GPS_SIMULATOR_ACCEPTANCE_2026-10-29.md). The running local PostGIS container has neither the navigation release schema nor a Supabase migration ledger, so it cannot establish parity with the configured hosted target. Hosted deployment inspection, approved safety snapshots, database/telemetry changes and physical-phone acceptance remain open. Operational matching thresholds, arrival eligibility and public geometry policy are unchanged.

## Goal and review conclusion

Make civilian location, navigation confidence, server safety evaluation, and administrator monitoring agree about the same approved map and observed location. Provide repeatable off-site testing without presenting simulated movement as an operational visitor record.

The supplied plan identifies a real source-alignment concern and a missing user-facing simulator. It overstates several missing capabilities and proposes unvalidated threshold, data-publication, and database changes. The system should be improved in tested increments, preserving the existing quality, arrival, ownership, and publication safeguards.

This review inspected repository source and migrations, not a hosted database or physical phone. It does not establish that the deployed application is nonfunctional, that a particular migration is deployed, or that a proposed campus perimeter is operationally approved.

## Corrections to the supplied diagnosis

| Supplied claim or proposal | Source evidence and correction |
| --- | --- |
| Legacy and navigation safety use different map sources. | **Confirmed in repository definitions.** `private.campnavi_active_safety` reads the published legacy canvas envelope and its restricted zones. Navigation loads `camp_navigation.releases`. However, later navigation migrations already incorporate authored and active legacy restrictions into edge filtering. Inspect the target deployment and approved data before attributing a runtime failure to this source difference. |
| The SQL 3m limit conflicts with the client's 8m raw-GPS matcher. | **Not established by those constants.** `useNetworkNavigation` sends `match.point`, already projected onto a public walkway, as the routing start. SQL then validates that projected start. Preserve the 3m server validation unless a reproducible failure proves it inappropriate; do not raise it to 35m as a blanket fix. |
| There is zero client-side geofencing. | **Incorrect.** `classifyNetworkBoundary` handles inside/uncertain/outside, and `advanceNetworkProgress` uses repeated observations, timing, reroute cooldown, ambiguity and arrival guards. Local detailed restricted-zone assessment is a separate capability. Civilian safety warnings already consume server results. |
| Simulated fixes are blocked everywhere and off-site testing is impossible. | **Overstated.** Operational guidance intentionally excludes simulated fixes. Live-session registration/update checks already have `isDemo` exceptions, and App already has anonymous demo activation. `setSimulatedPosition` has no current UI caller; a first-class simulator dock is missing. Controlled browser/GPS fixtures already exist. |
| The WebSocket pipeline is unused. | **Overstated.** AdminDashboard consumes `live_feed_update` and `alert_broadcast`, and the server implements authenticated location pings. The civilian hook uses RPC writes. Trace committed writes through admin notification delivery before choosing a transport change or claiming events are lost. |
| Administrator initials indicate static tracking. | **Incorrect inference.** Marker positions and safety states derive from current session data. Accuracy, age, trails, and destination context are useful enhancements; the marker's appearance alone does not establish stale data. |
| Restricted geometry should be returned by the public-network function. | **A product/data-disclosure change, not a routine bug fix.** Current projections and presentation deliberately omit private restricted geometry and unreviewed proposals. Preserve that behavior; consider an independently approved visitor warning layer later. |
| A release ID can replace the existing map ID inside the safety RPC. | **Incompatible with current schema/contracts.** Navigation releases use a BIGINT identity. Existing session/log/alert `map_canvas_id` fields reference UUID legacy canvases. V1 response parsers also require `map_canvas_id` and positive `map_version`. The migration must explicitly handle identity, contract version and historical records. |
| 65m GPS acceptance, 35m snapping, a 10m perimeter allowance, and the four-corner constant are ready operational policies. | **Unvalidated proposals.** No representative field measurements or content approval were supplied. Preserve current defaults while measuring candidates in isolated replay. An uncertainty allowance must not silently redefine permitted campus access. |

Evidence locations:

- [Legacy safety function and foreign keys](../supabase/migrations/20260820100000_cycle_6_live_operations_privacy.sql).
- [Navigation release schema and routing RPC](../supabase/migrations/20261017064654_navigation_network_builder.sql).
- [Restriction-aware routing/public projection](../supabase/migrations/20261021050911_navigation_review_and_visibility.sql) and [latest source-review guard](../supabase/migrations/20261021234833_navigation_source_review_guard.sql).
- [Client location matching and boundary/progress classification](../src/features/navigation/networkGuidance.ts), [projected route-start call](../src/hooks/useNetworkNavigation.ts), and [existing arrival/quality tests](../src/features/navigation/networkGuidance.test.ts).
- [Session/demo gates](../src/hooks/useLiveVisitSession.ts), [civilian position adapter](../src/components/CivilianNavigation.tsx), and [existing demo activation](../src/App.tsx).
- [V1 response contracts](../src/contracts/liveOperationsV1.ts), [WebSocket processing](../server/websocket.ts), [admin consumers](../src/components/AdminDashboard.tsx), and [session-derived markers](../src/features/network/visitorMarkers.ts).

## Required design decisions

### 1. Separate display, guidance, arrival and safety confidence

A position may be useful for showing an approximate location while being insufficient for choosing a walkway, confirming arrival, or asserting a breach. Preserve those distinctions instead of making one larger accuracy threshold authorize every action.

Keep raw observation, display-smoothed position, matched walkway point, and safety classification separate. An accuracy-weighted smoother may improve display, but must not erase a raw boundary crossing or manufacture an accurate arrival.

Browser `accuracy` describes a radius in metres; the specification describes a 95% confidence level. It is not proof of the exact position or a campus-specific performance guarantee. [W3C Geolocation](https://www.w3.org/TR/geolocation/#accuracy). The proposed 15–45m claims need actual device evidence rather than being used as fixed design facts.

A safety result needs `inside`, `outside/restricted`, `uncertain`, and `unavailable` concepts. If the uncertainty region intersects a boundary, show uncertainty or a precaution; do not immediately report a confirmed intrusion solely because its centre is inside. Keep separate geometric observations and confirmed operational state. Hysteresis requires distinct fresh observations and elapsed time; timer ticks must not manufacture observations.

### 2. Define approved, versioned safety data

Resolve an immutable safety snapshot associated with a reviewed navigation release. Record the perimeter, authorized restrictions, closure version/state, policy version, and approval provenance. Routing and safety must identify which snapshot they used.

The current four-corner constant and hardcoded restriction catalogue are test/proposal inputs until their operational authority is established. Do not union every legacy/new/hardcoded zone into one production evaluator. Import only explicitly mapped, approved restrictions; preserve their provenance.

Use validated geometry. `ST_Covers` includes polygon boundaries; `ST_DWithin` on geography uses metres. Neither predicate decides whether a tolerance is an approved access allowance. Keep uncertainty margins separate from the approved polygon. [PostGIS ST_Covers](https://postgis.net/docs/ST_Covers.html), [PostGIS ST_DWithin](https://postgis.net/docs/ST_DWithin.html).

### 3. Version the cross-layer contract before replacing V1

Recommended migration direction:

- Keep legacy UUID canvas references valid for existing records. Do not insert a navigation BIGINT into `map_canvas_id`, fabricate a canvas, or rewrite history to make the types fit.
- Add explicit navigation-release and safety-snapshot references where required. A release FK uses BIGINT; expose its identifier as a validated decimal string in JavaScript/JSON to preserve integer precision.
- Introduce a V2 observation/safety contract with raw coordinate, reported accuracy/source, observation time, server receipt time, sequence/idempotency identifier, snapshot reference, classification and reason.
- Treat client source labels and timestamps as reported provenance, not trusted proof of physical presence. Server ownership, authorization, validation, replay/order handling and expiry checks remain mandatory.
- Update SQL/RPC serializers, TypeScript parsers, repository adapters, admin feed and consumer behavior together. Specify the V1 compatibility behavior and coordinated cutover before deployment.
- If no approved safety snapshot is available, return an explicit unavailable state. Do not silently fall back to an unrelated active map and label the result current.

The interface for the spatial module should return a deterministic assessment from an observation, policy snapshot and previous state. Keep persistence, audio, network transport and UI effects outside it. TypeScript and PostGIS implementations should share policy semantics and parity fixtures; they do not literally execute the same source code.

### 4. Isolate simulation from operational tracking

The default simulator is local and makes no hosted session, alert, analytics, profile or checkout writes. It uses deterministic fixtures and the real civilian presentation/guidance components with an explicit simulation policy. Preserve `source: simulated`; never relabel it as a device fix to pass existing guards.

Production guidance and arrival tests must continue rejecting simulated fixes. Simulation can show a clearly labelled simulated arrival in its own state without confirming a real visit or checkout.

A browser DEV flag is not server authorization. Any later server-backed simulator requires a named non-production target, server-enforced environment/access checks, persistent test provenance and exclusion from operational records. Keep that as a separate opt-in stage. Reuse or adapt existing demo activation deliberately; do not add another automatic anonymous-session path.

### 5. Keep restricted data and dispatch authority explicit

Keep the current public-network projection and hidden perimeter policy as the implementation default. A visitor-facing boundary or warning layer requires approval of its geometry, labels and disclosure scope, then coordinated PRODUCT/DESIGN and projection-test updates. It must be distinct from private authoring/restricted-facility data.

Administrator history and identity media retain existing authorization, bounded access and audit behavior. A selected visitor must not automatically fetch protected ID/selfie media. Use Acknowledge and Focus visitor actions with honest persistence states. A Dispatch label requires a real, authorized dispatch integration; a map alert or return-to-gate route does not establish assistance delivery.

## Corrected implementation sequence

### Phase 0 — Environment and reproducible baseline

Inspect the intended local/staging migration ledger, actual function definitions, navigation policy version, active release/canvas links, public payload and session/alert relationships. Query only the configuration and synthetic records needed; do not export real visitor positions for diagnosis.

Trace a sample from raw fix through quality decision, walkway projection, route request, session write, safety response and admin update. Measure those timestamps independently. Record whether rejected guidance is caused by stale/weak GPS, path ambiguity, incomplete geometry, wrong release, route failure or delivery failure.

**Exit:** reproducible cases and a source/deployment comparison. No broad “nonfunctional” conclusion without runtime evidence. Existing checkout/closure priorities remain in the active delivery roadmap.

### Phase 1 — Deterministic off-site simulator

Build a local fixture panel with play/pause/speed, route interpolation, tap placement, reported accuracy control and timestamped replay. Use generic synthetic inside, near-boundary, outside, restricted, parallel-path, stale and teleport scenarios. Keep mock admin observation/alert displays in the same isolated environment.

Reuse the existing geolocation and navigation seams. Separate simulation policy from operational eligibility. Keep simulation speed independent of the existing 72m/min ETA policy. Give each scenario expected classifications and observation sequences.

**Exit:** repeatable civil/admin fixture behavior with an obvious Simulation label and assertions that no production/hosted operational requests occur. No real checkout or physical-arrival assertion is possible from the fixture.

### Phase 2 — Approved safety model and compatible database contracts

Define the V2 DTO, data types, immutable snapshot schema, approved legacy associations, unavailable behavior and migration/cutover strategy. Retain historical foreign keys and authorizations. Apply proposed SQL only in a disposable/local test database first.

Implement snapshot resolution and safety evaluation, preserving the existing review/publication gates and restricted-route filtering. Handle activation changes explicitly: old responses cannot satisfy a new map/policy version; re-evaluate or pause affected sessions under documented policy. Do not auto-activate a release during migration.

Use the installed Supabase CLI's discovered commands to create migrations; do not hardcode the sample timestamp filename from the supplied blueprint. Review permissions/RLS and advisors for the resulting schema. Retain existing function ownership and restrictive grants; do not use security-definer privileges to work around a failed policy.

**Exit:** real PostGIS tests demonstrate compatible IDs/history, correct ownership, unavailable states, client/server parity and safe map-version changes. Rollout and rollback behavior are documented.

### Phase 3 — Confidence-aware navigation and civilian feedback

Expose valid approximate positions with uncertainty even when active guidance is paused. Evaluate candidate matching policies using replay and field data. Keep current operational thresholds as defaults until evidence supports changes.

Preserve ambiguity rejection, graph continuity, freshness, closure/restriction exclusion and strict arrival criteria. Increasing a radius must not choose a parallel walkway or cross a barrier. Continue sending the matched point to the route RPC; preserve server validation of that point.

A dashed raw-to-matched connector is, at most, a labelled GPS-offset illustration. It must not imply permission to walk an unauthored segment. A navigable connector requires approved traversable geometry and restriction checks; otherwise show recovery instructions or Gate 2 planning.

Client warnings distinguish possible hazards/uncertainty from server-confirmed safety state. Keep the recently simplified civilian screen; simulator controls stay in a development panel. Preserve keyboard access, 44px targets, readable notices, optional voice, and reduced motion.

**Exit:** no false arrival from stale, weak, simulated, duplicate or ambiguous observations; uncertain location remains useful and recoverable. Candidate tolerances have recorded evidence rather than being adopted because they make a demo start.

### Phase 4 — One authoritative observation write and reliable alert delivery

Choose one canonical observation write path. RPC and WebSocket must not independently persist the same fix. Broadcast only after the authoritative write commits. Use observation IDs, session ownership, map/policy references and idempotent alert transitions.

Add a bounded pending queue/latest-observation mechanism so an in-flight update does not silently discard a meaningful transition. Apply server-side validation, rate limits and deduplication. A client-requested safety evaluation may get priority, but cannot authorize an unrestricted cooldown bypass or declare its own confirmed breach.

Define retries, offline gaps, reconnect snapshots, duplicate/out-of-order updates, expiry and checkout. Delayed writes must not revive an ended visit. Measure observed-to-committed and committed-to-admin latency before selecting a delivery target; no zero-delay guarantee.

**Exit:** one committed observation/transition produces one logical alert, recovers after reconnect and is visible to authorized administrators. Test simulations remain isolated from operational feeds.

### Phase 5 — Administrator confidence and history

Add last observation time, freshness/connection state, reported accuracy, destination and map/policy references where real data supports them. Mark unknown values explicitly.

Fetch a selected session's bounded, authorized breadcrumb history. Label it as observed locations, not an exact walked path. Break trails across stale/offline gaps, map changes and incompatible sources; distinguish raw observations from any display matching. Do not draw invented connecting movement.

Add deliberate Focus visitor and persisted Acknowledge actions. Preserve alert deduplication and the existing audited protected-profile flow. Avoid repeatedly moving the map camera for every update.

**Exit:** current, stale, unknown and simulated test records are distinguishable; history is scoped to the selected session; denied/failed requests remain visible and retryable.

### Phase 6 — Target-environment and physical-phone acceptance

After review of the concrete patch, verify target migration state, function definitions, grants/RLS, current approved snapshot and retention behavior before applying changes. Record any explicitly authorized non-production end-to-end exercise separately from local fixtures.

Use representative Android/iPhone devices over HTTPS for acquisition, accuracy distributions, near-parallel paths, stationary jitter, turns, screen lock/resume, network loss, boundaries, approved restriction warnings and arrival. Record raw evidence with appropriate minimization and retention. Confirm gate, perimeter and walkway permission with authorized site personnel.

**Exit:** approved content, measured false-match/false-alert behavior, complete registration-to-checkout consistency and a recorded operational acceptance decision. Local unit/browser results alone cannot satisfy this phase.

## Verification matrix for implementation

| Area | Required proof |
| --- | --- |
| Spatial geometry | Inside/outside/on-edge cases; uncertainty overlap; invalid/empty polygons; coordinate-order adapters; metric units; TypeScript/PostGIS parity. |
| Matching and guidance | Parallel paths, disconnected paths, barrier/closure intersections, graph continuity, weak/stale/duplicate/out-of-order fixes, jumps, reroute cooldown and old-response cancellation. |
| Arrival | Repeated usable observations at an approved entrance; no simulated operational arrival; no checkout caused by arrival/route clearing. |
| Database compatibility | BIGINT release vs UUID canvas references; V1/V2 parsers and consumers; historical data; absent snapshot; map activation; unauthorized callers; grants/RLS. |
| Telemetry | One write per observation; transition deduplication; queued changes; reconnect/offline; expiry/checkout; server evaluation and admin delivery timestamps. |
| Simulator | Deterministic replay; explicit provenance; no operational writes by default; server-backed testing only on an explicitly configured non-production target. |
| Administrator views | Selected-session history only; bounded data; stale/gap indication; protected-profile audit; acknowledged/failed/pending action states. |
| UI and field | Both themes, phone/landscape/desktop, long names, focus and reduced motion; separately recorded real-device/approved-map acceptance. |

Run `npm run lint`, `npm test`, `npm run build` and `git diff --check` after each coherent implementation slice. Extend meaningful behavior tests rather than deleting existing simulated-fix or publication tests to make the new path pass. SQL changes also require the disposable PostGIS checks; existing [GPS acceptance evidence](CAMP_CRAME_WALKWAY_GPS_ACCEPTANCE_2026-10-21.md) describes the current harness and its limits.

## Validation of the original review (28 October)

This pass added only this reviewed plan. All relative document links resolved and `git diff --check` passed. The current application passed `npm run lint`, `npm test` (349 passed, zero failures/skips), and `npm run build`; existing mixed-import and chunk-size warnings remain. These checks establish the unchanged application baseline, not implementation of the proposed GPS features. No hosted migration inspection, database changes or physical-device acceptance occurred in this review.

## Execution recommendation and pending decisions

Start with **Phase 0 plus the isolated Phase 1 simulator**. Then implement the versioned safety-data/contract correction before changing production matching or telemetry. This makes off-site behavior reviewable without weakening the live visitor safeguards.

Use one primary Codex agent with a high reasoning setting for the contract work. Relevant installed skills are `arch-design`, `supabase:supabase`, `db-schema`, `dev-isolated`, `qa-test-first` and `qa-verify`; use `maxplan` for planning and `caveman` for concise communication. The supplied Gemini model and `dev-build-spec` name are not requirements for this repository's Codex execution workflow.

Before the later database/policy phases, settle the target environment, authoritative approved perimeter/restriction source and V1 compatibility window. The Phase 1 implementation uses local simulation isolation as documented in its acceptance record. Public restriction visualization and any real dispatch integration remain separately approved scope. No production accuracy/snap/buffer values are approved by this plan.

Documentation references checked during this review: W3C Geolocation, PostGIS ST_Covers/ST_DWithin, [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), and the [Supabase changelog](https://supabase.com/changelog). The changelog markdown endpoint was unavailable to the web reader, so the HTML index was checked. Its [upcoming legacy TLS-cipher removal](https://supabase.com/changelog/cbc-tls-ciphers-deprecated) belongs in target-device compatibility checks if affected old devices are in scope; it does not justify the GPS-policy changes proposed here.
