-- Cycle 3: make the versioned published map the civilian source of truth.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.facility_buildings
  ADD COLUMN IF NOT EXISTS access_level TEXT NOT NULL DEFAULT 'civilian';

ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS facility_building_id BIGINT;
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS is_primary_entrance BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS is_approved_civilian_gate BOOLEAN NOT NULL DEFAULT false;

-- Existing non-public buildings become restricted unless an admin republishes
-- them with an explicit access level.
UPDATE public.facility_buildings
SET access_level = 'restricted'
WHERE NOT is_public AND access_level = 'civilian';

-- Preserve the current approved civilian entry when importing the historical
-- active layout. At most one matching Gate 2 row is selected per canvas.
WITH approved_gate AS (
  SELECT id
  FROM (
    SELECT
      l.id,
      row_number() OVER (PARTITION BY l.canvas_id ORDER BY l.id) AS position
    FROM public.locations AS l
    WHERE l.code = 'GATE_BONI_2'
      AND l.location_type = 'civilian_gate'
      AND l.access_level = 'civilian'
      AND l.is_public
  ) AS candidates
  WHERE position = 1
)
UPDATE public.locations AS l
SET is_approved_civilian_gate = true
FROM approved_gate AS g
WHERE l.id = g.id;

ALTER TABLE public.facility_buildings
  DROP CONSTRAINT IF EXISTS facility_buildings_access_level_check;
ALTER TABLE public.facility_buildings
  ADD CONSTRAINT facility_buildings_access_level_check
  CHECK (access_level IN ('civilian', 'personnel', 'restricted'));

ALTER TABLE public.locations
  DROP CONSTRAINT IF EXISTS locations_facility_entrance_link_check;
ALTER TABLE public.locations
  ADD CONSTRAINT locations_facility_entrance_link_check
  CHECK (
    facility_building_id IS NULL
    OR (canvas_id IS NOT NULL AND location_type = 'facility_entrance')
  );

ALTER TABLE public.locations
  DROP CONSTRAINT IF EXISTS locations_primary_entrance_check;
ALTER TABLE public.locations
  ADD CONSTRAINT locations_primary_entrance_check
  CHECK (
    NOT is_primary_entrance
    OR (
      facility_building_id IS NOT NULL
      AND location_type = 'facility_entrance'
      AND access_level = 'civilian'
      AND is_public
    )
  );

ALTER TABLE public.locations
  DROP CONSTRAINT IF EXISTS locations_approved_civilian_gate_check;
ALTER TABLE public.locations
  ADD CONSTRAINT locations_approved_civilian_gate_check
  CHECK (
    NOT is_approved_civilian_gate
    OR (
      location_type = 'civilian_gate'
      AND access_level = 'civilian'
      AND is_public
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS facility_buildings_id_canvas_uidx
  ON public.facility_buildings (id, canvas_id);
CREATE UNIQUE INDEX IF NOT EXISTS facility_buildings_canvas_code_uidx
  ON public.facility_buildings (canvas_id, code)
  WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS locations_facility_building_id_idx
  ON public.locations (facility_building_id);
CREATE UNIQUE INDEX IF NOT EXISTS locations_one_primary_entrance_per_building_idx
  ON public.locations (facility_building_id)
  WHERE is_primary_entrance;
CREATE UNIQUE INDEX IF NOT EXISTS locations_one_approved_civilian_gate_idx
  ON public.locations (canvas_id)
  WHERE is_approved_civilian_gate;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'locations_facility_building_canvas_fkey'
      AND conrelid = 'public.locations'::regclass
  ) THEN
    ALTER TABLE public.locations
      ADD CONSTRAINT locations_facility_building_canvas_fkey
      FOREIGN KEY (facility_building_id, canvas_id)
      REFERENCES public.facility_buildings (id, canvas_id)
      ON DELETE CASCADE;
  END IF;
END;
$migration$;

COMMENT ON COLUMN public.locations.facility_building_id IS
  'Building served by this facility_entrance location. The composite FK keeps both features on one canvas.';
COMMENT ON COLUMN public.locations.is_primary_entrance IS
  'Approved public/civilian route target for the linked facility building.';
COMMENT ON COLUMN public.locations.is_approved_civilian_gate IS
  'The single published civilian gate exposed by the civilian layout DTO.';
COMMENT ON COLUMN public.facility_buildings.access_level IS
  'Visibility classification. Civilian DTOs include only public rows with access_level=civilian.';

-- Administrative publishing remains backward-compatible. New clients can link
-- entrances with properties.facility_building_code and mark the approved route
-- target with properties.is_primary_entrance.
CREATE OR REPLACE FUNCTION public.publish_map_layout(
  p_name TEXT,
  p_storage_path TEXT,
  p_original_filename TEXT,
  p_mime_type TEXT,
  p_south_west_lat DOUBLE PRECISION,
  p_south_west_lng DOUBLE PRECISION,
  p_north_east_lat DOUBLE PRECISION,
  p_north_east_lng DOUBLE PRECISION,
  p_locations JSONB DEFAULT '[]'::JSONB,
  p_pathways JSONB DEFAULT '[]'::JSONB,
  p_restricted_zones JSONB DEFAULT '[]'::JSONB,
  p_facility_buildings JSONB DEFAULT '[]'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  new_canvas_id UUID;
  new_version BIGINT;
  location_count INTEGER := 0;
  pathway_count INTEGER := 0;
  building_count INTEGER := 0;
  zone_count INTEGER := 0;
BEGIN
  IF NULLIF(trim(p_name), '') IS NULL OR NULLIF(trim(p_storage_path), '') IS NULL THEN
    RAISE EXCEPTION 'Canvas name and storage path are required' USING ERRCODE = '22023';
  END IF;
  IF p_mime_type NOT IN ('image/png', 'image/jpeg', 'image/svg+xml') THEN
    RAISE EXCEPTION 'Unsupported canvas MIME type: %', p_mime_type USING ERRCODE = '22023';
  END IF;
  IF p_south_west_lat >= p_north_east_lat OR p_south_west_lng >= p_north_east_lng THEN
    RAISE EXCEPTION 'South-west bounds must be below and left of north-east bounds'
      USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(p_locations) <> 'array'
     OR jsonb_typeof(p_pathways) <> 'array'
     OR jsonb_typeof(p_restricted_zones) <> 'array'
     OR jsonb_typeof(p_facility_buildings) <> 'array' THEN
    RAISE EXCEPTION 'All annotation arguments must be JSON arrays' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_locations) AS location_item(feature)
    WHERE NULLIF(feature #>> '{properties,facility_building_code}', '') IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_facility_buildings) AS building_item(building)
        WHERE NULLIF(building #>> '{properties,code}', '') =
          NULLIF(feature #>> '{properties,facility_building_code}', '')
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23503',
      MESSAGE = 'FACILITY_ENTRANCE_BUILDING_NOT_FOUND',
      DETAIL = 'Every linked entrance must reference a building code in the same publication.';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('campnavi.map_canvas.publish', 0)
  );

  INSERT INTO public.map_canvases (
    name, storage_path, original_filename, mime_type,
    south_west_lat, south_west_lng, north_east_lat, north_east_lng
  ) VALUES (
    trim(p_name), trim(p_storage_path), p_original_filename, p_mime_type,
    p_south_west_lat, p_south_west_lng, p_north_east_lat, p_north_east_lng
  )
  RETURNING id, version INTO new_canvas_id, new_version;

  INSERT INTO public.facility_buildings (
    canvas_id, name, code, description, is_public, access_level, geom
  )
  SELECT
    new_canvas_id,
    COALESCE(NULLIF(feature #>> '{properties,name}', ''), 'Facility building'),
    NULLIF(feature #>> '{properties,code}', ''),
    NULLIF(feature #>> '{properties,description}', ''),
    COALESCE(NULLIF(feature #>> '{properties,is_public}', '')::BOOLEAN, true),
    COALESCE(
      NULLIF(feature #>> '{properties,access_level}', ''),
      CASE
        WHEN COALESCE(NULLIF(feature #>> '{properties,is_public}', '')::BOOLEAN, true)
          THEN 'civilian'
        ELSE 'restricted'
      END
    ),
    extensions.ST_SetSRID(
      extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT), 4326
    )::extensions.geometry(Polygon, 4326)
  FROM jsonb_array_elements(p_facility_buildings) AS item(feature);
  GET DIAGNOSTICS building_count = ROW_COUNT;

  INSERT INTO public.locations (
    canvas_id, facility_building_id, name, code, location_type, access_level,
    is_public, is_primary_entrance, is_approved_civilian_gate,
    survey_accuracy_m, survey_sample_count, survey_captured_at, geom
  )
  SELECT
    new_canvas_id,
    (
      SELECT b.id
      FROM public.facility_buildings AS b
      WHERE b.canvas_id = new_canvas_id
        AND b.code = NULLIF(feature #>> '{properties,facility_building_code}', '')
      LIMIT 1
    ),
    COALESCE(NULLIF(feature #>> '{properties,name}', ''), 'Facility'),
    NULLIF(feature #>> '{properties,code}', ''),
    COALESCE(NULLIF(feature #>> '{properties,location_type}', ''), 'facility'),
    COALESCE(NULLIF(feature #>> '{properties,access_level}', ''), 'civilian'),
    COALESCE(NULLIF(feature #>> '{properties,is_public}', '')::BOOLEAN, true),
    COALESCE(NULLIF(feature #>> '{properties,is_primary_entrance}', '')::BOOLEAN, false),
    COALESCE(NULLIF(feature #>> '{properties,is_approved_civilian_gate}', '')::BOOLEAN, false),
    NULLIF(feature #>> '{properties,survey_accuracy_m}', '')::DOUBLE PRECISION,
    NULLIF(feature #>> '{properties,survey_sample_count}', '')::INTEGER,
    NULLIF(feature #>> '{properties,survey_captured_at}', '')::TIMESTAMPTZ,
    extensions.ST_SetSRID(
      extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT), 4326
    )::extensions.geometry(Point, 4326)
  FROM jsonb_array_elements(p_locations) AS item(feature);
  GET DIAGNOSTICS location_count = ROW_COUNT;

  INSERT INTO public.pathways (canvas_id, name, geom)
  SELECT
    new_canvas_id,
    NULLIF(feature #>> '{properties,name}', ''),
    extensions.ST_SetSRID(
      extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT), 4326
    )::extensions.geometry(LineString, 4326)
  FROM jsonb_array_elements(p_pathways) AS item(feature);
  GET DIAGNOSTICS pathway_count = ROW_COUNT;

  INSERT INTO public.restricted_zones (canvas_id, name, description, geom)
  SELECT
    new_canvas_id,
    COALESCE(NULLIF(feature #>> '{properties,name}', ''), 'Restricted zone'),
    NULLIF(feature #>> '{properties,description}', ''),
    extensions.ST_SetSRID(
      extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT), 4326
    )::extensions.geometry(Polygon, 4326)
  FROM jsonb_array_elements(p_restricted_zones) AS item(feature);
  GET DIAGNOSTICS zone_count = ROW_COUNT;

  UPDATE public.map_canvases SET is_active = false WHERE is_active;
  UPDATE public.map_canvases
  SET is_active = true, published_at = now()
  WHERE id = new_canvas_id;

  RETURN jsonb_build_object(
    'canvas_id', new_canvas_id,
    'version', new_version,
    'locations', location_count,
    'pathways', pathway_count,
    'facility_buildings', building_count,
    'restricted_zones', zone_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_active_map_metadata_v1()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.active-map-metadata',
    'id', c.id,
    'version', c.version,
    'published_at', c.published_at,
    'cache_key', pg_catalog.format(
      'civilian-layout:v1:%s:%s:%s',
      c.id,
      c.version,
      pg_catalog.floor(
        EXTRACT(EPOCH FROM COALESCE(c.published_at, c.created_at)) * 1000
      )::BIGINT
    )
  )
  FROM public.map_canvases AS c
  WHERE c.is_active
  ORDER BY c.version DESC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_active_map_layout_v1()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.civilian-active-layout',
    'id', c.id,
    'version', c.version,
    'name', c.name,
    'storage_path', c.storage_path,
    'published_at', c.published_at,
    'cache', jsonb_build_object(
      'key', pg_catalog.format(
        'civilian-layout:v1:%s:%s:%s',
        c.id,
        c.version,
        pg_catalog.floor(
          EXTRACT(EPOCH FROM COALESCE(c.published_at, c.created_at)) * 1000
        )::BIGINT
      ),
      'version', c.version,
      'published_at', c.published_at,
      'max_age_seconds', 15
    ),
    'bounds', jsonb_build_object(
      'south_west', jsonb_build_array(c.south_west_lat, c.south_west_lng),
      'north_east', jsonb_build_array(c.north_east_lat, c.north_east_lng)
    ),
    'approved_civilian_gate_id', (
      SELECT l.id
      FROM public.locations AS l
      WHERE l.canvas_id = c.id
        AND l.is_approved_civilian_gate
        AND l.is_public
        AND l.access_level = 'civilian'
      ORDER BY l.id
      LIMIT 1
    ),
    'locations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'geometry', extensions.ST_AsGeoJSON(l.geom)::JSONB,
        'properties', jsonb_build_object(
          'id', l.id,
          'name', l.name,
          'code', l.code,
          'location_type', l.location_type,
          'facility_building_id', l.facility_building_id,
          'is_primary_entrance', l.is_primary_entrance,
          'is_approved_civilian_gate', l.is_approved_civilian_gate
        )
      ) ORDER BY l.id)
      FROM public.locations AS l
      WHERE l.canvas_id = c.id
        AND l.is_public
        AND l.access_level = 'civilian'
        AND l.location_type <> 'personnel_gate'
        AND (
          l.location_type <> 'civilian_gate'
          OR l.is_approved_civilian_gate
        )
    ), '[]'::JSONB),
    'pathways', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'geometry', extensions.ST_AsGeoJSON(p.geom)::JSONB,
        'properties', jsonb_build_object('id', p.id)
      ) ORDER BY p.id)
      FROM public.pathways AS p
      WHERE p.canvas_id = c.id
    ), '[]'::JSONB),
    'facility_buildings', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'geometry', extensions.ST_AsGeoJSON(b.geom)::JSONB,
        'properties', jsonb_build_object(
          'id', b.id,
          'name', b.name,
          'code', b.code
        )
      ) ORDER BY b.id)
      FROM public.facility_buildings AS b
      WHERE b.canvas_id = c.id
        AND b.is_public
        AND b.access_level = 'civilian'
    ), '[]'::JSONB),
    'destinations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'facility_id', b.id,
        'facility_name', b.name,
        'facility_code', b.code,
        'entrance_location_id', entrance.id,
        'entrance_name', entrance.name,
        'entrance_geojson', extensions.ST_AsGeoJSON(entrance.geom)::JSONB
      ) ORDER BY b.name, b.id)
      FROM public.facility_buildings AS b
      JOIN public.locations AS entrance
        ON entrance.facility_building_id = b.id
       AND entrance.canvas_id = b.canvas_id
       AND entrance.is_primary_entrance
       AND entrance.is_public
       AND entrance.access_level = 'civilian'
      WHERE b.canvas_id = c.id
        AND b.is_public
        AND b.access_level = 'civilian'
    ), '[]'::JSONB),
    'safety', jsonb_build_object(
      'restricted_areas_enforced', true,
      'restricted_area_disclosure', 'hidden'
    )
  )
  FROM public.map_canvases AS c
  WHERE c.is_active
  ORDER BY c.version DESC
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_map_layout_version_v1(p_canvas_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF current_user NOT IN ('postgres', 'service_role')
     AND COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'ADMIN_REQUIRED',
      DETAIL = 'Administrator access is required for the full map layout.';
  END IF;

  RETURN (
    SELECT jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.admin-map-layout-version',
      'id', c.id,
      'version', c.version,
      'name', c.name,
      'storage_path', c.storage_path,
      'original_filename', c.original_filename,
      'mime_type', c.mime_type,
      'is_active', c.is_active,
      'created_at', c.created_at,
      'published_at', c.published_at,
      'cache', jsonb_build_object(
        'key', pg_catalog.format(
          'admin-layout:v1:%s:%s:%s',
          c.id,
          c.version,
          pg_catalog.floor(
            EXTRACT(EPOCH FROM COALESCE(c.published_at, c.created_at)) * 1000
          )::BIGINT
        ),
        'version', c.version
      ),
      'bounds', jsonb_build_object(
        'south_west', jsonb_build_array(c.south_west_lat, c.south_west_lng),
        'north_east', jsonb_build_array(c.north_east_lat, c.north_east_lng)
      ),
      'locations', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'type', 'Feature',
          'geometry', extensions.ST_AsGeoJSON(l.geom)::JSONB,
          'properties', jsonb_build_object(
            'id', l.id,
            'name', l.name,
            'code', l.code,
            'location_type', l.location_type,
            'access_level', l.access_level,
            'is_public', l.is_public,
            'facility_building_id', l.facility_building_id,
            'facility_building_code', b.code,
            'is_primary_entrance', l.is_primary_entrance,
            'is_approved_civilian_gate', l.is_approved_civilian_gate,
            'survey_accuracy_m', l.survey_accuracy_m,
            'survey_sample_count', l.survey_sample_count,
            'survey_captured_at', l.survey_captured_at
          )
        ) ORDER BY l.id)
        FROM public.locations AS l
        LEFT JOIN public.facility_buildings AS b
          ON b.id = l.facility_building_id AND b.canvas_id = l.canvas_id
        WHERE l.canvas_id = c.id
      ), '[]'::JSONB),
      'pathways', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'type', 'Feature',
          'geometry', extensions.ST_AsGeoJSON(p.geom)::JSONB,
          'properties', jsonb_build_object(
            'id', p.id,
            'name', p.name,
            'source', p.source,
            'target', p.target,
            'length_m', p.length_m
          )
        ) ORDER BY p.id)
        FROM public.pathways AS p WHERE p.canvas_id = c.id
      ), '[]'::JSONB),
      'facility_buildings', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'type', 'Feature',
          'geometry', extensions.ST_AsGeoJSON(b.geom)::JSONB,
          'properties', jsonb_build_object(
            'id', b.id,
            'name', b.name,
            'code', b.code,
            'description', b.description,
            'is_public', b.is_public,
            'access_level', b.access_level
          )
        ) ORDER BY b.id)
        FROM public.facility_buildings AS b WHERE b.canvas_id = c.id
      ), '[]'::JSONB),
      'restricted_zones', COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'type', 'Feature',
          'geometry', extensions.ST_AsGeoJSON(r.geom)::JSONB,
          'properties', jsonb_build_object(
            'id', r.id,
            'name', r.name,
            'description', r.description,
            'is_active', r.is_active
          )
        ) ORDER BY r.id)
        FROM public.restricted_zones AS r WHERE r.canvas_id = c.id
      ), '[]'::JSONB)
    )
    FROM public.map_canvases AS c
    WHERE c.id = p_canvas_id
  );
END;
$$;

-- Keep the old wire shapes working while removing restricted/personnel data.
CREATE OR REPLACE FUNCTION public.get_active_map_layout()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN dto IS NULL THEN NULL
    ELSE (
      dto - ARRAY[
        'contract_version',
        'kind',
        'cache',
        'approved_civilian_gate_id',
        'destinations',
        'safety'
      ]::TEXT[]
    ) || jsonb_build_object('restricted_zones', '[]'::JSONB)
  END
  FROM (SELECT public.get_active_map_layout_v1() AS dto) AS payload;
$$;

CREATE OR REPLACE FUNCTION public.get_map_layout_version(p_canvas_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN dto IS NULL THEN NULL
    ELSE dto - ARRAY['contract_version', 'kind', 'cache']::TEXT[]
  END
  FROM (
    SELECT public.get_admin_map_layout_version_v1(p_canvas_id) AS dto
  ) AS payload;
$$;

-- Restricted polygons are intentionally hidden from direct civilian reads.
-- This public RPC is SECURITY DEFINER so routing still enforces those polygons.
-- Inputs are scalar coordinates, the SQL string is constant, and EXECUTE is
-- explicitly limited below. pgRouting's SQL wrappers require their internal
-- helpers on search_path, so only the protected extensions schema is included.
CREATE OR REPLACE FUNCTION public.calculate_safe_route(
  start_lat DOUBLE PRECISION,
  start_lng DOUBLE PRECISION,
  dest_lat DOUBLE PRECISION,
  dest_lng DOUBLE PRECISION
)
RETURNS TABLE (
  route_geojson JSONB,
  total_length_m DOUBLE PRECISION,
  start_node BIGINT,
  dest_node BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = extensions, pg_temp
AS $$
DECLARE
  start_point extensions.geometry(Point, 4326);
  dest_point extensions.geometry(Point, 4326);
  snapped_start extensions.geometry(Point, 4326);
  snapped_dest extensions.geometry(Point, 4326);
  selected_start BIGINT;
  selected_dest BIGINT;
  route_geom extensions.geometry;
  route_length DOUBLE PRECISION;
  edge_sql TEXT :=
    'SELECT p.id, p.source, p.target, '
    'p.length_m::double precision AS cost, '
    'p.length_m::double precision AS reverse_cost '
    'FROM public.pathways p '
    'WHERE p.source IS NOT NULL AND p.target IS NOT NULL '
    'AND p.canvas_id IS NOT DISTINCT FROM ('
      'SELECT c.id FROM public.map_canvases c WHERE c.is_active '
      'ORDER BY c.version DESC LIMIT 1'
    ') '
    'AND NOT EXISTS ('
      'SELECT 1 FROM public.restricted_zones rz '
      'WHERE rz.is_active '
      'AND rz.canvas_id IS NOT DISTINCT FROM p.canvas_id '
      'AND extensions.ST_Intersects(p.geom, rz.geom)'
    ')';
BEGIN
  IF start_lat NOT BETWEEN -90 AND 90
     OR dest_lat NOT BETWEEN -90 AND 90
     OR start_lng NOT BETWEEN -180 AND 180
     OR dest_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'Latitude or longitude is outside its valid range'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.map_canvases AS c WHERE c.is_active
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_ACTIVE_MAP',
      DETAIL = 'No published map is currently active.';
  END IF;

  start_point := extensions.ST_SetSRID(
    extensions.ST_MakePoint(start_lng, start_lat), 4326
  );
  dest_point := extensions.ST_SetSRID(
    extensions.ST_MakePoint(dest_lng, dest_lat), 4326
  );

  WITH safe_edges AS (
    SELECT p.*
    FROM public.pathways AS p
    WHERE p.source IS NOT NULL
      AND p.target IS NOT NULL
      AND p.canvas_id IS NOT DISTINCT FROM (
        SELECT c.id FROM public.map_canvases AS c
        WHERE c.is_active ORDER BY c.version DESC LIMIT 1
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.restricted_zones AS rz
        WHERE rz.is_active
          AND rz.canvas_id IS NOT DISTINCT FROM p.canvas_id
          AND extensions.ST_Intersects(p.geom, rz.geom)
      )
  ), safe_vertices AS (
    SELECT source AS id, extensions.ST_StartPoint(geom) AS geom FROM safe_edges
    UNION
    SELECT target AS id, extensions.ST_EndPoint(geom) AS geom FROM safe_edges
  )
  SELECT v.id, v.geom
  INTO selected_start, snapped_start
  FROM safe_vertices AS v
  ORDER BY v.geom OPERATOR(extensions.<->) start_point
  LIMIT 1;

  WITH safe_edges AS (
    SELECT p.*
    FROM public.pathways AS p
    WHERE p.source IS NOT NULL
      AND p.target IS NOT NULL
      AND p.canvas_id IS NOT DISTINCT FROM (
        SELECT c.id FROM public.map_canvases AS c
        WHERE c.is_active ORDER BY c.version DESC LIMIT 1
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.restricted_zones AS rz
        WHERE rz.is_active
          AND rz.canvas_id IS NOT DISTINCT FROM p.canvas_id
          AND extensions.ST_Intersects(p.geom, rz.geom)
      )
  ), safe_vertices AS (
    SELECT source AS id, extensions.ST_StartPoint(geom) AS geom FROM safe_edges
    UNION
    SELECT target AS id, extensions.ST_EndPoint(geom) AS geom FROM safe_edges
  )
  SELECT v.id, v.geom
  INTO selected_dest, snapped_dest
  FROM safe_vertices AS v
  ORDER BY v.geom OPERATOR(extensions.<->) dest_point
  LIMIT 1;

  IF selected_start IS NULL OR selected_dest IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_USABLE_NETWORK',
      DETAIL = 'The active map has no usable pathway network.';
  END IF;

  IF selected_start = selected_dest THEN
    route_geom := extensions.ST_MakeLine(snapped_start, snapped_dest);
    route_length := 0;
  ELSE
    SELECT
      extensions.ST_MakeLine(
        ARRAY_AGG(
          CASE
            WHEN p.source = d.node THEN p.geom
            ELSE extensions.ST_Reverse(p.geom)
          END
          ORDER BY d.path_seq
        )
      ),
      SUM(d.cost)
    INTO route_geom, route_length
    FROM extensions.pgr_dijkstra(edge_sql, selected_start, selected_dest, false) AS d
    JOIN public.pathways AS p ON p.id = d.edge
    WHERE d.edge <> -1;
  END IF;

  IF route_geom IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_SAFE_ROUTE',
      DETAIL = 'No safe route is available between the selected endpoints.';
  END IF;

  RETURN QUERY
  SELECT
    extensions.ST_AsGeoJSON(route_geom)::JSONB,
    COALESCE(route_length, 0),
    selected_start,
    selected_dest;
END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_safe_route_to_facility(
  start_lat DOUBLE PRECISION,
  start_lng DOUBLE PRECISION,
  p_facility_id BIGINT
)
RETURNS TABLE (
  route_geojson JSONB,
  total_length_m DOUBLE PRECISION,
  start_node BIGINT,
  dest_node BIGINT,
  facility_id BIGINT,
  entrance_location_id BIGINT,
  destination_geojson JSONB
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  selected_facility_id BIGINT;
  selected_entrance_id BIGINT;
  entrance_lat DOUBLE PRECISION;
  entrance_lng DOUBLE PRECISION;
  entrance_geom extensions.geometry(Point, 4326);
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.map_canvases AS c WHERE c.is_active
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_ACTIVE_MAP',
      DETAIL = 'No published map is currently active.';
  END IF;

  SELECT
    b.id,
    entrance.id,
    extensions.ST_Y(entrance.geom),
    extensions.ST_X(entrance.geom),
    entrance.geom
  INTO
    selected_facility_id,
    selected_entrance_id,
    entrance_lat,
    entrance_lng,
    entrance_geom
  FROM public.facility_buildings AS b
  JOIN public.map_canvases AS c
    ON c.id = b.canvas_id AND c.is_active
  LEFT JOIN public.locations AS entrance
    ON entrance.facility_building_id = b.id
   AND entrance.canvas_id = b.canvas_id
   AND entrance.is_primary_entrance
   AND entrance.is_public
   AND entrance.access_level = 'civilian'
  WHERE b.id = p_facility_id
    AND b.is_public
    AND b.access_level = 'civilian'
  LIMIT 1;

  IF selected_facility_id IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'FACILITY_NOT_FOUND',
      DETAIL = 'The requested public facility does not exist on the active map.';
  END IF;

  IF selected_entrance_id IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_ACCESSIBLE_ENTRANCE',
      DETAIL = 'The requested facility has no approved civilian entrance.';
  END IF;

  RETURN QUERY
  SELECT
    route.route_geojson,
    route.total_length_m,
    route.start_node,
    route.dest_node,
    selected_facility_id,
    selected_entrance_id,
    extensions.ST_AsGeoJSON(entrance_geom)::JSONB
  FROM public.calculate_safe_route(
    start_lat,
    start_lng,
    entrance_lat,
    entrance_lng
  ) AS route;
END;
$$;

-- Civilian table policies match the public DTO. Restricted polygons remain
-- admin-readable but are no longer directly available to anonymous clients.
DROP POLICY IF EXISTS locations_public_read ON public.locations;
CREATE POLICY locations_public_read ON public.locations
FOR SELECT TO anon, authenticated USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  OR (
    is_public
    AND access_level = 'civilian'
    AND location_type <> 'personnel_gate'
    AND (location_type <> 'civilian_gate' OR is_approved_civilian_gate)
    AND canvas_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.map_canvases AS c
      WHERE c.id = canvas_id AND c.is_active
    )
  )
);

DROP POLICY IF EXISTS pathways_public_read ON public.pathways;
CREATE POLICY pathways_public_read ON public.pathways
FOR SELECT TO anon, authenticated USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  OR (
    canvas_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.map_canvases AS c
      WHERE c.id = canvas_id AND c.is_active
    )
  )
);

DROP POLICY IF EXISTS facility_buildings_public_read ON public.facility_buildings;
CREATE POLICY facility_buildings_public_read ON public.facility_buildings
FOR SELECT TO anon, authenticated USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  OR (
    is_public
    AND access_level = 'civilian'
    AND EXISTS (
      SELECT 1
      FROM public.map_canvases AS c
      WHERE c.id = canvas_id AND c.is_active
    )
  )
);

DROP POLICY IF EXISTS restricted_zones_public_read ON public.restricted_zones;
DROP POLICY IF EXISTS restricted_zones_admin_read ON public.restricted_zones;
CREATE POLICY restricted_zones_admin_read ON public.restricted_zones
FOR SELECT TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "public_read_restricted_areas" ON public.restricted_areas;
DROP POLICY IF EXISTS restricted_areas_admin_read ON public.restricted_areas;
CREATE POLICY restricted_areas_admin_read ON public.restricted_areas
FOR SELECT TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

REVOKE SELECT ON public.restricted_zones, public.restricted_areas FROM anon;
GRANT SELECT ON public.restricted_zones, public.restricted_areas TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_active_map_metadata_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_map_metadata_v1()
  TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_active_map_layout_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_map_layout_v1()
  TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_admin_map_layout_version_v1(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_map_layout_version_v1(UUID)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.calculate_safe_route_to_facility(
  DOUBLE PRECISION, DOUBLE PRECISION, BIGINT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_safe_route_to_facility(
  DOUBLE PRECISION, DOUBLE PRECISION, BIGINT
) TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.calculate_safe_route(
  DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_safe_route(
  DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION
) TO anon, authenticated, service_role;

COMMENT ON TABLE public.departments IS
  'Legacy static navigation catalog. Deprecated after Cycle 3; retain read-only until DEV-1 completes the versioned-layout cutover.';
COMMENT ON TABLE public.gates IS
  'Legacy static gate catalog. Deprecated after Cycle 3; the approved civilian gate comes from get_active_map_layout_v1.';
COMMENT ON TABLE public.restricted_areas IS
  'Legacy restricted-area catalog. Civilian access revoked in Cycle 3; versioned restricted_zones remain enforced by routing.';
COMMENT ON FUNCTION public.get_active_map_layout_v1() IS
  'Civilian DTO v1. Exposes only active public/civilian map features and approved entrance destinations; restricted metadata is hidden.';
COMMENT ON FUNCTION public.get_admin_map_layout_version_v1(UUID) IS
  'Admin DTO v1. Includes all version features, access classifications, entrance links, and restricted metadata.';
COMMENT ON FUNCTION public.calculate_safe_route_to_facility(
  DOUBLE PRECISION, DOUBLE PRECISION, BIGINT
) IS
  'Routes a civilian from a coordinate to the selected active-map facility approved entrance.';

COMMIT;
