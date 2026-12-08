BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(5);

TRUNCATE TABLE public.map_canvases RESTART IDENTITY CASCADE;
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"role":"authenticated","app_metadata":{"role":"admin"}}',
  true
);

SELECT lives_ok(
  $test$
    SELECT public.publish_map_layout(
      'Published relationship fixture',
      'cycle-3/published.svg',
      'published.svg',
      'image/svg+xml',
      14.59,
      121.03,
      14.62,
      121.06,
      '[
        {
          "type": "Feature",
          "geometry": {"type": "Point", "coordinates": [121.0400, 14.6000]},
          "properties": {
            "name": "Approved Gate 2",
            "code": "GATE_BONI_2",
            "location_type": "civilian_gate",
            "access_level": "civilian",
            "is_public": true,
            "is_approved_civilian_gate": true
          }
        },
        {
          "type": "Feature",
          "geometry": {"type": "Point", "coordinates": [121.0420, 14.6000]},
          "properties": {
            "name": "Published entrance",
            "code": "HQ_ENTRANCE",
            "location_type": "facility_entrance",
            "access_level": "civilian",
            "is_public": true,
            "facility_building_code": "HQ",
            "is_primary_entrance": true
          }
        }
      ]'::jsonb,
      '[
        {
          "type": "Feature",
          "geometry": {
            "type": "LineString",
            "coordinates": [[121.0400, 14.6000], [121.0420, 14.6000]]
          },
          "properties": {"name": "Public walkway"}
        }
      ]'::jsonb,
      '[]'::jsonb,
      '[
        {
          "type": "Feature",
          "geometry": {
            "type": "Polygon",
            "coordinates": [[
              [121.0418, 14.5998],
              [121.0422, 14.5998],
              [121.0422, 14.6002],
              [121.0418, 14.6002],
              [121.0418, 14.5998]
            ]]
          },
          "properties": {
            "name": "Headquarters",
            "code": "HQ",
            "access_level": "civilian",
            "is_public": true
          }
        }
      ]'::jsonb
    )
  $test$,
  'publisher accepts an entrance linked by the new-version building code'
);

SELECT is(
  (
    SELECT entrance.facility_building_id
    FROM public.locations AS entrance
    WHERE entrance.code = 'HQ_ENTRANCE'
  ),
  (
    SELECT building.id
    FROM public.facility_buildings AS building
    WHERE building.code = 'HQ'
  ),
  'publisher resolves the entrance relationship to the new building ID'
);

SELECT is(
  public.get_active_map_layout_v1() #>> '{destinations,0,entrance_name}',
  'Published entrance',
  'published relationship appears in the civilian destination DTO'
);

SELECT throws_ok(
  $test$
    SELECT public.publish_map_layout(
      'Invalid relationship fixture',
      'cycle-3/invalid.svg',
      'invalid.svg',
      'image/svg+xml',
      14.59,
      121.03,
      14.62,
      121.06,
      '[
        {
          "type": "Feature",
          "geometry": {"type": "Point", "coordinates": [121.0420, 14.6000]},
          "properties": {
            "name": "Orphan entrance",
            "location_type": "facility_entrance",
            "access_level": "civilian",
            "is_public": true,
            "facility_building_code": "MISSING",
            "is_primary_entrance": true
          }
        }
      ]'::jsonb,
      '[]'::jsonb,
      '[]'::jsonb,
      '[]'::jsonb
    )
  $test$,
  '23503',
  'FACILITY_ENTRANCE_BUILDING_NOT_FOUND',
  'publisher rejects an entrance whose building code is absent'
);

SELECT is(
  (SELECT count(*) FROM public.map_canvases),
  1::bigint,
  'a rejected relationship publication creates no canvas version'
);

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
