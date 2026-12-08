# Isolated GPS simulator — usage and acceptance

Recorded: 29 October 2026, Asia/Manila. Scope: Phase 0 local inventory and Phase 1 of the [reviewed GPS/geofencing plan](GPS_GEOFENCING_IMPLEMENTATION_PLAN.md).

## Run and use

Run the normal development server and open `/dev/gps-simulator`. The landing page's civilian access dialog also exposes **Open isolated GPS simulator** in development builds. With a standalone Vite preview, use `npm exec vite -- --host localhost --port 5174 --strictPort` and open `http://localhost:5174/dev/gps-simulator`.

1. The Civilian view starts with a synthetic Gate 2 → Test Clinic route. Search can select Test Administration Office instead.
2. Press **Auto-walk** to start the real civilian route-start/guidance flow. Controls offers 1× or 3× movement, pause, reported accuracy and reset. The ETA policy remains 72m/min; replay speed does not change that policy.
3. Switch to **Admin preview** for the raw simulated position, accuracy, observation age/time in PHT, geometric walkway match and local safety journal. A displayed match alone does not establish a usable fresh observation.
4. **Freeze observations** lets a previously active route become stale after the existing 15-second freshness window. **Tap-map placement mode** places a synthetic fix on the civilian or admin map. The header keeps test provenance visible.
5. Presets cover safe, boundary overlap, outside, synthetic restricted area, restriction-edge overlap, parallel-path ambiguity, weak/stale GPS and an implausible jump. Each preset clears the local journal. Use the jump preset during active guidance; stale also resets the civilian preview so its older timestamp is actually used.
6. **Export timestamped observations** downloads a local JSON journal. Import accepts only this fixture's versioned simulated format, 2–120 ordered observations, at most 512KB and five minutes. **Replay observations** uses imported observations when loaded, otherwise the current journal. It preserves relative timing and rebases absolute timestamps to the new run. Recorded replay ignores the Auto-walk speed setting.

Reset clears the journal and imported replay. A hidden tab stops walking/replay and freezes observations; unfreeze, reset or start Auto-walk deliberately when returning. No simulated arrival checks out a visit.

## Isolation and operational defaults

The development entry lazy-loads the simulator directly, without mounting `App` or its authentication/session bootstrap. The simulator supplies a synthetic draft to the existing local route solver, a managed observation stream and an explicit development simulation policy. Live operational-overlay polling is disabled for this composition. No account, real GPS permission, live visitor hook or checkout callback is used.

`source: simulated` is preserved through sampling, matching, progress, export and replay. Default operational matching, HUD eligibility and arrival continue rejecting simulated fixes. The existing 25m accuracy limit, 8m raw match tolerance, ambiguity rejection, jump guard and repeated-observation arrival criteria are retained. Weak, stale and future observations do not gain eligibility through simulation mode. No SQL tolerance was widened.

The local journal evaluates the existing client boundary classifier and a separate synthetic no-go rectangle. It requires distinct observations spanning at least two seconds before confirming a transition and deduplicates sustained states. It retains at most 120 observations and 100 events. Uncertainty overlap stays uncertain. This is test policy, not an approved campus safety snapshot or a server-confirmed alert. Civilian public projection continues hiding restricted geometry; only the local admin preview shows the synthetic zone.

The simulator is a local testing surface, not an offline basemap. Existing map tiles and development assets can still load over HTTP/WebSocket. Production compilation eliminates the simulator component, test fixture, styles and entry link.

## Phase 0 environment inventory

Only configuration/schema metadata was read; no visitor rows were queried and no database changes were applied.

- The application's configured Supabase URL names a hosted target. Its migration ledger and deployed functions were not inspected in this slice.
- Docker is available; host Supabase CLI and `psql` were not found.
- Running containers include local PostGIS, Redis and object storage. The running database's actual role/database are `camp_navi`; repository environment defaults do not establish the running container's configuration.
- A `BEGIN READ ONLY` query against the local `camp_navi` database found `camp_navigation.releases` absent, `supabase_migrations.schema_migrations` absent, and the legacy `private.campnavi_active_safety(double precision,double precision)` signature absent.

This local database is therefore unsuitable as evidence that the hosted migration state matches the repository. Full Phase 0 deployment comparison and operational timestamp tracing remain open. No release was activated and no V1 UUID/BIGINT association was changed.

## Verification

- `npm run lint`: passed.
- `npm test`: 357 passed, zero failures/skips. Added behavior coverage for deterministic sampling, explicit simulation eligibility/arrival, duplicate transitions, uncertainty, stale/future observations and replay import provenance/order validation. Existing operational rejection assertions remain.
- `npm run build`: passed. Existing mixed-import/chunk-size warnings remain. Production asset inspection found no `GPS Field Simulator`, `synthetic-gps-fixture`, simulator entry label or simulator stylesheet marker.
- `git diff --check`: passed.
- Browser acceptance: Auto-walk started real civilian guidance and reached simulated arrival. Export → reset → import → recorded replay also reached simulated arrival. Sustained synthetic restriction generated one event; boundary overlap stayed uncertain; outside confirmed after distinct observations; parallel-path match was refused; weak/stale GPS and an implausible jump paused active guidance. Tap placement changed the synthetic raw observation. End route confirmation cleared directions without checkout.
- Network isolation: an untruncated browser capture across startup, Auto-walk, admin preview, scenario loading and route clearing recorded 139 requests/events, consisting only of GET and development WebSocket traffic. No Supabase-host or `/api/` request occurred. The App, Supabase bootstrap and live-session hook modules were absent from the request list. This proves the exercised local composition; it is not a hosted integration test.
- Responsive/accessibility: checked 320×740, 390×844, 740×360 and 1280×800 layouts, light/dark surfaces, visible keyboard focus and the reduced-motion environment. Measured simulator controls had no target below 44px and no page horizontal overflow. Temporary viewport/media overrides were restored. Browser warning/error log was empty.

Detailed browser/network and responsive evidence is retained under `.system_generated/qa/gps-simulator/`. These checks do not establish physical-device GPS performance, target deployment state, approved campus geometry, real alert delivery or real registration-to-checkout acceptance. Phases 2–6 remain planned.
