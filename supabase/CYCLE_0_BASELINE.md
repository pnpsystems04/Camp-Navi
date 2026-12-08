# Cycle 0 backend baseline

Recorded: 2026-08-12

Project: `campNaviProject` (`gzfugtvtxoqerfauurod`), region
`ap-southeast-1`, PostgreSQL 17.6.1.

## Environment contract

The application uses these variables. Values are intentionally not recorded in
this repository:

| Variable | Required by | Classification |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Vite browser client and Node fallback | public project URL |
| `VITE_SUPABASE_ANON_KEY` | Vite browser client | public/publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | Node server and `npm run admin:create` | secret; server/setup only |

`.env.local` is ignored and must never be committed. The service-role key must
never be passed to Vite, checked into source, placed in browser code, or pasted
into issue/pr output. Use `.env.example` as the placeholder-only template.

## Deployed migration ledger

The connected project reports nine migrations. Their ordered, repository-owned
reconstruction is in [`supabase/migrations`](migrations/README.md).

Because the original migration SQL was not in Git, the first migration replays
the existing schema snapshot with `\ir ../schema.sql`. The other eight files
are explicit history markers. This makes a clean reset reproducible while
preserving provenance and avoiding invented historical DDL.

## Clean-environment schema diff

The Supabase CLI is not installed in the current workspace, and no local
`psql` binary is available. The executable verification query is stored at
[`supabase/verification/clean_schema_diff.sql`](verification/clean_schema_diff.sql).
Run it against a clean local Supabase database after applying the nine files:

```text
supabase db reset
psql "$POSTGRES_URL" -v ON_ERROR_STOP=1 -f supabase/verification/clean_schema_diff.sql
```

The query should return zero rows for missing objects, missing extensions, and
missing indexes. The current remote catalog was separately inspected during
Cycle 0 and contains the expected 12 application tables, PostGIS, pgRouting,
one active canvas, five locations, one pathway, and one facility building.

## Backup checklist

Before applying any future migration to a shared or production project:

- Record the project ref, deployed migration versions, PostgreSQL version,
  active canvas ID/version, and current row counts.
- Export a schema-only backup and a custom-format data backup using a secret
  connection string supplied through the shell environment; never write the
  connection string into a file or command transcript.
- Include Storage object metadata and the active map canvas asset in the backup
  plan; database dumps do not automatically preserve every Storage object.
- Capture the current advisor results and a smoke-test result for active-layout
  reads, safe routing, admin publishing, and server startup.
- Apply migrations first to a clean local database and then to staging.

## Rollback checklist

Supabase migrations do not provide automatic down migrations. Use a reviewed,
forward compensating migration for reversible schema changes. For an emergency
database incident:

- Stop application writes or place the application in maintenance mode.
- Preserve logs and the failing migration output.
- Restore the backup into a new project or database first and validate schema,
  row counts, active canvas, Storage assets, and route behavior.
- Switch application configuration to the restored target only through the
  normal deployment process; do not overwrite the production database in place
  without explicit approval.
- For a bad published map with a healthy database, use the existing
  `activate_map_canvas(uuid)` path to restore the last known-good version and
  record the event.
- Re-run migration verification, advisors, and smoke tests before reopening
  writes.

## Advisor snapshot

Captured from the connected project on 2026-08-12:

Security:

- WARN: Supabase Auth leaked-password protection is disabled.
- INFO: `public.active_sessions`, `public.location_logs`, and `public.alerts`
  have RLS enabled without policies. They are currently service-role-backed
  runtime tables; Cycle 1 must add authenticated authorization before exposing
  operational APIs.

Performance:

- INFO: `alerts_session_id_fkey` has no covering index.
- INFO: several spatial, survey, canvas, and session indexes are currently
  unused. Keep spatial indexes until measured evidence supports a change.

These are recorded findings, not silently changed in Cycle 0. The foreign-key
index and auth hardening belong to the planned follow-up cycles.
