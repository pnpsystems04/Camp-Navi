# Cycle 8 Pilot Operations Runbook

This runbook is the operational companion to the Developer 2 Cycle 8 code.
It is intentionally safe to commit: no credential, database URL, webhook URL,
project secret, live visitor data, or production backup is recorded here.

## Release ownership gate

The Integrator must name and record these owners before staging promotion. A
release is blocked until every owner is identified and has acknowledged the
runbook.

| Responsibility | Required owner | Evidence to record |
| --- | --- | --- |
| Application deployment and rollback | Release owner | deployment and rollback timestamps |
| Supabase migrations and restore approval | Database owner | migration ledger and restore rehearsal record |
| Admin account/MFA and leaked-password protection | Security owner | dashboard setting evidence |
| Alert webhook and on-call acknowledgement | Monitoring owner | successful test alert and escalation contact |
| Retention scheduler | Operations owner | designated single scheduler instance |
| Pilot acceptance evidence | Pilot supervisor | signed test result and P0 issue status |

## Public operational probes

The server exposes two deliberately small, unauthenticated endpoints:

| Endpoint | Expected status | Response classification |
| --- | --- | --- |
| `GET /healthz` | `200` while the Node process is running | public; timestamp and `ok` only |
| `GET /readyz` | `200` when the datastore probe passes, `503` otherwise | public; timestamp and generic database availability only |

Both responses include the Cycle 8 contract version and use `Cache-Control:
no-store`. They intentionally never expose environment values, provider error
text, schema/table names, credentials, raw request data, locations, or session
identifiers. The existing `X-Request-Id` header links a probe to safe server
logs when troubleshooting is needed.

## Monitoring and alerting

The application has two optional controls, both disabled by default:

```text
ENABLE_OPERATIONAL_MONITOR=true
READINESS_MONITOR_INTERVAL_MS=60000

OPERATIONAL_ALERT_WEBHOOK_URL=https://approved-monitoring-endpoint.example
OPERATIONAL_ALERT_WEBHOOK_TOKEN=<server-only-secret>
OPERATIONAL_ALERT_MIN_INTERVAL_MS=900000
```

The webhook must use HTTPS. It receives only a contract version, service name,
stable event code, severity, timestamp, and correlation ID. It never receives
the webhook token, Supabase credentials, location data, schema details, or raw
errors. Repeated alerts of the same code are coalesced for the configured
minimum interval.

Monitor these events:

| Event | Severity | First response |
| --- | --- | --- |
| `READINESS_FAILED` | critical | Confirm `/readyz`, inspect safe server logs by request ID, pause pilot check-ins if the datastore remains unavailable. |
| `RETENTION_JOB_FAILED` | warning | Confirm the deployment has the Cycle 6 cleanup RPC, run an administrator cleanup only after approval, and investigate before the next run. |

Supabase Cron is the preferred future database-native scheduler once the
forward migration chain is deployed. Its jobs and run details are managed in
Postgres, but the current connected project has not yet deployed Cycles 2–6.
See the official [Supabase Cron documentation](https://supabase.com/docs/guides/cron).

## Retention job

For the single-instance pilot server, enable the process-local job only on the
designated scheduler instance:

```text
ENABLE_RETENTION_JOB=true
RETENTION_JOB_INTERVAL_MS=86400000
RETENTION_JOB_BATCH_SIZE=1000
```

The job invokes the existing bounded `cleanup_live_data_v1` workflow and the
Cycle 8 visitor cleanup workflow. For expired visitor media, the service-role
repository removes private `visitor-verification` Storage objects first and
then removes their metadata; the SQL RPC never deletes an object without that
Storage step. The job logs only duration and batch size. It runs once at startup
and then on the configured interval; overlapping runs in the same process are
skipped. Do not enable it on multiple replicas without a database-native job
or distributed lease. It remains disabled until the Cycle 8 migration and its
verification checks are complete. The same worker then removes eligible
anonymous Supabase Auth identities after confirming that no newer visitor row
remains for the identity.

## Backup and isolated restore rehearsal

Supabase daily backups do not restore Storage objects, and custom-role
passwords need resetting after a daily-backup restore. Record a separate
Storage inventory and restore into an isolated target—not in-place production.
This aligns with the official [Supabase backup and restore guidance](https://supabase.com/docs/guides/platform/backups).

Before each staging or production migration window:

1. Record the project reference, PostgreSQL version, deployed migration ledger,
   active map version, row-count snapshot, advisor output, and pilot smoke
   result in the restricted release record.
2. From an approved operator workstation, use a secret connection string only
   in the shell environment to create role, schema, and data exports. Keep the
   backup files in the approved encrypted storage location; do not commit them.
3. Export Storage object inventory and preserve the active map asset separately.
4. Restore only to an isolated development/staging target whose project
   reference differs from the source. Apply role-password rotation if required.
5. Verify schema, migration ledger, counts, Storage inventory, active map,
   Gate 2 route, admin feed, and health endpoints on the restore target.
6. Create a manifest containing SHA-256 hashes—not secrets—and validate it:

   ```text
   node --import tsx scripts/verify-backup-restore-rehearsal.ts \
     --manifest <restricted-manifest.json> \
     --artifact-directory <encrypted-backup-directory>
   ```

The manifest validator requires role/schema/data/Storage-inventory evidence,
an isolated non-production restore target, migration versions, and passed
schema/data/Storage/application verification. It only emits generic result
codes, so it is safe for CI or release logs.

## Migration rollback plan

The connected project deployment evidence records forward migrations through
Cycle 7. The application expects the Cycle 8 migration below after those
dependencies before enabling civilian visitor access and its retention job:

1. `20260817222757_cycle_2_service_contracts`
2. `20260817224108_cycle_3_published_map_source_of_truth`
3. `20260817231448_cycle_4_map_publication_safety`
4. `20260817235209_cycle_5_safe_routing`
5. `20260820100000_cycle_6_live_operations_privacy`
6. `20260824060000_cycle_7_live_analytics`
7. `20260825100000_cycle_8_civilian_visitor_access`

For a migration failure:

1. Stop new application writes or place the application in maintenance mode.
2. Preserve the migration output, release commit, readiness response, and safe
   correlation IDs; do not paste credentials or visitor locations into tickets.
3. Do not attempt an ad-hoc in-place production restore. Decide with the
   database owner whether a reviewed forward compensating migration is safe.
4. If data recovery is required, restore to an isolated target first, complete
   the rehearsal checks, then promote through the normal deployment process.
5. For a bad map with a healthy database, use the audited map-version rollback
   workflow rather than restoring the entire database.
6. Rerun advisors, health checks, route smoke tests, and the admin/civilian
   pilot checks before reopening writes.

## Advisor review evidence

The latest advisor record is in
[`ADVISOR_RECHECK_2026-08-20.md`](ADVISOR_RECHECK_2026-08-20.md). Its P0/P1
items are deployment and dashboard configuration blockers, not changes that
should be silently applied by a developer branch.

## Staging-only load test

The load harness verifies concurrent HTTP check-in/location/check-out operations
and an authenticated admin WebSocket feed. It refuses to run unless the caller
explicitly sets a staging target and confirmation phrase.

```text
CAMP_NAVI_LOAD_TARGET=staging
CAMP_NAVI_LOAD_CONFIRM=STAGING_ONLY
CAMP_NAVI_LOAD_BASE_URL=https://staging.example.invalid
CAMP_NAVI_LOAD_ADMIN_TOKEN=<short-lived-admin-access-token>
CAMP_NAVI_LOAD_CIVILIAN_TOKENS='["<token-1>","<token-2>","<token-3>"]'
CAMP_NAVI_LOAD_CONCURRENCY=3
node --import tsx scripts/run-live-operations-load-test.ts
```

Use unique short-lived civilian accounts: live-session ownership permits one
active session per account. The harness uses fixed Gate 2 test coordinates,
does best-effort checkout in `finally`, and prints only operation names, status
codes, and latency percentiles—never tokens, session IDs, response bodies, or
locations. Start with 3 concurrent navigations, record p50/p95/max values, and
increase only after the pilot supervisor and database owner approve the next
step. Do not run it against production.

## Incident quick actions

| Condition | Immediate action | Recovery evidence |
| --- | --- | --- |
| `/readyz` returns `503` | Pause check-ins, acknowledge the alert, inspect safe logs by request ID, verify Supabase status and credentials through the secret manager. | successful readiness checks and a documented incident timeline |
| Retention alert | Keep the job disabled if cleanup is failing, confirm Cycle 8 is deployed, run bounded admin cleanup only with approval, and verify private Storage deletion. | completed cleanup event, Storage deletion result, and data-retention review |
| Suspected credential exposure | Rotate the affected key/token, revoke affected sessions, and inspect logs/tickets for exposure. | rotation confirmation and revalidated auth checks |
| Bad active map | Roll back the active published map version through its audited workflow. | rollback audit entry and Gate 2 route smoke test |
| Failed migration | Follow the rollback plan above; never improvise a destructive database restore. | isolated restore or compensating-migration verification |

## Pilot limitations to resolve before production

- Assign the owners in the release gate and prove the alert channel reaches the
  on-call owner.
- Deploy and verify migrations 10–14 in staging before enabling the retention
  job.
- Replace the single-process retention scheduler with a database-native Cron
  job or a distributed lease if the application will run more than one replica.
- Run and record the physical-device visitor-flow checks and the staging load
  test with the assigned pilot owners; this implementation is being integrated
  by one developer and does not depend on a DEV-1/DEV-2 split.
