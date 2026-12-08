# Supabase Migration Deployment — 2026-08-24

Project: `campNaviProject` (`gzfugtvtxoqerfauurod`)

## Applied migrations

The following repository migrations were applied in order as individual
transactions. Supabase recorded the two MCP-applied migrations with the
deployment timestamps shown below while preserving the repository migration
names:

1. `20260817222757_cycle_2_service_contracts`
2. `20260817224108_cycle_3_published_map_source_of_truth`
3. `20260817231448_cycle_4_map_publication_safety`
4. `20260817235209_cycle_5_safe_routing`
5. `20260818000000_cycle_5_validation_safeupdate_compat`
6. Repository `20260820100000_cycle_6_live_operations_privacy` → ledger
   `20260824055138_cycle_6_live_operations_privacy`
7. Repository `20260824060000_cycle_7_live_analytics` → ledger
   `20260824055507_cycle_7_live_analytics`

The Cycle 6 and Cycle 7 migrations were applied to the connected project after
the Cycle 5 compatibility repair.

## Verification

- The ledger contains migrations 10-13 in dependency order.
- `public.validate_map_layout(double precision, double precision, double
  precision, double precision, jsonb, jsonb, jsonb, jsonb, double precision,
  double precision)` exists.
- The validation RPC uses `SECURITY DEFINER` with an empty `search_path`, checks
  administrator/service-role claims, grants execution to `authenticated` and
  `service_role`, and denies `anon` execution.
- `public.calculate_safe_route_v2(double precision, double precision, double
  precision, double precision, double precision, bigint, text)` exists.
- A direct database smoke test returned the structured
  `campnavi.map-layout-validation` contract.
- PostgREST received `NOTIFY pgrst, 'reload schema'`.
- An HTTP POST to `/rest/v1/rpc/validate_map_layout` returned `200` and contract
  version `1`, replacing the previous `404 / PGRST202` failure.
- A follow-up non-empty-pathway smoke test initially reproduced Supabase
  `safeupdate` error `21000: UPDATE requires a WHERE clause`.
- The compatibility migration added explicit `WHERE true` clauses only to the
  two intentional all-row updates on temporary validation tables.
- The same non-empty layout then returned HTTP `200`, `valid: true`, zero
  errors, one pathway, and one reachable public facility.
- `public.get_admin_analytics_snapshot_v1()` returned the version-1
  `campnavi.analytics-snapshot` contract with the active map version, current
  session counts, gate traffic, and the configured facility-area array.
- The `supabase_realtime` publication includes `public.active_sessions` and
  `public.alerts`; raw runtime rows remain server-only and are not sent to the
  browser.
- `public.analytics_area_configs` has administrator-only RLS policies and the
  snapshot RPC is executable by `service_role` only.

## Advisor follow-up

The post-deployment Advisor Center still reports the existing leaked-password
protection warning, an RLS initialization-plan recommendation on
`map_publication_audit`, and warnings for intentionally callable
`SECURITY DEFINER` routing/validation RPCs. The routing RPCs are public by
design for civilian navigation; the validation RPC performs its own immutable
`app_metadata.role = admin` authorization check. Review and disposition these
findings during the next security-hardening cycle rather than weakening the
current RLS or RPC authorization model.
