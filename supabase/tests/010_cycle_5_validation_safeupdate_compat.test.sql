BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(2);

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"role":"authenticated","app_metadata":{"role":"admin"}}',
  true
);

CREATE TEMP VIEW cycle5_safeupdate_report AS
SELECT public.validate_map_layout(
  14.590,
  121.020,
  14.610,
  121.060,
  '[
    {
      "type":"Feature",
      "id":"gate-2",
      "geometry":{"type":"Point","coordinates":[121.031,14.600]},
      "properties":{
        "name":"Gate 2",
        "code":"GATE_BONI_2",
        "location_type":"civilian_gate",
        "access_level":"civilian",
        "is_public":true,
        "is_approved_civilian_gate":true
      }
    },
    {
      "type":"Feature",
      "id":"public-entrance",
      "geometry":{"type":"Point","coordinates":[121.049,14.600]},
      "properties":{
        "name":"Public entrance",
        "code":"PUBLIC_ENTRANCE",
        "location_type":"facility_entrance",
        "access_level":"civilian",
        "is_public":true,
        "is_primary_entrance":true,
        "facility_building_code":"PUBLIC"
      }
    }
  ]'::JSONB,
  '[{
    "type":"Feature",
    "id":"gate-to-public",
    "geometry":{
      "type":"LineString",
      "coordinates":[[121.031,14.600],[121.049,14.600]]
    },
    "properties":{"name":"Civilian route"}
  }]'::JSONB,
  '[]'::JSONB,
  '[{
    "type":"Feature",
    "id":"public-building",
    "geometry":{
      "type":"Polygon",
      "coordinates":[[[121.0485,14.5995],[121.0495,14.5995],[121.0495,14.6005],[121.0485,14.6005],[121.0485,14.5995]]]
    },
    "properties":{
      "name":"Public office",
      "code":"PUBLIC",
      "access_level":"civilian",
      "is_public":true
    }
  }]'::JSONB
) AS report;

SELECT is(
  (SELECT report ->> 'kind' FROM cycle5_safeupdate_report),
  'campnavi.map-layout-validation',
  'non-empty validation returns the stable contract with safeupdate enabled'
);

SELECT ok(
  (SELECT (report ->> 'valid')::BOOLEAN FROM cycle5_safeupdate_report),
  'a connected valid layout passes validation with safeupdate enabled'
);

SELECT * FROM finish();
ROLLBACK;
