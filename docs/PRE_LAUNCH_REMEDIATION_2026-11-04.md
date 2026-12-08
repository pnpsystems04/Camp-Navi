# Pre-launch remediation and targeted validation — November 4, 2026

Source baseline: `1ca3334f27d830a8bda7984105c801032aba4b6a` plus the existing working tree and the changes described here. Existing edits to AdminDashboard, GpsFieldSimulator, and NetworkMap were preserved. This follow-up does not replace the October 31 audit or establish production readiness.

## Implemented functional changes

| Report item | Result | Evidence |
| --- | --- | --- |
| SEC-ROUTE-001 | Production SPA routes use an Express 4 compatible wildcard; unknown service endpoints retain 404 responses. | Local HTTP integration tests cover `/`, `/scan`, `/camp-map`, `/navigate`, and missing API/tile/WebSocket/health paths. |
| SEC-ROUTE-002 | Visitor-log export is connected in the desktop sidebar, collapsed sidebar, and mobile menu. | Source inspection confirms both controls call the existing panel opener; the export implementation is reused. Real authenticated export/download was not exercised in this follow-up. |
| SEC-ROUTE-003 | Initial authenticated admin startup restores the dashboard on `/`; role loss removes the admin view; ordinary token refresh does not redirect the public map. | Browser fixture executes the actual App component with fake auth and child screens. |
| SEC-ROUTE-004 | Canceling onboarding updates the URL to `/` and clears local onboarding state. | Browser fixture confirms cancellation and subsequent refresh stay on the landing page. |
| SEC-ROUTE-005 | Active visitor recovery reads the existing owned visit and linked unexpired session through an authenticated, non-cacheable endpoint. Activation uses `/navigate`; credentials stay out of the URL. Recovery failure exposes retry. | Repository/HTTP tests reject other owners, checked-out/expired sessions, wrong links, and expired timestamps. Browser fixture restores the same session and destination. |
| SEC-ROUTE-006 | Both Gate Advisory controls are disabled and explicitly labeled unavailable. False broadcast-success alerts were removed. | Rendered activity-stream test and source inspection. |
| SEC-ROUTE-007 | Contact input accepts existing Metro Manila landline formats and 3–6 digit local extensions; malformed values show an error. | Validation tests include formats already present in campus data. Syntax validation does not prove a phone number is assigned or reachable. |

Recovery also exposed an existing checkout issue: navigation previously left the screen even when checkout failed. The live-session hook now returns completion status, and the confirmation stays open with an error until checkout succeeds. Browser checks using the actual hook and fake operations confirm failed checkout remains active and retry succeeds.

## Targeted findings and user requirements

1. **QR-optional session path — traced in source.** An authenticated civilian WebSocket connection can send `register` to `/ws`. `server/websocket.ts` calls `repository.createWebSocketSession`; `server/runtimeRepository.ts` passes null QR fields to `start_live_session_v1`. The Cycle 6 function checks QR validity only when `p_qr_token_id IS NOT NULL`. The navigation hook also omits QR fields in its fallback registration branch when no initial session is provided; normal completed onboarding supplies them. No QR policy changes were applied.
2. **Administrator socket demotion — source concern remains.** The auth monitor checks whether authentication still succeeds, but does not compare the refreshed role with the connection's original role. Recommendation: close on identity/role change, remove subscriptions immediately, and reconnect through authentication. Polling every 60 seconds leaves a revocation window; immediate removal requires a server-side revocation signal and authorization checks before sensitive deliveries.
3. **Out-of-order telemetry — reproduced locally.** The production Cycle 8 function accepted a newer GPS update and then overwrote it with an older one. Both coordinates and `last_location_at` reverted. The in-memory PostgreSQL fixture uses stand-ins for spatial helpers; it validates ordering behavior, not actual PostGIS safety calculations. A fix needs a watermark for every accepted position, independent of the sampled history timestamp, and row-locked ordering checks. No telemetry patch was applied.
4. **Tile access — requirement retained.** The user states outside-area fetches must not be possible. This follow-up did not perform a crafted-address/upstream normalization test and does not mark that original lead rejected.
5. **HTTP proxy trust — reproduced under a local topology.** With the current `trust proxy = 1`, caller-supplied `X-Forwarded-For` values change the HTTP rate-limit key in a direct local request. Recommendation: trust only the actual ingress addresses, require the ingress to overwrite forwarding headers, and prevent direct origin access.
6. **WebSocket visitor IP handling — reproduced under a local topology.** Requests with 31 distinct forwarded client addresses shared the same socket-address bucket; the 31st exceeded the 30-per-minute gate. Recommendation: use one trusted-proxy-aware client-address resolver for HTTP and WebSocket upgrades. The repository's Compose configuration defines data services, not a production ingress, and the actual deployed topology remains unverified.
7. **Required photo integrity — requirement retained.** Real visitors must provide the required uploaded images. The UI requires all three media kinds to be marked uploaded. The original direct-RPC/storage-object-integrity lead remains unvalidated; a UI guard alone does not establish that database submission requires actual storage objects.
8. **Retention cleanup — reproduced locally.** A disposable expired draft referenced an expired QR challenge through `ON DELETE RESTRICT`. Executing the production cleanup function raised PostgreSQL `23001` (restrict violation) and rolled back an earlier expired-log deletion. Removing only the disposable draft allowed cleanup to finish. Recommendation: coordinate draft/media cleanup and QR deletion; preserve challenges while a retained visit references them, then remove them when no references remain. No retention patch was applied.
9. **Photo retakes — proposed fix, not deployed.** Match any civilian delete permission to the existing upload restrictions: owner identity, anonymous civilian, verification bucket, approved filenames, owned draft in capturing/review status, and unexpired draft. Check deletion errors before re-uploading and verify actual objects during submission. Visitors should not be allowed to delete submitted/active verification evidence. Test first upload, repeated retakes, cancellation, and cross-user/expired/active denial in disposable Storage.

**Demo-only photo exception:** preserved. The development demo is guarded by `demoMode && import.meta.env.DEV`; no production photo bypass was added. The user clarified that only demo use may proceed without taking photos. This clarification does not resolve the separate server-side storage-integrity question.

## Verification

- `npm run lint`: PASS.
- `npm test`: PASS, 384 tests, zero failures/skips.
- `npm run build`: PASS; existing mixed static/dynamic import and large-chunk warnings remain.
- `git diff --check`: PASS.
- Targeted diagnostic script: `.system_generated/prelaunch/validate-findings.ts`; output: `.system_generated/prelaunch/validation-results.json`.
- Browser fixture: `.system_generated/prelaunch/browser-harness.mjs`. It bundles the actual App and live-session hook with fake auth/API/operation implementations. It does not validate actual Supabase login, uploads, live GPS hardware, map rendering, complete desktop/mobile layout, or deployed proxy behavior.
- The sandbox initially blocked local HTTP test connections with `EACCES`; rerunning with loopback-capable execution passed. No production database or real visitor data was used. This agent performed no migrations, deployment, commit, merge, or push. A concurrent process committed/merged changes during the session; final inspection observed merge `b8b5cbe` and documentation commit `1c3b54e`.

Official API references used during implementation: [Supabase getUser](https://supabase.com/docs/reference/javascript/auth-getuser) for checking saved identity, and [onAuthStateChange](https://supabase.com/docs/reference/javascript/auth-onauthstatechange) for event handling. The changelog Markdown endpoint could not be read by the browsing service; relevant API documentation was available through the Supabase documentation connector.
