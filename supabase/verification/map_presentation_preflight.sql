-- Read-only inventory for the user-confirmed development project.
-- Run through an authorized SQL connection before choosing forward migrations.
-- No visitor identities, coordinates, secrets or map geometry are selected.
BEGIN TRANSACTION READ ONLY;

SELECT version, name
FROM supabase_migrations.schema_migrations
ORDER BY version;

SELECT extname, extversion
FROM pg_catalog.pg_extension
WHERE extname IN ('postgis', 'pgrouting', 'pgtap')
ORDER BY extname;

SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'map_canvases'
  AND column_name IN ('id', 'status', 'version', 'is_active', 'source_canvas_id', 'presentation', 'alignment')
ORDER BY column_name;

SELECT p.oid::regprocedure::text AS signature,
       p.prosecdef AS security_definer,
       p.proconfig AS function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_execute
FROM pg_catalog.pg_proc AS p
JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN (
  'get_active_map_metadata_v1', 'get_active_map_layout_v1',
  'get_admin_map_layout_version_v1', 'create_map_draft_v1',
  'get_active_map_layout_with_presentation_v1',
  'get_admin_map_layout_with_presentation_v1',
  'create_map_draft_with_presentation_v1', 'create_map_draft_with_alignment_v1',
  'is_valid_map_presentation_v1', 'is_valid_campus_alignment_v1',
  'campus_alignment_matches_bounds_v1'
)
ORDER BY signature;

SELECT conname, pg_catalog.pg_get_constraintdef(oid) AS definition
FROM pg_catalog.pg_constraint
WHERE conrelid = 'public.map_canvases'::regclass
ORDER BY conname;

SELECT tgname, pg_catalog.pg_get_triggerdef(oid) AS definition
FROM pg_catalog.pg_trigger
WHERE tgrelid = 'public.map_canvases'::regclass AND NOT tgisinternal
ORDER BY tgname;

SELECT id, version, status, is_active
FROM public.map_canvases
WHERE is_active;

ROLLBACK;
