BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(11);

SELECT ok(
  NOT EXISTS (
    SELECT 1
    FROM (
      VALUES
        ('active_sessions'),
        ('alerts'),
        ('departments'),
        ('facility_buildings'),
        ('gates'),
        ('location_logs'),
        ('locations'),
        ('map_canvases'),
        ('map_publication_audit'),
        ('pathways'),
        ('restricted_areas'),
        ('restricted_zones'),
        ('survey_points')
    ) AS expected(table_name)
    WHERE NOT COALESCE((
      SELECT c.relrowsecurity
      FROM pg_catalog.pg_class AS c
      JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = expected.table_name
    ), false)
  ),
  'RLS is enabled on every public application table'
);

SELECT ok(
  pg_catalog.to_regclass('public.idx_alerts_session_id') IS NOT NULL,
  'alerts(session_id) has its foreign-key lookup index'
);

SELECT ok(
  NOT pg_catalog.has_function_privilege(
    'anon',
    'public.publish_map_layout(text,text,text,text,double precision,double precision,double precision,double precision,jsonb,jsonb,jsonb,jsonb)',
    'EXECUTE'
  ),
  'anonymous callers cannot execute the administrative publisher'
);

SELECT ok(
  pg_catalog.has_function_privilege(
    'authenticated',
    'public.publish_map_layout(text,text,text,text,double precision,double precision,double precision,double precision,jsonb,jsonb,jsonb,jsonb)',
    'EXECUTE'
  ),
  'authenticated administrators can reach the claim-protected publisher'
);

TRUNCATE TABLE public.map_canvases RESTART IDENTITY CASCADE;

CREATE TEMP TABLE authorization_layout_fixture (
  locations JSONB NOT NULL,
  pathways JSONB NOT NULL,
  buildings JSONB NOT NULL
) ON COMMIT DROP;

INSERT INTO authorization_layout_fixture (locations, pathways, buildings)
VALUES (
  '[
    {
      "type":"Feature",
      "id":"gate-2",
      "geometry":{"type":"Point","coordinates":[121.031,14.600]},
      "properties":{"name":"Gate 2","code":"GATE_BONI_2","location_type":"civilian_gate","access_level":"civilian","is_public":true,"is_approved_civilian_gate":true}
    },
    {
      "type":"Feature",
      "id":"public-entrance",
      "geometry":{"type":"Point","coordinates":[121.049,14.600]},
      "properties":{"name":"Public entrance","code":"PUBLIC_ENTRANCE","location_type":"facility_entrance","access_level":"civilian","is_public":true,"is_primary_entrance":true,"facility_building_code":"PUBLIC"}
    }
  ]'::JSONB,
  '[
    {
      "type":"Feature",
      "id":"gate-to-public",
      "geometry":{"type":"LineString","coordinates":[[121.031,14.600],[121.049,14.600]]},
      "properties":{"name":"Civilian route"}
    }
  ]'::JSONB,
  '[
    {
      "type":"Feature",
      "id":"public-building",
      "geometry":{"type":"Polygon","coordinates":[[[121.0485,14.5995],[121.0495,14.5995],[121.0495,14.6005],[121.0485,14.6005],[121.0485,14.5995]]]},
      "properties":{"name":"Public office","code":"PUBLIC","access_level":"civilian","is_public":true}
    }
  ]'::JSONB
);

CREATE TEMP TABLE authorization_state (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
) ON COMMIT DROP;

GRANT SELECT ON authorization_layout_fixture TO authenticated;
GRANT SELECT, INSERT ON authorization_state TO authenticated;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"role":"authenticated","app_metadata":{"role":"user"}}',
  true
);

SELECT throws_ok(
  $test$
    SELECT public.publish_map_layout(
      'Unauthorized canvas',
      'cycle-2/unauthorized.png',
      'unauthorized.png',
      'image/png',
      14.59,
      121.02,
      14.61,
      121.06,
      '[]'::JSONB,
      '[]'::JSONB,
      '[]'::JSONB,
      '[]'::JSONB
    )
  $test$,
  '42501',
  'ADMIN_REQUIRED',
  'a non-admin token cannot publish a map layout'
);

SELECT set_config(
  'request.jwt.claims',
  '{"role":"authenticated","app_metadata":{"role":"admin"}}',
  true
);

SELECT lives_ok(
  $test$
    SELECT public.publish_map_layout(
      'Authorized canvas',
      'cycle-2/authorized.png',
      'authorized.png',
      'image/png',
      14.59,
      121.02,
      14.61,
      121.06,
      (SELECT locations FROM authorization_layout_fixture),
      (SELECT pathways FROM authorization_layout_fixture),
      '[]'::JSONB,
      (SELECT buildings FROM authorization_layout_fixture)
    )
  $test$,
  'an app_metadata administrator can publish a valid map layout'
);

SELECT is(
  (SELECT count(*) FROM public.map_canvases WHERE is_active),
  1::BIGINT,
  'an authorized publish leaves exactly one active canvas'
);

INSERT INTO authorization_state (key, value)
SELECT
  'inactive-draft',
  public.create_map_draft_v1(
    'Inactive candidate',
    'cycle-2/inactive.png',
    'inactive.png',
    'image/png',
    14.59,
    121.02,
    14.61,
    121.06,
    locations,
    pathways,
    '[]'::JSONB,
    buildings,
    (SELECT id FROM public.map_canvases WHERE is_active)
  )
FROM authorization_layout_fixture;

INSERT INTO authorization_state (key, value)
SELECT
  'inactive-published',
  public.publish_map_draft_v1((value ->> 'canvas_id')::UUID, false)
FROM authorization_state
WHERE key = 'inactive-draft';

SELECT set_config(
  'request.jwt.claims',
  '{"role":"authenticated","app_metadata":{"role":"user"}}',
  true
);

SELECT throws_ok(
  format(
    'SELECT public.activate_map_canvas(%L::UUID)',
    (
      SELECT value ->> 'canvas_id'
      FROM authorization_state
      WHERE key = 'inactive-draft'
    )
  ),
  '42501',
  'ADMIN_REQUIRED',
  'a non-admin cannot activate a published canvas'
);

SELECT is(
  (SELECT name FROM public.map_canvases WHERE is_active),
  'Authorized canvas',
  'a rejected activation does not change the active canvas'
);

SELECT set_config(
  'request.jwt.claims',
  '{"role":"authenticated","app_metadata":{"role":"admin"}}',
  true
);

SELECT lives_ok(
  format(
    'SELECT public.activate_map_canvas(%L::UUID)',
    (
      SELECT value ->> 'canvas_id'
      FROM authorization_state
      WHERE key = 'inactive-draft'
    )
  ),
  'an administrator can activate a validated published canvas version'
);

SELECT is(
  (SELECT name FROM public.map_canvases WHERE is_active),
  'Inactive candidate',
  'the authorized activation selects the requested canvas'
);

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
