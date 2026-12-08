BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(16);

CREATE TEMP TABLE cycle4_validation_fixture (
  locations JSONB NOT NULL,
  pathways JSONB NOT NULL,
  buildings JSONB NOT NULL
) ON COMMIT DROP;

INSERT INTO cycle4_validation_fixture (locations, pathways, buildings)
VALUES (
  '[
    {
      "type": "Feature",
      "id": "gate-2",
      "geometry": {"type": "Point", "coordinates": [121.031, 14.600]},
      "properties": {
        "name": "Gate 2",
        "code": "GATE_BONI_2",
        "location_type": "civilian_gate",
        "access_level": "civilian",
        "is_public": true,
        "is_approved_civilian_gate": true
      }
    },
    {
      "type": "Feature",
      "id": "public-entrance",
      "geometry": {"type": "Point", "coordinates": [121.049, 14.600]},
      "properties": {
        "name": "Public entrance",
        "code": "PUBLIC_ENTRANCE",
        "location_type": "facility_entrance",
        "access_level": "civilian",
        "is_public": true,
        "is_primary_entrance": true,
        "facility_building_code": "PUBLIC"
      }
    }
  ]'::JSONB,
  '[
    {
      "type": "Feature",
      "id": "gate-to-public",
      "geometry": {
        "type": "LineString",
        "coordinates": [[121.031, 14.600], [121.049, 14.600]]
      },
      "properties": {"name": "Civilian route"}
    }
  ]'::JSONB,
  '[
    {
      "type": "Feature",
      "id": "public-building",
      "geometry": {
        "type": "Polygon",
        "coordinates": [[
          [121.0485, 14.5995],
          [121.0495, 14.5995],
          [121.0495, 14.6005],
          [121.0485, 14.6005],
          [121.0485, 14.5995]
        ]]
      },
      "properties": {
        "name": "Public office",
        "code": "PUBLIC",
        "access_level": "civilian",
        "is_public": true
      }
    }
  ]'::JSONB
);

GRANT SELECT ON cycle4_validation_fixture TO authenticated;

SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"role":"authenticated","app_metadata":{"role":"admin"}}',
  true
);

CREATE TEMP VIEW cycle4_valid_report AS
SELECT public.validate_map_layout(
  14.590,
  121.020,
  14.610,
  121.060,
  locations,
  pathways,
  '[]'::JSONB,
  buildings
) AS report
FROM cycle4_validation_fixture;

SELECT is(
  (SELECT (report ->> 'contract_version')::INTEGER FROM cycle4_valid_report),
  1,
  'validator returns contract version 1'
);

SELECT is(
  (SELECT report ->> 'kind' FROM cycle4_valid_report),
  'campnavi.map-layout-validation',
  'validator returns the stable layout-validation kind'
);

SELECT ok(
  (SELECT (report ->> 'valid')::BOOLEAN FROM cycle4_valid_report),
  'a connected Gate 2 to public-entrance layout is valid'
);

SELECT is(
  (
    SELECT (report #>> '{stats,reachable_public_facilities}')::INTEGER
    FROM cycle4_valid_report
  ),
  1,
  'validator proves one public facility is reachable from Gate 2'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM cycle4_validation_fixture AS fixture
    CROSS JOIN LATERAL jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        fixture.locations,
        '[{
          "type":"Feature",
          "id":"outside-path",
          "geometry":{"type":"LineString","coordinates":[[121.049,14.600],[121.070,14.600]]},
          "properties":{}
        }]'::JSONB,
        '[]'::JSONB,
        fixture.buildings
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'FEATURE_OUTSIDE_CAMP_BOUNDARY'
      AND issue ->> 'feature_id' = 'outside-path'
      AND issue ->> 'severity' = 'error'
  ),
  'out-of-bounds paths return a feature-addressable error'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM cycle4_validation_fixture AS fixture
    CROSS JOIN LATERAL jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        fixture.locations,
        '[{
          "type":"Feature",
          "id":"short-path",
          "geometry":{"type":"LineString","coordinates":[[121.031,14.600],[121.031000001,14.600]]},
          "properties":{}
        }]'::JSONB,
        '[]'::JSONB,
        fixture.buildings
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'PATH_TOO_SHORT'
      AND issue ->> 'feature_id' = 'short-path'
  ),
  'paths shorter than the publication minimum are rejected'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM cycle4_validation_fixture AS fixture
    CROSS JOIN LATERAL jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        fixture.locations,
        '[{
          "type":"Feature",
          "id":"point-not-path",
          "geometry":{"type":"Point","coordinates":[121.031,14.600]},
          "properties":{}
        }]'::JSONB,
        '[]'::JSONB,
        fixture.buildings
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'GEOMETRY_TYPE_MISMATCH'
      AND issue ->> 'feature_id' = 'point-not-path'
  ),
  'path geometry types are validated'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM cycle4_validation_fixture AS fixture
    CROSS JOIN LATERAL jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        fixture.locations,
        fixture.pathways,
        '[{
          "type":"Feature",
          "id":"restricted-crossing",
          "geometry":{"type":"Polygon","coordinates":[[[121.039,14.599],[121.041,14.599],[121.041,14.601],[121.039,14.601],[121.039,14.599]]]},
          "properties":{}
        }]'::JSONB,
        fixture.buildings
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'PATH_INTERSECTS_RESTRICTED_ZONE'
      AND issue ->> 'feature_id' = 'gate-to-public'
  ),
  'a path intersecting a restricted zone is rejected'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM cycle4_validation_fixture AS fixture
    CROSS JOIN LATERAL jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        fixture.locations,
        '[{
          "type":"Feature",
          "id":"floating-path",
          "geometry":{"type":"LineString","coordinates":[[121.035,14.602],[121.045,14.602]]},
          "properties":{}
        }]'::JSONB,
        '[]'::JSONB,
        fixture.buildings
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'PATH_ENDPOINT_DISCONNECTED'
      AND issue ->> 'feature_id' = 'floating-path'
  ),
  'isolated path endpoints are rejected using the connectivity tolerance'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM cycle4_validation_fixture AS fixture
    CROSS JOIN LATERAL jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        fixture.locations || jsonb_build_array(fixture.locations -> 0),
        fixture.pathways,
        '[]'::JSONB,
        fixture.buildings
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'DUPLICATE_CODE'
      AND issue ->> 'feature_id' = 'GATE_BONI_2'
  ),
  'duplicate location codes are rejected'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM cycle4_validation_fixture AS fixture
    CROSS JOIN LATERAL jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        fixture.locations,
        fixture.pathways,
        '[]'::JSONB,
        '[{
          "type":"Feature",
          "id":"invalid-building",
          "geometry":{"type":"Polygon","coordinates":[[[121.048,14.599],[121.050,14.601],[121.048,14.601],[121.050,14.599],[121.048,14.599]]]},
          "properties":{"code":"PUBLIC","is_public":true,"access_level":"civilian"}
        }]'::JSONB
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'GEOMETRY_INVALID'
      AND issue ->> 'feature_id' = 'invalid-building'
  ),
  'invalid polygons are rejected with their feature ID'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM cycle4_validation_fixture AS fixture
    CROSS JOIN LATERAL jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        jsonb_build_array(fixture.locations -> 0),
        fixture.pathways,
        '[]'::JSONB,
        fixture.buildings
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'PUBLIC_ENTRANCE_REQUIRED'
      AND issue ->> 'feature_id' = 'public-building'
  ),
  'every public facility requires one public civilian entrance'
);

SELECT ok(
  (SELECT jsonb_array_length(report -> 'issues') = 0 FROM cycle4_valid_report),
  'a valid layout returns no validation issues'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM cycle4_validation_fixture AS fixture
    CROSS JOIN LATERAL jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        fixture.locations,
        fixture.pathways,
        '[]'::JSONB,
        fixture.buildings,
        0.01,
        1.5
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'INVALID_MINIMUM_PATH_LENGTH'
  ),
  'invalid validation limits return a structured layout issue'
);

RESET ROLE;
SET LOCAL ROLE anon;

SELECT throws_ok(
  $test$
    SELECT public.validate_map_layout(
      14.590, 121.020, 14.610, 121.060,
      '[]'::JSONB, '[]'::JSONB, '[]'::JSONB, '[]'::JSONB,
      1.0, 1.5
    )
  $test$,
  '42501',
  'permission denied for function validate_map_layout',
  'anonymous clients cannot execute the administrator validator'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"role":"authenticated","app_metadata":{"role":"civilian"}}',
  true
);

SELECT throws_ok(
  $test$
    SELECT public.validate_map_layout(
      14.590, 121.020, 14.610, 121.060,
      '[]'::JSONB, '[]'::JSONB, '[]'::JSONB, '[]'::JSONB,
      1.0, 1.5
    )
  $test$,
  '42501',
  'ADMIN_REQUIRED',
  'non-admin authenticated clients fail the validator claim check'
);

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
