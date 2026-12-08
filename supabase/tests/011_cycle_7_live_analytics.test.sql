BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(15);

SELECT ok(
  to_regclass('public.analytics_area_configs') IS NOT NULL,
  'analytics area configuration table exists'
);

SELECT ok(
  (
    SELECT relrowsecurity
    FROM pg_catalog.pg_class
    WHERE oid = 'public.analytics_area_configs'::REGCLASS
  ),
  'analytics area configuration uses RLS'
);

SELECT ok(
  NOT has_table_privilege('anon', 'public.analytics_area_configs', 'SELECT'),
  'anonymous clients cannot read analytics area configuration'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'analytics_area_configs'
      AND policyname = 'analytics_area_configs_admin_select'
      AND qual LIKE '%app_metadata%'
      AND qual LIKE '%admin%'
  ),
  'area configuration reads are restricted to the app_metadata admin role'
);

SELECT ok(
  has_function_privilege(
    'service_role',
    'public.get_admin_analytics_snapshot_v1(timestamptz)',
    'EXECUTE'
  ),
  'service_role can execute the analytics snapshot RPC'
);

SELECT ok(
  NOT has_function_privilege(
    'anon',
    'public.get_admin_analytics_snapshot_v1(timestamptz)',
    'EXECUTE'
  ),
  'anonymous clients cannot execute the analytics snapshot RPC'
);

SELECT ok(
  NOT has_function_privilege(
    'authenticated',
    'public.get_admin_analytics_snapshot_v1(timestamptz)',
    'EXECUTE'
  ),
  'authenticated clients cannot execute the server-only analytics snapshot RPC'
);

SELECT is(
  public.get_admin_analytics_snapshot_v1('2026-08-24T02:00:00Z') ->> 'contract_version',
  '1',
  'analytics snapshot has contract version 1'
);

SELECT is(
  public.get_admin_analytics_snapshot_v1('2026-08-24T02:00:00Z') ->> 'kind',
  'campnavi.analytics-snapshot',
  'analytics snapshot has the stable kind'
);

SELECT ok(
  jsonb_typeof(public.get_admin_analytics_snapshot_v1('2026-08-24T02:00:00Z') -> 'gate_traffic') = 'array',
  'analytics snapshot contains a gate traffic array'
);

SELECT ok(
  jsonb_typeof(public.get_admin_analytics_snapshot_v1('2026-08-24T02:00:00Z') -> 'facility_areas') = 'array',
  'analytics snapshot contains a facility area array'
);

SELECT ok(
  public.get_admin_analytics_snapshot_v1('2026-08-24T02:00:00Z') ? 'outside_boundary_count',
  'analytics snapshot includes the outside-boundary count'
);

SELECT ok(
  public.get_admin_analytics_snapshot_v1('2026-08-24T02:00:00Z') ? 'route_notice_count',
  'analytics snapshot includes the open route-notice count'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'active_sessions'
  ),
  'active session changes are published to Supabase Realtime'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'alerts'
  ),
  'alert changes are published to Supabase Realtime'
);

SELECT * FROM finish();
ROLLBACK;
