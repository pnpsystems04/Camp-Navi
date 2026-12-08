-- Cycle 0 clean-schema verification.
-- Run after `supabase db reset` against a clean local Supabase database.
-- Every returned row is a missing expected object or an unexpected object
-- that needs review before treating the snapshot as reproducible.

WITH expected(kind, schema_name, object_name) AS (
  VALUES
    ('table', 'public', 'gates'),
    ('table', 'public', 'departments'),
    ('table', 'public', 'restricted_areas'),
    ('table', 'public', 'active_sessions'),
    ('table', 'public', 'location_logs'),
    ('table', 'public', 'alerts'),
    ('table', 'public', 'map_canvases'),
    ('table', 'public', 'locations'),
    ('table', 'public', 'pathways'),
    ('table', 'public', 'restricted_zones'),
    ('table', 'public', 'facility_buildings'),
    ('table', 'public', 'survey_points'),
    ('schema', 'public', 'public'),
    ('schema', 'private', 'private'),
    ('schema', 'extensions', 'extensions'),
    ('function', 'public', 'publish_map_features'),
    ('function', 'public', 'publish_map_layout'),
    ('function', 'public', 'activate_map_canvas'),
    ('function', 'public', 'get_active_map_layout'),
    ('function', 'public', 'get_map_layout_version'),
    ('function', 'public', 'calculate_safe_route'),
    ('function', 'private', 'prepare_pathway'),
    ('function', 'private', 'rebuild_pathways_topology')
), actual AS (
  SELECT 'table', n.nspname, c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p')
  UNION ALL
  SELECT 'schema', nspname, nspname
  FROM pg_namespace
  UNION ALL
  SELECT 'function', n.nspname, p.proname
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.prokind = 'f'
)
SELECT 'missing' AS diff, e.kind, e.schema_name, e.object_name
FROM expected e
LEFT JOIN actual a USING (kind, schema_name, object_name)
WHERE a.object_name IS NULL
ORDER BY e.kind, e.schema_name, e.object_name;

-- Required extensions and indexes are checked separately because extension
-- and index names are not represented by the object list above.
SELECT 'missing_extension' AS diff, required.extension_name
FROM (VALUES ('postgis'), ('pgrouting')) AS required(extension_name)
LEFT JOIN pg_extension installed
  ON installed.extname = required.extension_name
WHERE installed.extname IS NULL
ORDER BY required.extension_name;

SELECT 'missing_index' AS diff, required.index_name
FROM (VALUES
  ('map_canvases_one_active_idx'),
  ('map_canvases_published_idx'),
  ('locations_geom_gix'),
  ('pathways_geom_gix'),
  ('restricted_zones_geom_gix'),
  ('facility_buildings_geom_gix')
) AS required(index_name)
LEFT JOIN pg_class existing ON existing.relname = required.index_name
WHERE existing.oid IS NULL
ORDER BY required.index_name;
