# Camp-Navi system polish assessment — 4 November 2026

## Decision and implementation integrity

**The next work should fix access, dialog usability, and trustworthy operational feedback before cosmetic changes.** The product has a coherent map/navigation design, but several rendered states still conflict with its accessibility and status rules.

Product-specific coherence: **PASS**. Interaction and operational-status consistency: **FAIL pending the findings below**. This assessment does not replace a security audit or approve deployment.

The user approved assessment and a prioritized backlog before implementation. No application, server, database, or design-system source was changed. The client deployment handover package remains deferred until polishing and acceptance are complete.

## Revision and evidence boundaries

- Inspected HEAD: `32e2310e1bd0ebb525c13b11ef222595c03a8120` on `Admin_v2`.
- Existing untracked `docs/SESSION_HANDOFF_2026-11-04.md` was preserved.
- Read the root `AGENTS.md`, `PRODUCT.md`, `DESIGN.md`, session handoff, UI audit playbook, and relevant components/hooks.
- Browser: local Brave/Chromium through the supported browser tools. Viewport overrides: 320×568, 390×844, 568×320, 768×1024, and 1440×900. These were selective checks, not a full screen-by-viewport cross-product. Browser viewport override was reset afterward.
- Ran standalone Vite on loopback port 5191. Its Supabase URL pointed to localhost with a placeholder publishable key. No hosted administrator account, real visitor record, identity image, or device coordinate was used.
- Civilian navigation review used the existing isolated GPS Field Simulator with synthetic destinations and observations. Simulation does not establish physical route/GPS acceptance.
- Administrator review used the real components in an ignored standalone harness under `.system_generated/polish-assessment/`. Data was synthetic; unavailable-service states were deliberate. The harness does not establish successful protected API access or a full authenticated deployment.
- Scratch harness files are local assessment tools, excluded from production bundling and not part of the portable report.
- The audit playbook requests a bundled implementation detector. Its executable was unavailable in the checked command path, pinned user cache, and source package dependency location. No detector findings or detector pass are claimed. Findings below come from source tracing, browser accessibility state, layout measurements, and the production build.
- No remote migration, shared deployment, hosting change, or client communication occurred.

Evidence labels: **Browser** means observed in rendered components; **Source** means directly traceable implementation behavior; **Build** means current production output. Inferences and untested conditions are stated separately.

## Provisional audit score

This score describes the inspected states. It is not a whole-system accessibility certification, performance benchmark, or release approval.

| Dimension | Score / 4 | Evidence |
| --- | ---: | --- |
| Accessibility | 2 | Named navigation controls and a native activity dialog exist; mobile access naming, several modal focus paths, and onboarding contrast fail the intended standard. |
| Performance | 2 | Lazy loading exists, but the landing App boundary remains large and mixed import warnings persist. Physical slow-device timings were not measured. |
| Theming | 3 | Civilian surface tokens and light/dark variants are established. The measured light-theme progress label has insufficient contrast. |
| Responsive design | 2 | Search, access, builder, and export have responsive provisions. The loaded QR dialog exceeds the small-phone viewport. |
| Implementation integrity | 2 | Product-specific safety distinctions are explicit in many flows. Some operational panels and analytics captions still imply facts their inputs do not establish. |
| **Total** | **11 / 20** | **Playbook band: Acceptable, significant work needed. This band does not mean ready to release.** |

## Coverage and remaining proof

| Area | Work completed | Limit |
| --- | --- | --- |
| Landing and access | Mobile accessible naming, dark/light appearance, access dialog bounds, initial focus, close/focus return; desktop navigation source review. | No real administrator sign-in performed in this assessment. |
| Civilian onboarding | Demo terms screen, 320/390px layouts, progress contrast, cancel dimensions, cancel returning to `/`; photo/admission and failure-state source review. | No legal acknowledgement submitted, real GPS/camera permission granted, media uploaded, or live admission executed. Later steps need a disposable end-to-end acceptance run. |
| Civilian map/navigation | Synthetic preview, shared search/categories, empty search, Escape/focus restoration, More, SOS help, short-landscape inspection. | No physical gestures, real GPS, live checkout, arrival field test, or iOS engine acceptance. |
| Public map failure | Unavailable source shows an explicit map error, Retry map, and no started live guidance. | Published cloud content and target network release were not validated. |
| Admin shell and maps | Desktop/tablet/mobile shell; visitor map; builder unavailable-auth state, disabled editing/save/publication controls, source review of builder operations. | Dashboard rendered standalone. Fixture navigation adds height; its vertical geometry is not a production viewport measurement. No draft saved or published. |
| Analytics and activity | Empty/unavailable component states, metric captions, history retry, disabled Gate Advisory and Export shown, source timestamps. | No actual protected visitor history retrieved. |
| Visitor activity | Native modal, initial close focus, keyboard navigation remaining in the dialog, no-linked-session state. | Populated protected profile/media remains source-reviewed only. |
| QR/export/logout/contacts/roadblocks | Real components with synthetic inputs, modal bounds/focus, unavailable sources, export format controls. | Completed CSV/Word/PDF output files remain uncertified. |
| Performance | Current Vite/esbuild output and import graph inspection. | No Lighthouse score, CPU profile, Web Vitals, frame-rate measurement, or production-network timing is claimed. |

## Prioritized backlog

**11 findings: P0 = 0; P1 = 7; P2 = 4; P3 = 0.** No new backend security failure is asserted by this report.

### POL-01 — P1: Mobile system-access button has no accessible name

- **Location:** `src/components/LandingPage.tsx:281` and `:283`.
- **Category:** Accessibility.
- **Proof — Browser + Source:** Below the `sm` breakpoint, the text `Sign In / Access` is `display:none`; the icon is `aria-hidden`; the button has no independent label. Browser accessibility output exposes an unnamed popup button. Its DOM textContent still contains the hidden text, which is not evidence of an accessible name.
- **Impact:** Screen-reader users cannot identify the main access action on phones.
- **Standard:** Named controls, WCAG 4.1.2.
- **Fix:** Give the button a persistent accessible name. Preserve its dialog relationship and expanded state.
- **Acceptance:** At 320px and 390px, accessibility output announces a meaningful name, button role, and expanded/collapsed state. Keyboard activation opens access and close returns focus.
- **Suggested command:** `/ui-harden`.

### POL-02 — P1: Loaded civilian QR dialog clips its title, close action, and footer on a small phone

- **Location:** `src/components/admin/VisitorAccessQrPanel.tsx:80` and `:123`.
- **Category:** Responsive design / Accessibility.
- **Proof — Browser:** With a synthetic QR payload at 320×568, the section was 854px high, from **y = -143 to 711**. Its close button was from **y = -122 to -82**. Section overflow was `visible`; it has no bounded internal scrolling. The QR itself appeared, but the title/close and lower actions were outside the viewport. Escape did not dismiss it.
- **Cause — Source:** A centered fixed overlay contains an unconstrained panel and fixed-size QR image. This is separate from the previously fixed export dialog.
- **Impact:** A phone user may have to reload to leave the QR screen or cannot reach regeneration/download controls normally.
- **Fix:** Bound panel height to available dynamic viewport space; keep a reachable header/close control and scroll the content. Let the QR fit the available width. Preserve a clearly scannable code.
- **Acceptance:** Loaded, loading, and error states work at 320×568 and short landscape. Title/close remain reachable; all actions can be scrolled into view without page-level horizontal overflow.
- **Suggested command:** `/ui-responsive`.

### POL-03 — P1: Several custom modal dialogs do not contain keyboard focus

- **Locations:** `src/components/admin/VisitorAccessQrPanel.tsx:81`; `src/components/admin/VisitorLogExportPanel.tsx:230`; `src/components/LogoutConfirmationDialog.tsx:40`; `src/components/admin/LobbyContactsPanel.tsx:195`; `src/components/admin/TacticalRoadblocksPanel.tsx:80`.
- **Category:** Accessibility / Implementation integrity.
- **Proof — Browser:** Tab from the QR download link, export's final format control, and logout's OK action could move out of the dialog and then onto a background fixture button. Shift+Tab from the contacts close control moved to the background fixture theme button. QR and export mounted without initial focus inside their dialogs. QR did not respond to Escape.
- **Proof — Source:** These custom `aria-modal` containers lack complete focus containment/restoration. Roadblocks also lacks an Escape/focus lifecycle; that part was source-confirmed rather than a separate keyboard reproduction.
- **Impact:** Keyboard users can interact with obscured controls and lose their place. An `aria-modal` attribute alone does not implement modality.
- **Fix:** Follow the established visitor activity native-dialog behavior or implement equivalent focus entry, containment, dismissal, and restoration. Preserve nested-dialog behavior and callbacks. Choose the smallest consistent change after checking stacking requirements.
- **Acceptance:** Forward/backward Tab stays inside each open modal; Escape closes only the appropriate modal; focus returns to the opener or a valid fallback. Background controls cannot be activated while modal interaction is active.
- **Suggested command:** `/ui-harden`.

### POL-04 — P1: Onboarding progress text has insufficient light-theme contrast

- **Location:** `src/components/CivilianVisitorOnboarding.tsx:600`.
- **Category:** Accessibility / Theming.
- **Proof — Browser:** `Step 1 of 3` rendered at 10px, weight 700, with foreground `oklch(0.704 0.04 256.788)` over main background `oklch(0.984 0.003 247.858)`. Converting the measured OKLCH colors to linear sRGB and computing relative luminance gives approximately **2.51:1**.
- **Impact:** Progress and the current step are difficult to read, especially outdoors or with reduced vision.
- **Standard:** Normal-text target 4.5:1 in `DESIGN.md`; WCAG 1.4.3. Bold 10px text does not qualify for the large-text threshold.
- **Fix:** Use a darker light-theme text value and an appropriate dark-theme value. Review nearby tiny secondary labels in the affected components without recoloring the entire application.
- **Acceptance:** Measured contrast reaches at least 4.5:1 for the step labels in both themes; text remains readable at enlarged text settings.
- **Suggested command:** `/ui-harden`.

### POL-05 — P1: Failed operational reads are confused with empty data

- **Locations:** `src/components/admin/TacticalRoadblocksPanel.tsx:33`; `src/components/admin/LobbyContactsPanel.tsx:256` and `:267`.
- **Category:** Implementation integrity / Failure recovery.
- **Proof — Browser + Source:** The roadblocks fixture received an invalid API payload from the standalone Vite server; after loading, it showed the heading and refresh/close controls with a blank list and no error/status explanation. The loader silently ignores non-OK responses and catches errors without setting failure state. Contacts with an unreachable localhost service showed `TypeError: Failed to fetch` together with `No active lobby contacts yet. Select Edit to add the first number.`
- **Impact:** Operators cannot distinguish unavailable information from a verified empty configuration. Contacts also exposes a technical exception instead of a useful recovery explanation.
- **Fix:** Separate loading, successful-empty, successful-populated, and failed states. Preserve existing data on refresh failure, label it as potentially stale, and offer retry. Show empty-state setup guidance only after a successful empty read.
- **Acceptance:** Malformed payload, network failure, and non-2xx responses show actionable unavailability. Successful empty responses show the appropriate empty message. Successful retry replaces the error. No fabricated success or local mutation is introduced.
- **Suggested command:** `/ui-harden`.

### POL-06 — P1: Roadblock wording promises automatic real-time detours

- **Locations:** `src/components/admin/TacticalRoadblocksPanel.tsx:96` and `:67`; `src/hooks/useCampusMapOperations.ts:6`; `src/hooks/useNetworkNavigation.ts:52`; `server/roadblocks.ts:42`.
- **Category:** Implementation integrity / Operational copy.
- **Proof — Browser + Source:** The panel says `Scheduled closures broadcast real-time detours to all active civilian sessions`. The current navigation hook derives a closure advisory separately from route geometry; its operational overlay polls every 20 seconds. The server registry is process memory. `PRODUCT.md` explicitly leaves reliable server-enforced detours and durable closure state as future work. A successful toggle confirms a server update, not receipt by every visitor or a computed detour.
- **Impact:** Operators may rely on a routing capability and delivery guarantee this release does not establish.
- **Fix:** Describe closure advisories and confirmed save state accurately. Do not add durable closures or routing changes as an incidental polish fix.
- **Acceptance:** Header, toggle success, and related guidance make no universal delivery or automatic-detour promise. Keep existing protected save/error behavior.
- **Suggested command:** `/ui-copywrite`.

### POL-07 — P1: Analytics captions infer verified safety from unavailable/zero input

- **Location:** `src/components/AdminDashboard.tsx:1327`, `:1374`, and `:1394`.
- **Category:** Implementation integrity / Operational status.
- **Proof — Browser:** The standalone dashboard with no live feed displayed zeros with `Active visitor flow verified`, `All visitors currently inside campus`, and `All visitors on public paths`.
- **Cause — Source:** Analytics initializes to zeros and sessions to an empty array. These captions depend on zero counters or are unconditional; they do not check `connectionState`, `analytics.asOf`, freshness, or whether any visitors are observed.
- **Boundary:** The harness deliberately renders the dashboard directly, including its signed-out component state. The real App guards the dashboard and can unmount it after sign-out; this is not an authentication-bypass finding. Source inspection shows the same captions are not conditioned on a connected, current feed.
- **Impact:** While a signed-in feed is connecting, unavailable, stale, or empty, metric cards can imply a verified operational condition. Even a successful zero count does not prove every physical visitor is inside campus or on a public path.
- **Fix:** Display unavailable/last-updated state and describe observed counts. Distinguish an empty observed population from positive verification of all visitors.
- **Acceptance:** Test loading, disconnected, stale, connected-empty, and connected-populated inputs. No unavailable or empty input produces an unqualified safety claim.
- **Suggested command:** `/ui-copywrite` with `/ui-harden` state handling.

### POL-08 — P2: Eager civilian imports keep the landing App boundary large

- **Location:** `src/App.tsx:2` and `:3`; `src/components/CivilianNavigation.tsx:13`.
- **Category:** Performance.
- **Proof — Source + Build:** Civilian navigation and onboarding are static App imports. The nominally lazy `CivilianNetworkScreen` is also imported through static paths. Current build: App JS **828.37 kB / 182.19 kB gzip**; NetworkMap JS **1,155.31 kB / 315.38 kB gzip**; MapLibre worker **508.31 kB**. Mixed static/dynamic import warnings also name VisitorProfilePanel and Supabase.
- **Boundary:** These are output sizes, not network timings. This report does not claim the NetworkMap chunk is fetched on the landing page or that every mixed-import warning deserves a change.
- **Impact:** The initial App boundary includes code/data unrelated to landing interactions, increasing transfer/parse work on constrained devices.
- **Fix:** Measure the production landing resource graph, then isolate meaningful civilian/onboarding boundaries. Keep shared authentication clients stable. Address actual dependency paths rather than suppressing warnings or splitting arbitrary vendor files.
- **Acceptance:** Compare the same production route, build settings, and compressed sizes before/after. Confirm deferred code is absent from the initial landing request graph and appears when its flow opens. Recheck recovery, `/scan`, `/camp-map`, `/navigate`, and admin startup.
- **Suggested command:** `/ui-speed`.

### POL-09 — P2: Some administrator timestamps depend on the workstation timezone

- **Locations:** `src/components/admin/VisitorLogExportPanel.tsx:42` and `:122`; `src/components/admin/VisitorProfilePanel.tsx:38`; `src/components/admin/VisitorAccessQrPanel.tsx:19`.
- **Category:** Implementation integrity / Consistency.
- **Proof — Source:** These formatters use the browser's default timezone. Activity Stream explicitly uses `Asia/Manila`. A workstation in another timezone therefore formats the same instant differently across surfaces. The current browser was in the expected local timezone, so a visible mismatch was not reproduced on it.
- **Impact:** Operators comparing records or QR expiry across devices can misread times with no timezone label.
- **Fix:** Apply the established Philippine-time convention to operational records and exports; label the timezone. If QR expiry intentionally uses local device time, make that choice explicit.
- **Acceptance:** The same synthetic UTC timestamp gives the intended Philippine date/time under at least two browser timezone settings, including near a Philippine midnight boundary. Check export timestamps and filename dates separately.
- **Suggested command:** `/ui-harden`.

### POL-10 — P2: Visitor export labels the last activity time as a check-in event

- **Location:** `src/components/admin/VisitorLogExportPanel.tsx:143` and `:147`.
- **Category:** Implementation integrity / Record semantics.
- **Proof — Source:** A session row uses `session.lastActive || session.createdAt` as its timestamp but always sets event type to `Visitor check-in`. For a synthetic session created at 00:00Z and last active at 00:01Z, the expression selects 00:01Z for a row labeled check-in. Details also unconditionally start with `Active visitor`.
- **Impact:** A current-session snapshot can be mistaken for a historical admission event. Later activity must not silently replace an admission timestamp.
- **Fix:** Decide whether this export represents session snapshots or check-in events. Label snapshots as such, or use the authoritative admission event/time for check-ins. Preserve the existing explicit loaded-record scope; do not silently expand to all retained visitors.
- **Acceptance:** Synthetic records with different created/last-active times and terminal statuses export truthful event/status/time combinations. Verify actual completed CSV and document contents after fixing; that file-level proof remains open now.
- **Suggested command:** `/ui-harden` with `/ui-copywrite`.

### POL-11 — P2: Several primary/close controls miss the project's 44px target

- **Locations:** `src/components/LandingPage.tsx:199`, `:281`, `:285`; `src/components/CivilianVisitorOnboarding.tsx:594`; `src/components/admin/TacticalRoadblocksPanel.tsx:103`.
- **Category:** Responsive design / Interaction consistency.
- **Proof — Browser + Source:** Landing access was approximately 39×40px and theme/close 40×40px; onboarding cancel measured 36×36px. Roadblocks uses a 32px close control. These are outside the intentionally compact civilian map-control stack.
- **Impact:** Small dismiss/access targets are harder to tap reliably on phones.
- **Standard boundary:** This is a project 44px target/design-consistency finding. It is not a claim that every 32–40px control fails WCAG 2.5.8. The requested 36px civilian map controls and native map-provider controls are not blanket violations.
- **Fix:** Increase the affected hit areas without unnecessarily enlarging icons or changing the map-control exception.
- **Acceptance:** Affected project primary/close targets are at least 44×44 CSS pixels, do not collide on a 320px layout, and retain visible focus indication.
- **Suggested command:** `/ui-responsive`, followed by `/ui-polish`.

## Patterns and positive findings

- **Pattern:** Custom modal implementations vary. VisitorActivityModal and EndRouteConfirmationDialog already demonstrate stronger focus lifecycle handling than the older panels. Reuse the established behavior without an application-wide modal framework rewrite.
- **Pattern:** Data-source availability and the meaning of zero/empty input are not consistently reflected in copy. Fix state modeling before adding visual emphasis.
- **Pattern:** Small light-theme secondary labels need selective contrast checks. Existing light/dark token decisions should guide changes.
- **Positive:** The export dialog still fits 320×568: top/bottom **12/556**, body client/scroll heights **450/536**, with a scrollable body. Its earlier responsive fix should be preserved.
- **Positive:** System access fits the same phone viewport with internal scrolling. It focuses its close action on entry and returns focus to its trigger.
- **Positive:** Onboarding cancel returns to `/`. No cancellation regression was observed.
- **Positive:** Civilian search has a named combobox, categories, a useful no-results state and Reset search. Escape eventually restores the route-search trigger; an immediate pre-render body focus snapshot was not treated as a defect.
- **Positive:** SOS explicitly says the app does not send an alert or dispatch assistance. End Route, arrival, gate routing, and checkout remain separate product actions.
- **Positive:** The native activity dialog contains focus and renders an explicit no-linked-session state. Activity source failure provides retry. Gate Advisory remains disabled and labeled unavailable.
- **Positive:** The public map gives an explicit failed-source message and Retry map rather than presenting started guidance.
- **Positive:** The builder disables mutation/publication without administrator access and labels the campus proposal as requiring review. No cloud mutation was attempted.
- **False-positive exclusions:** Frosted surfaces, 36px civilian map controls, the 3D satellite naming decision, and retained unreviewed source proposals are documented product choices. Do not replace them through a generic style cleanup.

## Recommended implementation batches

| Batch | Findings | Work and stop condition |
| --- | --- | --- |
| A — Access and dialogs | POL-01, POL-02, POL-03, POL-04, POL-11 | Fix naming, QR bounds, modal keyboard lifecycle, measured progress contrast, and affected hit areas. Stop when phone/landscape/desktop and forward/backward keyboard checks pass. No authentication/RPC changes. |
| B — Trustworthy states and records | POL-05, POL-06, POL-07, POL-09, POL-10 | Separate failed/empty/stale reads, correct operational claims and export semantics, and align timestamps. Stop when synthetic failures, zeros, stale data, cross-timezone values, and actual export contents are truthful. No durable-detour feature expansion. |
| C — Loading performance | POL-08 | Capture production initial resources, adjust meaningful lazy boundaries, and repeat identical measurements and route checks. Stop when the initial landing cost measurably improves without behavior regressions. |
| D — Final polish and acceptance | Recheck A–C plus coverage gaps | `/ui-polish` for visual consistency after behavior stabilizes; repeat `/ui-audit` and required repository checks. Record remaining physical-device and client responsibilities. |

Suggested command order: `/ui-harden`, `/ui-responsive`, `/ui-copywrite`, `/ui-speed`, then `/ui-polish`. These map to the installed aliases for the audit playbook's harden/adapt/clarify/optimize/polish commands. Batches may be requested separately or together; the user-approved checkpoint is review of this backlog before code changes.

## Verification and release limits

Current assessment verification against the source revision above:

- `npm run lint`: PASS.
- `npm test`: PASS — **395 tests, 395 passed, 0 failed, 0 skipped**. Ran with loopback server access to avoid the sandbox restriction documented in the handoff.
- `npm run build`: PASS. Existing large-chunk and mixed static/dynamic import warnings remain; none was suppressed.
- `git diff --check`: PASS for tracked changes. This report is a new documentation artifact; no product-source diff exists.

Passing repository tests does not establish browser accessibility, full responsive coverage, clean database installation, live target compatibility, completed export-file correctness, physical GPS behavior, or real camp access permission. Existing handoff gaps remain open unless specifically closed by new evidence. No claim is made that the whole system is polished or production-ready.

## Suggestions for Improvement

- Approve Batch A first; its fixes have clear local acceptance checks and do not require a hosted account.
- Supply a disposable full-service acceptance environment for remaining camera/admission, profile, checkout, and populated operational flows.
- Assign an authorized field reviewer for entrances, pedestrian permission, phone GPS, weak-network behavior, and the exact published network revision.
