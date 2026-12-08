BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(25);

TRUNCATE TABLE public.map_canvases RESTART IDENTITY CASCADE;
SELECT set_config('campnavi.audit_context', 'publication_rpc', true);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        '[]'::JSONB,
        '[
          {
            "type":"Feature",
            "id":"east-west",
            "geometry":{"type":"LineString","coordinates":[[121.030,14.600],[121.050,14.600]]},
            "properties":{}
          },
          {
            "type":"Feature",
            "id":"north-south",
            "geometry":{"type":"LineString","coordinates":[[121.040,14.599],[121.040,14.601]]},
            "properties":{}
          }
        ]'::JSONB,
        '[]'::JSONB,
        '[]'::JSONB
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'PATH_INTERSECTION_REQUIRES_SPLIT'
      AND issue ->> 'feature_id' = 'east-west'
      AND issue #>> '{details,peer_feature_id}' = 'north-south'
  ),
  'publication validation rejects a visual crossing without shared endpoints'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        '[]'::JSONB,
        '[{
          "type":"Feature",
          "id":"self-crossing",
          "geometry":{"type":"LineString","coordinates":[[121.030,14.599],[121.050,14.601],[121.030,14.601],[121.050,14.599]]},
          "properties":{}
        }]'::JSONB,
        '[]'::JSONB,
        '[]'::JSONB
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'PATH_SELF_INTERSECTION_REQUIRES_SPLIT'
      AND issue ->> 'feature_id' = 'self-crossing'
  ),
  'publication validation rejects self-intersecting paths'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(
      public.validate_map_layout(
        14.590,
        121.020,
        14.610,
        121.060,
        '[]'::JSONB,
        '[
          {
            "type":"Feature",
            "id":"joined-west",
            "geometry":{"type":"LineString","coordinates":[[121.030,14.600],[121.040,14.600]]},
            "properties":{}
          },
          {
            "type":"Feature",
            "id":"joined-east",
            "geometry":{"type":"LineString","coordinates":[[121.040,14.600],[121.050,14.600]]},
            "properties":{}
          }
        ]'::JSONB,
        '[]'::JSONB,
        '[]'::JSONB
      ) -> 'issues'
    ) AS item(issue)
    WHERE issue ->> 'code' = 'PATH_INTERSECTION_REQUIRES_SPLIT'
  ),
  'paths already split at their shared authored endpoint remain publishable'
);

CREATE TEMP TABLE cycle5_route_state (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
) ON COMMIT DROP;

CREATE TEMP TABLE cycle5_active_canvas ON COMMIT DROP AS
WITH inserted AS (
  INSERT INTO public.map_canvases (
    name,
    storage_path,
    original_filename,
    mime_type,
    south_west_lat,
    south_west_lng,
    north_east_lat,
    north_east_lng,
    created_by
  ) VALUES (
    'Cycle 5 route fixture',
    'cycle-5/route-fixture.png',
    'route-fixture.png',
    'image/png',
    14.590,
    121.020,
    14.610,
    121.060,
    NULL
  )
  RETURNING id, version
)
SELECT id, version FROM inserted;

INSERT INTO public.pathways (canvas_id, name, geom)
SELECT
  canvas.id,
  edge.name,
  extensions.ST_GeomFromText(edge.wkt, 4326)
    ::extensions.geometry(LineString, 4326)
FROM cycle5_active_canvas AS canvas
CROSS JOIN (
  VALUES
    ('restricted direct', 'LINESTRING(121.030 14.600,121.050 14.600)'),
    ('west detour', 'LINESTRING(121.030 14.600,121.030 14.602)'),
    ('north detour', 'LINESTRING(121.030 14.602,121.050 14.602)'),
    ('east detour', 'LINESTRING(121.050 14.602,121.050 14.600)'),
    ('boundary approach', 'LINESTRING(121.020 14.590,121.030 14.600)'),
    ('isolated path', 'LINESTRING(121.0304 14.5997,121.0310 14.5997)')
) AS edge(name, wkt);

INSERT INTO public.restricted_zones (canvas_id, name, geom)
SELECT
  canvas.id,
  'Direct route closure',
  extensions.ST_GeomFromText(
    'POLYGON((121.039 14.5998,121.041 14.5998,121.041 14.6002,121.039 14.6002,121.039 14.5998))',
    4326
  )::extensions.geometry(Polygon, 4326)
FROM cycle5_active_canvas AS canvas;

WITH inserted AS (
  INSERT INTO public.facility_buildings (
    canvas_id,
    name,
    code,
    description,
    is_public,
    access_level,
    geom
  )
  SELECT
    canvas.id,
    'Public office',
    'PUBLIC_OFFICE',
    'Cycle 5 public destination',
    true,
    'civilian',
    extensions.ST_GeomFromText(
      'POLYGON((121.050 14.5995,121.051 14.5995,121.051 14.6005,121.050 14.6005,121.050 14.5995))',
      4326
    )::extensions.geometry(Polygon, 4326)
  FROM cycle5_active_canvas AS canvas
  RETURNING id, canvas_id
)
INSERT INTO cycle5_route_state (key, value)
SELECT 'facility', jsonb_build_object('id', id, 'canvas_id', canvas_id)
FROM inserted;

INSERT INTO public.locations (
  canvas_id,
  name,
  code,
  location_type,
  access_level,
  is_public,
  is_approved_civilian_gate,
  geom
)
SELECT
  canvas.id,
  'Gate 2',
  'GATE_BONI_2',
  'civilian_gate',
  'civilian',
  true,
  true,
  extensions.ST_SetSRID(
    extensions.ST_MakePoint(121.030, 14.600),
    4326
  )::extensions.geometry(Point, 4326)
FROM cycle5_active_canvas AS canvas;

INSERT INTO public.locations (
  canvas_id,
  name,
  code,
  location_type,
  access_level,
  is_public,
  facility_building_id,
  is_primary_entrance,
  geom
)
SELECT
  (state.value ->> 'canvas_id')::UUID,
  'Public office entrance',
  'PUBLIC_OFFICE_ENTRANCE',
  'facility_entrance',
  'civilian',
  true,
  (state.value ->> 'id')::BIGINT,
  true,
  extensions.ST_SetSRID(
    extensions.ST_MakePoint(121.050, 14.600),
    4326
  )::extensions.geometry(Point, 4326)
FROM cycle5_route_state AS state
WHERE state.key = 'facility';

UPDATE public.map_canvases
SET status = 'published',
    published_at = now(),
    is_active = true
WHERE id = (SELECT id FROM cycle5_active_canvas);

INSERT INTO cycle5_route_state (key, value)
SELECT
  'detour-route',
  public.calculate_safe_route_v2(
    14.600,
    121.030,
    14.600,
    121.050,
    50,
    canvas.version,
    'detour-request'
  )
FROM cycle5_active_canvas AS canvas;

SELECT is(
  (SELECT (value ->> 'contract_version')::INTEGER FROM cycle5_route_state WHERE key = 'detour-route'),
  2,
  'route RPC returns contract version 2'
);

SELECT is(
  (SELECT (value #>> '{map,version}')::BIGINT FROM cycle5_route_state WHERE key = 'detour-route'),
  (SELECT version FROM cycle5_active_canvas),
  'route metadata identifies the exact active map version'
);

SELECT ok(
  (
    SELECT
      (state.value #>> '{distance,route_m}')::DOUBLE PRECISION > 400
      AND NOT extensions.ST_Intersects(
        extensions.ST_SetSRID(
          extensions.ST_GeomFromGeoJSON((state.value -> 'route_geojson')::TEXT),
          4326
        ),
        zone.geom
      )
    FROM cycle5_route_state AS state
    CROSS JOIN public.restricted_zones AS zone
    WHERE state.key = 'detour-route'
      AND zone.canvas_id = (SELECT id FROM cycle5_active_canvas)
  ),
  'returned route takes the safe detour and does not intersect its active restriction'
);

INSERT INTO cycle5_route_state (key, value)
SELECT
  'gps-snap-route',
  public.calculate_safe_route_v2(
    14.60205,
    121.040,
    14.602,
    121.045,
    10,
    canvas.version,
    'gps-snap-request'
  )
FROM cycle5_active_canvas AS canvas;

SELECT ok(
  (
    SELECT
      (value #>> '{distance,start_snap_m}')::DOUBLE PRECISION > 4
      AND (value #>> '{distance,start_snap_m}')::DOUBLE PRECISION <= 10
      AND (value #>> '{snapped_points,start,distance_m}')::DOUBLE PRECISION
        = (value #>> '{distance,start_snap_m}')::DOUBLE PRECISION
    FROM cycle5_route_state
    WHERE key = 'gps-snap-route'
  ),
  'configurable edge snapping returns its actual GPS snap distance'
);

SELECT throws_ok(
  format(
    'SELECT public.calculate_safe_route_v2(14.603,121.040,14.602,121.045,10,%s,%L)',
    (SELECT version FROM cycle5_active_canvas),
    'too-far-request'
  ),
  'P0001',
  'SNAP_TOO_FAR',
  'route endpoints beyond the configured snap distance are rejected'
);

SELECT throws_ok(
  format(
    'SELECT public.calculate_safe_route_v2(14.600,121.0505,14.600,121.030,100,%s,%L)',
    (SELECT version FROM cycle5_active_canvas),
    'wall-request'
  ),
  'P0001',
  'NO_SAFE_SNAP',
  'GPS snapping never connects through a facility wall'
);

INSERT INTO cycle5_route_state (key, value)
SELECT
  'component-route',
  public.calculate_safe_route_v2(
    14.5997,
    121.0307,
    14.600,
    121.050,
    100,
    canvas.version,
    'component-request'
  )
FROM cycle5_active_canvas AS canvas;

SELECT isnt(
  (SELECT (value #>> '{snapped_points,start,edge_id}')::BIGINT FROM cycle5_route_state WHERE key = 'component-route'),
  (SELECT id FROM public.pathways WHERE name = 'isolated path' AND canvas_id = (SELECT id FROM cycle5_active_canvas)),
  'routing skips a nearer inaccessible graph component when a connected candidate is in range'
);

INSERT INTO cycle5_route_state (key, value)
SELECT
  'same-edge-route',
  public.calculate_safe_route_v2(
    14.602,
    121.035,
    14.602,
    121.045,
    5,
    canvas.version,
    'same-edge-request'
  )
FROM cycle5_active_canvas AS canvas;

SELECT is(
  (SELECT value ->> 'reason_code' FROM cycle5_route_state WHERE key = 'same-edge-route'),
  'SAME_EDGE',
  'points on one pathway return the explainable SAME_EDGE reason'
);

SELECT is(
  (SELECT jsonb_array_length(value #> '{nodes,traversed}') FROM cycle5_route_state WHERE key = 'same-edge-route'),
  0,
  'same-edge routes correctly report no traversed graph nodes'
);

SELECT is(
  (
    SELECT public.calculate_safe_route_v2(
      14.60002,
      121.030,
      14.59999,
      121.02999,
      1,
      canvas.version,
      'same-node-request'
    ) ->> 'reason_code'
    FROM cycle5_active_canvas AS canvas
  ),
  'SAME_NODE',
  'different edges meeting at one topology vertex return the SAME_NODE reason'
);

SELECT is(
  (
    SELECT public.calculate_safe_route_v2(
      14.590,
      121.020,
      14.600,
      121.030,
      1,
      canvas.version,
      'boundary-request'
    ) ->> 'reason_code'
    FROM cycle5_active_canvas AS canvas
  ),
  'SAME_EDGE',
  'coordinates exactly on the active-map boundary remain routable'
);

SELECT throws_ok(
  format(
    'SELECT public.calculate_safe_route_v2(14.58999,121.020,14.600,121.030,250,%s,%L)',
    (SELECT version FROM cycle5_active_canvas),
    'outside-boundary-request'
  ),
  'P0001',
  'OUTSIDE_ACTIVE_MAP',
  'coordinates just outside the active-map boundary are rejected explicitly'
);

INSERT INTO cycle5_route_state (key, value)
SELECT
  'facility-route',
  public.calculate_safe_route_to_facility_v2(
    14.600,
    121.030,
    (state.value ->> 'id')::BIGINT,
    50,
    canvas.version,
    'facility-request'
  )
FROM cycle5_route_state AS state
CROSS JOIN cycle5_active_canvas AS canvas
WHERE state.key = 'facility';

SELECT is(
  (SELECT value ->> 'kind' FROM cycle5_route_state WHERE key = 'facility-route'),
  'campnavi.facility-safe-route',
  'facility routing returns approved-entrance metadata in the v2 envelope'
);

SELECT ok(
  (
    SELECT bool_and(
      public.calculate_safe_route_to_facility_v2(
        14.600,
        121.030,
        building.id,
        50,
        canvas.version,
        'all-facilities-' || building.id
      ) #>> '{facility,id}' = building.id::TEXT
    )
    FROM public.facility_buildings AS building
    CROSS JOIN cycle5_active_canvas AS canvas
    WHERE building.canvas_id = canvas.id
      AND building.is_public
      AND building.access_level = 'civilian'
  ),
  'every public facility in the approved fixture has a safe route from Gate 2'
);

SELECT ok(
  (
    SELECT NOT extensions.ST_Intersects(
      extensions.ST_SetSRID(
        extensions.ST_GeomFromGeoJSON((route.value -> 'route_geojson')::TEXT),
        4326
      ),
      zone.geom
    )
    FROM cycle5_route_state AS route
    CROSS JOIN public.restricted_zones AS zone
    WHERE route.key = 'facility-route'
      AND zone.canvas_id = (SELECT id FROM cycle5_active_canvas)
  ),
  'facility routes also pass the final active-restriction intersection check'
);

SELECT ok(
  has_function_privilege(
    'anon',
    'public.calculate_safe_route_v2(double precision,double precision,double precision,double precision,double precision,bigint,text)',
    'EXECUTE'
  ),
  'anonymous civilians receive explicit Data API execute access to route v2'
);

SELECT ok(
  NOT has_function_privilege(
    'anon',
    'private.cycle5_route_segment(extensions.geometry,double precision,double precision)',
    'EXECUTE'
  ),
  'internal geometry helpers are not executable through the Data API'
);

GRANT SELECT ON cycle5_route_state, cycle5_active_canvas TO anon;
SET LOCAL ROLE anon;

SELECT lives_ok(
  format(
    'SELECT public.calculate_safe_route_to_facility_v2(14.600,121.030,%s,50,%s,%L)',
    (
      SELECT value ->> 'id'
      FROM cycle5_route_state
      WHERE key = 'facility'
    ),
    (SELECT version FROM cycle5_active_canvas),
    'anonymous-facility-request'
  ),
  'anonymous civilians can execute facility route v2 through active-map RLS'
);

RESET ROLE;

CREATE TEMP TABLE cycle5_replacement_canvas ON COMMIT DROP AS
WITH inserted AS (
  INSERT INTO public.map_canvases (
    name,
    storage_path,
    original_filename,
    mime_type,
    south_west_lat,
    south_west_lng,
    north_east_lat,
    north_east_lng,
    created_by
  ) VALUES (
    'Cycle 5 replacement fixture',
    'cycle-5/replacement.png',
    'replacement.png',
    'image/png',
    14.590,
    121.020,
    14.610,
    121.060,
    NULL
  )
  RETURNING id, version
)
SELECT id, version FROM inserted;

INSERT INTO public.pathways (canvas_id, name, geom)
SELECT
  canvas.id,
  'replacement route',
  extensions.ST_GeomFromText(
    'LINESTRING(121.030 14.605,121.040 14.605)',
    4326
  )::extensions.geometry(LineString, 4326)
FROM cycle5_replacement_canvas AS canvas;

UPDATE public.map_canvases SET is_active = false WHERE is_active;
UPDATE public.map_canvases
SET status = 'published',
    published_at = now(),
    is_active = true
WHERE id = (SELECT id FROM cycle5_replacement_canvas);

SELECT throws_ok(
  format(
    'SELECT public.calculate_safe_route_v2(14.605,121.030,14.605,121.040,10,%s,%L)',
    (SELECT version FROM cycle5_active_canvas),
    'stale-version-request'
  ),
  'P0001',
  'MAP_VERSION_CHANGED',
  'an activation racing an older request produces a stable stale-version error'
);

SELECT is(
  (
    SELECT (
      public.calculate_safe_route_v2(
        14.605,
        121.030,
        14.605,
        121.040,
        10,
        canvas.version,
        'replacement-request'
      ) #>> '{map,version}'
    )::BIGINT
    FROM cycle5_replacement_canvas AS canvas
  ),
  (SELECT version FROM cycle5_replacement_canvas),
  'a fresh request is pinned to the newly activated map version'
);

SELECT ok(
  pg_get_functiondef(
    'public.publish_map_draft_v1(uuid,boolean)'::REGPROCEDURE
  ) LIKE '%pg_advisory_xact_lock%',
  'publication remains serialized by a transaction advisory lock'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'map_canvases'
      AND indexname = 'map_canvases_one_active_idx'
      AND indexdef LIKE '%WHERE is_active%'
  ),
  'the partial unique index remains the final concurrent-publication guard'
);

SELECT * FROM finish();
ROLLBACK;
