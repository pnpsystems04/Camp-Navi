-- Read-only post-deployment verification for
-- 20260825100000_cycle_8_civilian_visitor_access.
-- Run in the target Supabase project after applying the migration.
BEGIN;

DO $$
DECLARE
  required_table TEXT;
  required_tables CONSTANT TEXT[] := ARRAY[
    'public.visitor_visits',
    'public.visitor_media',
    'public.visitor_profile_access_events',
    'public.visitor_anonymous_auth_cleanup'
  ];
  required_function TEXT;
  required_functions CONSTANT TEXT[] := ARRAY[
    'public.create_visitor_draft_v1',
    'public.update_visitor_draft_v1',
    'public.record_visitor_media_v1',
    'public.submit_visitor_visit_v1',
    'public.activate_visitor_visit_v1',
    'public.close_visitor_visit_v1',
    'public.touch_live_session_v1',
    'public.record_visitor_profile_access_v1',
    'public.cleanup_visitor_access_v1'
  ];
BEGIN
  FOREACH required_table IN ARRAY required_tables LOOP
    IF to_regclass(required_table) IS NULL THEN
      RAISE EXCEPTION 'CYCLE_8_MISSING_TABLE: %', required_table;
    END IF;
  END LOOP;

  FOREACH required_function IN ARRAY required_functions LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_proc AS proc
      JOIN pg_catalog.pg_namespace AS namespace
        ON namespace.oid = proc.pronamespace
      WHERE namespace.nspname = 'public'
        AND proc.proname = split_part(required_function, '.', 2)
    ) THEN
      RAISE EXCEPTION 'CYCLE_8_MISSING_FUNCTION: %', required_function;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'visitor-verification' AND public = false
  ) THEN
    RAISE EXCEPTION 'CYCLE_8_PRIVATE_BUCKET_MISSING';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgname = 'sync_visitor_visit_session_status'
      AND tgrelid = 'public.active_sessions'::regclass
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'CYCLE_8_STATUS_TRIGGER_MISSING';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgname = 'enforce_live_location_retention'
      AND tgrelid = 'public.location_logs'::regclass
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'CYCLE_8_LOCATION_RETENTION_TRIGGER_MISSING';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_attribute AS attr
    JOIN pg_catalog.pg_attrdef AS def
      ON def.adrelid = attr.attrelid AND def.adnum = attr.attnum
    WHERE attr.attrelid = 'public.active_sessions'::regclass
      AND attr.attname = 'expires_at'
      AND (
        pg_get_expr(def.adbin, def.adrelid) ILIKE '%8 hours%'
        OR pg_get_expr(def.adbin, def.adrelid) ILIKE '%08:00:00%'
      )
  ) THEN
    RAISE EXCEPTION 'CYCLE_8_EIGHT_HOUR_DEFAULT_MISSING';
  END IF;
END;
$$;

SELECT 'cycle_8_visitor_access_verification_passed' AS result;
ROLLBACK;
