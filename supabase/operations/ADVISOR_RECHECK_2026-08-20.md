# Supabase Advisor Recheck — 2026-08-20

Project: `campNaviProject` (`gzfugtvtxoqerfauurod`)
Method: Supabase Security and Performance Advisors, read-only recheck
Database status: active/healthy, PostgreSQL 17.6.1

## Deployment context

The connected project migration ledger ends at baseline migration 9. Repository
forward migrations 10–14 (Cycles 2–6) are not deployed there, so this advisor
result must not be treated as evidence that their RLS, index, live-session, or
retention work is absent from the reviewed code. It is evidence that the shared
database still needs the approved migration rollout.

## Security advisor

| Finding | Disposition | Required action |
| --- | --- | --- |
| RLS enabled with no policy on `active_sessions`, `alerts`, `location_logs` | Expected until Cycle 6 migration is deployed | Apply the forward migration chain in staging, verify the administrator-only policies, then rerun the advisor. |
| Leaked-password protection disabled | Open release blocker | Security owner must enable leaked-password protection in Supabase Auth and record evidence before pilot promotion. |

The RLS advisories map to code already present in the unapplied Cycle 6
migration; do not resolve them by disabling RLS or adding permissive policies.

## Performance advisor

| Finding | Disposition | Required action |
| --- | --- | --- |
| `alerts_session_id_fkey` lacks covering index | Expected until Cycle 2 migration is deployed | Apply migration 10 and rerun the advisor. |
| Unused spatial, survey, map-canvas, and session indexes | Retained intentionally | Keep them through the pilot; the current database is small and the indexes support spatial routing, map activation/audit, and operational filters. Reassess with measured production-like usage rather than removing them solely from an unused-index notice. |

## Cron availability check

`pg_cron` is available from the project extension catalog but not installed:
the `cron.job` relation is unavailable. This is why Cycle 8 supplies an opt-in
single-process retention job for the pilot and documents database-native Cron
as the post-migration multi-replica target. Do not install or schedule it
directly on the shared project outside the approved migration/deployment flow.

## Next advisor checkpoint

After staging applies migrations 10–14, rerun both advisors and attach:

1. security/performance result export;
2. RLS negative-test evidence for anonymous, civilian, and administrator roles;
3. `alerts(session_id)` index confirmation;
4. retention job evidence;
5. leaked-password protection evidence; and
6. a decision record for every index still reported as unused.
