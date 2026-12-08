BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(5);

TRUNCATE TABLE public.map_canvases RESTART IDENTITY CASCADE;

SELECT public.publish_map_layout(
  'Baseline canvas',
  'cycle-2/baseline.png',
  'baseline.png',
  'image/png',
  14.59,
  121.02,
  14.61,
  121.06,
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
  '[]'::JSONB,
  '[
    {
      "type":"Feature",
      "id":"public-building",
      "geometry":{"type":"Polygon","coordinates":[[[121.0485,14.5995],[121.0495,14.5995],[121.0495,14.6005],[121.0485,14.6005],[121.0485,14.5995]]]},
      "properties":{"name":"Public office","code":"PUBLIC","access_level":"civilian","is_public":true}
    }
  ]'::JSONB
);

SELECT throws_ok(
  $test$
    INSERT INTO public.map_canvases (
      name,
      storage_path,
      original_filename,
      mime_type,
      south_west_lat,
      south_west_lng,
      north_east_lat,
      north_east_lng,
      status,
      published_at,
      is_active,
      created_by
    ) VALUES (
      'Conflicting active canvas',
      'cycle-2/conflict.png',
      'conflict.png',
      'image/png',
      14.59,
      121.02,
      14.61,
      121.06,
      'published',
      now(),
      true,
      NULL
    )
  $test$,
  '23505',
  'duplicate key value violates unique constraint "map_canvases_one_active_idx"',
  'the partial unique index rejects a second active canvas'
);

SELECT is(
  (SELECT count(*) FROM public.map_canvases WHERE is_active),
  1::BIGINT,
  'the single-active-canvas invariant remains intact'
);

SELECT throws_ok(
  $test$
    SELECT public.publish_map_layout(
      'Rolled-back canvas',
      'cycle-2/rolled-back.png',
      'rolled-back.png',
      'image/png',
      14.59,
      121.02,
      14.61,
      121.06,
      '[
        {
          "type":"Feature",
          "id":"duplicate-one",
          "geometry":{"type":"Point","coordinates":[121.041,14.601]},
          "properties":{"name":"Duplicate one","code":"DUPLICATE"}
        },
        {
          "type":"Feature",
          "id":"duplicate-two",
          "geometry":{"type":"Point","coordinates":[121.042,14.602]},
          "properties":{"name":"Duplicate two","code":"DUPLICATE"}
        }
      ]'::JSONB,
      '[]'::JSONB,
      '[]'::JSONB,
      '[]'::JSONB
    )
  $test$,
  'P0001',
  'MAP_LAYOUT_INVALID',
  'a validation failure aborts the complete compatibility publisher'
);

SELECT is(
  (SELECT count(*) FROM public.map_canvases),
  1::BIGINT,
  'the failed publisher creates no canvas version'
);

SELECT is(
  (SELECT name FROM public.map_canvases WHERE is_active),
  'Baseline canvas',
  'the failed publisher preserves the previously active canvas'
);

SELECT * FROM finish();
ROLLBACK;
