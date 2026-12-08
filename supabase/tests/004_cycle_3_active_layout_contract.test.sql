BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(26);

TRUNCATE TABLE public.map_canvases RESTART IDENTITY CASCADE;

WITH canvas AS (
  INSERT INTO public.map_canvases (
    name,
    storage_path,
    original_filename,
    mime_type,
    south_west_lat,
    south_west_lng,
    north_east_lat,
    north_east_lng,
    is_active,
    created_by
  ) VALUES (
    'Cycle 3 fixture',
    'cycle-3/layout.svg',
    'layout.svg',
    'image/svg+xml',
    14.59,
    121.03,
    14.62,
    121.06,
    false,
    NULL
  )
  RETURNING id
)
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
  fixture.name,
  fixture.code,
  fixture.description,
  fixture.is_public,
  fixture.access_level,
  extensions.ST_GeomFromText(fixture.wkt, 4326)::extensions.geometry(Polygon, 4326)
FROM canvas
CROSS JOIN (
  VALUES
    (
      'Public facility',
      'PUBLIC',
      'Civilian-visible description',
      true,
      'civilian',
      'POLYGON((121.0418 14.5998,121.0422 14.5998,121.0422 14.6002,121.0418 14.6002,121.0418 14.5998))'
    ),
    (
      'No entrance facility',
      'NO_ENTRY',
      'Visible but not routable',
      true,
      'civilian',
      'POLYGON((121.0425 14.5998,121.0429 14.5998,121.0429 14.6002,121.0425 14.6002,121.0425 14.5998))'
    ),
    (
      'Personnel facility',
      'PERSONNEL',
      'Personnel-only description',
      true,
      'personnel',
      'POLYGON((121.0430 14.5998,121.0434 14.5998,121.0434 14.6002,121.0430 14.6002,121.0430 14.5998))'
    ),
    (
      'Hidden facility',
      'SECRET',
      'Secret facility description',
      false,
      'restricted',
      'POLYGON((121.0435 14.5998,121.0439 14.5998,121.0439 14.6002,121.0435 14.6002,121.0435 14.5998))'
    )
) AS fixture(name, code, description, is_public, access_level, wkt);

INSERT INTO public.locations (
  canvas_id,
  facility_building_id,
  name,
  code,
  location_type,
  access_level,
  is_public,
  is_primary_entrance,
  is_approved_civilian_gate,
  geom
)
SELECT
  c.id,
  CASE
    WHEN fixture.building_code IS NULL THEN NULL
    ELSE (
      SELECT b.id
      FROM public.facility_buildings AS b
      WHERE b.canvas_id = c.id AND b.code = fixture.building_code
    )
  END,
  fixture.name,
  fixture.code,
  fixture.location_type,
  fixture.access_level,
  fixture.is_public,
  fixture.is_primary_entrance,
  fixture.is_approved_gate,
  extensions.ST_GeomFromText(fixture.wkt, 4326)::extensions.geometry(Point, 4326)
FROM public.map_canvases AS c
CROSS JOIN (
  VALUES
    (
      NULL::text,
      'Approved Gate 2',
      'GATE_BONI_2',
      'civilian_gate',
      'civilian',
      true,
      false,
      true,
      'POINT(121.0400 14.6000)'
    ),
    (
      NULL::text,
      'Unapproved civilian gate',
      'GATE_OTHER',
      'civilian_gate',
      'civilian',
      true,
      false,
      false,
      'POINT(121.0395 14.6000)'
    ),
    (
      'PUBLIC',
      'Public entrance',
      'PUBLIC_ENTRANCE',
      'facility_entrance',
      'civilian',
      true,
      true,
      false,
      'POINT(121.0420 14.6000)'
    ),
    (
      'PERSONNEL',
      'Personnel entrance',
      'PERSONNEL_ENTRANCE',
      'facility_entrance',
      'personnel',
      false,
      false,
      false,
      'POINT(121.0430 14.6000)'
    ),
    (
      NULL::text,
      'Sensitive label',
      'SECRET_LABEL',
      'label',
      'restricted',
      true,
      false,
      false,
      'POINT(121.0435 14.6000)'
    )
) AS fixture(
  building_code,
  name,
  code,
  location_type,
  access_level,
  is_public,
  is_primary_entrance,
  is_approved_gate,
  wkt
)
WHERE c.name = 'Cycle 3 fixture';

INSERT INTO public.pathways (canvas_id, name, geom)
SELECT
  c.id,
  edge.name,
  extensions.ST_GeomFromText(edge.wkt, 4326)::extensions.geometry(LineString, 4326)
FROM public.map_canvases AS c
CROSS JOIN (
  VALUES
    ('direct', 'LINESTRING(121.0400 14.6000, 121.0420 14.6000)'),
    ('west detour', 'LINESTRING(121.0400 14.6000, 121.0400 14.6010)'),
    ('north detour', 'LINESTRING(121.0400 14.6010, 121.0420 14.6010)'),
    ('east detour', 'LINESTRING(121.0420 14.6010, 121.0420 14.6000)')
) AS edge(name, wkt)
WHERE c.name = 'Cycle 3 fixture';

INSERT INTO public.restricted_zones (canvas_id, name, description, geom)
SELECT
  id,
  'Secret Zone Alpha',
  'Sensitive restricted-zone details',
  extensions.ST_GeomFromText(
    'POLYGON((121.0408 14.5998,121.0412 14.5998,121.0412 14.6002,121.0408 14.6002,121.0408 14.5998))',
    4326
  )::extensions.geometry(Polygon, 4326)
FROM public.map_canvases
WHERE name = 'Cycle 3 fixture';

INSERT INTO public.locations (
  name,
  code,
  location_type,
  access_level,
  is_public,
  geom
) VALUES (
  'Legacy unversioned location',
  'LEGACY_LOCATION',
  'facility',
  'civilian',
  true,
  extensions.ST_GeomFromText('POINT(121.0500 14.6000)', 4326)
);

SELECT set_config('campnavi.audit_context', 'publication_rpc', true);
UPDATE public.map_canvases
SET status = 'published',
    published_at = now(),
    is_active = true
WHERE name = 'Cycle 3 fixture';
SELECT set_config('campnavi.audit_context', '', true);

SET LOCAL ROLE anon;

SELECT is(
  (public.get_active_map_metadata_v1() ->> 'contract_version')::integer,
  1,
  'active metadata uses contract version 1'
);

SELECT is(
  public.get_active_map_layout_v1() ->> 'kind',
  'campnavi.civilian-active-layout',
  'civilian layout has the versioned DTO kind'
);

SELECT is(
  public.get_active_map_metadata_v1() ->> 'cache_key',
  public.get_active_map_layout_v1() #>> '{cache,key}',
  'metadata and the full DTO expose the same cache key'
);

SELECT is(
  jsonb_array_length(public.get_active_map_layout_v1() -> 'locations'),
  2,
  'civilian locations contain only Gate 2 and the public entrance'
);

SELECT is(
  (SELECT count(*) FROM public.locations),
  2::bigint,
  'anonymous table reads exclude unversioned legacy locations'
);

SELECT is(
  (
    SELECT count(*)::integer
    FROM jsonb_array_elements(public.get_active_map_layout_v1() -> 'locations') AS item(feature)
    WHERE feature #>> '{properties,location_type}' = 'civilian_gate'
      AND (feature #>> '{properties,is_approved_civilian_gate}')::boolean
  ),
  1,
  'only the approved civilian gate is disclosed'
);

SELECT is(
  jsonb_array_length(public.get_active_map_layout_v1() -> 'facility_buildings'),
  2,
  'civilian buildings exclude personnel and hidden facilities'
);

SELECT is(
  jsonb_array_length(public.get_active_map_layout_v1() -> 'destinations'),
  1,
  'only a facility with an approved entrance is searchable as a destination'
);

SELECT is(
  public.get_active_map_layout_v1() #>> '{destinations,0,entrance_name}',
  'Public entrance',
  'the public facility destination resolves to its approved entrance'
);

SELECT ok(
  NOT (public.get_active_map_layout_v1() ? 'restricted_zones')
    AND public.get_active_map_layout_v1()::text NOT LIKE '%Secret Zone Alpha%'
    AND public.get_active_map_layout_v1()::text NOT LIKE '%Sensitive restricted-zone details%',
  'civilian DTOs contain no restricted metadata'
);

SELECT ok(
  (public.get_active_map_layout_v1() #>> '{safety,restricted_areas_enforced}')::boolean
    AND public.get_active_map_layout_v1() #>> '{safety,restricted_area_disclosure}' = 'hidden',
  'civilian DTO declares hidden restrictions are still enforced'
);

SELECT is(
  jsonb_array_length(public.get_active_map_layout() -> 'locations'),
  2,
  'legacy active-layout compatibility uses the same safe location filter'
);

SELECT is(
  jsonb_array_length(public.get_active_map_layout() -> 'restricted_zones'),
  0,
  'legacy active-layout compatibility no longer discloses restricted zones'
);

SELECT throws_ok(
  'SELECT count(*) FROM public.restricted_zones',
  '42501',
  'permission denied for table restricted_zones',
  'anonymous clients cannot query restricted_zones directly'
);

SELECT throws_ok(
  'SELECT count(*) FROM public.restricted_areas',
  '42501',
  'permission denied for table restricted_areas',
  'anonymous clients cannot query the legacy restricted-area table'
);

SELECT is(
  (
    SELECT entrance_location_id
    FROM public.calculate_safe_route_to_facility(
      14.6000,
      121.0400,
      (SELECT id FROM public.facility_buildings WHERE code = 'PUBLIC')
    )
  ),
  (SELECT id FROM public.locations WHERE code = 'PUBLIC_ENTRANCE'),
  'facility routing targets the approved entrance ID'
);

SELECT ok(
  (
    SELECT total_length_m > 300
    FROM public.calculate_safe_route_to_facility(
      14.6000,
      121.0400,
      (SELECT id FROM public.facility_buildings WHERE code = 'PUBLIC')
    )
  ),
  'facility routing enforces the hidden restricted zone and uses the detour'
);

SELECT throws_ok(
  $test$
    SELECT *
    FROM public.calculate_safe_route_to_facility(
      14.6000,
      121.0400,
      (SELECT id FROM public.facility_buildings WHERE code = 'PERSONNEL')
    )
  $test$,
  'P0002',
  'FACILITY_NOT_FOUND',
  'personnel facilities cannot be selected through the civilian RPC'
);

SELECT throws_ok(
  $test$
    SELECT *
    FROM public.calculate_safe_route_to_facility(
      14.6000,
      121.0400,
      (SELECT id FROM public.facility_buildings WHERE code = 'NO_ENTRY')
    )
  $test$,
  'P0001',
  'NO_ACCESSIBLE_ENTRANCE',
  'a public facility without an approved entrance is not routed to its centroid'
);

SELECT throws_ok(
  $test$
    SELECT public.get_admin_map_layout_version_v1(
      (SELECT id FROM public.map_canvases WHERE is_active)
    )
  $test$,
  '42501',
  'permission denied for function get_admin_map_layout_version_v1',
  'anonymous clients cannot fetch the admin layout DTO'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config(
  'request.jwt.claims',
  '{"role":"authenticated","app_metadata":{"role":"admin"}}',
  true
);

SELECT is(
  jsonb_array_length(
    public.get_admin_map_layout_version_v1(
      (SELECT id FROM public.map_canvases WHERE is_active)
    ) -> 'facility_buildings'
  ),
  4,
  'admin DTO includes every facility classification'
);

SELECT is(
  jsonb_array_length(
    public.get_admin_map_layout_version_v1(
      (SELECT id FROM public.map_canvases WHERE is_active)
    ) -> 'locations'
  ),
  5,
  'admin DTO includes public and sensitive locations'
);

SELECT is(
  public.get_admin_map_layout_version_v1(
    (SELECT id FROM public.map_canvases WHERE is_active)
  ) #>> '{restricted_zones,0,properties,name}',
  'Secret Zone Alpha',
  'admin DTO retains restricted-zone metadata'
);

RESET ROLE;

SELECT throws_ok(
  $test$
    INSERT INTO public.locations (
      canvas_id,
      facility_building_id,
      name,
      location_type,
      access_level,
      is_public,
      is_primary_entrance,
      geom
    )
    SELECT
      b.canvas_id,
      b.id,
      'Duplicate primary entrance',
      'facility_entrance',
      'civilian',
      true,
      true,
      extensions.ST_GeomFromText('POINT(121.0420 14.6001)', 4326)
    FROM public.facility_buildings AS b
    WHERE b.code = 'PUBLIC'
  $test$,
  '55000',
  'MAP_VERSION_IMMUTABLE',
  'published facility entrances cannot be changed'
);

SELECT throws_ok(
  $test$
    INSERT INTO public.locations (
      canvas_id,
      name,
      location_type,
      access_level,
      is_public,
      is_approved_civilian_gate,
      geom
    )
    SELECT
      id,
      'Duplicate approved gate',
      'civilian_gate',
      'civilian',
      true,
      true,
      extensions.ST_GeomFromText('POINT(121.0390 14.6000)', 4326)
    FROM public.map_canvases
    WHERE is_active
  $test$,
  '55000',
  'MAP_VERSION_IMMUTABLE',
  'published civilian gates cannot be changed'
);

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
  'Other canvas',
  'cycle-3/other.svg',
  'other.svg',
  'image/svg+xml',
  14.59,
  121.03,
  14.62,
  121.06,
  NULL
);

SELECT throws_ok(
  $test$
    INSERT INTO public.locations (
      canvas_id,
      facility_building_id,
      name,
      location_type,
      access_level,
      is_public,
      geom
    )
    SELECT
      other_canvas.id,
      building.id,
      'Cross-canvas entrance',
      'facility_entrance',
      'civilian',
      true,
      extensions.ST_GeomFromText('POINT(121.0420 14.6001)', 4326)
    FROM public.map_canvases AS other_canvas
    CROSS JOIN public.facility_buildings AS building
    WHERE other_canvas.name = 'Other canvas'
      AND building.code = 'PUBLIC'
  $test$,
  '23503',
  'insert or update on table "locations" violates foreign key constraint "locations_facility_building_canvas_fkey"',
  'an entrance cannot link to a facility from another canvas'
);

SELECT * FROM finish();
ROLLBACK;
