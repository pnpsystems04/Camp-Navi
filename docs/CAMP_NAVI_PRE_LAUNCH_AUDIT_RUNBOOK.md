# Camp-Navi Pre-Launch Technical Audit Runbook

Status: execution plan; creating this document does not start the audit.

## Objective

Audit the complete Camp-Navi codebase and its launch-critical behavior. Identify reproducible vulnerabilities, broken flows, architecture risks, and unresolved deployment controls before production launch.

Do not promise that the system is free of vulnerabilities. Distinguish confirmed defects, rejected hypotheses, and checks that still need validation. Passing tests and agreement between models are not security guarantees.

## Models, order, and reasoning settings

| Phase | Model | Setting | Responsibility |
| --- | --- | --- | --- |
| 1 | GPT-6.1 Sol | High; Extra High only for difficult findings | Lead source audit, architecture mapping, backend review, evidence coordination, and proposed fixes. |
| 2 | Gemini 4 Argon | High | Independently review authentication, Supabase policies, privileged functions, privacy, concurrency, and Phase 1 conclusions. |
| 3 | Gemini 3.8 Flash | Medium initially | Complete route/screen inventory, inspect bounded UI flows, organize test evidence, and identify coverage gaps. |

**Do not use GPT-6 Astra in any phase or subagent.** The user excluded it to control token usage. Do not escalate to Astra automatically.

Select models in the host application. This document does not switch models or make another provider available automatically. If a required model cannot be selected, report the limitation instead of silently substituting it.

The model assignments and settings are the user's chosen workflow, not a measured ranking on this repository. Official capability references: [Codex models](https://learn.chatgpt.com/docs/models), [Gemini 4 Argon](https://ai.google.dev/gemini-api/docs/models/gemini-4-argon), and [Gemini 3.8 Flash](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-8-flash).

## Required subagent workflow

Use subagents in all three phases. A coordinator owns scope, the coverage ledger, deduplication, and the consolidated report.

- Use the phase's assigned model for its coordinator and subagents. Inherit the selected model when supported. Verify explicit model settings against the host's capabilities.
- Keep one coordinator and at most three active subagents, or fewer if the host has a lower limit. Queue additional assignments in bounded waves.
- Give each subagent a distinct subsystem, input snapshot, review questions, evidence requirements, and output location. Do not send every agent the entire conversation.
- Use fresh contexts for independent reviewers. A reviewer must not validate its own finding.
- Subagents inspect source without changing it. Only the coordinator updates shared reports. Each subagent receives a separate scratch area for any permitted reproduction.
- Return compact findings with exact paths and lines, source traces, reproduction evidence, and blockers. Do not repeatedly dump complete source files or logs.
- Do not claim that subagents ran unless the host actually launched them and their results were collected. If delegation is unavailable, report reduced review independence and an incomplete phase.
- A coordinator must read every returned result, resolve overlaps, and record uncovered areas before closing a phase. Agent completion alone is not audit completion.

## Scope and operating rules

1. Pin the reviewed commit and record the working-tree changes. Preserve existing work. If source changes during the audit, identify affected coverage and revalidate it.
2. Inventory all first-party source, configuration, migrations, tests, scripts, and integration entry points. Review dependencies through manifests, lockfiles, relevant advisories, and reachable uses; do not claim to have manually read all vendored code.
3. Establish a minimal inventory in Phase 1. Phase 3 expands and cross-checks it; postponing the detailed screen inventory must not hide backend entry points from earlier phases.
4. Audit first and propose fixes. Do not apply application patches, refactor architecture, change permissions, install packages, deploy, commit, or push as part of this runbook.
5. Read the applicable installed skills before using them. Use relevant disciplines rather than running unrelated setup or scaffolding workflows.
6. Keep reports outside the repository in a writable audit directory. Use an in-repository report directory only when the user explicitly selects it and the entire directory is confirmed ignored. Never add root-level scratch files.
7. Run target-controlled code only after enforcing the security-audit skill's isolation requirements: no external network, isolated loopback when needed, an explicit safe environment allowlist, read-only source/toolchain, dedicated writable scratch, and resource/time limits. Docker being installed is not proof these controls work.
8. Use dummy identities and disposable data. Do not probe production, shared Supabase instances, real visitor records, live webhooks, or paid integrations. Record deployment-dependent controls as needing validation when their decisive evidence is unavailable locally.
9. Mask secrets in evidence. Never put credentials, visitor ID images, live location records, or raw environment dumps in reports or model handoffs.
10. Preserve the simplified civilian Explore screen and glass styling. Keep SOS, Exit Now, and visitor checkout distinct.

## Phase 1: GPT-6.1 Sol - lead audit

### Skills

Use `/karpathy-guidelines`, `/sec-audit`, `/arch-design`, `/arch-node-best`, `/api-validate`, `/supabase:supabase`, `/qa-investigate`, and `/qa-verify` where applicable. Use `/sec-skillspector` for relevant agent skills and MCP tooling; it does not replace application authorization testing. Use `/qa-test-first` for permitted reproductions through the interfaces agreed below.

Follow the full security-audit workflow with the deep profile. Treat this runbook as the cross-model schedule, not a replacement for that skill's six phases, schemas, evidence gates, or coverage critics. Record an incomplete run if any mandatory step cannot be completed.

### Subagent assignments

| Subagent | Review assignment |
| --- | --- |
| Architecture and HTTP | Map modules and trust boundaries; inspect Express routes, input validation, error handling, tile proxies, production startup, CORS, rate limits, and external integrations. |
| Identity and database | Inspect authentication, civilian/admin permissions, RPCs, RLS, storage policies, privileged SQL, ownership checks, and sensitive-data handling. |
| Realtime and lifecycle | Inspect WebSocket authorization, reconnects, location ordering, session expiry/takeover/checkout, duplicate actions, transaction boundaries, and race conditions. |

The coordinator performs initial reconnaissance and assigns units before launching hunters. Run fresh validation and coverage-critic assignments in later waves as required by `/sec-audit`; the three assignments above do not replace independent validation.

### Checks

- Trace anonymous, civilian A, civilian B, admin, expired, and revoked-access cases through HTTP, WebSocket, RPC, and storage interfaces.
- Review login, implemented registration/onboarding, token/session recovery, QR issuance/verification, uploaded ID/photo access, telemetry, logout, checkout, and retention.
- Review Map Builder save, preview, publication, version changes, public projection, approved entrances, restricted geometry, and GPS Simulator isolation.
- Review secret exposure in relevant source, history, generated browser bundles, source maps, errors, and logs without printing secret values.
- Check query construction, grants, SQL function privilege/search paths, storage URLs, ownership reassignment, and transaction rollback.
- Trace integrations before deciding applicability. If payments are absent, record evidence and mark payment-specific checks not applicable. Inspect operational-alert webhooks for payload exposure, destination handling, timeouts, retries, and duplicate effects.
- Review dependencies and runtime configuration. Distinguish a reachable vulnerability from an advisory match or a missing best-practice preference.
- Use SkillSpector's static/no-LLM mode first. Separate any external advisory lookup from network-isolated reproduction; do not enable a paid semantic pass automatically.

### Completion evidence and handoff

Record the exact source baseline, architecture map, permission matrix, initial route/RPC/storage inventory, coverage ledger, candidate evidence, proposed minimal fixes, and runtime-validation blockers. Retain the security skill's required metadata and structured artifacts.

Every candidate must identify the lower-trust actor, reachable input, intended control, crossed trust boundary, affected resource, and concrete consequence. Do not assign a vulnerability severity to an unvalidated hypothesis.

Phase 1 is complete when its assignments and required critic/validation waves are reconciled, or explicitly incomplete with recorded reasons. Preserve unresolved candidates for Phase 2; do not announce production readiness.

## Phase 2: Gemini 4 Argon - independent security verification

### Subagent assignments

| Subagent | Independent review assignment |
| --- | --- |
| Authentication and ownership | Challenge role elevation, QR/session replay, token expiry, cross-user HTTP/WebSocket access, and visitor lifecycle ownership. |
| Database and privacy | Independently inspect RLS, grants, views, privileged functions, storage access, retention, location disclosure, and public map projection. |
| Concurrency and evidence | Examine duplicate/concurrent requests, lifecycle races, stale updates, and the strength of reproduction evidence. |

### Review sequence

1. Give reviewers the exact source baseline, requirements, and assigned areas. Withhold Phase 1 conclusions until each reviewer records an initial source-based assessment.
2. Compare their independent assessments with Phase 1 findings. Challenge exploit prerequisites, intended access, actual consequences, and proposed fix completeness.
3. Trace each disputed candidate to actual source and permitted reproduction evidence. Reject unsupported claims with a reason; keep genuine evidence gaps as needing validation.
4. Use a fresh verifier for new candidates. Preserve the original evidence and link findings by stable identity to avoid duplicate reporting.
5. Have the coordinator reconcile contradictions. Model agreement is supporting review, not a substitute for proof.

### Completion evidence and handoff

Produce an independent review, verified/rejected candidate decisions, source references, remaining validation gaps, and a reconciled finding list. Cross-reference the shared coverage ledger without overwriting another coordinator's files concurrently.

Phase 2 is complete when every received candidate has a recorded disposition and new candidates have passed the required verification gates, or unresolved work is explicitly recorded. No code fixes are applied.

## Phase 3: Gemini 3.8 Flash - functional coverage and UI verification

### Subagent assignments

| Subagent | Bounded review assignment |
| --- | --- |
| Routes and screens | Cross-check route, screen, link, form, and API inventories. Exercise direct navigation, reloads, history, missing routes, and production fallback behavior. |
| UI states and responsive behavior | Inspect loading, empty, success, denied-permission, offline, timeout, and error/retry states; keyboard access; and phone/tablet/desktop layouts. |
| Verification and coverage | Organize command results, screenshots, concurrency/edge-case evidence, coverage gaps, and proposed regression checks. |

### Skills and checks

Use `/ui-audit`, `/qa-investigate`, and `/qa-verify`. Keep this phase an audit; do not run a UI redesign or adaptation workflow that changes product code.

- Exercise implemented civilian onboarding, map search, directions, admin modules, and GPS Simulator flows using disposable identities and services.
- Check 320 x 568, 400 x 800, 768 x 1024, and 1440 x 900 CSS viewports where supported, plus a narrow landscape layout. Record actual viewport dimensions and restore temporary overrides afterward.
- Check full and collapsed sidebars, mobile module access, long destination names, scroll containers, touch targets, keyboard focus, and visible recovery controls.
- Test delayed, failed, reordered, and disconnected requests using controlled local services. Check rapid double-clicks and retries for duplicate writes or inconsistent UI.
- Check GPS/camera denial, stale/weak observations, missing map data, unavailable backend feeds, and malformed API responses. A simulator result does not establish that real-device GPS works.
- Inspect UTC storage and expiry versus Philippine business-day display, different browser timezones/locales, and relevant date boundaries. Do not classify an intentional Asia/Manila business rule as a defect without evidence.
- Capture concise proof at significant UI states. Never include real visitor information in screenshots.
- Run `npm run lint`, `npm test`, `npm run build`, and `git diff --check` in the permitted execution environment. Record the exact reviewed state, commands, results, and blockers. Reuse earlier results only when the relevant source and environment match.
- Do not introduce a new browser-test framework, install dependencies, or run unbounded stress tests automatically.

### Completion evidence and handoff

Produce the completed route/screen inventory, functional defects, screenshots, test results, and remaining coverage gaps.

Flash must send newly suspected security or architecture issues back to Sol or Argon for independent validation. It must not downgrade unresolved security findings or issue the final security verdict. This handback is a completion requirement within this three-phase workflow; it does not authorize a fourth model or Astra.

## Shared finding and report contract

Use the installed security-audit skill's schemas and required artifacts, including its metadata, architecture map, coverage ledger, findings JSON, report, finding details, and needs-validation document. Keep supplemental phase handoffs concise and link to canonical evidence.

Every confirmed finding must include:

- Stable identifier, category, severity, and launch impact.
- Exact reviewed commit/worktree identity, file path, symbol, and line references.
- Expected behavior, observed behavior, prerequisites, and affected principal/resource.
- Reproduction steps, minimal safe input, command or test, and observed result.
- Proposed minimal code diff and a regression check that would catch the original defect.
- Independent verifier and remaining limitations.

Rank confirmed vulnerabilities as critical, high, medium, low, or informational using demonstrated impact. Track functional and architecture defects with their own impact and launch priority. Keep unvalidated candidates and deployment unknowns separate from confirmed findings; never invent severity or proof.

The Sol coordinator consolidates results after Phase 3, with Argon verification where needed. Final consolidation must include every subagent result, both security-skill artifact validators, the functional coverage summary, proposed fixes, and explicit launch blockers. Preserve a clear incomplete status if required evidence or verification is missing.

## Launch decision and usage controls

- Do not report the app ready while unresolved risks remain. State what is blocked, why, and the next required check or repair.
- A source audit cannot establish deployed RLS, storage configuration, TLS, proxy rules, backups, or recovery behavior without corresponding evidence. Keep those checks open until validated through an appropriate separately authorized process.
- Keep High reasoning for Sol and Argon. Escalate Sol to Extra High only for a specific difficult problem; keep Flash at Medium unless a bounded task warrants more reasoning.
- Use small handoffs and shared evidence references. Avoid three complete duplicate repository scans and repeated full test runs on unchanged source.
- Do not silently exceed a user-set spending or agent-call budget. Mark deferred coverage explicitly if a limit prevents completion.
- No Astra, no automatic provider switching, no production probes, and no automatic application fixes.

## Ready-to-use phase prompts

### Phase 1 prompt

> Use GPT-6.1 Sol with High reasoning. Execute Phase 1 of `docs/CAMP_NAVI_PRE_LAUNCH_AUDIT_RUNBOOK.md`. Use subagents for the specified review assignments and fresh independent verification waves. Pin the source baseline, preserve existing changes, follow the installed security-audit skill, and produce evidence-backed findings and proposed fixes without editing application code. Use only permitted isolated runtime checks. Do not use GPT-6 Astra or substitute models silently. Stop at the Phase 1 handoff with an honest completion or incomplete status.

### Phase 2 prompt

> Use Gemini 4 Argon with High thinking. Execute Phase 2 of `docs/CAMP_NAVI_PRE_LAUNCH_AUDIT_RUNBOOK.md` on the same reviewed source snapshot. Use fresh subagents for independent authentication, database/privacy, and concurrency reviews. Record initial conclusions before reading Phase 1 finding conclusions, then reconcile and verify the candidates. Preserve source and report actual evidence and blockers. Do not use GPT-6 Astra or edit application code. Produce the Phase 2 handoff.

### Phase 3 prompt

> Use Gemini 3.8 Flash with Medium thinking initially. Execute Phase 3 of `docs/CAMP_NAVI_PRE_LAUNCH_AUDIT_RUNBOOK.md`. Use subagents for route inventory, UI/responsive states, and verification evidence. Work against disposable local services under the required isolation controls. Preserve the current design and source. Record failures and coverage gaps, restore browser overrides, and send new security candidates to Sol or Argon for validation. Do not use GPT-6 Astra. Produce the Phase 3 handoff for Sol's final consolidation; do not independently declare the app secure or production-ready.
