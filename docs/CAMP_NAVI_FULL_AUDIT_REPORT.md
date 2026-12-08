# Camp-Navi Pre-Launch Technical & Security Audit: Consolidated Master Report

**Target Repository:** Camp-Navi (PNP Camp Crame Campus Wayfinding, GIS Navigation & Visitor Management System)  
**Repository Root:** `c:\Users\Mark Vasquez\Documents\OJT\PNP SYSTEM\Camp-Navi`  
**Source Baseline:** Commit `652686efa102f61624e0e17b748403a08359dfe7` + dirty worktree (`src/components/AdminDashboard.tsx`, `src/components/development/GpsFieldSimulator.tsx`, `src/components/network/NetworkMap.tsx`, `docs/CAMP_NAVI_PRE_LAUNCH_AUDIT_RUNBOOK.md`)  
**Audit Framework:** Cloudflare 6-Phase Security Audit Protocol & Andrej Karpathy Engineering Guardrails  
**Audit Profile:** `deep` (30 Ledger Units, 75 Automated Test Suites, 377 Unit/Integration Tests)  
**Audit Completion Date:** October 31, 2026  
**Launch Verdict:** ⚠️ **CONDITIONAL / HOLD** (Blocked by 1 Critical Routing Defect & 4 High-Priority Remediation Items)

---

## 1. Executive Summary & Launch Governance

This master audit report consolidates all technical, architectural, security, and functional findings across all three execution phases of the Camp-Navi pre-launch audit runbook ([CAMP_NAVI_PRE_LAUNCH_AUDIT_RUNBOOK.md](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/docs/CAMP_NAVI_PRE_LAUNCH_AUDIT_RUNBOOK.md)).

```mermaid
flowchart TD
    subgraph MultiModelTrail["Multi-Model Audit Trail"]
        P1["Phase 1: Security Lead<br>• GPT-6.1 Sol (High) ➔ Quota limit<br>• Continued via Gemini 3.8 Flash<br>• 30 Units Audited | 6 Leads"]
        P2["Phase 2: Independent Verification<br>• Gemini 4 Argon (High) ➔ 429 Quota<br>• Continued via Gemini 3.8 Flash<br>• Blinded 3-Agent Review | +3 Leads"]
        P3["Phase 3: Functional & UI<br>• Gemini 3.8 Flash (High)<br>• 377 Tests PASS | 5 Viewports<br>• 7 Defects (1 Critical Blocker)"]
    end
    P1 --> P2 --> P3
    P3 --> Decision["Consolidated Launch Gate:<br>1 Blocker + 4 High-Priority Patches"]
```

### Multi-Model Execution & Quota Adaptation Trail
In compliance with the runbook's cross-model audit schedule and radical honesty directives, all model switches and execution environments are transparently disclosed:
1. **Phase 1 (Lead Security Audit & Architecture Mapping):** Initiated under **GPT-6.1 Sol (High)** for reconnaissance, Wave 1 hunting (`hunt_http`, `hunt_identity`, `hunt_realtime`), Critic Wave 1, and initial candidate validators `val_001`–`val_003`. At 3:27 PM, upstream Sol credit limits were exhausted (`try again at 6:04 PM`). Phase 1 was adapted and completed under **Gemini 3.8 Flash (High)** using isolated subagents for `val_004`–`val_006`, Wave 2 hunting (`wave2_browser`, `wave2_sql`, `wave2_ops`), and Phase 5 record verification (`final_001`–`final_006`).
2. **Phase 2 (Independent Security Verification):** Initiated under **Gemini 4 Argon (High)**. The host encountered a 429 quota ceiling (`RESOURCE_EXHAUSTED: Individual quota reached. Resets in 30h12m`). Per user directive, Phase 2 completed under **Gemini 3.8 Flash (High)** with strict blinded initial assessments across three independent subagents (`p2_auth_ownership`, `p2_db_privacy`, `p2_concurrency_evidence`) and fresh candidate verification (`p2_new_candidate_verifier`).
3. **Phase 3 (Functional Coverage & UI Verification):** Executed natively under **Gemini 3.8 Flash (High)** across route inventory, responsive layout audits, and test suite verification.

### Host Runtime Isolation Reality
* **Windows Host Execution:** The audit host operates on Windows 10/11, where POSIX directory-descriptor traversal (`O_NOFOLLOW`) is unsupported by native Node APIs, and Docker daemon pipe escalation was unavailable for untrusted container execution.
* **Evidence Rigor:** In accordance with the audit discipline, **0 live vulnerabilities are confirmed**. All 9 security findings remain categorized as **`needs_validation`** with concrete local and deployment verification plans; no speculative severities have been invented.
* **Validator Verification:** Coverage ledger and findings schema compliance were validated inside an isolated, read-only Linux container (`maptiler/tileserver-gl:latest`, node v24.14.1, `--network none -v ro`):
  * `node validate-coverage-ledger.cjs`: **PASS (30 coverage units valid)**
  * `node validate-findings.cjs`: **PASS (9 findings valid)**

---

## 2. Architectural Security Posture

Camp-Navi exhibits mature defensive engineering patterns across its primary surface boundaries:

1. **Authentication & Identity Isolation:**
   * Administrative HTTP REST endpoints strictly validate Supabase JWT access tokens via `getUser()` and derive administrative privileges exclusively from immutable `app_metadata.role = 'admin'` ([`server/auth.ts`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/server/auth.ts#L43-L57)). Client-supplied `user_metadata` is completely ignored for authorization.
   * WebSocket connections enforce upgrade-level access token verification and enforce a single active socket connection per civilian user ID, preventing multi-tab session pollution.
2. **Geographic Invariant Controls:**
   * Tile proxy endpoints (`/tiles/:z/:x/:y.png` and `/tiles/satellite/:z/:x/:y`) enforce strict Mercator bounding box validation against Camp Crame bounds (latitude 14.5950–14.6200, longitude 121.0400–121.0650, zoom levels 12–20) via [`isTileInCampBounds`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/server/tileSecurity.ts#L17-L25). Tile fetches outside the camp perimeter are rejected before reaching upstream servers.
3. **Database Security Definers & Spatial Parameterization:**
   * Migrations utilize parameterized PostGIS spatial queries, preventing SQL injection.
   * Public map projections ([`get_active_map_layout_with_presentation_v1`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/supabase/migrations/20261012000000_cycle_9_map_presentation.sql)) filter out restricted zones, non-public edges, and unapproved entrances before returning geometry to civilian clients.
   * Alert state mutations ([`private.campnavi_apply_alert_action`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/supabase/migrations/20260820100000_cycle_6_live_operations_privacy.sql#L982)) lock rows with `FOR UPDATE` and enforce state machine rules that forbid re-opening or corrupting resolved security alerts.
4. **WebSocket Availability & Protocol Guards:**
   * Inbound frames are capped at 16 KiB (`maxPayload`), connection upgrades are rate-limited to 30/minute, and outbound live feed broadcasts are coalesced via a 350ms notification debounce and dirty-flag in-flight query loop ([`server/websocket.ts`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/server/websocket.ts#L146-L174)).

---

## 3. Comprehensive Security Findings (9 Needs-Validation Leads)

All 9 findings represent concrete, source-grounded invariant hypotheses verified across Phases 1 and 2:

| # | Fingerprint | Title | Subsystem / Sink | Core Mechanism & Decisive Blocker |
| :- | :--- | :--- | :--- | :--- |
| **1** | `campnavi/live-start-optional-qr` | Civilian live-session start has optional QR branch | WebSocket & Direct RPC | [`start_live_session_v1`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/supabase/migrations/20260820100000_cycle_6_live_operations_privacy.sql#L393) only validates QR tokens when `p_qr_token_id` is non-null. Non-demo fallback and admin UI explicitly handle unlinked sessions. **Blocker:** Product policy whether unlinked standalone telemetry is an intentional fallback or unauthorized. |
| **2** | `campnavi/ws-admin-role-refresh-ignored` | Administrator WS membership retained across role downgrade | WebSocket Gateway | Role is verified during WebSocket upgrade and cached. The periodic 60s auth monitor logs a warning on demotion but does not close active socket subscriptions. **Blocker:** Deployment session revocation topology unobserved. |
| **3** | `location-telemetry/non-monotonic-timestamp-overwrite` | Out-of-order location packet reverts coordinates backwards | PostgreSQL Telemetry Ingestion | [`record_live_location_v1`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/supabase/migrations/20260825100000_cycle_8_civilian_visitor_access.sql#L750-L780) lacks a monotonicity check (`captured_at >= session_record.last_location_at`). Delayed network packets overwrite current coordinates backwards, risking false zone alerts. **Blocker:** Runtime sandbox needed to observe packet reordering. |
| **4** | `server.ts:tile-checked-prefix-raw-upstream-path` | Coordinate validation and upstream URL use different representations | Express Tile Proxy | Coordinates are validated using `parseInt` for bounding box checks, but raw uncanonicalized URL strings are forwarded upstream ([`server.ts:112-144`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/server.ts#L112-L144)). **Blocker:** Upstream proxy normalization behavior unobserved. |
| **5** | `server/security.ts:forwarded-ip-rate-bucket-growth` | Unconditional proxy trust can bypass budgets and grow rate buckets | Express Rate Limiter | `app.set('trust proxy', 1)` resolves client IP from untrusted `X-Forwarded-For`; within 60s windows, unique keys accumulate in memory before the 10,000-bucket prune gate triggers ([`server/security.ts:21-35`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/server/security.ts#L21-L35)). **Blocker:** Ingress proxy configuration unobserved. |
| **6** | `server/security.ts:websocket-raw-remote-address-proxy-dos` | Raw `remoteAddress` in WS rate limiter risks reverse-proxy DoS | WebSocket Rate Limiter | [`socketClientKey`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/server/security.ts#L91) reads `request.socket.remoteAddress` and ignores `X-Forwarded-For`. Behind reverse proxies, all WebSocket upgrades share the proxy's IP, triggering the 30/min rate limit and causing campus-wide DoS. **Blocker:** Production reverse proxy topology unobserved. |
| **7** | `visitor-media/metadata-only-submission` | Visitor submission accepts media metadata rows without uploaded storage objects | Visitor Onboarding RPC | [`record_visitor_media_v1`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/supabase/migrations/20260825100000_cycle_8_civilian_visitor_access.sql#L468) records rows without checking `storage.objects` table existence. [`submit_visitor_visit_v1`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/supabase/migrations/20260825100000_cycle_8_civilian_visitor_access.sql#L555) derives completeness strictly from row count $\ge 3$. **Blocker:** Runtime database sandbox unavailable. |
| **8** | `visitor-retention/qr-restrict-before-visitor-cleanup` | Abandoned visitor draft can block retention worker through restrictive FK | Retention Worker | `visitor_visits.qr_token_id` has `ON DELETE RESTRICT`. Abandoned drafts hold the QR token, causing PostgreSQL foreign key error when [`cleanup_live_data_v1`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/supabase/migrations/20260820100000_cycle_6_live_operations_privacy.sql#L925) purges expired challenges, aborting media and user cleanup in [`runtimeRepository.ts`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/server/runtimeRepository.ts#L780-L815). **Blocker:** Sandbox execution needed to observe live failure. |
| **9** | `visitor-storage/retake-delete-policy-denial` | Storage RLS denies civilian delete, breaking photo retakes with 409 | Supabase Storage RLS | Storage `DELETE` on `visitor-verification` is granted exclusively to admins ([`cycle_8:323-329`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/supabase/migrations/20260825100000_cycle_8_civilian_visitor_access.sql#L323-L329)). When a visitor retakes a photo, `uploadVisitorMedia` calls `storage.remove([path])` (denied) then `upload` (`upsert: false`), failing with 409 Conflict. **Blocker:** Supabase local storage emulator unavailable. |

---

## 4. Functional, UI & Routing Defects (7 Items)

Phase 3 functional audits across routes, forms, and browser lifecycles revealed 7 defects:

### [CRITICAL - Launch Blocker] SEC-ROUTE-001: Broken SPA Fallback in `server.ts`
* **File & Line:** [`server.ts:278`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/server.ts#L278)
* **Mechanics:** The production SPA fallback is registered as:
  ```typescript
  app.get('*all', (req, res) => {
    res.sendFile(path.join(__dirname, '../dist/index.html'));
  });
  ```
  `*all` is invalid parameter syntax in Express 4.21.2 (`path-to-regexp@0.1.7`) and is an Express 5 feature. Consequently, direct navigation or page refreshes on `/scan`, `/camp-map`, or `/dev/gps-simulator` return an HTTP 404 error instead of serving the SPA.
* **Remediation:** Replace `app.get('*all', ...)` with `app.get('*', ...)`.

### [HIGH] SEC-ROUTE-002: Unreachable Visitor Log Export Panel in UI
* **File & Line:** [`src/components/AdminDashboard.tsx:64,228`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/AdminDashboard.tsx#L64-L228)
* **Mechanics:** `VisitorLogExportPanel` is imported and conditionally mounted, and helper `openVisitorExportPanel()` exists in state. However, no button in the sidebar or mobile menu triggers this dialog, rendering the export feature completely inaccessible to administrators.
* **Remediation:** Add an "Export Visitor Logs" action button in the Admin Navigation sidebar or Analytics toolbar.

### [HIGH] SEC-ROUTE-003: Admin Session Amnesia on Page Refresh
* **File & Line:** [`src/App.tsx:99-106,242-269`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/App.tsx#L99-L269)
* **Mechanics:** When an authenticated administrator reloads the browser, Supabase Auth restores the session token and sets `isAdminAuthenticated(true)`, but `viewState` initializes to `"landing"`. The admin is shown the civilian landing page with no direct button to return to the Admin Dashboard without logging out and back in.
* **Remediation:** In `src/App.tsx`, evaluate `isAdminAuthenticated` upon initial mount and set `viewState = 'admin'`.

### [MEDIUM] SEC-ROUTE-004: Missing History Cleanup on Canceling Onboarding
* **File & Line:** [`src/App.tsx:322`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/App.tsx#L322)
* **Mechanics:** Canceling out of `CivilianVisitorOnboarding` sets `viewState = 'landing'` but leaves `/scan` in the browser URL bar. Pressing F5 immediately re-launches onboarding instead of the landing page.
* **Remediation:** Call `window.history.replaceState({}, '', '/')` when canceling onboarding.

### [MEDIUM] SEC-ROUTE-005: Loss of Active Navigation State on Reload
* **File & Line:** [`src/App.tsx:328`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/App.tsx#L328)
* **Mechanics:** During active civilian navigation, the browser URL remains `/scan`. Reloading the browser unmounts the session and forces the visitor back to Step 1 of onboarding.
* **Remediation:** Persist the active session token in `sessionStorage` and sync the URL to `/navigate?session=...`.

### [LOW] SEC-ROUTE-006: Mocked "Gate Advisory" Button
* **File & Line:** [`src/components/AdminDashboard.tsx:753,1036`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/AdminDashboard.tsx#L753)
* **Mechanics:** The "Gate Advisory" button triggers a client-side `alert()` dialog instead of persisting guidelines or dispatching to gate personnel.
* **Remediation:** Connect the advisory button to an operational announcements table or remove the non-functional control.

### [LOW] SEC-ROUTE-007: Missing Telephone Number Formatting in Contacts
* **File & Line:** [`src/components/admin/LobbyContactsPanel.tsx:111-124`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/admin/LobbyContactsPanel.tsx#L111-L124)
* **Mechanics:** Contact phone numbers accept arbitrary strings without checking Philippine telephone number formatting (`(02) 8723-0401` or local extensions).
* **Remediation:** Add regex pattern validation for standard Camp Crame extension/PSTN numbers.

---

## 5. Automated Verification & Boundary Proof

```
> camp-navi@0.0.0 test
> cross-env NODE_ENV=test tsx --test "src/**/*.test.ts" "server/**/*.test.ts" "tests/**/*.test.ts"

ℹ tests 377
ℹ suites 0
ℹ pass 377
ℹ fail 0
ℹ duration_ms 5854.26
```

### Coverage Evaluation & Test Suite Strengths
1. **Philippine Timezone Boundaries (`Asia/Manila`, UTC+8):** Strict midnight and half-open UTC bounds are verified. UTC `2026-10-21T15:59:59.999Z` maps to `2026-10-21`, whereas `2026-10-21T16:00:00.000Z` flips cleanly to `2026-10-22`. Leap year bounds (`2024-02-29`) and multi-day parameter injections are thoroughly tested.
2. **GIS & Calibration Algorithms:** In-memory graph Dijkstra/A* routing, graph edge splitting, 2-point Helmert georeference calibration, and collision-free label placement are verified with automated mathematical assertions.
3. **Proposed Regression Test Suite:** Concrete test fixtures were formulated for all 9 security findings in [`camp-navi-phase3-run-1/agents/p3_verification_coverage/scratch/result.json`](file:///C:/Users/Mark%20Vasquez/.codex/visualizations/2026/10/31/01a190ca-eb03-78b1-9294-8cc47356033d/camp-navi-phase3-run-1/agents/p3_verification_coverage/scratch/result.json):
   - `tests/backend/live-session-qr-policy.test.ts`
   - `tests/backend/websocket-auth-monitor.test.ts`
   - `tests/backend/live-location-monotonic.test.ts`
   - `tests/backend/tiles-security.test.ts`
   - `tests/backend/rate-limit-cardinality.test.ts`
   - `tests/backend/websocket-proxy-ip.test.ts`
   - `tests/backend/visitor-media-storage-integrity.test.ts`
   - `tests/backend/retention-foreign-key.test.ts`
   - `tests/backend/storage-visitor-retake.test.ts`

---

## 6. Responsive Viewport & Usability Audit

Systematic review of responsive viewports and touch layouts:
* **Mobile (320 x 568 - iPhone SE):** Search topbar constrained to 296px usable width; dedicated `@media (max-width: 767px) and (max-height: 640px)` scroll rule prevents category header clipping; directions peek height compresses to 60px.
* **Mobile (400 x 800 - Standard Android):** >550px visible map canvas during directions preview; zero control clipping.
* **Tablet (768 x 1024 - iPad):** Collapsible sidebar rail (`w-16` / `w-64`) active; directory panel toggles smoothly without crushing the map below 1024px width.
* **Desktop (1440 x 900):** Multi-column KPI layout; side-by-side visitor ledger (`390px`) and MapLibre GL map.
* **Mobile Landscape (height $\le$ 480px):** Map controls switch from vertical to horizontal layout; drawer peek compresses to 104px.
* **Touch Target Standards:** All interactive action buttons meet or exceed the $44\times 44\text{px}$ minimum target requirement.

### Flow Distinctness Verification
The audit confirmed strict architectural, visual, and behavioral separation among critical civilian actions:
1. **SOS Help:** Rose informational banner (`text-rose-700`) explaining Camp-Navi does not dispatch police and showing Gate 2 instructions. Does **not** end the session.
2. **Exit Now:** Immediate GPS walking route to Gate 2 (`Navigation2` icon); maintains active navigation session.
3. **Visitor Checkout ("Leave Camp"):** Explicit confirmation modal followed by `checkOut()` RPC live session termination and logout.

---

## 7. Route, Screen, and Endpoint Directory

Documented in [`camp-navi-phase3-run-1/ROUTES-SCREENS-INVENTORY.md`](file:///C:/Users/Mark%20Vasquez/.codex/visualizations/2026/10/31/01a190ca-eb03-78b1-9294-8cc47356033d/camp-navi-phase3-run-1/ROUTES-SCREENS-INVENTORY.md):
* **Client Routes:** `/` (Civilian Explorer), `/scan` (Visitor Onboarding), `/camp-map` (Public Map View), `/dev/gps-simulator` (DEV Simulator).
* **Admin Modules:** Map View, Live Activity & Alerts, Network Map Builder, Analytics, GPS Simulator, Contacts, Export.
* **Backend Endpoints:**
  * Public REST: `GET /api/public/facility-congestion`, `GET /api/public/roadblocks`, `GET /api/config`.
  * Civilian Session REST: `POST /api/live/sessions/check-in`, `POST /api/live/sessions/:sessionId/location`, `POST /api/live/sessions/:sessionId/check-out`.
  * Admin REST: `GET /api/qr-payload`, `GET /api/qr-payload/:gateCode`, `POST /api/admin/roadblocks/:id/toggle`, `GET /api/live/sessions`, `GET /api/live/alerts`, `GET /api/live/location-history`, `POST /api/live/alerts/:alertId/action`, `POST /api/live/cleanup`.
  * Geographic Tile Proxies: `GET /tiles/:z/:x/:y.png`, `GET /tiles/satellite/:z/:x/:y`.
  * Kubernetes Probes: `GET /healthz`, `GET /readyz`.
  * WebSocket Gateway: `GET /ws` with subprotocol `campnavi.ws.v1`.

---

## 8. Prioritized Pre-Launch Remediation Roadmap

To transition from **HOLD** to **PRODUCTION READY**, the engineering team should execute the following prioritized patches:

```mermaid
flowchart LR
    subgraph PriorityA["Immediate Phase A (Launch Blocker)"]
        Fix1["Fix server.ts:278<br>Change *all to *"]
    end
    subgraph PriorityB["Priority Phase B (Functional & UI)"]
        Fix2["Wire Export Button in AdminDashboard.tsx"]
        Fix3["Add Admin Session Restore in App.tsx"]
        Fix4["Clean History State on Onboarding Cancel"]
    end
    subgraph PriorityC["Priority Phase C (Security & Database)"]
        Fix5["Add Storage Owner DELETE Policy (Cycle 8)"]
        Fix6["Harmonize WebSocket Proxy IP Resolution"]
        Fix7["Enforce Monotonic Telemetry Ingestion"]
        Fix8["Fix Retention Foreign Key Restrict Collision"]
    end
    PriorityA --> PriorityB --> PriorityC
```

### Phase A: Launch-Blocking Hotfix (Deploy Immediately)
1. **Fix SPA Fallback Wildcard ([`server.ts:278`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/server.ts#L278)):**
   ```diff
   - app.get('*all', (req, res) => {
   + app.get('*', (req, res) => {
       res.sendFile(path.join(__dirname, '../dist/index.html'));
     });
   ```

### Phase B: High-Priority Functional Fixes
2. **Expose Export Button in Admin UI ([`src/components/AdminDashboard.tsx`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/components/AdminDashboard.tsx#L228)):**
   Add a button in the Analytics toolbar calling `openVisitorExportPanel()`.
3. **Restore Admin Session ViewState on Mount ([`src/App.tsx`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/App.tsx#L99)):**
   In the session change listener, set `setViewState('admin')` if `user.app_metadata.role === 'admin'`.
4. **Clean Navigation URL History on Cancel ([`src/App.tsx:322`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/src/App.tsx#L322)):**
   Execute `window.history.replaceState({}, '', '/')` upon canceling visitor onboarding.

### Phase C: Database & Security Hardening
5. **Enable Civilian Photo Retake in Storage RLS ([`supabase/migrations/20260825100000_cycle_8_civilian_visitor_access.sql`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/supabase/migrations/20260825100000_cycle_8_civilian_visitor_access.sql#L323)):**
   ```sql
   CREATE POLICY "visitor_verification_owner_delete" ON storage.objects
     FOR DELETE TO authenticated
     USING (bucket_id = 'visitor-verification' AND (storage.foldername(name))[1] = auth.uid()::text);
   ```
6. **Harmonize WebSocket Proxy Client IP ([`server/security.ts:91`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/server/security.ts#L91)):**
   Update `socketClientKey` to inspect `request.headers['x-forwarded-for']` when proxy trust is enabled.
7. **Enforce Monotonic Telemetry Timestamps ([`20260825100000_cycle_8_civilian_visitor_access.sql:750`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/supabase/migrations/20260825100000_cycle_8_civilian_visitor_access.sql#L750)):**
   ```sql
   IF captured_at_value < session_record.last_location_at THEN
     RETURN;
   END IF;
   ```
8. **Fix Retention Foreign Key Restrict Collision ([`20260820100000_cycle_6_live_operations_privacy.sql:925`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/supabase/migrations/20260820100000_cycle_6_live_operations_privacy.sql#L925)):**
   In `cleanup_live_data_v1`, add `AND NOT EXISTS (SELECT 1 FROM public.visitor_visits vv WHERE vv.qr_token_id = live_qr_challenges.token_id)` to the expired challenge deletion predicate.

---

### Canonical Artifact Directory Links
All per-phase ledgers, prompts, schema outputs, and validator run logs are preserved in:
- **Phase 1 Root:** [`camp-navi-phase1-run-1`](file:///C:/Users/Mark%20Vasquez/.codex/visualizations/2026/10/31/01a190ca-eb03-78b1-9294-8cc47356033d/camp-navi-phase1-run-1/REPORT.md)
- **Phase 2 Root:** [`camp-navi-phase2-run-1`](file:///C:/Users/Mark%20Vasquez/.codex/visualizations/2026/10/31/01a190ca-eb03-78b1-9294-8cc47356033d/camp-navi-phase2-run-1/REPORT.md)
- **Phase 3 Root:** [`camp-navi-phase3-run-1`](file:///C:/Users/Mark%20Vasquez/.codex/visualizations/2026/10/31/01a190ca-eb03-78b1-9294-8cc47356033d/camp-navi-phase3-run-1/REPORT.md)
- **Master Consolidated Markdown Document:** [`docs/CAMP_NAVI_FULL_AUDIT_REPORT.md`](file:///c:/Users/Mark%20Vasquez/Documents/OJT/PNP%20SYSTEM/Camp-Navi/docs/CAMP_NAVI_FULL_AUDIT_REPORT.md)
