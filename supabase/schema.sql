-- ============================================================================
-- PNP Camp Crame campNavi — Supabase Schema
-- Run this script in the Supabase Dashboard → SQL Editor (or via a migration).
-- The server connects with the SERVICE ROLE key, which bypasses Row Level
-- Security, so no policies are needed for the private tables.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Static configuration tables (public — readable by the anon key)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS gates (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  code        TEXT UNIQUE NOT NULL,
  latitude    DOUBLE PRECISION NOT NULL,
  longitude   DOUBLE PRECISION NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS departments (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  code           TEXT UNIQUE NOT NULL,
  description    TEXT,
  latitude       DOUBLE PRECISION NOT NULL,
  longitude      DOUBLE PRECISION NOT NULL,
  contact_number TEXT,
  floor_info     TEXT
);

CREATE TABLE IF NOT EXISTS restricted_areas (
  id                   TEXT PRIMARY KEY,
  name                 TEXT NOT NULL,
  description          TEXT,
  severity             TEXT NOT NULL DEFAULT 'high',
  polygon_coordinates  JSONB NOT NULL  -- Array of [lat, lng] pairs
);

-- ---------------------------------------------------------------------------
-- 2. Dynamic runtime tables (private — server only via service role)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS active_sessions (
  session_id           TEXT PRIMARY KEY,
  user_id              TEXT NOT NULL,
  user_name            TEXT NOT NULL,
  user_type            TEXT NOT NULL DEFAULT 'civilian'
                       CHECK (user_type = 'civilian'),
  gate_id              TEXT,
  gate_code            TEXT NOT NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active          TIMESTAMPTZ NOT NULL DEFAULT now(),
  current_latitude     DOUBLE PRECISION,
  current_longitude    DOUBLE PRECISION,
  is_geofenced         BOOLEAN NOT NULL DEFAULT TRUE,
  is_in_restricted_zone BOOLEAN NOT NULL DEFAULT FALSE,
  current_zone_id      TEXT,
  status               TEXT NOT NULL DEFAULT 'active',  -- 'active' | 'closed'
  checked_out_at       TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS location_logs (
  id                    TEXT PRIMARY KEY,
  session_id            TEXT NOT NULL REFERENCES active_sessions(session_id) ON DELETE CASCADE,
  latitude              DOUBLE PRECISION NOT NULL,
  longitude             DOUBLE PRECISION NOT NULL,
  timestamp             TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_within_geofence    BOOLEAN NOT NULL DEFAULT TRUE,
  is_in_restricted_zone BOOLEAN NOT NULL DEFAULT FALSE,
  zone_id               TEXT
);

CREATE TABLE IF NOT EXISTS alerts (
  id         TEXT PRIMARY KEY,
  session_id TEXT REFERENCES active_sessions(session_id) ON DELETE CASCADE,
  user_name  TEXT NOT NULL,
  user_type  TEXT NOT NULL CHECK (user_type = 'civilian'),
  message    TEXT NOT NULL,
  severity   TEXT NOT NULL DEFAULT 'warning',  -- 'info' | 'warning' | 'critical'
  kind       TEXT NOT NULL DEFAULT 'checkin',  -- 'checkin' | 'geofence' | 'restricted' | 'exit'
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 3. Indexes for fast geofence / timeline queries
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_sessions_status        ON active_sessions(status);
CREATE INDEX IF NOT EXISTS idx_sessions_user_type     ON active_sessions(user_type);
CREATE INDEX IF NOT EXISTS idx_logs_session_timestamp ON location_logs(session_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_alerts_created_at      ON alerts(created_at);
CREATE INDEX IF NOT EXISTS idx_alerts_session_id      ON alerts(session_id);

-- ---------------------------------------------------------------------------
-- 4. Row Level Security
-- ---------------------------------------------------------------------------

-- RLS is enabled on everything. The service role key (used by the Node server)
-- bypasses RLS automatically. The public config tables get an anon SELECT
-- policy so the browser *could* read them directly if ever needed.
ALTER TABLE gates            ENABLE ROW LEVEL SECURITY;
ALTER TABLE departments      ENABLE ROW LEVEL SECURITY;
ALTER TABLE restricted_areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE active_sessions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE location_logs    ENABLE ROW LEVEL SECURITY;
ALTER TABLE alerts           ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_read_gates"            ON gates;
DROP POLICY IF EXISTS "public_read_departments"      ON departments;
DROP POLICY IF EXISTS "public_read_restricted_areas" ON restricted_areas;
DROP POLICY IF EXISTS "admin_read_restricted_areas"  ON restricted_areas;

CREATE POLICY "public_read_gates"            ON gates            FOR SELECT USING (true);
CREATE POLICY "public_read_departments"      ON departments      FOR SELECT USING (true);
CREATE POLICY "admin_read_restricted_areas"  ON restricted_areas FOR SELECT USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

-- ---------------------------------------------------------------------------
-- 5. Seed the static PNP Camp Crame config (idempotent — only when empty)
-- ---------------------------------------------------------------------------

INSERT INTO gates (id, name, code, latitude, longitude, description)
VALUES
  ('gate_1', 'Gate 1 (Personnel Only)', 'GATE_EDSA_1', 14.609198, 121.055585, 'Personnel-only entrance.'),
  ('gate_2', 'Gate 2 (Civilian Gate)', 'GATE_BONI_2', 14.610426, 121.053093, 'The authorized civilian entrance and default navigation starting point.'),
  ('gate_3', 'Gate 3 (Personnel Only)', 'GATE_EAST_3', 14.609822, 121.050735, 'Personnel-only entrance.'),
  ('gate_4', 'Gate 4 (Delivery Only / Closed)', 'GATE_DELIVERY_4', 14.607113, 121.051089, 'Closed to civilians; authorized deliveries only.')
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  code = EXCLUDED.code,
  latitude = EXCLUDED.latitude,
  longitude = EXCLUDED.longitude,
  description = EXCLUDED.description;

INSERT INTO departments (id, name, code, description, latitude, longitude, contact_number, floor_info)
SELECT * FROM (VALUES
  ('dept_nhq',  'National Headquarters (NHQ)', 'NHQ',  'Main command structure, Chief PNP Office, and administrative headquarters.', 14.6185, 121.0515, '+63 (02) 8723-0401', 'Main Building, 1st to 4th Floors'),
  ('dept_cidg', 'Criminal Investigation and Detection Group (CIDG)', 'CIDG', 'Primary investigative arm of the PNP responsible for tracking high-profile cases.', 14.6200, 121.0498, '+63 (02) 8723-0401 local 5301', 'CIDG Building, West Quadrant'),
  ('dept_csg',  'Civil Security Group (CSG)', 'CSG',  'Handles licensing for firearms, explosives, and private security agencies.', 14.6201, 121.0528, '+63 (02) 8723-0401 local 4210', 'CSG Annex Building, North-East Sector'),
  ('dept_hss',  'Headquarters Support Service (HSS)', 'HSS', 'Provides security, maintenance, and logistics support inside the camp.', 14.6175, 121.0495, '+63 (02) 8723-0401 local 3311', 'HSS Command Post, West Sector'),
  ('dept_pcrg', 'Police Community Relations Group (PCRG)', 'PCRG', 'Coordinates public information, community activities, and civilian relations.', 14.6155, 121.0500, '+63 (02) 8723-0401 local 3405', 'PCRG Hall, South Sector'),
  ('dept_hs',   'PNP Health Service & General Hospital', 'HS',   'Medical center and administrative hub for PNP health benefits and checkups.', 14.6170, 121.0532, '+63 (02) 8723-0401 local 3101', 'General Hospital Building, East Sector'),
  ('dept_ces',  'Communications and Electronics Service (CES)', 'CES', 'Manages radio, signal systems, and internal information technology networks.', 14.6180, 121.0524, '+63 (02) 8723-0401 local 3241', 'CES Building, East-Center'),
  ('dept_ls',   'PNP Legal Service', 'LS', 'Provides advice, litigation, and counseling for active personnel and operations.', 14.6162, 121.0508, '+63 (02) 8723-0401 local 3501', 'Legal Service Bldg, South-Center')
) AS v(id, name, code, description, latitude, longitude, contact_number, floor_info)
WHERE NOT EXISTS (SELECT 1 FROM departments);

-- Restricted areas are intentionally not seeded. Administrators draw and
-- publish approved restricted polygons in the map builder.

-- ============================================================================
-- 6. Admin Map Builder + safe pedestrian routing (PostGIS + pgRouting)
-- ============================================================================
-- PostGIS and pgRouting are installed in the non-public `extensions` schema.
-- This is intended for a fresh Supabase project. If PostGIS already exists in
-- another schema, use that schema consistently instead of trying to relocate it.

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgrouting WITH SCHEMA extensions CASCADE;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
-- This pre-existing event-trigger helper is not an application RPC.
DO $$
BEGIN
  IF pg_catalog.to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.map_canvases (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version           BIGINT GENERATED BY DEFAULT AS IDENTITY UNIQUE,
  name              TEXT NOT NULL,
  storage_path      TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type         TEXT NOT NULL CHECK (
    mime_type IN ('image/png', 'image/jpeg', 'image/svg+xml')
  ),
  south_west_lat    DOUBLE PRECISION NOT NULL CHECK (south_west_lat BETWEEN -90 AND 90),
  south_west_lng    DOUBLE PRECISION NOT NULL CHECK (south_west_lng BETWEEN -180 AND 180),
  north_east_lat    DOUBLE PRECISION NOT NULL CHECK (north_east_lat BETWEEN -90 AND 90),
  north_east_lng    DOUBLE PRECISION NOT NULL CHECK (north_east_lng BETWEEN -180 AND 180),
  is_active         BOOLEAN NOT NULL DEFAULT false,
  created_by        UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at      TIMESTAMPTZ,
  CONSTRAINT map_canvases_bounds_ordered CHECK (
    south_west_lat < north_east_lat AND south_west_lng < north_east_lng
  )
);

-- A partial unique index is the database-level guarantee that only one version
-- can be active, including under concurrent publish requests.
CREATE UNIQUE INDEX IF NOT EXISTS map_canvases_one_active_idx
  ON public.map_canvases ((is_active)) WHERE is_active;
CREATE INDEX IF NOT EXISTS map_canvases_published_idx
  ON public.map_canvases (published_at DESC, version DESC);
CREATE INDEX IF NOT EXISTS map_canvases_created_by_idx
  ON public.map_canvases (created_by);

CREATE TABLE IF NOT EXISTS public.locations (
  id          BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  canvas_id   UUID REFERENCES public.map_canvases(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  code        TEXT,
  location_type TEXT NOT NULL DEFAULT 'facility' CHECK (
    location_type IN (
      'facility', 'civilian_gate', 'personnel_gate', 'facility_entrance',
      'path_intersection', 'control_point', 'label', 'other'
    )
  ),
  access_level TEXT NOT NULL DEFAULT 'civilian' CHECK (
    access_level IN ('civilian', 'personnel', 'restricted')
  ),
  is_public   BOOLEAN NOT NULL DEFAULT true,
  survey_accuracy_m DOUBLE PRECISION CHECK (survey_accuracy_m >= 0),
  survey_sample_count INTEGER CHECK (survey_sample_count > 0),
  survey_captured_at TIMESTAMPTZ,
  geom        extensions.geometry(Point, 4326) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT locations_geom_valid CHECK (extensions.ST_IsValid(geom))
);

CREATE TABLE IF NOT EXISTS public.pathways (
  id          BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  canvas_id   UUID REFERENCES public.map_canvases(id) ON DELETE CASCADE,
  name        TEXT,
  geom        extensions.geometry(LineString, 4326) NOT NULL,
  source      BIGINT,
  target      BIGINT,
  length_m    DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pathways_has_two_points CHECK (extensions.ST_NPoints(geom) >= 2),
  CONSTRAINT pathways_length_nonnegative CHECK (length_m >= 0)
);

CREATE TABLE IF NOT EXISTS public.restricted_zones (
  id          BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  canvas_id   UUID REFERENCES public.map_canvases(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT,
  geom        extensions.geometry(Polygon, 4326) NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT restricted_zones_geom_valid CHECK (extensions.ST_IsValid(geom))
);

CREATE TABLE IF NOT EXISTS public.facility_buildings (
  id          BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  canvas_id   UUID NOT NULL REFERENCES public.map_canvases(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  code        TEXT,
  description TEXT,
  is_public   BOOLEAN NOT NULL DEFAULT true,
  geom        extensions.geometry(Polygon, 4326) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT facility_buildings_geom_valid CHECK (extensions.ST_IsValid(geom))
);

CREATE INDEX IF NOT EXISTS facility_buildings_canvas_idx
  ON public.facility_buildings (canvas_id);
CREATE INDEX IF NOT EXISTS facility_buildings_geom_gix
  ON public.facility_buildings USING GIST (geom);

CREATE TABLE IF NOT EXISTS public.survey_points (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT NOT NULL CHECK (length(trim(name)) > 0),
  code          TEXT,
  point_type    TEXT NOT NULL CHECK (
    point_type IN (
      'civilian_gate', 'personnel_gate', 'facility_entrance',
      'path_intersection', 'control_point', 'other'
    )
  ),
  access_level  TEXT NOT NULL CHECK (
    access_level IN ('civilian', 'personnel', 'restricted')
  ),
  is_public     BOOLEAN NOT NULL DEFAULT false,
  latitude      DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude     DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_m    DOUBLE PRECISION NOT NULL CHECK (accuracy_m >= 0),
  sample_count  INTEGER NOT NULL CHECK (sample_count BETWEEN 1 AND 30),
  captured_at   TIMESTAMPTZ NOT NULL,
  created_by    UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS survey_points_captured_at_idx
  ON public.survey_points (captured_at DESC);
CREATE INDEX IF NOT EXISTS survey_points_created_by_idx
  ON public.survey_points (created_by);

-- CREATE TABLE IF NOT EXISTS does not evolve an already-created table.
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS canvas_id UUID REFERENCES public.map_canvases(id) ON DELETE CASCADE;
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS location_type TEXT NOT NULL DEFAULT 'facility';
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS access_level TEXT NOT NULL DEFAULT 'civilian';
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS survey_accuracy_m DOUBLE PRECISION;
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS survey_sample_count INTEGER;
ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS survey_captured_at TIMESTAMPTZ;
ALTER TABLE public.locations DROP CONSTRAINT IF EXISTS locations_location_type_check;
ALTER TABLE public.locations ADD CONSTRAINT locations_location_type_check CHECK (
  location_type IN (
    'facility', 'civilian_gate', 'personnel_gate', 'facility_entrance',
    'path_intersection', 'control_point', 'label', 'other'
  )
);
ALTER TABLE public.locations DROP CONSTRAINT IF EXISTS locations_access_level_check;
ALTER TABLE public.locations ADD CONSTRAINT locations_access_level_check CHECK (
  access_level IN ('civilian', 'personnel', 'restricted')
);
ALTER TABLE public.locations DROP CONSTRAINT IF EXISTS locations_survey_accuracy_m_check;
ALTER TABLE public.locations ADD CONSTRAINT locations_survey_accuracy_m_check CHECK (
  survey_accuracy_m >= 0
);
ALTER TABLE public.locations DROP CONSTRAINT IF EXISTS locations_survey_sample_count_check;
ALTER TABLE public.locations ADD CONSTRAINT locations_survey_sample_count_check CHECK (
  survey_sample_count > 0
);
ALTER TABLE public.pathways
  ADD COLUMN IF NOT EXISTS canvas_id UUID REFERENCES public.map_canvases(id) ON DELETE CASCADE;
ALTER TABLE public.restricted_zones
  ADD COLUMN IF NOT EXISTS canvas_id UUID REFERENCES public.map_canvases(id) ON DELETE CASCADE;
ALTER TABLE public.locations DROP CONSTRAINT IF EXISTS locations_code_key;

-- GiST serves intersection and nearest-neighbor spatial queries. The source and
-- target B-tree indexes speed vertex-to-edge lookups during route snapping.
CREATE INDEX IF NOT EXISTS locations_geom_gix
  ON public.locations USING GIST (geom);
CREATE INDEX IF NOT EXISTS pathways_geom_gix
  ON public.pathways USING GIST (geom);
CREATE INDEX IF NOT EXISTS pathways_source_idx ON public.pathways (source);
CREATE INDEX IF NOT EXISTS pathways_target_idx ON public.pathways (target);
CREATE INDEX IF NOT EXISTS locations_canvas_id_idx ON public.locations (canvas_id);
CREATE INDEX IF NOT EXISTS pathways_canvas_id_idx ON public.pathways (canvas_id);
CREATE INDEX IF NOT EXISTS restricted_zones_canvas_id_idx ON public.restricted_zones (canvas_id);
CREATE UNIQUE INDEX IF NOT EXISTS locations_canvas_code_uidx
  ON public.locations (canvas_id, code) WHERE code IS NOT NULL;
CREATE INDEX IF NOT EXISTS restricted_zones_geom_gix
  ON public.restricted_zones USING GIST (geom)
  WHERE is_active;

-- Always derive metric edge cost on the server. Casting WGS84 geometry to
-- geography makes ST_Length return meters rather than degrees.
CREATE OR REPLACE FUNCTION private.prepare_pathway()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.geom := extensions.ST_Force2D(NEW.geom);
  NEW.length_m := extensions.ST_Length(NEW.geom::extensions.geography);
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS pathways_prepare_row ON public.pathways;
CREATE TRIGGER pathways_prepare_row
BEFORE INSERT OR UPDATE OF geom ON public.pathways
FOR EACH ROW EXECUTE FUNCTION private.prepare_pathway();

-- Required pgr_createTopology trigger. pgRouting 3.8 deprecates this helper,
-- but it remains available. The advisory lock serializes concurrent publishes;
-- statement-level triggers make a bulk insert rebuild topology only once.
CREATE OR REPLACE FUNCTION private.rebuild_pathways_topology()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  topology_result TEXT;
  topology_error TEXT;
BEGIN
  IF session_user NOT IN ('postgres', 'supabase_admin', 'service_role')
     AND COALESCE(auth.jwt() ->> 'role', '') <> 'service_role'
     AND COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION 'Only a campNavi admin may rebuild routing topology'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('campnavi.pathways.topology', 0)
  );

  IF NOT EXISTS (SELECT 1 FROM public.pathways) THEN
    IF pg_catalog.to_regclass('public.pathways_vertices_pgr') IS NOT NULL THEN
      TRUNCATE TABLE public.pathways_vertices_pgr;
    END IF;
    RETURN NULL;
  END IF;

  -- pgr_createTopology is retained for pgRouting compatibility. Some valid
  -- administrator-drawn LineStrings make older pgRouting releases return the
  -- unhelpful value "FAIL". Do not roll back the complete map publication in
  -- that case: build equivalent endpoint topology with PostGIS below.
  BEGIN
    SELECT extensions.pgr_createTopology(
      'public.pathways',
      0.00001, -- roughly 1.1 m latitude tolerance near Camp Crame
      'geom',
      'id',
      'source',
      'target',
      rows_where := 'true',
      clean := true
    ) INTO topology_result;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS topology_error = MESSAGE_TEXT;
    topology_result := 'ERROR';
  END;

  IF topology_result IS DISTINCT FROM 'OK' THEN
    -- Cluster path endpoints that are within the same tolerance and assign a
    -- shared integer node id. pgr_dijkstra only requires consistent source and
    -- target ids; it does not require the *_vertices_pgr helper table.
    WITH edge_endpoints AS (
      SELECT id AS edge_id, false AS is_target,
             extensions.ST_StartPoint(geom) AS geom
      FROM public.pathways
      UNION ALL
      SELECT id AS edge_id, true AS is_target,
             extensions.ST_EndPoint(geom) AS geom
      FROM public.pathways
    ), clustered AS (
      SELECT edge_id, is_target,
             extensions.ST_ClusterDBSCAN(
               geom,
               eps := 0.00001,
               minpoints := 1
             ) OVER ()::bigint + 1 AS node_id
      FROM edge_endpoints
    ), edge_nodes AS (
      SELECT edge_id,
             min(node_id) FILTER (WHERE NOT is_target) AS source,
             min(node_id) FILTER (WHERE is_target) AS target
      FROM clustered
      GROUP BY edge_id
    )
    UPDATE public.pathways AS p
    SET source = n.source,
        target = n.target
    FROM edge_nodes AS n
    WHERE p.id = n.edge_id;

    RAISE WARNING 'pgr_createTopology returned % (%); endpoint-cluster fallback applied',
      topology_result, COALESCE(topology_error, 'no exception detail');
  END IF;

  -- pgr_createTopology creates this helper table in public. Keep it out of the
  -- Data API; route snapping below derives vertices from RLS-protected edges.
  IF pg_catalog.to_regclass('public.pathways_vertices_pgr') IS NOT NULL THEN
    ALTER TABLE public.pathways_vertices_pgr ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.pathways_vertices_pgr FROM PUBLIC, anon, authenticated;
  END IF;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.rebuild_pathways_topology() FROM PUBLIC;

DROP TRIGGER IF EXISTS pathways_rebuild_topology_write ON public.pathways;
CREATE TRIGGER pathways_rebuild_topology_write
AFTER INSERT OR DELETE ON public.pathways
FOR EACH STATEMENT EXECUTE FUNCTION private.rebuild_pathways_topology();

DROP TRIGGER IF EXISTS pathways_rebuild_topology_update ON public.pathways;
CREATE TRIGGER pathways_rebuild_topology_update
AFTER UPDATE OF geom ON public.pathways
FOR EACH STATEMENT EXECUTE FUNCTION private.rebuild_pathways_topology();

-- Atomic publisher for GeoJSON Feature arrays produced by Leaflet-Geoman.
-- SECURITY INVOKER intentionally preserves RLS and the caller's admin policy.
CREATE OR REPLACE FUNCTION public.publish_map_features(
  p_locations JSONB DEFAULT '[]'::JSONB,
  p_pathways JSONB DEFAULT '[]'::JSONB,
  p_restricted_zones JSONB DEFAULT '[]'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  location_count INTEGER := 0;
  pathway_count INTEGER := 0;
  zone_count INTEGER := 0;
BEGIN
  IF jsonb_typeof(p_locations) <> 'array'
     OR jsonb_typeof(p_pathways) <> 'array'
     OR jsonb_typeof(p_restricted_zones) <> 'array' THEN
    RAISE EXCEPTION 'All publish_map_features arguments must be JSON arrays'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.locations (
    name, code, location_type, access_level, is_public,
    survey_accuracy_m, survey_sample_count, survey_captured_at, geom
  )
  SELECT
    COALESCE(NULLIF(feature #>> '{properties,name}', ''), 'Department'),
    NULLIF(feature #>> '{properties,code}', ''),
    COALESCE(NULLIF(feature #>> '{properties,location_type}', ''), 'facility'),
    COALESCE(NULLIF(feature #>> '{properties,access_level}', ''), 'civilian'),
    COALESCE(NULLIF(feature #>> '{properties,is_public}', '')::BOOLEAN, true),
    NULLIF(feature #>> '{properties,survey_accuracy_m}', '')::DOUBLE PRECISION,
    NULLIF(feature #>> '{properties,survey_sample_count}', '')::INTEGER,
    NULLIF(feature #>> '{properties,survey_captured_at}', '')::TIMESTAMPTZ,
    extensions.ST_SetSRID(
      extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT),
      4326
    )::extensions.geometry(Point, 4326)
  FROM jsonb_array_elements(p_locations) AS item(feature);
  GET DIAGNOSTICS location_count = ROW_COUNT;

  INSERT INTO public.pathways (name, geom)
  SELECT
    NULLIF(feature #>> '{properties,name}', ''),
    extensions.ST_SetSRID(
      extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT),
      4326
    )::extensions.geometry(LineString, 4326)
  FROM jsonb_array_elements(p_pathways) AS item(feature);
  GET DIAGNOSTICS pathway_count = ROW_COUNT;

  INSERT INTO public.restricted_zones (name, description, geom)
  SELECT
    COALESCE(NULLIF(feature #>> '{properties,name}', ''), 'Restricted zone'),
    NULLIF(feature #>> '{properties,description}', ''),
    extensions.ST_SetSRID(
      extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT),
      4326
    )::extensions.geometry(Polygon, 4326)
  FROM jsonb_array_elements(p_restricted_zones) AS item(feature);
  GET DIAGNOSTICS zone_count = ROW_COUNT;

  RETURN jsonb_build_object(
    'locations', location_count,
    'pathways', pathway_count,
    'restricted_zones', zone_count
  );
END;
$$;

-- Publishes a complete, immutable canvas version and all of its annotations in
-- one transaction. A failed feature rolls back the canvas row and active toggle.
DROP FUNCTION IF EXISTS public.publish_map_layout(
  TEXT, TEXT, TEXT, TEXT,
  DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  JSONB, JSONB, JSONB
);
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

  -- Serialize publishers so the one-active-version invariant remains friendly
  -- under concurrent requests instead of surfacing a unique-index race.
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

  INSERT INTO public.locations (
    canvas_id, name, code, location_type, access_level, is_public,
    survey_accuracy_m, survey_sample_count, survey_captured_at, geom
  )
  SELECT
    new_canvas_id,
    COALESCE(NULLIF(feature #>> '{properties,name}', ''), 'Facility'),
    NULLIF(feature #>> '{properties,code}', ''),
    COALESCE(NULLIF(feature #>> '{properties,location_type}', ''), 'facility'),
    COALESCE(NULLIF(feature #>> '{properties,access_level}', ''), 'civilian'),
    COALESCE(NULLIF(feature #>> '{properties,is_public}', '')::BOOLEAN, true),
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

  INSERT INTO public.facility_buildings (
    canvas_id, name, code, description, is_public, geom
  )
  SELECT
    new_canvas_id,
    COALESCE(NULLIF(feature #>> '{properties,name}', ''), 'Facility building'),
    NULLIF(feature #>> '{properties,code}', ''),
    NULLIF(feature #>> '{properties,description}', ''),
    COALESCE(NULLIF(feature #>> '{properties,is_public}', '')::BOOLEAN, true),
    extensions.ST_SetSRID(
      extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT), 4326
    )::extensions.geometry(Polygon, 4326)
  FROM jsonb_array_elements(p_facility_buildings) AS item(feature);
  GET DIAGNOSTICS building_count = ROW_COUNT;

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

CREATE OR REPLACE FUNCTION public.activate_map_canvas(p_canvas_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  activated_version BIGINT;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('campnavi.map_canvas.publish', 0)
  );
  IF NOT EXISTS (SELECT 1 FROM public.map_canvases WHERE id = p_canvas_id) THEN
    RAISE EXCEPTION 'Canvas version not found' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.map_canvases SET is_active = false WHERE is_active;
  UPDATE public.map_canvases
  SET is_active = true, published_at = now()
  WHERE id = p_canvas_id
  RETURNING version INTO activated_version;
  RETURN jsonb_build_object('canvas_id', p_canvas_id, 'version', activated_version);
END;
$$;

-- One compact civilian payload: active canvas metadata plus GeoJSON annotations.
CREATE OR REPLACE FUNCTION public.get_active_map_layout()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', c.id,
    'version', c.version,
    'name', c.name,
    'storage_path', c.storage_path,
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
          'is_public', l.is_public
        )
      ) ORDER BY l.id)
      FROM public.locations AS l WHERE l.canvas_id = c.id AND l.is_public
    ), '[]'::JSONB),
    'pathways', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'geometry', extensions.ST_AsGeoJSON(p.geom)::JSONB,
        'properties', jsonb_build_object('id', p.id, 'name', p.name)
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
          'is_public', b.is_public
        )
      ) ORDER BY b.id)
      FROM public.facility_buildings AS b
      WHERE b.canvas_id = c.id AND b.is_public
    ), '[]'::JSONB),
    'restricted_zones', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'geometry', extensions.ST_AsGeoJSON(r.geom)::JSONB,
        'properties', jsonb_build_object('id', r.id, 'name', r.name, 'description', r.description)
      ) ORDER BY r.id)
      FROM public.restricted_zones AS r WHERE r.canvas_id = c.id AND r.is_active
    ), '[]'::JSONB)
  )
  FROM public.map_canvases AS c
  WHERE c.is_active
  ORDER BY c.version DESC
  LIMIT 1;
$$;

-- Admin-only version loader used to revise a published blueprint. Edits are
-- published as a new immutable version; the selected historical version remains
-- available for rollback.
CREATE OR REPLACE FUNCTION public.get_map_layout_version(p_canvas_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', c.id,
    'version', c.version,
    'name', c.name,
    'storage_path', c.storage_path,
    'original_filename', c.original_filename,
    'mime_type', c.mime_type,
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
          'survey_accuracy_m', l.survey_accuracy_m,
          'survey_sample_count', l.survey_sample_count,
          'survey_captured_at', l.survey_captured_at
        )
      ) ORDER BY l.id)
      FROM public.locations AS l WHERE l.canvas_id = c.id
    ), '[]'::JSONB),
    'pathways', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'geometry', extensions.ST_AsGeoJSON(p.geom)::JSONB,
        'properties', jsonb_build_object('id', p.id, 'name', p.name)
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
          'is_public', b.is_public
        )
      ) ORDER BY b.id)
      FROM public.facility_buildings AS b
      WHERE b.canvas_id = c.id
    ), '[]'::JSONB),
    'restricted_zones', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'type', 'Feature',
        'geometry', extensions.ST_AsGeoJSON(r.geom)::JSONB,
        'properties', jsonb_build_object('id', r.id, 'name', r.name, 'description', r.description)
      ) ORDER BY r.id)
      FROM public.restricted_zones AS r WHERE r.canvas_id = c.id AND r.is_active
    ), '[]'::JSONB)
  )
  FROM public.map_canvases AS c
  WHERE c.id = p_canvas_id;
$$;

-- Finds the nearest currently usable vertices, excludes every edge intersecting
-- an active restricted zone, runs Dijkstra, then returns an oriented LineString.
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
SECURITY INVOKER
SET search_path = public, extensions, pg_temp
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
    SELECT 1
    FROM public.map_canvases AS c
    WHERE c.is_active
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_ACTIVE_MAP',
      DETAIL = 'No published map is currently active.';
  END IF;

  start_point := extensions.ST_SetSRID(extensions.ST_MakePoint(start_lng, start_lat), 4326);
  dest_point := extensions.ST_SetSRID(extensions.ST_MakePoint(dest_lng, dest_lat), 4326);

  -- Do not snap to an isolated vertex whose only incident edges are blocked.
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

COMMENT ON FUNCTION public.calculate_safe_route(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION
) IS
  'Safe-route RPC. Stable service errors: NO_ACTIVE_MAP, NO_USABLE_NETWORK, '
  'SNAP_TOO_FAR (reserved for the configurable snap threshold), NO_SAFE_ROUTE.';

-- Public map reads support the civilian UI; map writes require an authenticated
-- user whose immutable app_metadata role is `admin`.
ALTER TABLE public.locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pathways ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restricted_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_buildings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.map_canvases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.survey_points ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS map_canvases_active_read ON public.map_canvases;
DROP POLICY IF EXISTS map_canvases_admin_read ON public.map_canvases;
DROP POLICY IF EXISTS map_canvases_read ON public.map_canvases;
CREATE POLICY map_canvases_read ON public.map_canvases
FOR SELECT TO authenticated
USING (is_active OR ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
CREATE POLICY map_canvases_active_read ON public.map_canvases
FOR SELECT TO anon USING (is_active);
DROP POLICY IF EXISTS map_canvases_admin_insert ON public.map_canvases;
CREATE POLICY map_canvases_admin_insert ON public.map_canvases
FOR INSERT TO authenticated
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS map_canvases_admin_update ON public.map_canvases;
CREATE POLICY map_canvases_admin_update ON public.map_canvases
FOR UPDATE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS map_canvases_admin_delete ON public.map_canvases;
CREATE POLICY map_canvases_admin_delete ON public.map_canvases
FOR DELETE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS locations_public_read ON public.locations;
CREATE POLICY locations_public_read ON public.locations
FOR SELECT TO anon, authenticated USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  OR (
    is_public AND (
      canvas_id IS NULL OR EXISTS (
        SELECT 1 FROM public.map_canvases AS c WHERE c.id = canvas_id AND c.is_active
      )
    )
  )
);
DROP POLICY IF EXISTS locations_admin_read ON public.locations;
DROP POLICY IF EXISTS pathways_public_read ON public.pathways;
CREATE POLICY pathways_public_read ON public.pathways
FOR SELECT TO anon, authenticated USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  OR canvas_id IS NULL OR EXISTS (
    SELECT 1 FROM public.map_canvases AS c WHERE c.id = canvas_id AND c.is_active
  )
);
DROP POLICY IF EXISTS pathways_admin_read ON public.pathways;
DROP POLICY IF EXISTS restricted_zones_public_read ON public.restricted_zones;
DROP POLICY IF EXISTS restricted_zones_admin_read ON public.restricted_zones;
CREATE POLICY restricted_zones_admin_read ON public.restricted_zones
FOR SELECT TO authenticated USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);

DROP POLICY IF EXISTS facility_buildings_public_read ON public.facility_buildings;
CREATE POLICY facility_buildings_public_read ON public.facility_buildings
FOR SELECT TO anon, authenticated USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  OR (
    is_public AND EXISTS (
      SELECT 1 FROM public.map_canvases AS c WHERE c.id = canvas_id AND c.is_active
    )
  )
);

DROP POLICY IF EXISTS survey_points_admin_select ON public.survey_points;
CREATE POLICY survey_points_admin_select ON public.survey_points
FOR SELECT TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS survey_points_admin_insert ON public.survey_points;
CREATE POLICY survey_points_admin_insert ON public.survey_points
FOR INSERT TO authenticated
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS survey_points_admin_update ON public.survey_points;
CREATE POLICY survey_points_admin_update ON public.survey_points
FOR UPDATE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS survey_points_admin_delete ON public.survey_points;
CREATE POLICY survey_points_admin_delete ON public.survey_points
FOR DELETE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS locations_admin_insert ON public.locations;
CREATE POLICY locations_admin_insert ON public.locations
FOR INSERT TO authenticated
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS locations_admin_update ON public.locations;
CREATE POLICY locations_admin_update ON public.locations
FOR UPDATE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS locations_admin_delete ON public.locations;
CREATE POLICY locations_admin_delete ON public.locations
FOR DELETE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS pathways_admin_insert ON public.pathways;
CREATE POLICY pathways_admin_insert ON public.pathways
FOR INSERT TO authenticated
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS pathways_admin_update ON public.pathways;
CREATE POLICY pathways_admin_update ON public.pathways
FOR UPDATE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS pathways_admin_delete ON public.pathways;
CREATE POLICY pathways_admin_delete ON public.pathways
FOR DELETE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS restricted_zones_admin_insert ON public.restricted_zones;
CREATE POLICY restricted_zones_admin_insert ON public.restricted_zones
FOR INSERT TO authenticated
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS restricted_zones_admin_update ON public.restricted_zones;
CREATE POLICY restricted_zones_admin_update ON public.restricted_zones
FOR UPDATE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS restricted_zones_admin_delete ON public.restricted_zones;
CREATE POLICY restricted_zones_admin_delete ON public.restricted_zones
FOR DELETE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS facility_buildings_admin_insert ON public.facility_buildings;
CREATE POLICY facility_buildings_admin_insert ON public.facility_buildings
FOR INSERT TO authenticated
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS facility_buildings_admin_update ON public.facility_buildings;
CREATE POLICY facility_buildings_admin_update ON public.facility_buildings
FOR UPDATE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');
DROP POLICY IF EXISTS facility_buildings_admin_delete ON public.facility_buildings;
CREATE POLICY facility_buildings_admin_delete ON public.facility_buildings
FOR DELETE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

GRANT SELECT ON public.locations, public.pathways,
  public.facility_buildings, public.map_canvases
  TO anon, authenticated;
GRANT SELECT ON public.restricted_zones TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.locations, public.pathways, public.restricted_zones,
  public.facility_buildings, public.map_canvases
TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.survey_points TO authenticated;
GRANT ALL ON public.survey_points TO service_role;
GRANT ALL ON public.facility_buildings TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.locations_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.pathways_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.restricted_zones_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.facility_buildings_id_seq TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.facility_buildings_id_seq TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.map_canvases_version_seq TO authenticated;

-- Public canvas files are cache-friendly for civilians; every mutation remains
-- admin-only through storage.objects RLS. Uploads use unique paths (no upsert).
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'camp-map-canvases',
  'camp-map-canvases',
  true,
  26214400,
  ARRAY['image/png', 'image/jpeg', 'image/svg+xml']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS camp_map_canvases_admin_select ON storage.objects;
CREATE POLICY camp_map_canvases_admin_select ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'camp-map-canvases'
  AND ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);
DROP POLICY IF EXISTS camp_map_canvases_admin_insert ON storage.objects;
CREATE POLICY camp_map_canvases_admin_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'camp-map-canvases'
  AND storage.extension(name) IN ('png', 'jpg', 'jpeg', 'svg')
  AND ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);
DROP POLICY IF EXISTS camp_map_canvases_admin_delete ON storage.objects;
CREATE POLICY camp_map_canvases_admin_delete ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'camp-map-canvases'
  AND ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);

REVOKE ALL ON FUNCTION public.publish_map_features(JSONB, JSONB, JSONB)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_map_features(JSONB, JSONB, JSONB)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.publish_map_layout(
  TEXT, TEXT, TEXT, TEXT,
  DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  JSONB, JSONB, JSONB, JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_map_layout(
  TEXT, TEXT, TEXT, TEXT,
  DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  JSONB, JSONB, JSONB, JSONB
) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.activate_map_canvas(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_map_canvas(UUID) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_active_map_layout() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_map_layout() TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_map_layout_version(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_map_layout_version(UUID) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.calculate_safe_route(
  DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_safe_route(
  DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION
) TO anon, authenticated, service_role;

-- ============================================================================
-- Cycle 3 final-state additions: versioned civilian/admin DTOs and entrances
-- ============================================================================
-- Cycle 3: make the versioned published map the civilian source of truth.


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

-- ============================================================================
-- Cycle 4 final-state additions: validation, drafts, and publication safety
-- ============================================================================
-- Cycle 4: validate drafts and make publication/activation/rollback auditable.


ALTER TABLE public.map_canvases
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE public.map_canvases
  ADD COLUMN IF NOT EXISTS source_canvas_id UUID;
ALTER TABLE public.map_canvases
  ADD COLUMN IF NOT EXISTS validation_report JSONB;
ALTER TABLE public.map_canvases
  ADD COLUMN IF NOT EXISTS validated_at TIMESTAMPTZ;
ALTER TABLE public.map_canvases
  ADD COLUMN IF NOT EXISTS published_by UUID;

-- Every pre-Cycle-4 version was created by the direct publisher and is
-- therefore historical published data, whether or not it is currently active.
UPDATE public.map_canvases
SET
  status = 'published',
  published_at = COALESCE(published_at, created_at),
  published_by = COALESCE(published_by, created_by)
WHERE status = 'draft';

ALTER TABLE public.map_canvases
  DROP CONSTRAINT IF EXISTS map_canvases_status_check;
ALTER TABLE public.map_canvases
  ADD CONSTRAINT map_canvases_status_check
  CHECK (status IN ('draft', 'published'));

ALTER TABLE public.map_canvases
  DROP CONSTRAINT IF EXISTS map_canvases_publication_state_check;
ALTER TABLE public.map_canvases
  ADD CONSTRAINT map_canvases_publication_state_check
  CHECK (
    (status = 'draft' AND published_at IS NULL AND NOT is_active)
    OR (status = 'published' AND published_at IS NOT NULL)
  );

ALTER TABLE public.map_canvases
  DROP CONSTRAINT IF EXISTS map_canvases_source_not_self_check;
ALTER TABLE public.map_canvases
  ADD CONSTRAINT map_canvases_source_not_self_check
  CHECK (source_canvas_id IS NULL OR source_canvas_id <> id);

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'map_canvases_source_canvas_id_fkey'
      AND conrelid = 'public.map_canvases'::regclass
  ) THEN
    ALTER TABLE public.map_canvases
      ADD CONSTRAINT map_canvases_source_canvas_id_fkey
      FOREIGN KEY (source_canvas_id)
      REFERENCES public.map_canvases (id)
      ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'map_canvases_published_by_fkey'
      AND conrelid = 'public.map_canvases'::regclass
  ) THEN
    ALTER TABLE public.map_canvases
      ADD CONSTRAINT map_canvases_published_by_fkey
      FOREIGN KEY (published_by)
      REFERENCES auth.users (id)
      ON DELETE SET NULL;
  END IF;
END;
$migration$;

CREATE INDEX IF NOT EXISTS map_canvases_source_canvas_id_idx
  ON public.map_canvases (source_canvas_id)
  WHERE source_canvas_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS map_canvases_status_version_idx
  ON public.map_canvases (status, version DESC);

CREATE TABLE IF NOT EXISTS public.map_publication_audit (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  action TEXT NOT NULL CHECK (action IN ('publish', 'activate', 'rollback')),
  actor_id UUID DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  source_canvas_id UUID REFERENCES public.map_canvases(id) ON DELETE SET NULL,
  source_version BIGINT,
  target_canvas_id UUID REFERENCES public.map_canvases(id) ON DELETE SET NULL,
  target_version BIGINT,
  result TEXT NOT NULL CHECK (result IN ('success', 'failure')),
  error_code TEXT,
  error_message TEXT,
  details JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT map_publication_audit_error_shape_check CHECK (
    (result = 'success' AND error_code IS NULL AND error_message IS NULL)
    OR (result = 'failure' AND error_code IS NOT NULL AND error_message IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS map_publication_audit_created_at_idx
  ON public.map_publication_audit (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS map_publication_audit_target_created_idx
  ON public.map_publication_audit (target_canvas_id, created_at DESC)
  WHERE target_canvas_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS map_publication_audit_actor_created_idx
  ON public.map_publication_audit (actor_id, created_at DESC)
  WHERE actor_id IS NOT NULL;

ALTER TABLE public.map_publication_audit ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS map_publication_audit_admin_read
  ON public.map_publication_audit;
CREATE POLICY map_publication_audit_admin_read
ON public.map_publication_audit
FOR SELECT TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS map_publication_audit_rpc_insert
  ON public.map_publication_audit;
CREATE POLICY map_publication_audit_rpc_insert
ON public.map_publication_audit
FOR INSERT TO authenticated
WITH CHECK (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  AND current_setting('campnavi.audit_context', true) = 'publication_rpc'
);

REVOKE ALL ON public.map_publication_audit FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.map_publication_audit TO authenticated;
GRANT ALL ON public.map_publication_audit TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.map_publication_audit_id_seq
  TO authenticated, service_role;

-- Published metadata and features are immutable. Activation is the only field
-- that can change on a published canvas row.
CREATE OR REPLACE FUNCTION private.enforce_map_canvas_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT'
     AND (NEW.status = 'published' OR NEW.is_active)
     AND current_setting('campnavi.audit_context', true)
       IS DISTINCT FROM 'publication_rpc' THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'MAP_PUBLICATION_RPC_REQUIRED',
      DETAIL = 'Published or active map versions must be created through the publication service.';
  END IF;

  IF TG_OP = 'DELETE' AND OLD.status = 'published' THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'MAP_VERSION_IMMUTABLE',
      DETAIL = 'Published map versions cannot be deleted.';
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.status = 'published'
     AND (to_jsonb(NEW) - 'is_active')
       IS DISTINCT FROM (to_jsonb(OLD) - 'is_active') THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'MAP_VERSION_IMMUTABLE',
      DETAIL = 'Only the active flag may change on a published map version.';
  END IF;

  IF TG_OP = 'UPDATE'
     AND OLD.status = 'draft'
     AND NEW.status = 'published'
     AND current_setting('campnavi.audit_context', true)
       IS DISTINCT FROM 'publication_rpc' THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'MAP_PUBLICATION_RPC_REQUIRED',
      DETAIL = 'Drafts must be published through the validated publication service.';
  END IF;

  IF TG_OP = 'UPDATE'
     AND NOT OLD.is_active
     AND NEW.is_active
     AND current_setting('campnavi.audit_context', true)
       IS DISTINCT FROM 'publication_rpc' THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'MAP_ACTIVATION_RPC_REQUIRED',
      DETAIL = 'Map versions must be activated through the validated activation service.';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_map_canvas_immutability()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS map_canvases_immutable_published
  ON public.map_canvases;
CREATE TRIGGER map_canvases_immutable_published
BEFORE INSERT OR UPDATE OR DELETE ON public.map_canvases
FOR EACH ROW EXECUTE FUNCTION private.enforce_map_canvas_immutability();

CREATE OR REPLACE FUNCTION private.enforce_map_feature_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  old_canvas_status TEXT;
  new_canvas_status TEXT;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.canvas_id IS NOT NULL THEN
    SELECT c.status
    INTO old_canvas_status
    FROM public.map_canvases AS c
    WHERE c.id = OLD.canvas_id
    FOR KEY SHARE;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.canvas_id IS NOT NULL THEN
    SELECT c.status
    INTO new_canvas_status
    FROM public.map_canvases AS c
    WHERE c.id = NEW.canvas_id
    FOR KEY SHARE;
  END IF;

  IF old_canvas_status = 'published' OR new_canvas_status = 'published' THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'MAP_VERSION_IMMUTABLE',
      DETAIL = 'Features belonging to a published map version cannot be changed.';
  END IF;

  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

REVOKE ALL ON FUNCTION private.enforce_map_feature_immutability()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS locations_immutable_published
  ON public.locations;
CREATE TRIGGER locations_immutable_published
BEFORE INSERT OR UPDATE OR DELETE ON public.locations
FOR EACH ROW EXECUTE FUNCTION private.enforce_map_feature_immutability();

DROP TRIGGER IF EXISTS pathways_immutable_published
  ON public.pathways;
CREATE TRIGGER pathways_immutable_published
BEFORE INSERT OR UPDATE OR DELETE ON public.pathways
FOR EACH ROW EXECUTE FUNCTION private.enforce_map_feature_immutability();

DROP TRIGGER IF EXISTS restricted_zones_immutable_published
  ON public.restricted_zones;
CREATE TRIGGER restricted_zones_immutable_published
BEFORE INSERT OR UPDATE OR DELETE ON public.restricted_zones
FOR EACH ROW EXECUTE FUNCTION private.enforce_map_feature_immutability();

DROP TRIGGER IF EXISTS facility_buildings_immutable_published
  ON public.facility_buildings;
CREATE TRIGGER facility_buildings_immutable_published
BEFORE INSERT OR UPDATE OR DELETE ON public.facility_buildings
FOR EACH ROW EXECUTE FUNCTION private.enforce_map_feature_immutability();

-- Rebuild only canvases containing newly inserted or geometry-edited pathways.
-- This prevents a draft operation from mutating historical published topology.
CREATE OR REPLACE FUNCTION private.prepare_pathway()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.geom := extensions.ST_Force2D(NEW.geom);
  NEW.length_m := extensions.ST_Length(NEW.geom::extensions.geography);
  NEW.source := NULL;
  NEW.target := NULL;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS pathways_rebuild_topology_write ON public.pathways;
DROP TRIGGER IF EXISTS pathways_rebuild_topology_update ON public.pathways;

CREATE OR REPLACE FUNCTION private.rebuild_pathways_topology()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = extensions, pg_temp
AS $$
DECLARE
  target_canvas_id UUID;
BEGIN
  IF session_user NOT IN ('postgres', 'supabase_admin', 'service_role')
     AND COALESCE(auth.jwt() ->> 'role', '') <> 'service_role'
     AND COALESCE(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'ADMIN_REQUIRED',
      DETAIL = 'Only a campNavi administrator may rebuild routing topology.';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('campnavi.pathways.topology', 0)
  );

  FOR target_canvas_id IN
    SELECT DISTINCT p.canvas_id
    FROM public.pathways AS p
    LEFT JOIN public.map_canvases AS c ON c.id = p.canvas_id
    WHERE (p.source IS NULL OR p.target IS NULL)
      AND (p.canvas_id IS NULL OR c.status = 'draft')
  LOOP
    WITH endpoints AS (
      SELECT
        p.id AS edge_id,
        false AS is_target,
        extensions.ST_StartPoint(p.geom) AS geom
      FROM public.pathways AS p
      WHERE p.canvas_id IS NOT DISTINCT FROM target_canvas_id
      UNION ALL
      SELECT
        p.id AS edge_id,
        true AS is_target,
        extensions.ST_EndPoint(p.geom) AS geom
      FROM public.pathways AS p
      WHERE p.canvas_id IS NOT DISTINCT FROM target_canvas_id
    ), clustered AS (
      SELECT
        e.edge_id,
        e.is_target,
        (
          extensions.ST_ClusterDBSCAN(
            e.geom,
            eps := 1.5 / 111320.0,
            minpoints := 1
          ) OVER (ORDER BY e.edge_id, e.is_target)
        )::BIGINT + 1 AS node_id
      FROM endpoints AS e
    ), edge_nodes AS (
      SELECT
        edge_id,
        min(node_id) FILTER (WHERE NOT is_target) AS source,
        min(node_id) FILTER (WHERE is_target) AS target
      FROM clustered
      GROUP BY edge_id
    )
    UPDATE public.pathways AS p
    SET source = n.source,
        target = n.target
    FROM edge_nodes AS n
    WHERE p.id = n.edge_id;

    IF EXISTS (
      SELECT 1
      FROM public.pathways AS p
      WHERE p.canvas_id IS NOT DISTINCT FROM target_canvas_id
        AND (p.source IS NULL OR p.target IS NULL)
    ) THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'MAP_TOPOLOGY_FAILED',
        DETAIL = 'One or more pathways could not be assigned endpoint nodes.';
    END IF;
  END LOOP;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION private.rebuild_pathways_topology()
  FROM PUBLIC, anon, authenticated;

CREATE TRIGGER pathways_rebuild_topology_write
AFTER INSERT OR DELETE ON public.pathways
FOR EACH STATEMENT EXECUTE FUNCTION private.rebuild_pathways_topology();

CREATE TRIGGER pathways_rebuild_topology_update
AFTER UPDATE OF geom ON public.pathways
FOR EACH STATEMENT EXECUTE FUNCTION private.rebuild_pathways_topology();

CREATE OR REPLACE FUNCTION public.validate_map_layout(
  p_south_west_lat DOUBLE PRECISION,
  p_south_west_lng DOUBLE PRECISION,
  p_north_east_lat DOUBLE PRECISION,
  p_north_east_lng DOUBLE PRECISION,
  p_locations JSONB DEFAULT '[]'::JSONB,
  p_pathways JSONB DEFAULT '[]'::JSONB,
  p_restricted_zones JSONB DEFAULT '[]'::JSONB,
  p_facility_buildings JSONB DEFAULT '[]'::JSONB,
  p_min_path_length_m DOUBLE PRECISION DEFAULT 1.0,
  p_endpoint_tolerance_m DOUBLE PRECISION DEFAULT 1.5
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  issues JSONB := '[]'::JSONB;
  input_feature JSONB;
  feature_position BIGINT;
  feature_id TEXT;
  parsed_geom extensions.geometry;
  boundary_geom extensions.geometry(Polygon, 4326);
  path_length_m DOUBLE PRECISION;
  record_item RECORD;
  location_type_value TEXT;
  access_level_value TEXT;
  feature_code TEXT;
  facility_code TEXT;
  is_public_value BOOLEAN;
  is_primary_value BOOLEAN;
  is_approved_gate_value BOOLEAN;
  approved_gate_count INTEGER := 0;
  gate_node BIGINT;
  entrance_node BIGINT;
  reachable_destination_count INTEGER := 0;
  error_count INTEGER := 0;
  warning_count INTEGER := 0;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role')
     AND COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'ADMIN_REQUIRED',
      DETAIL = 'Administrator access is required to validate a map layout.';
  END IF;

  IF p_min_path_length_m IS NULL
     OR p_min_path_length_m NOT BETWEEN 0.1 AND 25 THEN
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'INVALID_MINIMUM_PATH_LENGTH',
      'severity', 'error',
      'feature_kind', 'layout',
      'feature_id', NULL,
      'message', 'Minimum path length must be between 0.1 and 25 meters.',
      'details', jsonb_build_object('value', p_min_path_length_m)
    ));
  END IF;

  IF p_endpoint_tolerance_m IS NULL
     OR p_endpoint_tolerance_m NOT BETWEEN 0.1 AND 10 THEN
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'INVALID_ENDPOINT_TOLERANCE',
      'severity', 'error',
      'feature_kind', 'layout',
      'feature_id', NULL,
      'message', 'Endpoint tolerance must be between 0.1 and 10 meters.',
      'details', jsonb_build_object('value', p_endpoint_tolerance_m)
    ));
  END IF;

  IF p_south_west_lat IS NULL
     OR p_south_west_lng IS NULL
     OR p_north_east_lat IS NULL
     OR p_north_east_lng IS NULL
     OR p_south_west_lat NOT BETWEEN -90 AND 90
     OR p_north_east_lat NOT BETWEEN -90 AND 90
     OR p_south_west_lng NOT BETWEEN -180 AND 180
     OR p_north_east_lng NOT BETWEEN -180 AND 180
     OR p_south_west_lat >= p_north_east_lat
     OR p_south_west_lng >= p_north_east_lng THEN
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'INVALID_CAMP_BOUNDARY',
      'severity', 'error',
      'feature_kind', 'layout',
      'feature_id', NULL,
      'message', 'Camp bounds must be valid, ordered WGS84 coordinates.',
      'details', jsonb_build_object(
        'south_west', jsonb_build_array(p_south_west_lat, p_south_west_lng),
        'north_east', jsonb_build_array(p_north_east_lat, p_north_east_lng)
      )
    ));
  END IF;

  IF jsonb_typeof(p_locations) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_pathways) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_restricted_zones) IS DISTINCT FROM 'array'
     OR jsonb_typeof(p_facility_buildings) IS DISTINCT FROM 'array' THEN
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'ANNOTATIONS_MUST_BE_ARRAYS',
      'severity', 'error',
      'feature_kind', 'layout',
      'feature_id', NULL,
      'message', 'Every annotation collection must be a JSON array.',
      'details', '{}'::JSONB
    ));
  END IF;

  IF jsonb_array_length(issues) > 0 THEN
    SELECT
      count(*) FILTER (WHERE issue ->> 'severity' = 'error'),
      count(*) FILTER (WHERE issue ->> 'severity' = 'warning')
    INTO error_count, warning_count
    FROM jsonb_array_elements(issues) AS item(issue);

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-layout-validation',
      'valid', false,
      'summary', jsonb_build_object(
        'errors', error_count,
        'warnings', warning_count
      ),
      'limits', jsonb_build_object(
        'minimum_path_length_m', p_min_path_length_m,
        'endpoint_tolerance_m', p_endpoint_tolerance_m
      ),
      'stats', jsonb_build_object(
        'locations', CASE
          WHEN jsonb_typeof(p_locations) = 'array'
            THEN jsonb_array_length(p_locations)
          ELSE 0
        END,
        'pathways', CASE
          WHEN jsonb_typeof(p_pathways) = 'array'
            THEN jsonb_array_length(p_pathways)
          ELSE 0
        END,
        'facility_buildings', CASE
          WHEN jsonb_typeof(p_facility_buildings) = 'array'
            THEN jsonb_array_length(p_facility_buildings)
          ELSE 0
        END,
        'restricted_zones', CASE
          WHEN jsonb_typeof(p_restricted_zones) = 'array'
            THEN jsonb_array_length(p_restricted_zones)
          ELSE 0
        END,
        'reachable_public_facilities', 0
      ),
      'issues', issues
    );
  END IF;

  boundary_geom := extensions.ST_MakeEnvelope(
    p_south_west_lng,
    p_south_west_lat,
    p_north_east_lng,
    p_north_east_lat,
    4326
  );

  DROP TABLE IF EXISTS pg_temp.campnavi_validation_edges;
  DROP TABLE IF EXISTS pg_temp.campnavi_validation_locations;
  DROP TABLE IF EXISTS pg_temp.campnavi_validation_buildings;
  DROP TABLE IF EXISTS pg_temp.campnavi_validation_zones;
  DROP TABLE IF EXISTS pg_temp.campnavi_validation_endpoints;
  DROP TABLE IF EXISTS pg_temp.campnavi_validation_reachable_nodes;

  CREATE TEMP TABLE campnavi_validation_edges (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    feature_id TEXT NOT NULL,
    geom extensions.geometry(LineString, 4326) NOT NULL,
    length_m DOUBLE PRECISION NOT NULL,
    source BIGINT,
    target BIGINT,
    intersects_restricted BOOLEAN NOT NULL DEFAULT false
  ) ON COMMIT DROP;

  CREATE TEMP TABLE campnavi_validation_locations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    feature_id TEXT NOT NULL,
    code TEXT,
    location_type TEXT NOT NULL,
    access_level TEXT NOT NULL,
    is_public BOOLEAN NOT NULL,
    is_primary_entrance BOOLEAN NOT NULL,
    is_approved_civilian_gate BOOLEAN NOT NULL,
    facility_building_code TEXT,
    geom extensions.geometry(Point, 4326) NOT NULL
  ) ON COMMIT DROP;

  CREATE TEMP TABLE campnavi_validation_buildings (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    feature_id TEXT NOT NULL,
    code TEXT,
    access_level TEXT NOT NULL,
    is_public BOOLEAN NOT NULL,
    geom extensions.geometry(Polygon, 4326) NOT NULL
  ) ON COMMIT DROP;

  CREATE TEMP TABLE campnavi_validation_zones (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    feature_id TEXT NOT NULL,
    geom extensions.geometry(Polygon, 4326) NOT NULL
  ) ON COMMIT DROP;

  FOR input_feature, feature_position IN
    SELECT item.feature, item.position
    FROM jsonb_array_elements(p_pathways)
      WITH ORDINALITY AS item(feature, position)
  LOOP
    feature_id := COALESCE(
      NULLIF(input_feature ->> 'id', ''),
      NULLIF(input_feature #>> '{properties,id}', ''),
      NULLIF(input_feature #>> '{properties,code}', ''),
      pg_catalog.format('pathway:%s', feature_position)
    );

    BEGIN
      parsed_geom := extensions.ST_SetSRID(
        extensions.ST_Force2D(
          extensions.ST_GeomFromGeoJSON((input_feature -> 'geometry')::TEXT)
        ),
        4326
      );
    EXCEPTION WHEN OTHERS THEN
      parsed_geom := NULL;
    END;

    IF parsed_geom IS NULL THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'INVALID_GEOJSON',
        'severity', 'error',
        'feature_kind', 'pathway',
        'feature_id', feature_id,
        'message', 'Pathway geometry is not valid GeoJSON.',
        'details', '{}'::JSONB
      ));
      CONTINUE;
    END IF;

    IF extensions.ST_GeometryType(parsed_geom) <> 'ST_LineString' THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'GEOMETRY_TYPE_MISMATCH',
        'severity', 'error',
        'feature_kind', 'pathway',
        'feature_id', feature_id,
        'message', 'A pathway must use LineString geometry.',
        'details', jsonb_build_object(
          'actual', extensions.ST_GeometryType(parsed_geom),
          'expected', 'ST_LineString'
        )
      ));
      CONTINUE;
    END IF;

    IF NOT extensions.ST_IsValid(parsed_geom) THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'GEOMETRY_INVALID',
        'severity', 'error',
        'feature_kind', 'pathway',
        'feature_id', feature_id,
        'message', 'Pathway geometry is invalid.',
        'details', jsonb_build_object(
          'reason', extensions.ST_IsValidReason(parsed_geom)
        )
      ));
      CONTINUE;
    END IF;

    IF NOT extensions.ST_CoveredBy(parsed_geom, boundary_geom) THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'FEATURE_OUTSIDE_CAMP_BOUNDARY',
        'severity', 'error',
        'feature_kind', 'pathway',
        'feature_id', feature_id,
        'message', 'Pathway geometry must remain inside the camp boundary.',
        'details', '{}'::JSONB
      ));
    END IF;

    path_length_m := extensions.ST_Length(parsed_geom::extensions.geography);
    IF path_length_m < p_min_path_length_m THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'PATH_TOO_SHORT',
        'severity', 'error',
        'feature_kind', 'pathway',
        'feature_id', feature_id,
        'message', 'Pathway length is below the publication minimum.',
        'details', jsonb_build_object(
          'actual_length_m', path_length_m,
          'minimum_length_m', p_min_path_length_m
        )
      ));
    END IF;

    INSERT INTO pg_temp.campnavi_validation_edges (
      feature_id, geom, length_m
    ) VALUES (
      feature_id,
      parsed_geom::extensions.geometry(LineString, 4326),
      path_length_m
    );
  END LOOP;

  FOR input_feature, feature_position IN
    SELECT item.feature, item.position
    FROM jsonb_array_elements(p_locations)
      WITH ORDINALITY AS item(feature, position)
  LOOP
    feature_id := COALESCE(
      NULLIF(input_feature ->> 'id', ''),
      NULLIF(input_feature #>> '{properties,id}', ''),
      NULLIF(input_feature #>> '{properties,code}', ''),
      pg_catalog.format('location:%s', feature_position)
    );

    BEGIN
      parsed_geom := extensions.ST_SetSRID(
        extensions.ST_Force2D(
          extensions.ST_GeomFromGeoJSON((input_feature -> 'geometry')::TEXT)
        ),
        4326
      );
    EXCEPTION WHEN OTHERS THEN
      parsed_geom := NULL;
    END;

    IF parsed_geom IS NULL THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'INVALID_GEOJSON',
        'severity', 'error',
        'feature_kind', 'location',
        'feature_id', feature_id,
        'message', 'Location geometry is not valid GeoJSON.',
        'details', '{}'::JSONB
      ));
      CONTINUE;
    END IF;

    IF extensions.ST_GeometryType(parsed_geom) <> 'ST_Point' THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'GEOMETRY_TYPE_MISMATCH',
        'severity', 'error',
        'feature_kind', 'location',
        'feature_id', feature_id,
        'message', 'A location must use Point geometry.',
        'details', jsonb_build_object(
          'actual', extensions.ST_GeometryType(parsed_geom),
          'expected', 'ST_Point'
        )
      ));
      CONTINUE;
    END IF;

    IF NOT extensions.ST_IsValid(parsed_geom) THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'GEOMETRY_INVALID',
        'severity', 'error',
        'feature_kind', 'location',
        'feature_id', feature_id,
        'message', 'Location geometry is invalid.',
        'details', jsonb_build_object(
          'reason', extensions.ST_IsValidReason(parsed_geom)
        )
      ));
      CONTINUE;
    END IF;

    IF NOT extensions.ST_CoveredBy(parsed_geom, boundary_geom) THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'FEATURE_OUTSIDE_CAMP_BOUNDARY',
        'severity', 'error',
        'feature_kind', 'location',
        'feature_id', feature_id,
        'message', 'Location geometry must remain inside the camp boundary.',
        'details', '{}'::JSONB
      ));
    END IF;

    location_type_value := COALESCE(
      NULLIF(input_feature #>> '{properties,location_type}', ''),
      'facility'
    );
    access_level_value := COALESCE(
      NULLIF(input_feature #>> '{properties,access_level}', ''),
      'civilian'
    );
    feature_code := NULLIF(input_feature #>> '{properties,code}', '');
    facility_code := NULLIF(
      input_feature #>> '{properties,facility_building_code}',
      ''
    );

    BEGIN
      is_public_value := COALESCE(
        NULLIF(input_feature #>> '{properties,is_public}', '')::BOOLEAN,
        true
      );
      is_primary_value := COALESCE(
        NULLIF(input_feature #>> '{properties,is_primary_entrance}', '')::BOOLEAN,
        false
      );
      is_approved_gate_value := COALESCE(
        NULLIF(
          input_feature #>> '{properties,is_approved_civilian_gate}',
          ''
        )::BOOLEAN,
        false
      );
    EXCEPTION WHEN invalid_text_representation THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'INVALID_FEATURE_PROPERTIES',
        'severity', 'error',
        'feature_kind', 'location',
        'feature_id', feature_id,
        'message', 'Location visibility and approval properties must be boolean.',
        'details', '{}'::JSONB
      ));
      CONTINUE;
    END;

    IF location_type_value NOT IN (
      'facility', 'civilian_gate', 'personnel_gate', 'facility_entrance',
      'path_intersection', 'control_point', 'label', 'other'
    ) THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'INVALID_LOCATION_TYPE',
        'severity', 'error',
        'feature_kind', 'location',
        'feature_id', feature_id,
        'message', 'Location type is not supported.',
        'details', jsonb_build_object('value', location_type_value)
      ));
      CONTINUE;
    END IF;

    IF access_level_value NOT IN ('civilian', 'personnel', 'restricted') THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'INVALID_ACCESS_LEVEL',
        'severity', 'error',
        'feature_kind', 'location',
        'feature_id', feature_id,
        'message', 'Location access level is not supported.',
        'details', jsonb_build_object('value', access_level_value)
      ));
      CONTINUE;
    END IF;

    INSERT INTO pg_temp.campnavi_validation_locations (
      feature_id,
      code,
      location_type,
      access_level,
      is_public,
      is_primary_entrance,
      is_approved_civilian_gate,
      facility_building_code,
      geom
    ) VALUES (
      feature_id,
      feature_code,
      location_type_value,
      access_level_value,
      is_public_value,
      is_primary_value,
      is_approved_gate_value,
      facility_code,
      parsed_geom::extensions.geometry(Point, 4326)
    );
  END LOOP;

  FOR input_feature, feature_position IN
    SELECT item.feature, item.position
    FROM jsonb_array_elements(p_facility_buildings)
      WITH ORDINALITY AS item(feature, position)
  LOOP
    feature_id := COALESCE(
      NULLIF(input_feature ->> 'id', ''),
      NULLIF(input_feature #>> '{properties,id}', ''),
      NULLIF(input_feature #>> '{properties,code}', ''),
      pg_catalog.format('facility_building:%s', feature_position)
    );

    BEGIN
      parsed_geom := extensions.ST_SetSRID(
        extensions.ST_Force2D(
          extensions.ST_GeomFromGeoJSON((input_feature -> 'geometry')::TEXT)
        ),
        4326
      );
    EXCEPTION WHEN OTHERS THEN
      parsed_geom := NULL;
    END;

    IF parsed_geom IS NULL THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'INVALID_GEOJSON',
        'severity', 'error',
        'feature_kind', 'facility_building',
        'feature_id', feature_id,
        'message', 'Facility geometry is not valid GeoJSON.',
        'details', '{}'::JSONB
      ));
      CONTINUE;
    END IF;

    IF extensions.ST_GeometryType(parsed_geom) <> 'ST_Polygon' THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'GEOMETRY_TYPE_MISMATCH',
        'severity', 'error',
        'feature_kind', 'facility_building',
        'feature_id', feature_id,
        'message', 'A facility building must use Polygon geometry.',
        'details', jsonb_build_object(
          'actual', extensions.ST_GeometryType(parsed_geom),
          'expected', 'ST_Polygon'
        )
      ));
      CONTINUE;
    END IF;

    IF NOT extensions.ST_IsValid(parsed_geom) THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'GEOMETRY_INVALID',
        'severity', 'error',
        'feature_kind', 'facility_building',
        'feature_id', feature_id,
        'message', 'Facility geometry is invalid.',
        'details', jsonb_build_object(
          'reason', extensions.ST_IsValidReason(parsed_geom)
        )
      ));
      CONTINUE;
    END IF;

    IF NOT extensions.ST_CoveredBy(parsed_geom, boundary_geom) THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'FEATURE_OUTSIDE_CAMP_BOUNDARY',
        'severity', 'error',
        'feature_kind', 'facility_building',
        'feature_id', feature_id,
        'message', 'Facility geometry must remain inside the camp boundary.',
        'details', '{}'::JSONB
      ));
    END IF;

    feature_code := NULLIF(input_feature #>> '{properties,code}', '');
    BEGIN
      is_public_value := COALESCE(
        NULLIF(input_feature #>> '{properties,is_public}', '')::BOOLEAN,
        true
      );
      access_level_value := COALESCE(
        NULLIF(input_feature #>> '{properties,access_level}', ''),
        CASE WHEN is_public_value THEN 'civilian' ELSE 'restricted' END
      );
    EXCEPTION WHEN invalid_text_representation THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'INVALID_FEATURE_PROPERTIES',
        'severity', 'error',
        'feature_kind', 'facility_building',
        'feature_id', feature_id,
        'message', 'Facility visibility must be boolean.',
        'details', '{}'::JSONB
      ));
      CONTINUE;
    END;

    IF access_level_value NOT IN ('civilian', 'personnel', 'restricted') THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'INVALID_ACCESS_LEVEL',
        'severity', 'error',
        'feature_kind', 'facility_building',
        'feature_id', feature_id,
        'message', 'Facility access level is not supported.',
        'details', jsonb_build_object('value', access_level_value)
      ));
      CONTINUE;
    END IF;

    INSERT INTO pg_temp.campnavi_validation_buildings (
      feature_id, code, access_level, is_public, geom
    ) VALUES (
      feature_id,
      feature_code,
      access_level_value,
      is_public_value,
      parsed_geom::extensions.geometry(Polygon, 4326)
    );
  END LOOP;

  FOR input_feature, feature_position IN
    SELECT item.feature, item.position
    FROM jsonb_array_elements(p_restricted_zones)
      WITH ORDINALITY AS item(feature, position)
  LOOP
    feature_id := COALESCE(
      NULLIF(input_feature ->> 'id', ''),
      NULLIF(input_feature #>> '{properties,id}', ''),
      NULLIF(input_feature #>> '{properties,code}', ''),
      pg_catalog.format('restricted_zone:%s', feature_position)
    );

    BEGIN
      parsed_geom := extensions.ST_SetSRID(
        extensions.ST_Force2D(
          extensions.ST_GeomFromGeoJSON((input_feature -> 'geometry')::TEXT)
        ),
        4326
      );
    EXCEPTION WHEN OTHERS THEN
      parsed_geom := NULL;
    END;

    IF parsed_geom IS NULL THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'INVALID_GEOJSON',
        'severity', 'error',
        'feature_kind', 'restricted_zone',
        'feature_id', feature_id,
        'message', 'Restricted-zone geometry is not valid GeoJSON.',
        'details', '{}'::JSONB
      ));
      CONTINUE;
    END IF;

    IF extensions.ST_GeometryType(parsed_geom) <> 'ST_Polygon' THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'GEOMETRY_TYPE_MISMATCH',
        'severity', 'error',
        'feature_kind', 'restricted_zone',
        'feature_id', feature_id,
        'message', 'A restricted zone must use Polygon geometry.',
        'details', jsonb_build_object(
          'actual', extensions.ST_GeometryType(parsed_geom),
          'expected', 'ST_Polygon'
        )
      ));
      CONTINUE;
    END IF;

    IF NOT extensions.ST_IsValid(parsed_geom) THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'GEOMETRY_INVALID',
        'severity', 'error',
        'feature_kind', 'restricted_zone',
        'feature_id', feature_id,
        'message', 'Restricted-zone geometry is invalid.',
        'details', jsonb_build_object(
          'reason', extensions.ST_IsValidReason(parsed_geom)
        )
      ));
      CONTINUE;
    END IF;

    IF NOT extensions.ST_CoveredBy(parsed_geom, boundary_geom) THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'FEATURE_OUTSIDE_CAMP_BOUNDARY',
        'severity', 'error',
        'feature_kind', 'restricted_zone',
        'feature_id', feature_id,
        'message', 'Restricted-zone geometry must remain inside the camp boundary.',
        'details', '{}'::JSONB
      ));
    END IF;

    INSERT INTO pg_temp.campnavi_validation_zones (feature_id, geom)
    VALUES (
      feature_id,
      parsed_geom::extensions.geometry(Polygon, 4326)
    );
  END LOOP;

  FOR record_item IN
    SELECT code, count(*) AS duplicate_count
    FROM pg_temp.campnavi_validation_locations
    WHERE code IS NOT NULL
    GROUP BY code
    HAVING count(*) > 1
  LOOP
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'DUPLICATE_CODE',
      'severity', 'error',
      'feature_kind', 'location',
      'feature_id', record_item.code,
      'message', 'Location codes must be unique within a map version.',
      'details', jsonb_build_object(
        'code', record_item.code,
        'count', record_item.duplicate_count
      )
    ));
  END LOOP;

  FOR record_item IN
    SELECT code, count(*) AS duplicate_count
    FROM pg_temp.campnavi_validation_buildings
    WHERE code IS NOT NULL
    GROUP BY code
    HAVING count(*) > 1
  LOOP
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'DUPLICATE_CODE',
      'severity', 'error',
      'feature_kind', 'facility_building',
      'feature_id', record_item.code,
      'message', 'Facility codes must be unique within a map version.',
      'details', jsonb_build_object(
        'code', record_item.code,
        'count', record_item.duplicate_count
      )
    ));
  END LOOP;

  FOR record_item IN
    SELECT l.feature_id, l.facility_building_code
    FROM pg_temp.campnavi_validation_locations AS l
    WHERE l.facility_building_code IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM pg_temp.campnavi_validation_buildings AS b
        WHERE b.code = l.facility_building_code
      )
  LOOP
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'ENTRANCE_BUILDING_NOT_FOUND',
      'severity', 'error',
      'feature_kind', 'location',
      'feature_id', record_item.feature_id,
      'message', 'Entrance references a facility code absent from this layout.',
      'details', jsonb_build_object(
        'facility_building_code', record_item.facility_building_code
      )
    ));
  END LOOP;

  FOR record_item IN
    SELECT l.feature_id
    FROM pg_temp.campnavi_validation_locations AS l
    WHERE l.is_primary_entrance
      AND (
        l.location_type <> 'facility_entrance'
        OR NOT l.is_public
        OR l.access_level <> 'civilian'
        OR l.facility_building_code IS NULL
      )
  LOOP
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'INVALID_PRIMARY_ENTRANCE',
      'severity', 'error',
      'feature_kind', 'location',
      'feature_id', record_item.feature_id,
      'message', 'A primary entrance must be public, civilian, and linked to a facility.',
      'details', '{}'::JSONB
    ));
  END LOOP;

  FOR record_item IN
    SELECT
      b.feature_id,
      b.code,
      count(l.id) FILTER (
        WHERE l.location_type = 'facility_entrance'
          AND l.is_public
          AND l.access_level = 'civilian'
          AND l.is_primary_entrance
      ) AS entrance_count
    FROM pg_temp.campnavi_validation_buildings AS b
    LEFT JOIN pg_temp.campnavi_validation_locations AS l
      ON l.facility_building_code = b.code
    WHERE b.is_public AND b.access_level = 'civilian'
    GROUP BY b.id, b.feature_id, b.code
  LOOP
    IF record_item.code IS NULL THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'PUBLIC_FACILITY_CODE_REQUIRED',
        'severity', 'error',
        'feature_kind', 'facility_building',
        'feature_id', record_item.feature_id,
        'message', 'A public civilian facility requires a stable code.',
        'details', '{}'::JSONB
      ));
    ELSIF record_item.entrance_count = 0 THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'PUBLIC_ENTRANCE_REQUIRED',
        'severity', 'error',
        'feature_kind', 'facility_building',
        'feature_id', record_item.feature_id,
        'message', 'A public civilian facility requires one approved entrance.',
        'details', jsonb_build_object('facility_code', record_item.code)
      ));
    ELSIF record_item.entrance_count > 1 THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'MULTIPLE_PRIMARY_ENTRANCES',
        'severity', 'error',
        'feature_kind', 'facility_building',
        'feature_id', record_item.feature_id,
        'message', 'A public civilian facility can have only one primary entrance.',
        'details', jsonb_build_object(
          'facility_code', record_item.code,
          'count', record_item.entrance_count
        )
      ));
    END IF;
  END LOOP;

  SELECT count(*)
  INTO approved_gate_count
  FROM pg_temp.campnavi_validation_locations
  WHERE is_approved_civilian_gate
    AND location_type = 'civilian_gate'
    AND access_level = 'civilian'
    AND is_public;

  IF approved_gate_count = 0 THEN
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'APPROVED_GATE_2_REQUIRED',
      'severity', 'error',
      'feature_kind', 'location',
      'feature_id', 'GATE_BONI_2',
      'message', 'Exactly one public civilian Gate 2 must be approved.',
      'details', '{}'::JSONB
    ));
  ELSIF approved_gate_count > 1 THEN
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'MULTIPLE_APPROVED_CIVILIAN_GATES',
      'severity', 'error',
      'feature_kind', 'location',
      'feature_id', NULL,
      'message', 'Only one civilian gate can be approved.',
      'details', jsonb_build_object('count', approved_gate_count)
    ));
  ELSIF EXISTS (
    SELECT 1
    FROM pg_temp.campnavi_validation_locations
    WHERE is_approved_civilian_gate
      AND code IS DISTINCT FROM 'GATE_BONI_2'
  ) THEN
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'APPROVED_GATE_MUST_BE_GATE_2',
      'severity', 'error',
      'feature_kind', 'location',
      'feature_id', (
        SELECT approved.feature_id
        FROM pg_temp.campnavi_validation_locations AS approved
        WHERE approved.is_approved_civilian_gate
        LIMIT 1
      ),
      'message', 'The approved civilian gate must use code GATE_BONI_2.',
      'details', '{}'::JSONB
    ));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_temp.campnavi_validation_edges) THEN
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'PATHWAY_REQUIRED',
      'severity', 'error',
      'feature_kind', 'pathway',
      'feature_id', NULL,
      'message', 'At least one valid pathway is required.',
      'details', '{}'::JSONB
    ));
  ELSE
    UPDATE pg_temp.campnavi_validation_edges AS e
    SET intersects_restricted = EXISTS (
      SELECT 1
      FROM pg_temp.campnavi_validation_zones AS z
      WHERE extensions.ST_Intersects(e.geom, z.geom)
    )
    WHERE true;

    FOR record_item IN
      SELECT e.feature_id
      FROM pg_temp.campnavi_validation_edges AS e
      WHERE e.intersects_restricted
    LOOP
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'PATH_INTERSECTS_RESTRICTED_ZONE',
        'severity', 'error',
        'feature_kind', 'pathway',
        'feature_id', record_item.feature_id,
        'message', 'A pathway cannot intersect a restricted zone.',
        'details', '{}'::JSONB
      ));
    END LOOP;

    CREATE TEMP TABLE campnavi_validation_endpoints (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      edge_id BIGINT NOT NULL,
      feature_id TEXT NOT NULL,
      endpoint_label TEXT NOT NULL,
      geom extensions.geometry(Point, 4326) NOT NULL,
      node_id BIGINT
    ) ON COMMIT DROP;

    INSERT INTO pg_temp.campnavi_validation_endpoints (
      edge_id, feature_id, endpoint_label, geom
    )
    SELECT
      e.id,
      e.feature_id,
      'start',
      extensions.ST_StartPoint(e.geom)
    FROM pg_temp.campnavi_validation_edges AS e
    UNION ALL
    SELECT
      e.id,
      e.feature_id,
      'end',
      extensions.ST_EndPoint(e.geom)
    FROM pg_temp.campnavi_validation_edges AS e;

    WITH clustered AS (
      SELECT
        ep.id,
        (
          extensions.ST_ClusterDBSCAN(
            ep.geom,
            eps := p_endpoint_tolerance_m / 111320.0,
            minpoints := 1
          ) OVER (ORDER BY ep.id)
        )::BIGINT + 1 AS node_id
      FROM pg_temp.campnavi_validation_endpoints AS ep
    )
    UPDATE pg_temp.campnavi_validation_endpoints AS ep
    SET node_id = c.node_id
    FROM clustered AS c
    WHERE c.id = ep.id;

    UPDATE pg_temp.campnavi_validation_edges AS e
    SET
      source = (
        SELECT ep.node_id
        FROM pg_temp.campnavi_validation_endpoints AS ep
        WHERE ep.edge_id = e.id AND ep.endpoint_label = 'start'
      ),
      target = (
        SELECT ep.node_id
        FROM pg_temp.campnavi_validation_endpoints AS ep
        WHERE ep.edge_id = e.id AND ep.endpoint_label = 'end'
      )
    WHERE true;

    FOR record_item IN
      SELECT ep.feature_id, ep.endpoint_label
      FROM pg_temp.campnavi_validation_endpoints AS ep
      WHERE (
        SELECT count(*)
        FROM pg_temp.campnavi_validation_endpoints AS peer
        WHERE peer.node_id = ep.node_id
      ) = 1
        AND NOT EXISTS (
          SELECT 1
          FROM pg_temp.campnavi_validation_locations AS l
          WHERE (
            l.is_approved_civilian_gate
            OR (
              l.location_type = 'facility_entrance'
              AND l.is_primary_entrance
              AND l.is_public
              AND l.access_level = 'civilian'
            )
          )
            AND extensions.ST_DWithin(
              ep.geom::extensions.geography,
              l.geom::extensions.geography,
              p_endpoint_tolerance_m
            )
        )
    LOOP
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'PATH_ENDPOINT_DISCONNECTED',
        'severity', 'error',
        'feature_kind', 'pathway',
        'feature_id', record_item.feature_id,
        'message', 'Path endpoint is not connected to another path, Gate 2, or a public entrance.',
        'details', jsonb_build_object(
          'endpoint', record_item.endpoint_label,
          'tolerance_m', p_endpoint_tolerance_m
        )
      ));
    END LOOP;

    SELECT ep.node_id
    INTO gate_node
    FROM pg_temp.campnavi_validation_locations AS gate
    JOIN LATERAL (
      SELECT candidate.node_id
      FROM pg_temp.campnavi_validation_endpoints AS candidate
      WHERE extensions.ST_DWithin(
        gate.geom::extensions.geography,
        candidate.geom::extensions.geography,
        p_endpoint_tolerance_m
      )
      ORDER BY extensions.ST_Distance(
        gate.geom::extensions.geography,
        candidate.geom::extensions.geography
      )
      LIMIT 1
    ) AS ep ON true
    WHERE gate.is_approved_civilian_gate
      AND gate.code = 'GATE_BONI_2'
      AND gate.location_type = 'civilian_gate'
      AND gate.access_level = 'civilian'
      AND gate.is_public
    LIMIT 1;

    IF approved_gate_count = 1 AND gate_node IS NULL THEN
      issues := issues || jsonb_build_array(jsonb_build_object(
        'code', 'GATE_2_NOT_CONNECTED',
        'severity', 'error',
        'feature_kind', 'location',
        'feature_id', 'GATE_BONI_2',
        'message', 'Gate 2 must be within endpoint tolerance of the pathway network.',
        'details', jsonb_build_object(
          'tolerance_m', p_endpoint_tolerance_m
        )
      ));
    END IF;

    CREATE TEMP TABLE campnavi_validation_reachable_nodes (
      node_id BIGINT PRIMARY KEY
    ) ON COMMIT DROP;

    IF gate_node IS NOT NULL THEN
      WITH RECURSIVE reachable(node_id) AS (
        SELECT gate_node
        UNION
        SELECT CASE
          WHEN e.source = r.node_id THEN e.target
          ELSE e.source
        END
        FROM reachable AS r
        JOIN pg_temp.campnavi_validation_edges AS e
          ON e.source = r.node_id OR e.target = r.node_id
        WHERE NOT e.intersects_restricted
      )
      INSERT INTO pg_temp.campnavi_validation_reachable_nodes (node_id)
      SELECT DISTINCT node_id
      FROM reachable
      WHERE node_id IS NOT NULL;
    END IF;

    FOR record_item IN
      SELECT
        b.feature_id,
        b.code,
        entrance.geom AS entrance_geom
      FROM pg_temp.campnavi_validation_buildings AS b
      JOIN LATERAL (
        SELECT l.geom
        FROM pg_temp.campnavi_validation_locations AS l
        WHERE l.facility_building_code = b.code
          AND l.location_type = 'facility_entrance'
          AND l.is_primary_entrance
          AND l.is_public
          AND l.access_level = 'civilian'
        ORDER BY l.id
        LIMIT 1
      ) AS entrance ON true
      WHERE b.is_public AND b.access_level = 'civilian'
    LOOP
      entrance_node := NULL;
      SELECT ep.node_id
      INTO entrance_node
      FROM pg_temp.campnavi_validation_endpoints AS ep
      WHERE extensions.ST_DWithin(
        record_item.entrance_geom::extensions.geography,
        ep.geom::extensions.geography,
        p_endpoint_tolerance_m
      )
      ORDER BY extensions.ST_Distance(
        record_item.entrance_geom::extensions.geography,
        ep.geom::extensions.geography
      )
      LIMIT 1;

      IF entrance_node IS NULL
         OR NOT EXISTS (
           SELECT 1
           FROM pg_temp.campnavi_validation_reachable_nodes AS reachable
           WHERE reachable.node_id = entrance_node
         ) THEN
        issues := issues || jsonb_build_array(jsonb_build_object(
          'code', 'PUBLIC_ENTRANCE_UNREACHABLE',
          'severity', 'error',
          'feature_kind', 'facility_building',
          'feature_id', record_item.feature_id,
          'message', 'Public facility entrance is not safely reachable from Gate 2.',
          'details', jsonb_build_object(
            'facility_code', record_item.code,
            'tolerance_m', p_endpoint_tolerance_m
          )
        ));
      ELSE
        reachable_destination_count := reachable_destination_count + 1;
      END IF;
    END LOOP;
  END IF;

  IF reachable_destination_count = 0 THEN
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'NO_CIVILIAN_ROUTE_FROM_GATE_2',
      'severity', 'error',
      'feature_kind', 'layout',
      'feature_id', NULL,
      'message', 'At least one public facility must have a safe route from Gate 2.',
      'details', '{}'::JSONB
    ));
  END IF;

  SELECT
    count(*) FILTER (WHERE issue ->> 'severity' = 'error'),
    count(*) FILTER (WHERE issue ->> 'severity' = 'warning')
  INTO error_count, warning_count
  FROM jsonb_array_elements(issues) AS item(issue);

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.map-layout-validation',
    'valid', error_count = 0,
    'summary', jsonb_build_object(
      'errors', error_count,
      'warnings', warning_count
    ),
    'limits', jsonb_build_object(
      'minimum_path_length_m', p_min_path_length_m,
      'endpoint_tolerance_m', p_endpoint_tolerance_m
    ),
    'stats', jsonb_build_object(
      'locations', jsonb_array_length(p_locations),
      'pathways', jsonb_array_length(p_pathways),
      'facility_buildings', jsonb_array_length(p_facility_buildings),
      'restricted_zones', jsonb_array_length(p_restricted_zones),
      'reachable_public_facilities', reachable_destination_count
    ),
    'issues', issues
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_map_version(
  p_canvas_id UUID,
  p_min_path_length_m DOUBLE PRECISION DEFAULT 1.0,
  p_endpoint_tolerance_m DOUBLE PRECISION DEFAULT 1.5
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  canvas_record public.map_canvases%ROWTYPE;
  locations_payload JSONB;
  pathways_payload JSONB;
  zones_payload JSONB;
  buildings_payload JSONB;
BEGIN
  SELECT *
  INTO canvas_record
  FROM public.map_canvases
  WHERE id = p_canvas_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0002',
      MESSAGE = 'MAP_VERSION_NOT_FOUND',
      DETAIL = 'The requested map version does not exist.';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', l.id::TEXT,
    'type', 'Feature',
    'geometry', extensions.ST_AsGeoJSON(l.geom)::JSONB,
    'properties', jsonb_build_object(
      'id', l.id,
      'name', l.name,
      'code', l.code,
      'location_type', l.location_type,
      'access_level', l.access_level,
      'is_public', l.is_public,
      'facility_building_code', b.code,
      'is_primary_entrance', l.is_primary_entrance,
      'is_approved_civilian_gate', l.is_approved_civilian_gate
    )
  ) ORDER BY l.id), '[]'::JSONB)
  INTO locations_payload
  FROM public.locations AS l
  LEFT JOIN public.facility_buildings AS b
    ON b.id = l.facility_building_id
   AND b.canvas_id = l.canvas_id
  WHERE l.canvas_id = p_canvas_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', p.id::TEXT,
    'type', 'Feature',
    'geometry', extensions.ST_AsGeoJSON(p.geom)::JSONB,
    'properties', jsonb_build_object(
      'id', p.id,
      'name', p.name
    )
  ) ORDER BY p.id), '[]'::JSONB)
  INTO pathways_payload
  FROM public.pathways AS p
  WHERE p.canvas_id = p_canvas_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', z.id::TEXT,
    'type', 'Feature',
    'geometry', extensions.ST_AsGeoJSON(z.geom)::JSONB,
    'properties', jsonb_build_object(
      'id', z.id,
      'name', z.name,
      'description', z.description
    )
  ) ORDER BY z.id), '[]'::JSONB)
  INTO zones_payload
  FROM public.restricted_zones AS z
  WHERE z.canvas_id = p_canvas_id
    AND z.is_active;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', b.id::TEXT,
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
  ) ORDER BY b.id), '[]'::JSONB)
  INTO buildings_payload
  FROM public.facility_buildings AS b
  WHERE b.canvas_id = p_canvas_id;

  RETURN public.validate_map_layout(
    canvas_record.south_west_lat,
    canvas_record.south_west_lng,
    canvas_record.north_east_lat,
    canvas_record.north_east_lng,
    locations_payload,
    pathways_payload,
    zones_payload,
    buildings_payload,
    p_min_path_length_m,
    p_endpoint_tolerance_m
  ) || jsonb_build_object(
    'canvas_id', canvas_record.id,
    'version', canvas_record.version,
    'status', canvas_record.status
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_map_draft_v1(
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
  p_facility_buildings JSONB DEFAULT '[]'::JSONB,
  p_source_canvas_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  validation JSONB;
  stored_validation JSONB;
  new_canvas_id UUID;
  new_version BIGINT;
  location_count INTEGER := 0;
  pathway_count INTEGER := 0;
  building_count INTEGER := 0;
  zone_count INTEGER := 0;
  failure_state TEXT;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role')
     AND COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'ADMIN_REQUIRED',
      DETAIL = 'Administrator access is required to create a map draft.';
  END IF;

  IF NULLIF(trim(p_name), '') IS NULL
     OR NULLIF(trim(p_storage_path), '') IS NULL
     OR NULLIF(trim(p_original_filename), '') IS NULL
     OR p_mime_type NOT IN ('image/png', 'image/jpeg', 'image/svg+xml') THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'create_draft',
      'error', jsonb_build_object(
        'code', 'DRAFT_METADATA_INVALID',
        'message', 'Draft name, source file, storage path, and MIME type are required.'
      )
    );
  END IF;

  IF p_source_canvas_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.map_canvases WHERE id = p_source_canvas_id
     ) THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'create_draft',
      'error', jsonb_build_object(
        'code', 'SOURCE_MAP_VERSION_NOT_FOUND',
        'message', 'The source map version does not exist.'
      )
    );
  END IF;

  validation := public.validate_map_layout(
    p_south_west_lat,
    p_south_west_lng,
    p_north_east_lat,
    p_north_east_lng,
    p_locations,
    p_pathways,
    p_restricted_zones,
    p_facility_buildings
  );

  IF NOT COALESCE((validation ->> 'valid')::BOOLEAN, false) THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'create_draft',
      'error', jsonb_build_object(
        'code', 'MAP_LAYOUT_INVALID',
        'message', 'The map layout must pass validation before a draft is saved.'
      ),
      'validation', validation
    );
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('campnavi.map_canvas.publish', 0)
  );

  BEGIN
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
      source_canvas_id,
      validation_report,
      validated_at
    ) VALUES (
      trim(p_name),
      trim(p_storage_path),
      trim(p_original_filename),
      p_mime_type,
      p_south_west_lat,
      p_south_west_lng,
      p_north_east_lat,
      p_north_east_lng,
      'draft',
      p_source_canvas_id,
      validation,
      now()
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
          WHEN COALESCE(
            NULLIF(feature #>> '{properties,is_public}', '')::BOOLEAN,
            true
          ) THEN 'civilian'
          ELSE 'restricted'
        END
      ),
      extensions.ST_SetSRID(
        extensions.ST_Force2D(
          extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT)
        ),
        4326
      )::extensions.geometry(Polygon, 4326)
    FROM jsonb_array_elements(p_facility_buildings) AS item(feature);
    GET DIAGNOSTICS building_count = ROW_COUNT;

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
      survey_accuracy_m,
      survey_sample_count,
      survey_captured_at,
      geom
    )
    SELECT
      new_canvas_id,
      (
        SELECT b.id
        FROM public.facility_buildings AS b
        WHERE b.canvas_id = new_canvas_id
          AND b.code = NULLIF(
            feature #>> '{properties,facility_building_code}',
            ''
          )
        LIMIT 1
      ),
      COALESCE(NULLIF(feature #>> '{properties,name}', ''), 'Facility'),
      NULLIF(feature #>> '{properties,code}', ''),
      COALESCE(
        NULLIF(feature #>> '{properties,location_type}', ''),
        'facility'
      ),
      COALESCE(
        NULLIF(feature #>> '{properties,access_level}', ''),
        'civilian'
      ),
      COALESCE(NULLIF(feature #>> '{properties,is_public}', '')::BOOLEAN, true),
      COALESCE(
        NULLIF(feature #>> '{properties,is_primary_entrance}', '')::BOOLEAN,
        false
      ),
      COALESCE(
        NULLIF(
          feature #>> '{properties,is_approved_civilian_gate}',
          ''
        )::BOOLEAN,
        false
      ),
      NULLIF(feature #>> '{properties,survey_accuracy_m}', '')::DOUBLE PRECISION,
      NULLIF(feature #>> '{properties,survey_sample_count}', '')::INTEGER,
      NULLIF(feature #>> '{properties,survey_captured_at}', '')::TIMESTAMPTZ,
      extensions.ST_SetSRID(
        extensions.ST_Force2D(
          extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT)
        ),
        4326
      )::extensions.geometry(Point, 4326)
    FROM jsonb_array_elements(p_locations) AS item(feature);
    GET DIAGNOSTICS location_count = ROW_COUNT;

    INSERT INTO public.pathways (canvas_id, name, geom)
    SELECT
      new_canvas_id,
      NULLIF(feature #>> '{properties,name}', ''),
      extensions.ST_SetSRID(
        extensions.ST_Force2D(
          extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT)
        ),
        4326
      )::extensions.geometry(LineString, 4326)
    FROM jsonb_array_elements(p_pathways) AS item(feature);
    GET DIAGNOSTICS pathway_count = ROW_COUNT;

    INSERT INTO public.restricted_zones (
      canvas_id, name, description, geom
    )
    SELECT
      new_canvas_id,
      COALESCE(
        NULLIF(feature #>> '{properties,name}', ''),
        'Restricted zone'
      ),
      NULLIF(feature #>> '{properties,description}', ''),
      extensions.ST_SetSRID(
        extensions.ST_Force2D(
          extensions.ST_GeomFromGeoJSON((feature -> 'geometry')::TEXT)
        ),
        4326
      )::extensions.geometry(Polygon, 4326)
    FROM jsonb_array_elements(p_restricted_zones) AS item(feature);
    GET DIAGNOSTICS zone_count = ROW_COUNT;

    stored_validation := public.validate_map_version(new_canvas_id);
    IF NOT COALESCE((stored_validation ->> 'valid')::BOOLEAN, false) THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'MAP_LAYOUT_INVALID_AFTER_IMPORT',
        DETAIL = 'Stored draft validation did not match preflight validation.';
    END IF;

    UPDATE public.map_canvases
    SET validation_report = stored_validation,
        validated_at = now()
    WHERE id = new_canvas_id;

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', true,
      'action', 'create_draft',
      'canvas_id', new_canvas_id,
      'version', new_version,
      'status', 'draft',
      'is_active', false,
      'locations', location_count,
      'pathways', pathway_count,
      'facility_buildings', building_count,
      'restricted_zones', zone_count,
      'validation', stored_validation
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS failure_state = RETURNED_SQLSTATE;
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'create_draft',
      'error', jsonb_build_object(
        'code', 'DRAFT_CREATE_FAILED',
        'message', 'The validated draft could not be stored.',
        'sqlstate', failure_state
      ),
      'validation', validation
    );
  END;
END;
$$;

CREATE OR REPLACE FUNCTION public.publish_map_draft_v1(
  p_canvas_id UUID,
  p_activate BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  draft_record public.map_canvases%ROWTYPE;
  active_canvas_id UUID;
  active_version BIGINT;
  source_version_value BIGINT;
  validation JSONB;
  failure_state TEXT;
  failure_message TEXT;
  failure_code TEXT;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role')
     AND COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'ADMIN_REQUIRED',
      DETAIL = 'Administrator access is required to publish a map draft.';
  END IF;

  PERFORM set_config('campnavi.audit_context', 'publication_rpc', true);

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('campnavi.map_canvas.publish', 0)
  );

  SELECT *
  INTO draft_record
  FROM public.map_canvases
  WHERE id = p_canvas_id
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.map_publication_audit (
      action, result, error_code, error_message, details
    ) VALUES (
      'publish',
      'failure',
      'MAP_VERSION_NOT_FOUND',
      'The requested map draft does not exist.',
      jsonb_build_object('requested_canvas_id', p_canvas_id)
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'publish',
      'error', jsonb_build_object(
        'code', 'MAP_VERSION_NOT_FOUND',
        'message', 'The requested map draft does not exist.'
      )
    );
  END IF;

  SELECT version
  INTO source_version_value
  FROM public.map_canvases
  WHERE id = draft_record.source_canvas_id;

  IF draft_record.status <> 'draft' THEN
    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      target_canvas_id,
      target_version,
      result,
      error_code,
      error_message
    ) VALUES (
      'publish',
      draft_record.source_canvas_id,
      source_version_value,
      draft_record.id,
      draft_record.version,
      'failure',
      'MAP_VERSION_NOT_DRAFT',
      'Only a draft map version can be published.'
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'publish',
      'canvas_id', draft_record.id,
      'version', draft_record.version,
      'status', draft_record.status,
      'error', jsonb_build_object(
        'code', 'MAP_VERSION_NOT_DRAFT',
        'message', 'Only a draft map version can be published.'
      )
    );
  END IF;

  validation := public.validate_map_version(draft_record.id);
  UPDATE public.map_canvases
  SET validation_report = validation,
      validated_at = now()
  WHERE id = draft_record.id;

  IF NOT COALESCE((validation ->> 'valid')::BOOLEAN, false) THEN
    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      target_canvas_id,
      target_version,
      result,
      error_code,
      error_message,
      details
    ) VALUES (
      'publish',
      draft_record.source_canvas_id,
      source_version_value,
      draft_record.id,
      draft_record.version,
      'failure',
      'MAP_LAYOUT_INVALID',
      'The draft did not pass publication validation.',
      jsonb_build_object('validation', validation)
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'publish',
      'canvas_id', draft_record.id,
      'version', draft_record.version,
      'status', 'draft',
      'error', jsonb_build_object(
        'code', 'MAP_LAYOUT_INVALID',
        'message', 'The draft did not pass publication validation.'
      ),
      'validation', validation
    );
  END IF;

  BEGIN
    -- Geometry updates intentionally retrigger the draft-only topology build.
    UPDATE public.pathways
    SET geom = geom
    WHERE canvas_id = draft_record.id;

    IF EXISTS (
      SELECT 1
      FROM public.pathways
      WHERE canvas_id = draft_record.id
        AND (source IS NULL OR target IS NULL)
    ) THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'MAP_TOPOLOGY_FAILED',
        DETAIL = 'One or more draft pathways have no topology node.';
    END IF;

    validation := public.validate_map_version(draft_record.id);
    IF NOT COALESCE((validation ->> 'valid')::BOOLEAN, false) THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'MAP_LAYOUT_INVALID_AFTER_TOPOLOGY',
        DETAIL = 'Validation changed after topology construction.';
    END IF;

    SELECT id, version
    INTO active_canvas_id, active_version
    FROM public.map_canvases
    WHERE is_active
    ORDER BY version DESC
    LIMIT 1;

    IF p_activate THEN
      UPDATE public.map_canvases
      SET is_active = false
      WHERE is_active;
    END IF;

    UPDATE public.map_canvases
    SET
      status = 'published',
      is_active = p_activate,
      published_at = now(),
      published_by = (SELECT auth.uid()),
      validation_report = validation,
      validated_at = now()
    WHERE id = draft_record.id;

    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      target_canvas_id,
      target_version,
      result,
      details
    ) VALUES (
      'publish',
      draft_record.source_canvas_id,
      source_version_value,
      draft_record.id,
      draft_record.version,
      'success',
      jsonb_build_object(
        'activated', p_activate,
        'validation_summary', validation -> 'summary'
      )
    );

    IF p_activate THEN
      INSERT INTO public.map_publication_audit (
        action,
        source_canvas_id,
        source_version,
        target_canvas_id,
        target_version,
        result,
        details
      ) VALUES (
        'activate',
        active_canvas_id,
        active_version,
        draft_record.id,
        draft_record.version,
        'success',
        jsonb_build_object('via_publish', true)
      );
    END IF;

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', true,
      'action', 'publish',
      'canvas_id', draft_record.id,
      'version', draft_record.version,
      'status', 'published',
      'is_active', p_activate,
      'validation', validation
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS
      failure_state = RETURNED_SQLSTATE,
      failure_message = MESSAGE_TEXT;

    failure_code := CASE
      WHEN failure_message IN (
        'MAP_TOPOLOGY_FAILED',
        'MAP_LAYOUT_INVALID_AFTER_TOPOLOGY'
      ) THEN failure_message
      ELSE 'MAP_PUBLISH_FAILED'
    END;

    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      target_canvas_id,
      target_version,
      result,
      error_code,
      error_message,
      details
    ) VALUES (
      'publish',
      draft_record.source_canvas_id,
      source_version_value,
      draft_record.id,
      draft_record.version,
      'failure',
      failure_code,
      'The draft could not be published; the previous active version was preserved.',
      jsonb_build_object('sqlstate', failure_state)
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'publish',
      'canvas_id', draft_record.id,
      'version', draft_record.version,
      'status', 'draft',
      'error', jsonb_build_object(
        'code', failure_code,
        'message', 'The draft could not be published; the previous active version was preserved.'
      ),
      'validation', validation
    );
  END;
END;
$$;

CREATE OR REPLACE FUNCTION public.activate_map_canvas_v1(p_canvas_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  target_record public.map_canvases%ROWTYPE;
  active_canvas_id UUID;
  active_version BIGINT;
  validation JSONB;
  failure_state TEXT;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role')
     AND COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'ADMIN_REQUIRED',
      DETAIL = 'Administrator access is required to activate a map version.';
  END IF;

  PERFORM set_config('campnavi.audit_context', 'publication_rpc', true);

  SELECT *
  INTO target_record
  FROM public.map_canvases
  WHERE id = p_canvas_id;

  IF NOT FOUND THEN
    INSERT INTO public.map_publication_audit (
      action, result, error_code, error_message, details
    ) VALUES (
      'activate',
      'failure',
      'MAP_VERSION_NOT_FOUND',
      'The requested map version does not exist.',
      jsonb_build_object('requested_canvas_id', p_canvas_id)
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'activate',
      'error', jsonb_build_object(
        'code', 'MAP_VERSION_NOT_FOUND',
        'message', 'The requested map version does not exist.'
      )
    );
  END IF;

  IF target_record.status <> 'published' THEN
    INSERT INTO public.map_publication_audit (
      action,
      target_canvas_id,
      target_version,
      result,
      error_code,
      error_message
    ) VALUES (
      'activate',
      target_record.id,
      target_record.version,
      'failure',
      'MAP_VERSION_NOT_PUBLISHED',
      'A draft cannot be activated.'
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'activate',
      'canvas_id', target_record.id,
      'version', target_record.version,
      'status', target_record.status,
      'error', jsonb_build_object(
        'code', 'MAP_VERSION_NOT_PUBLISHED',
        'message', 'A draft cannot be activated.'
      )
    );
  END IF;

  IF target_record.is_active THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', true,
      'action', 'activate',
      'canvas_id', target_record.id,
      'version', target_record.version,
      'status', target_record.status,
      'is_active', true,
      'unchanged', true
    );
  END IF;

  validation := public.validate_map_version(target_record.id);
  IF NOT COALESCE((validation ->> 'valid')::BOOLEAN, false) THEN
    INSERT INTO public.map_publication_audit (
      action,
      target_canvas_id,
      target_version,
      result,
      error_code,
      error_message,
      details
    ) VALUES (
      'activate',
      target_record.id,
      target_record.version,
      'failure',
      'MAP_LAYOUT_INVALID',
      'The map version no longer satisfies activation validation.',
      jsonb_build_object('validation', validation)
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'activate',
      'canvas_id', target_record.id,
      'version', target_record.version,
      'status', target_record.status,
      'error', jsonb_build_object(
        'code', 'MAP_LAYOUT_INVALID',
        'message', 'The map version no longer satisfies activation validation.'
      ),
      'validation', validation
    );
  END IF;

  BEGIN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('campnavi.map_canvas.publish', 0)
    );

    SELECT id, version
    INTO active_canvas_id, active_version
    FROM public.map_canvases
    WHERE is_active
    ORDER BY version DESC
    LIMIT 1;

    UPDATE public.map_canvases SET is_active = false WHERE is_active;
    UPDATE public.map_canvases
    SET is_active = true
    WHERE id = target_record.id;

    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      target_canvas_id,
      target_version,
      result,
      details
    ) VALUES (
      'activate',
      active_canvas_id,
      active_version,
      target_record.id,
      target_record.version,
      'success',
      jsonb_build_object('validation_summary', validation -> 'summary')
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', true,
      'action', 'activate',
      'canvas_id', target_record.id,
      'version', target_record.version,
      'status', 'published',
      'is_active', true,
      'validation', validation
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS failure_state = RETURNED_SQLSTATE;

    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      target_canvas_id,
      target_version,
      result,
      error_code,
      error_message,
      details
    ) VALUES (
      'activate',
      active_canvas_id,
      active_version,
      target_record.id,
      target_record.version,
      'failure',
      'MAP_ACTIVATION_FAILED',
      'The map version could not be activated; the previous version was preserved.',
      jsonb_build_object('sqlstate', failure_state)
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'activate',
      'canvas_id', target_record.id,
      'version', target_record.version,
      'status', target_record.status,
      'error', jsonb_build_object(
        'code', 'MAP_ACTIVATION_FAILED',
        'message', 'The map version could not be activated; the previous version was preserved.'
      )
    );
  END;
END;
$$;

CREATE OR REPLACE FUNCTION public.rollback_map_canvas_v1(p_target_canvas_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  target_record public.map_canvases%ROWTYPE;
  active_record public.map_canvases%ROWTYPE;
  validation JSONB;
  failure_state TEXT;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role')
     AND COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'ADMIN_REQUIRED',
      DETAIL = 'Administrator access is required to roll back a map version.';
  END IF;

  PERFORM set_config('campnavi.audit_context', 'publication_rpc', true);

  SELECT *
  INTO target_record
  FROM public.map_canvases
  WHERE id = p_target_canvas_id;

  SELECT *
  INTO active_record
  FROM public.map_canvases
  WHERE is_active
  ORDER BY version DESC
  LIMIT 1;

  IF target_record.id IS NULL THEN
    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      result,
      error_code,
      error_message,
      details
    ) VALUES (
      'rollback',
      active_record.id,
      active_record.version,
      'failure',
      'MAP_VERSION_NOT_FOUND',
      'The requested rollback target does not exist.',
      jsonb_build_object('requested_canvas_id', p_target_canvas_id)
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'rollback',
      'error', jsonb_build_object(
        'code', 'MAP_VERSION_NOT_FOUND',
        'message', 'The requested rollback target does not exist.'
      )
    );
  END IF;

  IF active_record.id IS NULL THEN
    INSERT INTO public.map_publication_audit (
      action,
      target_canvas_id,
      target_version,
      result,
      error_code,
      error_message
    ) VALUES (
      'rollback',
      target_record.id,
      target_record.version,
      'failure',
      'NO_ACTIVE_MAP',
      'There is no active map version to roll back.'
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'rollback',
      'error', jsonb_build_object(
        'code', 'NO_ACTIVE_MAP',
        'message', 'There is no active map version to roll back.'
      )
    );
  END IF;

  IF target_record.status <> 'published' THEN
    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      target_canvas_id,
      target_version,
      result,
      error_code,
      error_message
    ) VALUES (
      'rollback',
      active_record.id,
      active_record.version,
      target_record.id,
      target_record.version,
      'failure',
      'MAP_VERSION_NOT_PUBLISHED',
      'A rollback target must be a published version.'
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'rollback',
      'error', jsonb_build_object(
        'code', 'MAP_VERSION_NOT_PUBLISHED',
        'message', 'A rollback target must be a published version.'
      )
    );
  END IF;

  IF target_record.version >= active_record.version THEN
    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      target_canvas_id,
      target_version,
      result,
      error_code,
      error_message
    ) VALUES (
      'rollback',
      active_record.id,
      active_record.version,
      target_record.id,
      target_record.version,
      'failure',
      'ROLLBACK_TARGET_NOT_OLDER',
      'Rollback can target only an older published map version.'
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'rollback',
      'error', jsonb_build_object(
        'code', 'ROLLBACK_TARGET_NOT_OLDER',
        'message', 'Rollback can target only an older published map version.'
      )
    );
  END IF;

  validation := public.validate_map_version(target_record.id);
  IF NOT COALESCE((validation ->> 'valid')::BOOLEAN, false) THEN
    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      target_canvas_id,
      target_version,
      result,
      error_code,
      error_message,
      details
    ) VALUES (
      'rollback',
      active_record.id,
      active_record.version,
      target_record.id,
      target_record.version,
      'failure',
      'MAP_LAYOUT_INVALID',
      'The rollback target no longer satisfies activation validation.',
      jsonb_build_object('validation', validation)
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'rollback',
      'error', jsonb_build_object(
        'code', 'MAP_LAYOUT_INVALID',
        'message', 'The rollback target no longer satisfies activation validation.'
      ),
      'validation', validation
    );
  END IF;

  BEGIN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('campnavi.map_canvas.publish', 0)
    );

    UPDATE public.map_canvases SET is_active = false WHERE is_active;
    UPDATE public.map_canvases
    SET is_active = true
    WHERE id = target_record.id;

    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      target_canvas_id,
      target_version,
      result,
      details
    ) VALUES (
      'rollback',
      active_record.id,
      active_record.version,
      target_record.id,
      target_record.version,
      'success',
      jsonb_build_object('validation_summary', validation -> 'summary')
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', true,
      'action', 'rollback',
      'canvas_id', target_record.id,
      'version', target_record.version,
      'status', 'published',
      'is_active', true,
      'source_canvas_id', active_record.id,
      'source_version', active_record.version,
      'validation', validation
    );
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS failure_state = RETURNED_SQLSTATE;

    INSERT INTO public.map_publication_audit (
      action,
      source_canvas_id,
      source_version,
      target_canvas_id,
      target_version,
      result,
      error_code,
      error_message,
      details
    ) VALUES (
      'rollback',
      active_record.id,
      active_record.version,
      target_record.id,
      target_record.version,
      'failure',
      'MAP_ROLLBACK_FAILED',
      'The rollback failed; the current active version was preserved.',
      jsonb_build_object('sqlstate', failure_state)
    );

    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.map-publication-operation',
      'ok', false,
      'action', 'rollback',
      'error', jsonb_build_object(
        'code', 'MAP_ROLLBACK_FAILED',
        'message', 'The rollback failed; the current active version was preserved.'
      )
    );
  END;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_map_publication_history_v1(
  p_limit INTEGER DEFAULT 100
)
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
      DETAIL = 'Administrator access is required to inspect publication history.';
  END IF;

  IF p_limit NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'INVALID_HISTORY_LIMIT',
      DETAIL = 'History limit must be between 1 and 500.';
  END IF;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.map-publication-history',
    'versions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', c.id,
        'version', c.version,
        'name', c.name,
        'status', c.status,
        'is_active', c.is_active,
        'source_canvas_id', c.source_canvas_id,
        'created_by', c.created_by,
        'created_at', c.created_at,
        'validated_at', c.validated_at,
        'published_by', c.published_by,
        'published_at', c.published_at,
        'validation', c.validation_report,
        'counts', jsonb_build_object(
          'locations', (
            SELECT count(*) FROM public.locations AS l WHERE l.canvas_id = c.id
          ),
          'pathways', (
            SELECT count(*) FROM public.pathways AS p WHERE p.canvas_id = c.id
          ),
          'facility_buildings', (
            SELECT count(*) FROM public.facility_buildings AS b WHERE b.canvas_id = c.id
          ),
          'restricted_zones', (
            SELECT count(*) FROM public.restricted_zones AS z WHERE z.canvas_id = c.id
          )
        )
      ) ORDER BY c.version DESC)
      FROM (
        SELECT *
        FROM public.map_canvases
        ORDER BY version DESC
        LIMIT p_limit
      ) AS c
    ), '[]'::JSONB),
    'audit', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', a.id,
        'action', a.action,
        'actor_id', a.actor_id,
        'source_canvas_id', a.source_canvas_id,
        'source_version', a.source_version,
        'target_canvas_id', a.target_canvas_id,
        'target_version', a.target_version,
        'result', a.result,
        'error_code', a.error_code,
        'error_message', a.error_message,
        'details', a.details,
        'created_at', a.created_at
      ) ORDER BY a.created_at DESC, a.id DESC)
      FROM (
        SELECT *
        FROM public.map_publication_audit
        ORDER BY created_at DESC, id DESC
        LIMIT p_limit
      ) AS a
    ), '[]'::JSONB)
  );
END;
$$;

-- Compatibility publisher: the current admin UI still calls this function.
-- It now performs create-draft + validate + topology + publish + activation in
-- one outer transaction and retains its original success fields.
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
  draft_result JSONB;
  publish_result JSONB;
  failure_code TEXT;
  failure_message TEXT;
BEGIN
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

  draft_result := public.create_map_draft_v1(
    p_name,
    p_storage_path,
    p_original_filename,
    p_mime_type,
    p_south_west_lat,
    p_south_west_lng,
    p_north_east_lat,
    p_north_east_lng,
    p_locations,
    p_pathways,
    p_restricted_zones,
    p_facility_buildings,
    (
      SELECT id
      FROM public.map_canvases
      WHERE is_active
      ORDER BY version DESC
      LIMIT 1
    )
  );

  IF NOT COALESCE((draft_result ->> 'ok')::BOOLEAN, false) THEN
    failure_code := COALESCE(
      draft_result #>> '{error,code}',
      'DRAFT_CREATE_FAILED'
    );
    failure_message := COALESCE(
      draft_result #>> '{error,message}',
      'The map draft could not be created.'
    );
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = failure_code,
      DETAIL = failure_message;
  END IF;

  publish_result := public.publish_map_draft_v1(
    (draft_result ->> 'canvas_id')::UUID,
    true
  );

  IF NOT COALESCE((publish_result ->> 'ok')::BOOLEAN, false) THEN
    failure_code := COALESCE(
      publish_result #>> '{error,code}',
      'MAP_PUBLISH_FAILED'
    );
    failure_message := COALESCE(
      publish_result #>> '{error,message}',
      'The map draft could not be published.'
    );
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = failure_code,
      DETAIL = failure_message;
  END IF;

  RETURN jsonb_build_object(
    'canvas_id', draft_result -> 'canvas_id',
    'version', draft_result -> 'version',
    'locations', draft_result -> 'locations',
    'pathways', draft_result -> 'pathways',
    'facility_buildings', draft_result -> 'facility_buildings',
    'restricted_zones', draft_result -> 'restricted_zones',
    'status', 'published',
    'is_active', true,
    'validation', publish_result -> 'validation'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.activate_map_canvas(p_canvas_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  operation_result JSONB;
BEGIN
  operation_result := public.activate_map_canvas_v1(p_canvas_id);

  IF NOT COALESCE((operation_result ->> 'ok')::BOOLEAN, false) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = COALESCE(
        operation_result #>> '{error,code}',
        'MAP_ACTIVATION_FAILED'
      ),
      DETAIL = COALESCE(
        operation_result #>> '{error,message}',
        'The map version could not be activated.'
      );
  END IF;

  RETURN jsonb_build_object(
    'canvas_id', operation_result -> 'canvas_id',
    'version', operation_result -> 'version',
    'status', operation_result -> 'status',
    'is_active', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validate_map_layout(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  JSONB,
  JSONB,
  JSONB,
  JSONB,
  DOUBLE PRECISION,
  DOUBLE PRECISION
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_map_layout(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  JSONB,
  JSONB,
  JSONB,
  JSONB,
  DOUBLE PRECISION,
  DOUBLE PRECISION
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.validate_map_version(
  UUID, DOUBLE PRECISION, DOUBLE PRECISION
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_map_version(
  UUID, DOUBLE PRECISION, DOUBLE PRECISION
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.create_map_draft_v1(
  TEXT, TEXT, TEXT, TEXT,
  DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION,
  JSONB, JSONB, JSONB, JSONB, UUID
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_map_draft_v1(
  TEXT, TEXT, TEXT, TEXT,
  DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION,
  JSONB, JSONB, JSONB, JSONB, UUID
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.publish_map_draft_v1(UUID, BOOLEAN)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_map_draft_v1(UUID, BOOLEAN)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.activate_map_canvas_v1(UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_map_canvas_v1(UUID)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.rollback_map_canvas_v1(UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rollback_map_canvas_v1(UUID)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_map_publication_history_v1(INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_map_publication_history_v1(INTEGER)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.publish_map_layout(
  TEXT, TEXT, TEXT, TEXT,
  DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION,
  JSONB, JSONB, JSONB, JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_map_layout(
  TEXT, TEXT, TEXT, TEXT,
  DOUBLE PRECISION, DOUBLE PRECISION,
  DOUBLE PRECISION, DOUBLE PRECISION,
  JSONB, JSONB, JSONB, JSONB
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.activate_map_canvas(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_map_canvas(UUID)
  TO authenticated, service_role;

COMMENT ON TABLE public.map_publication_audit IS
  'Append-only administrator action trail for map publish, activate, and rollback results.';
COMMENT ON COLUMN public.map_canvases.status IS
  'Immutable version lifecycle: draft or published. Only published versions may be active.';
COMMENT ON COLUMN public.map_canvases.source_canvas_id IS
  'Optional version from which this immutable draft snapshot was derived.';
COMMENT ON FUNCTION public.validate_map_layout(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  JSONB,
  JSONB,
  JSONB,
  JSONB,
  DOUBLE PRECISION,
  DOUBLE PRECISION
) IS
  'Cycle 4 preflight validator. Returns feature-addressable issues and never exposes data to civilian roles.';
COMMENT ON FUNCTION public.publish_map_draft_v1(UUID, BOOLEAN) IS
  'Publishes a validated draft atomically. Expected failures return an audited operation envelope.';
COMMENT ON FUNCTION public.rollback_map_canvas_v1(UUID) IS
  'Activates an older validated published version and records source/target versions in the audit trail.';

-- ============================================================================
-- Cycle 5 final-state additions: GPS-safe, version-aware routing
-- ============================================================================
-- Cycle 5: GPS-safe, version-aware routing and publish-time topology checks.

-- Keep the Cycle 4 validator as an internal implementation detail, then wrap
-- it with the Cycle 5 intersection checks without changing the public RPC
-- signature consumed by the administrator application.
DO $$
BEGIN
  IF pg_catalog.to_regprocedure(
    'private.validate_map_layout_cycle4(double precision,double precision,double precision,double precision,jsonb,jsonb,jsonb,jsonb,double precision,double precision)'
  ) IS NULL THEN
    EXECUTE $ddl$
      ALTER FUNCTION public.validate_map_layout(
        DOUBLE PRECISION,
        DOUBLE PRECISION,
        DOUBLE PRECISION,
        DOUBLE PRECISION,
        JSONB,
        JSONB,
        JSONB,
        JSONB,
        DOUBLE PRECISION,
        DOUBLE PRECISION
      ) SET SCHEMA private
    $ddl$;

    EXECUTE $ddl$
      ALTER FUNCTION private.validate_map_layout(
        DOUBLE PRECISION,
        DOUBLE PRECISION,
        DOUBLE PRECISION,
        DOUBLE PRECISION,
        JSONB,
        JSONB,
        JSONB,
        JSONB,
        DOUBLE PRECISION,
        DOUBLE PRECISION
      ) RENAME TO validate_map_layout_cycle4
    $ddl$;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION private.validate_map_layout_cycle4(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  JSONB,
  JSONB,
  JSONB,
  JSONB,
  DOUBLE PRECISION,
  DOUBLE PRECISION
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION private.cycle5_path_intersection_issues(
  p_pathways JSONB,
  p_endpoint_tolerance_m DOUBLE PRECISION
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  issues JSONB := '[]'::JSONB;
  input_feature JSONB;
  feature_position BIGINT;
  feature_id TEXT;
  parsed_geom extensions.geometry;
  intersection_record RECORD;
BEGIN
  IF jsonb_typeof(p_pathways) IS DISTINCT FROM 'array'
     OR p_endpoint_tolerance_m IS NULL
     OR p_endpoint_tolerance_m NOT BETWEEN 0.1 AND 10 THEN
    RETURN issues;
  END IF;

  DROP TABLE IF EXISTS pg_temp.campnavi_cycle5_intersection_edges;
  CREATE TEMP TABLE campnavi_cycle5_intersection_edges (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    feature_id TEXT NOT NULL,
    geom extensions.geometry(LineString, 4326) NOT NULL
  ) ON COMMIT DROP;

  FOR input_feature, feature_position IN
    SELECT item.feature, item.position
    FROM jsonb_array_elements(p_pathways)
      WITH ORDINALITY AS item(feature, position)
  LOOP
    feature_id := COALESCE(
      NULLIF(input_feature ->> 'id', ''),
      NULLIF(input_feature #>> '{properties,id}', ''),
      NULLIF(input_feature #>> '{properties,code}', ''),
      pg_catalog.format('pathway:%s', feature_position)
    );

    BEGIN
      parsed_geom := extensions.ST_SetSRID(
        extensions.ST_Force2D(
          extensions.ST_GeomFromGeoJSON((input_feature -> 'geometry')::TEXT)
        ),
        4326
      );
    EXCEPTION WHEN OTHERS THEN
      CONTINUE;
    END;

    IF extensions.ST_GeometryType(parsed_geom) = 'ST_LineString'
       AND extensions.ST_IsValid(parsed_geom)
       AND extensions.ST_NPoints(parsed_geom) >= 2 THEN
      INSERT INTO pg_temp.campnavi_cycle5_intersection_edges (
        feature_id,
        geom
      ) VALUES (
        feature_id,
        parsed_geom::extensions.geometry(LineString, 4326)
      );
    END IF;
  END LOOP;

  FOR intersection_record IN
    SELECT edge.feature_id
    FROM pg_temp.campnavi_cycle5_intersection_edges AS edge
    WHERE NOT extensions.ST_IsSimple(edge.geom)
  LOOP
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'PATH_SELF_INTERSECTION_REQUIRES_SPLIT',
      'severity', 'error',
      'feature_kind', 'pathway',
      'feature_id', intersection_record.feature_id,
      'message', 'A self-intersecting path must be split into simple path segments before publication.',
      'details', jsonb_build_object(
        'endpoint_tolerance_m', p_endpoint_tolerance_m
      )
    ));
  END LOOP;

  FOR intersection_record IN
    SELECT
      first_edge.feature_id,
      second_edge.feature_id AS peer_feature_id,
      intersection_geom.geom
    FROM pg_temp.campnavi_cycle5_intersection_edges AS first_edge
    JOIN pg_temp.campnavi_cycle5_intersection_edges AS second_edge
      ON second_edge.id > first_edge.id
     AND extensions.ST_Intersects(first_edge.geom, second_edge.geom)
    CROSS JOIN LATERAL (
      SELECT extensions.ST_Intersection(
        first_edge.geom,
        second_edge.geom
      ) AS geom
    ) AS intersection_geom
    WHERE extensions.ST_Dimension(intersection_geom.geom) > 0
       OR NOT (
         extensions.ST_DWithin(
           extensions.ST_StartPoint(first_edge.geom)::extensions.geography,
           extensions.ST_StartPoint(second_edge.geom)::extensions.geography,
           p_endpoint_tolerance_m
         )
         OR extensions.ST_DWithin(
           extensions.ST_StartPoint(first_edge.geom)::extensions.geography,
           extensions.ST_EndPoint(second_edge.geom)::extensions.geography,
           p_endpoint_tolerance_m
         )
         OR extensions.ST_DWithin(
           extensions.ST_EndPoint(first_edge.geom)::extensions.geography,
           extensions.ST_StartPoint(second_edge.geom)::extensions.geography,
           p_endpoint_tolerance_m
         )
         OR extensions.ST_DWithin(
           extensions.ST_EndPoint(first_edge.geom)::extensions.geography,
           extensions.ST_EndPoint(second_edge.geom)::extensions.geography,
           p_endpoint_tolerance_m
         )
       )
       OR EXISTS (
         SELECT 1
         FROM extensions.ST_DumpPoints(intersection_geom.geom) AS dumped
         WHERE NOT (
           (
             extensions.ST_DWithin(
               dumped.geom::extensions.geography,
               extensions.ST_StartPoint(first_edge.geom)::extensions.geography,
               p_endpoint_tolerance_m
             )
             OR extensions.ST_DWithin(
               dumped.geom::extensions.geography,
               extensions.ST_EndPoint(first_edge.geom)::extensions.geography,
               p_endpoint_tolerance_m
             )
           )
           AND (
             extensions.ST_DWithin(
               dumped.geom::extensions.geography,
               extensions.ST_StartPoint(second_edge.geom)::extensions.geography,
               p_endpoint_tolerance_m
             )
             OR extensions.ST_DWithin(
               dumped.geom::extensions.geography,
               extensions.ST_EndPoint(second_edge.geom)::extensions.geography,
               p_endpoint_tolerance_m
             )
           )
         )
       )
  LOOP
    issues := issues || jsonb_build_array(jsonb_build_object(
      'code', 'PATH_INTERSECTION_REQUIRES_SPLIT',
      'severity', 'error',
      'feature_kind', 'pathway',
      'feature_id', intersection_record.feature_id,
      'message', 'Intersecting paths must share authored endpoints before publication.',
      'details', jsonb_build_object(
        'peer_feature_id', intersection_record.peer_feature_id,
        'intersection', extensions.ST_AsGeoJSON(intersection_record.geom)::JSONB,
        'endpoint_tolerance_m', p_endpoint_tolerance_m
      )
    ));
  END LOOP;

  RETURN issues;
END;
$$;

REVOKE ALL ON FUNCTION private.cycle5_path_intersection_issues(
  JSONB, DOUBLE PRECISION
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.validate_map_layout(
  p_south_west_lat DOUBLE PRECISION,
  p_south_west_lng DOUBLE PRECISION,
  p_north_east_lat DOUBLE PRECISION,
  p_north_east_lng DOUBLE PRECISION,
  p_locations JSONB DEFAULT '[]'::JSONB,
  p_pathways JSONB DEFAULT '[]'::JSONB,
  p_restricted_zones JSONB DEFAULT '[]'::JSONB,
  p_facility_buildings JSONB DEFAULT '[]'::JSONB,
  p_min_path_length_m DOUBLE PRECISION DEFAULT 1.0,
  p_endpoint_tolerance_m DOUBLE PRECISION DEFAULT 1.5
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  base_report JSONB;
  extra_issues JSONB;
  merged_issues JSONB;
  error_count BIGINT;
  warning_count BIGINT;
BEGIN
  IF COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '') <> 'admin'
     AND COALESCE((SELECT auth.jwt()) ->> 'role', '') <> 'service_role'
     AND NOT (
       session_user IN ('postgres', 'supabase_admin', 'service_role')
       AND COALESCE((SELECT auth.jwt()), '{}'::JSONB) = '{}'::JSONB
     ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'ADMIN_REQUIRED',
      DETAIL = 'Administrator access is required to validate a map layout.';
  END IF;

  base_report := private.validate_map_layout_cycle4(
    p_south_west_lat,
    p_south_west_lng,
    p_north_east_lat,
    p_north_east_lng,
    p_locations,
    p_pathways,
    p_restricted_zones,
    p_facility_buildings,
    p_min_path_length_m,
    p_endpoint_tolerance_m
  );

  extra_issues := private.cycle5_path_intersection_issues(
    p_pathways,
    p_endpoint_tolerance_m
  );
  merged_issues := COALESCE(base_report -> 'issues', '[]'::JSONB)
    || COALESCE(extra_issues, '[]'::JSONB);

  SELECT
    count(*) FILTER (WHERE issue ->> 'severity' = 'error'),
    count(*) FILTER (WHERE issue ->> 'severity' = 'warning')
  INTO error_count, warning_count
  FROM jsonb_array_elements(merged_issues) AS item(issue);

  RETURN base_report || jsonb_build_object(
    'valid', error_count = 0,
    'summary', jsonb_build_object(
      'errors', error_count,
      'warnings', warning_count
    ),
    'issues', merged_issues
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.cycle5_route_segment(
  p_geom extensions.geometry,
  p_from_fraction DOUBLE PRECISION,
  p_to_fraction DOUBLE PRECISION
)
RETURNS extensions.geometry
LANGUAGE sql
IMMUTABLE
STRICT
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN abs(p_from_fraction - p_to_fraction) < 0.000000000001 THEN
      extensions.ST_MakeLine(
        extensions.ST_LineInterpolatePoint(p_geom, p_from_fraction),
        extensions.ST_LineInterpolatePoint(p_geom, p_from_fraction)
      )
    WHEN p_from_fraction < p_to_fraction THEN
      extensions.ST_LineSubstring(p_geom, p_from_fraction, p_to_fraction)
    ELSE
      extensions.ST_Reverse(
        extensions.ST_LineSubstring(p_geom, p_to_fraction, p_from_fraction)
      )
  END;
$$;

REVOKE ALL ON FUNCTION private.cycle5_route_segment(
  extensions.geometry, DOUBLE PRECISION, DOUBLE PRECISION
) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.calculate_safe_route_v2(
  start_lat DOUBLE PRECISION,
  start_lng DOUBLE PRECISION,
  dest_lat DOUBLE PRECISION,
  dest_lng DOUBLE PRECISION,
  p_max_snap_distance_m DOUBLE PRECISION DEFAULT 50.0,
  p_expected_map_version BIGINT DEFAULT NULL,
  p_request_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = extensions, pg_temp
AS $$
DECLARE
  active_canvas RECORD;
  start_point extensions.geometry(Point, 4326);
  dest_point extensions.geometry(Point, 4326);
  nearest_start_distance_m DOUBLE PRECISION;
  nearest_dest_distance_m DOUBLE PRECISION;
  start_nodes BIGINT[];
  dest_nodes BIGINT[];
  edge_sql TEXT;
  selected_route_type TEXT;
  selected_start_edge_candidate_id BIGINT;
  selected_dest_edge_candidate_id BIGINT;
  selected_start_vertex_candidate_id BIGINT;
  selected_dest_vertex_candidate_id BIGINT;
  selected_start_node BIGINT;
  selected_dest_node BIGINT;
  selected_route_length_m DOUBLE PRECISION;
  selected_total_length_m DOUBLE PRECISION;
  selected_start_snap extensions.geometry(Point, 4326);
  selected_dest_snap extensions.geometry(Point, 4326);
  selected_start_snap_distance_m DOUBLE PRECISION;
  selected_dest_snap_distance_m DOUBLE PRECISION;
  selected_start_edge_id BIGINT;
  selected_dest_edge_id BIGINT;
  selected_start_fraction DOUBLE PRECISION;
  selected_dest_fraction DOUBLE PRECISION;
  selected_start_partial extensions.geometry;
  selected_dest_partial extensions.geometry;
  graph_geom extensions.geometry;
  route_geom extensions.geometry;
  route_nodes JSONB := '[]'::JSONB;
  reason_code TEXT;
BEGIN
  IF start_lat IS NULL
     OR start_lng IS NULL
     OR dest_lat IS NULL
     OR dest_lng IS NULL
     OR start_lat NOT BETWEEN -90 AND 90
     OR dest_lat NOT BETWEEN -90 AND 90
     OR start_lng NOT BETWEEN -180 AND 180
     OR dest_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'INVALID_ROUTE_COORDINATES',
      DETAIL = 'Route coordinates must be finite WGS84 latitude/longitude values.';
  END IF;

  IF p_max_snap_distance_m IS NULL
     OR p_max_snap_distance_m NOT BETWEEN 1 AND 250 THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'INVALID_SNAP_DISTANCE',
      DETAIL = 'Maximum snap distance must be between 1 and 250 meters.';
  END IF;

  IF p_request_id IS NOT NULL
     AND (length(btrim(p_request_id)) = 0 OR length(p_request_id) > 128) THEN
    RAISE EXCEPTION USING
      ERRCODE = '22023',
      MESSAGE = 'INVALID_REQUEST_ID',
      DETAIL = 'A route request ID must contain between 1 and 128 characters.';
  END IF;

  SELECT
    c.id,
    c.version,
    c.published_at,
    c.south_west_lat,
    c.south_west_lng,
    c.north_east_lat,
    c.north_east_lng
  INTO active_canvas
  FROM public.map_canvases AS c
  WHERE c.is_active
    AND c.status = 'published'
  ORDER BY c.version DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_ACTIVE_MAP',
      DETAIL = 'No published map is currently active.';
  END IF;

  IF p_expected_map_version IS NOT NULL
     AND p_expected_map_version <> active_canvas.version THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'MAP_VERSION_CHANGED',
      DETAIL = pg_catalog.format(
        'Expected map version %s, but active version %s is now authoritative.',
        p_expected_map_version,
        active_canvas.version
      );
  END IF;

  IF start_lat NOT BETWEEN active_canvas.south_west_lat AND active_canvas.north_east_lat
     OR start_lng NOT BETWEEN active_canvas.south_west_lng AND active_canvas.north_east_lng
     OR dest_lat NOT BETWEEN active_canvas.south_west_lat AND active_canvas.north_east_lat
     OR dest_lng NOT BETWEEN active_canvas.south_west_lng AND active_canvas.north_east_lng THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'OUTSIDE_ACTIVE_MAP',
      DETAIL = 'Both route endpoints must be inside or on the active map boundary.';
  END IF;

  start_point := extensions.ST_SetSRID(
    extensions.ST_MakePoint(start_lng, start_lat),
    4326
  );
  dest_point := extensions.ST_SetSRID(
    extensions.ST_MakePoint(dest_lng, dest_lat),
    4326
  );

  IF NOT EXISTS (
    SELECT 1
    FROM public.pathways AS p
    WHERE p.canvas_id = active_canvas.id
      AND p.source IS NOT NULL
      AND p.target IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.restricted_zones AS zone
        WHERE zone.canvas_id = active_canvas.id
          AND zone.is_active
          AND extensions.ST_Intersects(p.geom, zone.geom)
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_USABLE_NETWORK',
      DETAIL = 'The active map has no usable pathway network.';
  END IF;

  DROP TABLE IF EXISTS pg_temp.campnavi_cycle5_start_edges;
  DROP TABLE IF EXISTS pg_temp.campnavi_cycle5_dest_edges;
  DROP TABLE IF EXISTS pg_temp.campnavi_cycle5_start_vertices;
  DROP TABLE IF EXISTS pg_temp.campnavi_cycle5_dest_vertices;

  CREATE TEMP TABLE campnavi_cycle5_start_edges (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    edge_id BIGINT NOT NULL,
    source BIGINT NOT NULL,
    target BIGINT NOT NULL,
    length_m DOUBLE PRECISION NOT NULL,
    geom extensions.geometry(LineString, 4326) NOT NULL,
    snap_geom extensions.geometry(Point, 4326) NOT NULL,
    fraction DOUBLE PRECISION NOT NULL,
    snap_distance_m DOUBLE PRECISION NOT NULL
  ) ON COMMIT DROP;

  CREATE TEMP TABLE campnavi_cycle5_dest_edges (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    edge_id BIGINT NOT NULL,
    source BIGINT NOT NULL,
    target BIGINT NOT NULL,
    length_m DOUBLE PRECISION NOT NULL,
    geom extensions.geometry(LineString, 4326) NOT NULL,
    snap_geom extensions.geometry(Point, 4326) NOT NULL,
    fraction DOUBLE PRECISION NOT NULL,
    snap_distance_m DOUBLE PRECISION NOT NULL
  ) ON COMMIT DROP;

  WITH safe_edges AS (
    SELECT p.*
    FROM public.pathways AS p
    WHERE p.canvas_id = active_canvas.id
      AND p.source IS NOT NULL
      AND p.target IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.restricted_zones AS zone
        WHERE zone.canvas_id = active_canvas.id
          AND zone.is_active
          AND extensions.ST_Intersects(p.geom, zone.geom)
      )
  ), snapped AS (
    SELECT
      edge.*,
      extensions.ST_ClosestPoint(edge.geom, start_point)::extensions.geometry(Point, 4326)
        AS snap_geom
    FROM safe_edges AS edge
  ), measured AS (
    SELECT
      snapped.*,
      extensions.ST_LineLocatePoint(snapped.geom, snapped.snap_geom) AS fraction,
      extensions.ST_Distance(
        start_point::extensions.geography,
        snapped.snap_geom::extensions.geography
      ) AS snap_distance_m,
      extensions.ST_MakeLine(start_point, snapped.snap_geom) AS connector
    FROM snapped
  )
  INSERT INTO pg_temp.campnavi_cycle5_start_edges (
    edge_id,
    source,
    target,
    length_m,
    geom,
    snap_geom,
    fraction,
    snap_distance_m
  )
  SELECT
    measured.id,
    measured.source,
    measured.target,
    measured.length_m,
    measured.geom,
    measured.snap_geom,
    measured.fraction,
    measured.snap_distance_m
  FROM measured
  WHERE measured.snap_distance_m <= p_max_snap_distance_m
    AND NOT EXISTS (
      SELECT 1
      FROM public.restricted_zones AS zone
      WHERE zone.canvas_id = active_canvas.id
        AND zone.is_active
        AND extensions.ST_Intersects(measured.connector, zone.geom)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.facility_buildings AS building
      WHERE building.canvas_id = active_canvas.id
        AND (
          extensions.ST_Contains(building.geom, start_point)
          OR extensions.ST_Contains(building.geom, measured.snap_geom)
          OR extensions.ST_Relate(
            measured.connector,
            building.geom,
            'T********'
          )
        )
    )
  ORDER BY measured.geom OPERATOR(extensions.<->) start_point, measured.id;

  WITH safe_edges AS (
    SELECT p.*
    FROM public.pathways AS p
    WHERE p.canvas_id = active_canvas.id
      AND p.source IS NOT NULL
      AND p.target IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.restricted_zones AS zone
        WHERE zone.canvas_id = active_canvas.id
          AND zone.is_active
          AND extensions.ST_Intersects(p.geom, zone.geom)
      )
  ), snapped AS (
    SELECT
      edge.*,
      extensions.ST_ClosestPoint(edge.geom, dest_point)::extensions.geometry(Point, 4326)
        AS snap_geom
    FROM safe_edges AS edge
  ), measured AS (
    SELECT
      snapped.*,
      extensions.ST_LineLocatePoint(snapped.geom, snapped.snap_geom) AS fraction,
      extensions.ST_Distance(
        dest_point::extensions.geography,
        snapped.snap_geom::extensions.geography
      ) AS snap_distance_m,
      extensions.ST_MakeLine(dest_point, snapped.snap_geom) AS connector
    FROM snapped
  )
  INSERT INTO pg_temp.campnavi_cycle5_dest_edges (
    edge_id,
    source,
    target,
    length_m,
    geom,
    snap_geom,
    fraction,
    snap_distance_m
  )
  SELECT
    measured.id,
    measured.source,
    measured.target,
    measured.length_m,
    measured.geom,
    measured.snap_geom,
    measured.fraction,
    measured.snap_distance_m
  FROM measured
  WHERE measured.snap_distance_m <= p_max_snap_distance_m
    AND NOT EXISTS (
      SELECT 1
      FROM public.restricted_zones AS zone
      WHERE zone.canvas_id = active_canvas.id
        AND zone.is_active
        AND extensions.ST_Intersects(measured.connector, zone.geom)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.facility_buildings AS building
      WHERE building.canvas_id = active_canvas.id
        AND (
          extensions.ST_Contains(building.geom, dest_point)
          OR extensions.ST_Contains(building.geom, measured.snap_geom)
          OR extensions.ST_Relate(
            measured.connector,
            building.geom,
            'T********'
          )
        )
    )
  ORDER BY measured.geom OPERATOR(extensions.<->) dest_point, measured.id;

  IF NOT EXISTS (SELECT 1 FROM pg_temp.campnavi_cycle5_start_edges) THEN
    SELECT min(extensions.ST_Distance(
      start_point::extensions.geography,
      extensions.ST_ClosestPoint(p.geom, start_point)::extensions.geography
    ))
    INTO nearest_start_distance_m
    FROM public.pathways AS p
    WHERE p.canvas_id = active_canvas.id
      AND p.source IS NOT NULL
      AND p.target IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.restricted_zones AS zone
        WHERE zone.canvas_id = active_canvas.id
          AND zone.is_active
          AND extensions.ST_Intersects(p.geom, zone.geom)
      );

    IF nearest_start_distance_m IS NULL
       OR nearest_start_distance_m > p_max_snap_distance_m THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'SNAP_TOO_FAR',
        DETAIL = pg_catalog.format(
          'Start is %s meters from the nearest safe path; the limit is %s meters.',
          pg_catalog.round(COALESCE(nearest_start_distance_m, -1)::NUMERIC, 2),
          pg_catalog.round(p_max_snap_distance_m::NUMERIC, 2)
        );
    END IF;

    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_SAFE_SNAP',
      DETAIL = 'The start connector would cross a wall or restricted zone.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_temp.campnavi_cycle5_dest_edges) THEN
    SELECT min(extensions.ST_Distance(
      dest_point::extensions.geography,
      extensions.ST_ClosestPoint(p.geom, dest_point)::extensions.geography
    ))
    INTO nearest_dest_distance_m
    FROM public.pathways AS p
    WHERE p.canvas_id = active_canvas.id
      AND p.source IS NOT NULL
      AND p.target IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM public.restricted_zones AS zone
        WHERE zone.canvas_id = active_canvas.id
          AND zone.is_active
          AND extensions.ST_Intersects(p.geom, zone.geom)
      );

    IF nearest_dest_distance_m IS NULL
       OR nearest_dest_distance_m > p_max_snap_distance_m THEN
      RAISE EXCEPTION USING
        ERRCODE = 'P0001',
        MESSAGE = 'SNAP_TOO_FAR',
        DETAIL = pg_catalog.format(
          'Destination is %s meters from the nearest safe path; the limit is %s meters.',
          pg_catalog.round(COALESCE(nearest_dest_distance_m, -1)::NUMERIC, 2),
          pg_catalog.round(p_max_snap_distance_m::NUMERIC, 2)
        );
    END IF;

    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_SAFE_SNAP',
      DETAIL = 'The destination connector would cross a wall or restricted zone.';
  END IF;

  CREATE TEMP TABLE campnavi_cycle5_start_vertices (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    edge_candidate_id BIGINT NOT NULL,
    node_id BIGINT NOT NULL,
    offset_m DOUBLE PRECISION NOT NULL,
    partial_geom extensions.geometry(LineString, 4326) NOT NULL
  ) ON COMMIT DROP;

  CREATE TEMP TABLE campnavi_cycle5_dest_vertices (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    edge_candidate_id BIGINT NOT NULL,
    node_id BIGINT NOT NULL,
    offset_m DOUBLE PRECISION NOT NULL,
    partial_geom extensions.geometry(LineString, 4326) NOT NULL
  ) ON COMMIT DROP;

  INSERT INTO pg_temp.campnavi_cycle5_start_vertices (
    edge_candidate_id,
    node_id,
    offset_m,
    partial_geom
  )
  SELECT
    edge.id,
    edge.source,
    edge.length_m * edge.fraction,
    private.cycle5_route_segment(edge.geom, edge.fraction, 0)
      ::extensions.geometry(LineString, 4326)
  FROM pg_temp.campnavi_cycle5_start_edges AS edge
  UNION ALL
  SELECT
    edge.id,
    edge.target,
    edge.length_m * (1 - edge.fraction),
    private.cycle5_route_segment(edge.geom, edge.fraction, 1)
      ::extensions.geometry(LineString, 4326)
  FROM pg_temp.campnavi_cycle5_start_edges AS edge;

  INSERT INTO pg_temp.campnavi_cycle5_dest_vertices (
    edge_candidate_id,
    node_id,
    offset_m,
    partial_geom
  )
  SELECT
    edge.id,
    edge.source,
    edge.length_m * edge.fraction,
    private.cycle5_route_segment(edge.geom, 0, edge.fraction)
      ::extensions.geometry(LineString, 4326)
  FROM pg_temp.campnavi_cycle5_dest_edges AS edge
  UNION ALL
  SELECT
    edge.id,
    edge.target,
    edge.length_m * (1 - edge.fraction),
    private.cycle5_route_segment(edge.geom, 1, edge.fraction)
      ::extensions.geometry(LineString, 4326)
  FROM pg_temp.campnavi_cycle5_dest_edges AS edge;

  SELECT array_agg(DISTINCT vertex.node_id ORDER BY vertex.node_id)
  INTO start_nodes
  FROM pg_temp.campnavi_cycle5_start_vertices AS vertex;

  SELECT array_agg(DISTINCT vertex.node_id ORDER BY vertex.node_id)
  INTO dest_nodes
  FROM pg_temp.campnavi_cycle5_dest_vertices AS vertex;

  edge_sql := pg_catalog.format(
    'SELECT p.id, p.source, p.target, '
    'p.length_m::double precision AS cost, '
    'p.length_m::double precision AS reverse_cost '
    'FROM public.pathways p '
    'WHERE p.canvas_id = %L::uuid '
    'AND p.source IS NOT NULL AND p.target IS NOT NULL '
    'AND NOT EXISTS ('
      'SELECT 1 FROM public.restricted_zones zone '
      'WHERE zone.canvas_id = p.canvas_id AND zone.is_active '
      'AND extensions.ST_Intersects(p.geom, zone.geom)'
    ')',
    active_canvas.id
  );

  WITH graph_costs AS (
    SELECT
      cost.start_vid,
      cost.end_vid,
      cost.agg_cost
    FROM extensions.pgr_dijkstraCost(
      edge_sql,
      start_nodes,
      dest_nodes,
      false
    ) AS cost
    UNION
    SELECT
      start_vertex.node_id,
      dest_vertex.node_id,
      0::DOUBLE PRECISION
    FROM pg_temp.campnavi_cycle5_start_vertices AS start_vertex
    JOIN pg_temp.campnavi_cycle5_dest_vertices AS dest_vertex
      ON dest_vertex.node_id = start_vertex.node_id
  ), graph_options AS (
    SELECT
      'graph'::TEXT AS route_type,
      start_edge.id AS start_edge_candidate_id,
      dest_edge.id AS dest_edge_candidate_id,
      start_vertex.id AS start_vertex_candidate_id,
      dest_vertex.id AS dest_vertex_candidate_id,
      start_vertex.node_id AS start_node,
      dest_vertex.node_id AS dest_node,
      start_vertex.offset_m + cost.agg_cost + dest_vertex.offset_m
        AS route_length_m,
      start_edge.snap_distance_m
        + start_vertex.offset_m
        + cost.agg_cost
        + dest_vertex.offset_m
        + dest_edge.snap_distance_m AS total_length_m
    FROM graph_costs AS cost
    JOIN pg_temp.campnavi_cycle5_start_vertices AS start_vertex
      ON start_vertex.node_id = cost.start_vid
    JOIN pg_temp.campnavi_cycle5_dest_vertices AS dest_vertex
      ON dest_vertex.node_id = cost.end_vid
    JOIN pg_temp.campnavi_cycle5_start_edges AS start_edge
      ON start_edge.id = start_vertex.edge_candidate_id
    JOIN pg_temp.campnavi_cycle5_dest_edges AS dest_edge
      ON dest_edge.id = dest_vertex.edge_candidate_id
  ), direct_options AS (
    SELECT
      'direct'::TEXT AS route_type,
      start_edge.id AS start_edge_candidate_id,
      dest_edge.id AS dest_edge_candidate_id,
      NULL::BIGINT AS start_vertex_candidate_id,
      NULL::BIGINT AS dest_vertex_candidate_id,
      NULL::BIGINT AS start_node,
      NULL::BIGINT AS dest_node,
      abs(start_edge.fraction - dest_edge.fraction) * start_edge.length_m
        AS route_length_m,
      start_edge.snap_distance_m
        + abs(start_edge.fraction - dest_edge.fraction) * start_edge.length_m
        + dest_edge.snap_distance_m AS total_length_m
    FROM pg_temp.campnavi_cycle5_start_edges AS start_edge
    JOIN pg_temp.campnavi_cycle5_dest_edges AS dest_edge
      ON dest_edge.edge_id = start_edge.edge_id
  )
  SELECT
    option.route_type,
    option.start_edge_candidate_id,
    option.dest_edge_candidate_id,
    option.start_vertex_candidate_id,
    option.dest_vertex_candidate_id,
    option.start_node,
    option.dest_node,
    option.route_length_m,
    option.total_length_m
  INTO
    selected_route_type,
    selected_start_edge_candidate_id,
    selected_dest_edge_candidate_id,
    selected_start_vertex_candidate_id,
    selected_dest_vertex_candidate_id,
    selected_start_node,
    selected_dest_node,
    selected_route_length_m,
    selected_total_length_m
  FROM (
    SELECT * FROM graph_options
    UNION ALL
    SELECT * FROM direct_options
  ) AS option
  ORDER BY
    option.total_length_m,
    CASE option.route_type WHEN 'direct' THEN 0 ELSE 1 END,
    option.start_edge_candidate_id,
    option.dest_edge_candidate_id
  LIMIT 1;

  IF selected_route_type IS NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_SAFE_ROUTE',
      DETAIL = 'No safe route is available between the selected endpoints.';
  END IF;

  SELECT
    edge.edge_id,
    edge.snap_geom,
    edge.snap_distance_m,
    edge.fraction
  INTO
    selected_start_edge_id,
    selected_start_snap,
    selected_start_snap_distance_m,
    selected_start_fraction
  FROM pg_temp.campnavi_cycle5_start_edges AS edge
  WHERE edge.id = selected_start_edge_candidate_id;

  SELECT
    edge.edge_id,
    edge.snap_geom,
    edge.snap_distance_m,
    edge.fraction
  INTO
    selected_dest_edge_id,
    selected_dest_snap,
    selected_dest_snap_distance_m,
    selected_dest_fraction
  FROM pg_temp.campnavi_cycle5_dest_edges AS edge
  WHERE edge.id = selected_dest_edge_candidate_id;

  IF selected_route_type = 'direct' THEN
    SELECT private.cycle5_route_segment(
      edge.geom,
      selected_start_fraction,
      selected_dest_fraction
    )
    INTO route_geom
    FROM pg_temp.campnavi_cycle5_start_edges AS edge
    WHERE edge.id = selected_start_edge_candidate_id;

    route_nodes := '[]'::JSONB;
    reason_code := 'SAME_EDGE';
  ELSE
    SELECT vertex.partial_geom
    INTO selected_start_partial
    FROM pg_temp.campnavi_cycle5_start_vertices AS vertex
    WHERE vertex.id = selected_start_vertex_candidate_id;

    SELECT vertex.partial_geom
    INTO selected_dest_partial
    FROM pg_temp.campnavi_cycle5_dest_vertices AS vertex
    WHERE vertex.id = selected_dest_vertex_candidate_id;

    IF selected_start_node = selected_dest_node THEN
      graph_geom := NULL;
      route_nodes := jsonb_build_array(selected_start_node);
      reason_code := 'SAME_NODE';
    ELSE
      WITH route_steps AS MATERIALIZED (
        SELECT *
        FROM extensions.pgr_dijkstra(
          edge_sql,
          selected_start_node,
          selected_dest_node,
          false
        )
      )
      SELECT
        (
          SELECT extensions.ST_MakeLine(ARRAY_AGG(
            CASE
              WHEN pathway.source = step.node THEN pathway.geom
              ELSE extensions.ST_Reverse(pathway.geom)
            END
            ORDER BY step.path_seq
          ))
          FROM route_steps AS step
          JOIN public.pathways AS pathway ON pathway.id = step.edge
          WHERE step.edge <> -1
        ),
        (
          SELECT jsonb_agg(step.node ORDER BY step.path_seq)
          FROM route_steps AS step
        )
      INTO graph_geom, route_nodes;

      reason_code := 'ROUTE_FOUND';
    END IF;

    SELECT extensions.ST_MakeLine(ARRAY_AGG(segment.geom ORDER BY segment.position))
    INTO route_geom
    FROM (
      SELECT 1 AS position, selected_start_partial AS geom
      UNION ALL
      SELECT 2, graph_geom WHERE graph_geom IS NOT NULL
      UNION ALL
      SELECT 3, selected_dest_partial
    ) AS segment;
  END IF;

  IF route_geom IS NULL OR extensions.ST_IsEmpty(route_geom) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_SAFE_ROUTE',
      DETAIL = 'The routing graph did not produce a usable route geometry.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.restricted_zones AS zone
    WHERE zone.canvas_id = active_canvas.id
      AND zone.is_active
      AND extensions.ST_Intersects(route_geom, zone.geom)
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_SAFE_ROUTE',
      DETAIL = 'The candidate route failed the final restricted-zone safety check.';
  END IF;

  RETURN jsonb_build_object(
    'contract_version', 2,
    'kind', 'campnavi.safe-route',
    'request_id', p_request_id,
    'reason_code', reason_code,
    'map', jsonb_build_object(
      'canvas_id', active_canvas.id,
      'version', active_canvas.version,
      'published_at', active_canvas.published_at
    ),
    'distance', jsonb_build_object(
      'route_m', COALESCE(selected_route_length_m, 0),
      'start_snap_m', selected_start_snap_distance_m,
      'destination_snap_m', selected_dest_snap_distance_m,
      'total_m', COALESCE(selected_total_length_m, 0),
      'max_snap_m', p_max_snap_distance_m
    ),
    'nodes', jsonb_build_object(
      'start', selected_start_node,
      'destination', selected_dest_node,
      'traversed', COALESCE(route_nodes, '[]'::JSONB)
    ),
    'requested_points', jsonb_build_object(
      'start', extensions.ST_AsGeoJSON(start_point)::JSONB,
      'destination', extensions.ST_AsGeoJSON(dest_point)::JSONB
    ),
    'snapped_points', jsonb_build_object(
      'start', jsonb_build_object(
        'edge_id', selected_start_edge_id,
        'geojson', extensions.ST_AsGeoJSON(selected_start_snap)::JSONB,
        'distance_m', selected_start_snap_distance_m
      ),
      'destination', jsonb_build_object(
        'edge_id', selected_dest_edge_id,
        'geojson', extensions.ST_AsGeoJSON(selected_dest_snap)::JSONB,
        'distance_m', selected_dest_snap_distance_m
      )
    ),
    'route_geojson', extensions.ST_AsGeoJSON(route_geom)::JSONB
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.calculate_safe_route_to_facility_v2(
  start_lat DOUBLE PRECISION,
  start_lng DOUBLE PRECISION,
  p_facility_id BIGINT,
  p_max_snap_distance_m DOUBLE PRECISION DEFAULT 50.0,
  p_expected_map_version BIGINT DEFAULT NULL,
  p_request_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  active_canvas_id UUID;
  active_version BIGINT;
  selected_facility_id BIGINT;
  selected_entrance_id BIGINT;
  entrance_geom extensions.geometry(Point, 4326);
  route_payload JSONB;
BEGIN
  SELECT c.id, c.version
  INTO active_canvas_id, active_version
  FROM public.map_canvases AS c
  WHERE c.is_active
    AND c.status = 'published'
  ORDER BY c.version DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'NO_ACTIVE_MAP',
      DETAIL = 'No published map is currently active.';
  END IF;

  IF p_expected_map_version IS NOT NULL
     AND p_expected_map_version <> active_version THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'MAP_VERSION_CHANGED',
      DETAIL = pg_catalog.format(
        'Expected map version %s, but active version %s is now authoritative.',
        p_expected_map_version,
        active_version
      );
  END IF;

  SELECT building.id, entrance.id, entrance.geom
  INTO selected_facility_id, selected_entrance_id, entrance_geom
  FROM public.facility_buildings AS building
  LEFT JOIN public.locations AS entrance
    ON entrance.facility_building_id = building.id
   AND entrance.canvas_id = building.canvas_id
   AND entrance.location_type = 'facility_entrance'
   AND entrance.is_primary_entrance
   AND entrance.is_public
   AND entrance.access_level = 'civilian'
  WHERE building.id = p_facility_id
    AND building.canvas_id = active_canvas_id
    AND building.is_public
    AND building.access_level = 'civilian'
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

  route_payload := public.calculate_safe_route_v2(
    start_lat,
    start_lng,
    extensions.ST_Y(entrance_geom),
    extensions.ST_X(entrance_geom),
    p_max_snap_distance_m,
    active_version,
    p_request_id
  );

  RETURN route_payload || jsonb_build_object(
    'kind', 'campnavi.facility-safe-route',
    'facility', jsonb_build_object(
      'id', selected_facility_id,
      'entrance_location_id', selected_entrance_id,
      'destination_geojson', extensions.ST_AsGeoJSON(entrance_geom)::JSONB
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.validate_map_layout(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  JSONB,
  JSONB,
  JSONB,
  JSONB,
  DOUBLE PRECISION,
  DOUBLE PRECISION
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.validate_map_layout(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  JSONB,
  JSONB,
  JSONB,
  JSONB,
  DOUBLE PRECISION,
  DOUBLE PRECISION
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.calculate_safe_route_v2(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  BIGINT,
  TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_safe_route_v2(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  BIGINT,
  TEXT
) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.calculate_safe_route_to_facility_v2(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  BIGINT,
  DOUBLE PRECISION,
  BIGINT,
  TEXT
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_safe_route_to_facility_v2(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  BIGINT,
  DOUBLE PRECISION,
  BIGINT,
  TEXT
) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.validate_map_layout(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  JSONB,
  JSONB,
  JSONB,
  JSONB,
  DOUBLE PRECISION,
  DOUBLE PRECISION
) IS
  'Cycle 5 publication validator. Requires every visual path intersection to be represented by shared authored endpoints.';
COMMENT ON FUNCTION public.calculate_safe_route_v2(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  BIGINT,
  TEXT
) IS
  'Version-pinned safe route v2 with configurable edge snapping, actual snap distances, structured metadata, and restricted-zone defense in depth.';
COMMENT ON FUNCTION public.calculate_safe_route_to_facility_v2(
  DOUBLE PRECISION,
  DOUBLE PRECISION,
  BIGINT,
  DOUBLE PRECISION,
  BIGINT,
  TEXT
) IS
  'Routes to an approved active-map civilian entrance using the version-pinned safe route v2 contract.';

-- Cycle 6: live session lifecycle, active-map safety, alert actions, and privacy.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

-- Live sessions are short-lived operational records. Existing `closed` rows
-- are retained as checked-out history before the stricter lifecycle check is
-- installed.
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '2 hours');
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ;
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS ended_reason TEXT;
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS map_canvas_id UUID REFERENCES public.map_canvases(id) ON DELETE SET NULL;
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS map_version BIGINT;
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS last_location_at TIMESTAMPTZ;
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 days');

UPDATE public.active_sessions
SET
  checked_in_at = COALESCE(checked_in_at, created_at),
  expires_at = COALESCE(expires_at, created_at + INTERVAL '2 hours'),
  status = CASE WHEN status = 'closed' THEN 'checked_out' ELSE status END,
  ended_reason = CASE WHEN status = 'closed' THEN COALESCE(ended_reason, 'legacy_closed') ELSE ended_reason END,
  retention_until = COALESCE(retention_until, created_at + INTERVAL '30 days');

ALTER TABLE public.active_sessions
  DROP CONSTRAINT IF EXISTS active_sessions_status_check;
ALTER TABLE public.active_sessions
  ADD CONSTRAINT active_sessions_status_check
  CHECK (status IN ('active', 'checked_out', 'expired'));
ALTER TABLE public.active_sessions
  DROP CONSTRAINT IF EXISTS active_sessions_coordinates_check;
ALTER TABLE public.active_sessions
  ADD CONSTRAINT active_sessions_coordinates_check
  CHECK (
    (current_latitude IS NULL AND current_longitude IS NULL)
    OR (
      current_latitude BETWEEN -90 AND 90
      AND current_longitude BETWEEN -180 AND 180
    )
  );
ALTER TABLE public.active_sessions
  DROP CONSTRAINT IF EXISTS active_sessions_expiry_check;
ALTER TABLE public.active_sessions
  ADD CONSTRAINT active_sessions_expiry_check
  CHECK (expires_at > checked_in_at);

COMMENT ON COLUMN public.active_sessions.expires_at IS
  'Hard session TTL. Expired sessions cannot receive location updates.';
COMMENT ON COLUMN public.active_sessions.map_canvas_id IS
  'Published map used for the latest live safety evaluation.';
COMMENT ON COLUMN public.active_sessions.retention_until IS
  'Operational session metadata is deleted after this timestamp by cleanup.';

CREATE INDEX IF NOT EXISTS active_sessions_live_cursor_idx
  ON public.active_sessions (last_active DESC, session_id DESC)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS active_sessions_expiry_idx
  ON public.active_sessions (expires_at, session_id)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS active_sessions_owner_status_idx
  ON public.active_sessions (user_id, status, last_active DESC);
CREATE INDEX IF NOT EXISTS active_sessions_map_version_idx
  ON public.active_sessions (map_canvas_id, map_version)
  WHERE map_canvas_id IS NOT NULL;

-- Resolve legacy multi-tab rows deterministically before installing the
-- one-live-session invariant. The most recently active row remains live;
-- older rows become retained checkout history.
WITH ranked_sessions AS (
  SELECT
    session_id,
    row_number() OVER (
      PARTITION BY user_id
      ORDER BY last_active DESC, session_id DESC
    ) AS position
  FROM public.active_sessions
  WHERE status = 'active'
)
UPDATE public.active_sessions AS sessions
SET status = 'checked_out',
    checked_out_at = COALESCE(sessions.checked_out_at, pg_catalog.now()),
    ended_reason = COALESCE(sessions.ended_reason, 'legacy_duplicate'),
    current_latitude = NULL,
    current_longitude = NULL,
    current_zone_id = NULL,
    retention_until = COALESCE(sessions.retention_until, pg_catalog.now() + INTERVAL '30 days')
FROM ranked_sessions AS ranked
WHERE ranked.session_id = sessions.session_id
  AND ranked.position > 1;

CREATE UNIQUE INDEX IF NOT EXISTS active_sessions_one_live_per_user_idx
  ON public.active_sessions (user_id)
  WHERE status = 'active';

-- Location history is deliberately short-lived, rounded by the lifecycle RPC,
-- and linked to the published map used for the calculation.
ALTER TABLE public.location_logs
  ADD COLUMN IF NOT EXISTS map_canvas_id UUID REFERENCES public.map_canvases(id) ON DELETE SET NULL;
ALTER TABLE public.location_logs
  ADD COLUMN IF NOT EXISTS map_version BIGINT;
ALTER TABLE public.location_logs
  ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '7 days');

UPDATE public.location_logs AS logs
SET
  map_canvas_id = sessions.map_canvas_id,
  map_version = sessions.map_version,
  retention_until = COALESCE(logs.retention_until, logs.timestamp + INTERVAL '7 days')
FROM public.active_sessions AS sessions
WHERE sessions.session_id = logs.session_id;

ALTER TABLE public.location_logs
  DROP CONSTRAINT IF EXISTS location_logs_coordinates_check;
ALTER TABLE public.location_logs
  ADD CONSTRAINT location_logs_coordinates_check
  CHECK (
    latitude BETWEEN -90 AND 90
    AND longitude BETWEEN -180 AND 180
  );

CREATE INDEX IF NOT EXISTS location_logs_session_cursor_idx
  ON public.location_logs (session_id, timestamp DESC, id DESC);
CREATE INDEX IF NOT EXISTS location_logs_retention_idx
  ON public.location_logs (retention_until, id);
CREATE INDEX IF NOT EXISTS location_logs_map_version_idx
  ON public.location_logs (map_canvas_id, map_version, timestamp DESC)
  WHERE map_canvas_id IS NOT NULL;

COMMENT ON TABLE public.location_logs IS
  'Rounded live positions retained for seven days; no device, IP, or accuracy metadata is stored.';
COMMENT ON COLUMN public.location_logs.retention_until IS
  'Location history deletion deadline. Cleanup is bounded and repeatable.';

-- Alert state is mutable only through the action RPCs below. The event table
-- preserves the minimum audit trail needed to explain an operator decision.
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS acknowledged_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS assigned_admin_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS assistance_action TEXT;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS assistance_at TIMESTAMPTZ;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS assistance_notes TEXT;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS operator_notes TEXT;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS map_canvas_id UUID REFERENCES public.map_canvases(id) ON DELETE SET NULL;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS map_version BIGINT;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS zone_id TEXT;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 days');

ALTER TABLE public.alerts
  DROP CONSTRAINT IF EXISTS alerts_status_check;
ALTER TABLE public.alerts
  ADD CONSTRAINT alerts_status_check
  CHECK (status IN ('open', 'acknowledged', 'assistance_requested', 'resolved'));
ALTER TABLE public.alerts
  DROP CONSTRAINT IF EXISTS alerts_assistance_action_length_check;
ALTER TABLE public.alerts
  ADD CONSTRAINT alerts_assistance_action_length_check
  CHECK (assistance_action IS NULL OR length(btrim(assistance_action)) BETWEEN 1 AND 120);
ALTER TABLE public.alerts
  DROP CONSTRAINT IF EXISTS alerts_operator_notes_length_check;
ALTER TABLE public.alerts
  ADD CONSTRAINT alerts_operator_notes_length_check
  CHECK (operator_notes IS NULL OR length(operator_notes) <= 2000);

UPDATE public.alerts
SET
  status = COALESCE(status, 'open'),
  updated_at = COALESCE(updated_at, created_at),
  retention_until = COALESCE(retention_until, created_at + INTERVAL '30 days');

CREATE INDEX IF NOT EXISTS alerts_admin_cursor_idx
  ON public.alerts (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS alerts_status_cursor_idx
  ON public.alerts (status, created_at DESC, id DESC)
  WHERE status <> 'resolved';
CREATE INDEX IF NOT EXISTS alerts_session_cursor_idx
  ON public.alerts (session_id, created_at DESC, id DESC)
  WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS alerts_retention_idx
  ON public.alerts (retention_until, id);
CREATE INDEX IF NOT EXISTS alerts_map_version_idx
  ON public.alerts (map_canvas_id, map_version, created_at DESC)
  WHERE map_canvas_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.alert_action_events (
  id                  BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  alert_id            TEXT NOT NULL REFERENCES public.alerts(id) ON DELETE CASCADE,
  action              TEXT NOT NULL CHECK (
    action IN ('acknowledged', 'assigned', 'assistance_requested', 'resolved')
  ),
  actor_id            UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_admin_id   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  assistance_action   TEXT,
  notes               TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS alert_action_events_alert_idx
  ON public.alert_action_events (alert_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS alert_action_events_retention_idx
  ON public.alert_action_events (created_at, id);

COMMENT ON TABLE public.alert_action_events IS
  'Append-only operational alert action history; rows are removed with their alert.';

-- QR payloads are signed by the server and single-use records are stored as a
-- SHA-256 digest. The raw signed token never enters the database.
CREATE TABLE IF NOT EXISTS public.live_qr_challenges (
  token_id        UUID PRIMARY KEY,
  gate_code       TEXT NOT NULL REFERENCES public.gates(code) ON UPDATE CASCADE,
  token_hash      TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  issued_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ NOT NULL,
  consumed_at     TIMESTAMPTZ,
  consumed_by     TEXT,
  retention_until TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 days'),
  CONSTRAINT live_qr_challenges_expiry_check CHECK (
    expires_at > issued_at
    AND expires_at <= issued_at + INTERVAL '15 minutes'
  )
);

CREATE INDEX IF NOT EXISTS live_qr_challenges_expiry_idx
  ON public.live_qr_challenges (expires_at, token_id);
CREATE INDEX IF NOT EXISTS live_qr_challenges_consumed_idx
  ON public.live_qr_challenges (consumed_at, expires_at, token_id);

COMMENT ON TABLE public.live_qr_challenges IS
  'Single-use signed gate challenges. Only the token digest and lifecycle timestamps are stored.';

-- Keep authorization logic in one non-exposed helper. app_metadata is used;
-- user_metadata is intentionally never consulted for privilege decisions.
CREATE OR REPLACE FUNCTION private.campnavi_is_admin_actor()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '') = 'admin'
    OR COALESCE((SELECT auth.jwt()) ->> 'role', '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin');
$$;

CREATE OR REPLACE FUNCTION private.campnavi_is_session_actor(p_user_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    (
      (SELECT auth.uid()) IS NOT NULL
      AND (SELECT auth.uid())::TEXT = p_user_id
      AND COALESCE(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', ''), 'civilian') = 'civilian'
    )
    OR COALESCE((SELECT auth.jwt()) ->> 'role', '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin');
$$;

-- The active map bounds are the authoritative operational geofence. Restricted
-- polygons are read from that same published canvas used by safe routing.
CREATE OR REPLACE FUNCTION private.campnavi_active_safety(
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION
)
RETURNS TABLE (
  map_canvas_id UUID,
  map_version BIGINT,
  is_within_geofence BOOLEAN,
  is_in_restricted_zone BOOLEAN,
  zone_id TEXT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH active_canvas AS (
    SELECT
      c.id,
      c.version,
      c.south_west_lat,
      c.south_west_lng,
      c.north_east_lat,
      c.north_east_lng
    FROM public.map_canvases AS c
    WHERE c.is_active
      AND c.status = 'published'
    ORDER BY c.version DESC
    LIMIT 1
  ), point AS (
    SELECT extensions.ST_SetSRID(
      extensions.ST_MakePoint(p_lng, p_lat),
      4326
    ) AS geom
  )
  SELECT
    active_canvas.id,
    active_canvas.version,
    extensions.ST_Covers(
      extensions.ST_MakeEnvelope(
        active_canvas.south_west_lng,
        active_canvas.south_west_lat,
        active_canvas.north_east_lng,
        active_canvas.north_east_lat,
        4326
      ),
      point.geom
    ),
    EXISTS (
      SELECT 1
      FROM public.restricted_zones AS zone
      WHERE zone.canvas_id = active_canvas.id
        AND zone.is_active
        AND extensions.ST_Covers(zone.geom, point.geom)
    ),
    (
      SELECT zone.id::TEXT
      FROM public.restricted_zones AS zone
      WHERE zone.canvas_id = active_canvas.id
        AND zone.is_active
        AND extensions.ST_Covers(zone.geom, point.geom)
      ORDER BY zone.id
      LIMIT 1
    )
  FROM active_canvas
  CROSS JOIN point;
$$;

REVOKE ALL ON FUNCTION private.campnavi_is_admin_actor() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.campnavi_is_session_actor(TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.campnavi_active_safety(DOUBLE PRECISION, DOUBLE PRECISION)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.start_live_session_v1(
  p_session_id TEXT,
  p_user_id TEXT,
  p_user_name TEXT,
  p_user_type TEXT,
  p_gate_code TEXT,
  p_lat DOUBLE PRECISION DEFAULT NULL,
  p_lng DOUBLE PRECISION DEFAULT NULL,
  p_expires_in_seconds INTEGER DEFAULT 7200,
  p_qr_token_id UUID DEFAULT NULL,
  p_qr_token_hash TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  gate_record RECORD;
  canvas_record RECORD;
  safety_record RECORD;
  existing_session RECORD;
  qr_record RECORD;
  normalized_lat DOUBLE PRECISION;
  normalized_lng DOUBLE PRECISION;
  checkin_alert_id TEXT;
  initial_log_id TEXT;
BEGIN
  IF NOT private.campnavi_is_session_actor(p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;

  IF NULLIF(pg_catalog.btrim(p_session_id), '') IS NULL
     OR length(p_session_id) > 120
     OR p_session_id !~ '^[A-Za-z0-9_.:-]+$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_SESSION_ID';
  END IF;
  IF NULLIF(pg_catalog.btrim(p_user_id), '') IS NULL OR length(p_user_id) > 160 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_USER_ID';
  END IF;
  IF NULLIF(pg_catalog.btrim(p_user_name), '') IS NULL OR length(p_user_name) > 80 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_USER_NAME';
  END IF;
  IF p_user_type <> 'civilian' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_USER_TYPE';
  END IF;
  IF p_expires_in_seconds NOT BETWEEN 300 AND 86400 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_SESSION_EXPIRY';
  END IF;
  IF p_lat IS NOT NULL AND p_lat NOT BETWEEN -90 AND 90 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_LATITUDE';
  END IF;
  IF p_lng IS NOT NULL AND p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_LONGITUDE';
  END IF;

  SELECT c.id, c.version, c.south_west_lat, c.south_west_lng,
         c.north_east_lat, c.north_east_lng
  INTO canvas_record
  FROM public.map_canvases AS c
  WHERE c.is_active AND c.status = 'published'
  ORDER BY c.version DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NO_ACTIVE_MAP';
  END IF;

  SELECT g.id, g.code, g.name, g.latitude, g.longitude
  INTO gate_record
  FROM public.gates AS g
  WHERE g.code = p_gate_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_GATE_CODE';
  END IF;

  SELECT s.session_id
  INTO existing_session
  FROM public.active_sessions AS s
  WHERE s.user_id = p_user_id AND s.status = 'active'
  FOR UPDATE;
  IF FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'DUPLICATE_ACTIVE_SESSION';
  END IF;

  IF p_qr_token_id IS NOT NULL THEN
    IF NULLIF(p_qr_token_hash, '') IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'QR_TOKEN_REQUIRED';
    END IF;

    SELECT q.token_id, q.gate_code, q.token_hash, q.expires_at, q.consumed_at
    INTO qr_record
    FROM public.live_qr_challenges AS q
    WHERE q.token_id = p_qr_token_id
    FOR UPDATE;
    IF NOT FOUND OR qr_record.token_hash <> p_qr_token_hash THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'QR_TOKEN_INVALID';
    END IF;
    IF qr_record.consumed_at IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'QR_TOKEN_USED';
    END IF;
    IF qr_record.expires_at <= pg_catalog.now() THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'QR_TOKEN_EXPIRED';
    END IF;
    IF qr_record.gate_code <> p_gate_code THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'QR_GATE_MISMATCH';
    END IF;

    UPDATE public.live_qr_challenges
    SET consumed_at = pg_catalog.now(), consumed_by = p_user_id
    WHERE token_id = p_qr_token_id;
  END IF;

  normalized_lat := COALESCE(pg_catalog.round(p_lat::NUMERIC, 5)::DOUBLE PRECISION, gate_record.latitude);
  normalized_lng := COALESCE(pg_catalog.round(p_lng::NUMERIC, 5)::DOUBLE PRECISION, gate_record.longitude);

  SELECT *
  INTO safety_record
  FROM private.campnavi_active_safety(normalized_lat, normalized_lng);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NO_ACTIVE_MAP';
  END IF;

  INSERT INTO public.active_sessions (
    session_id, user_id, user_name, user_type, gate_id, gate_code,
    checked_in_at, created_at, last_active, current_latitude, current_longitude,
    is_geofenced, is_in_restricted_zone, current_zone_id, status,
    map_canvas_id, map_version, last_location_at, expires_at, retention_until
  ) VALUES (
    p_session_id, p_user_id, pg_catalog.btrim(p_user_name), p_user_type,
    gate_record.id, gate_record.code, pg_catalog.now(), pg_catalog.now(), pg_catalog.now(),
    normalized_lat, normalized_lng, safety_record.is_within_geofence,
    safety_record.is_in_restricted_zone, safety_record.zone_id, 'active',
    safety_record.map_canvas_id, safety_record.map_version, pg_catalog.now(),
    pg_catalog.now() + make_interval(secs => p_expires_in_seconds),
    pg_catalog.now() + INTERVAL '30 days'
  );

  initial_log_id := 'loc_' || pg_catalog.md5(
    p_session_id || ':initial:' || pg_catalog.clock_timestamp()::TEXT || pg_catalog.random()::TEXT
  );
  INSERT INTO public.location_logs (
    id, session_id, latitude, longitude, timestamp,
    is_within_geofence, is_in_restricted_zone, zone_id,
    map_canvas_id, map_version, retention_until
  ) VALUES (
    initial_log_id, p_session_id, normalized_lat, normalized_lng, pg_catalog.now(),
    safety_record.is_within_geofence, safety_record.is_in_restricted_zone,
    safety_record.zone_id, safety_record.map_canvas_id, safety_record.map_version,
    pg_catalog.now() + INTERVAL '7 days'
  );

  checkin_alert_id := 'alert_' || pg_catalog.md5(
    p_session_id || ':checkin:' || pg_catalog.clock_timestamp()::TEXT || pg_catalog.random()::TEXT
  );
  INSERT INTO public.alerts (
    id, session_id, user_name, user_type, message, severity, kind,
    created_at, status, map_canvas_id, map_version, zone_id, retention_until, updated_at
  ) VALUES (
    checkin_alert_id, p_session_id, pg_catalog.btrim(p_user_name), p_user_type,
    'A live navigation session checked in at ' || gate_record.name || '.',
    'info', 'checkin', pg_catalog.now(), 'open', safety_record.map_canvas_id,
    safety_record.map_version, safety_record.zone_id, pg_catalog.now() + INTERVAL '30 days',
    pg_catalog.now()
  );

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-session',
    'session', jsonb_build_object(
      'session_id', p_session_id,
      'user_id', p_user_id,
      'user_name', pg_catalog.btrim(p_user_name),
      'user_type', p_user_type,
      'gate_id', gate_record.id,
      'gate_code', gate_record.code,
      'checked_in_at', pg_catalog.now(),
      'expires_at', pg_catalog.now() + make_interval(secs => p_expires_in_seconds),
      'status', 'active',
      'map_canvas_id', safety_record.map_canvas_id,
      'map_version', safety_record.map_version
    ),
    'safety', jsonb_build_object(
      'is_within_geofence', safety_record.is_within_geofence,
      'is_in_restricted_zone', safety_record.is_in_restricted_zone,
      'zone_id', safety_record.zone_id,
      'map_canvas_id', safety_record.map_canvas_id,
      'map_version', safety_record.map_version
    ),
    'alert_id', checkin_alert_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_live_location_v1(
  p_session_id TEXT,
  p_user_id TEXT,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_captured_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  session_record RECORD;
  safety_record RECORD;
  captured_at_value TIMESTAMPTZ := COALESCE(p_captured_at, pg_catalog.now());
  normalized_lat DOUBLE PRECISION;
  normalized_lng DOUBLE PRECISION;
  should_store BOOLEAN;
  alert_id_value TEXT;
  alert_severity TEXT;
  alert_message TEXT;
  alert_kind TEXT;
  alert_payload JSONB := '[]'::JSONB;
BEGIN
  IF NOT private.campnavi_is_session_actor(p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;
  IF p_lat IS NULL OR p_lat NOT BETWEEN -90 AND 90 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_LATITUDE';
  END IF;
  IF p_lng IS NULL OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_LONGITUDE';
  END IF;
  IF captured_at_value < pg_catalog.now() - INTERVAL '5 minutes'
     OR captured_at_value > pg_catalog.now() + INTERVAL '1 minute' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_CAPTURE_TIME';
  END IF;

  SELECT *
  INTO session_record
  FROM public.active_sessions AS s
  WHERE s.session_id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'SESSION_NOT_FOUND';
  END IF;
  IF session_record.user_id <> p_user_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;
  IF session_record.status <> 'active' THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.live-location',
      'session_id', p_session_id,
      'status', session_record.status,
      'error_code', 'SESSION_NOT_ACTIVE'
    );
  END IF;
  IF session_record.expires_at <= pg_catalog.now() THEN
    UPDATE public.active_sessions
    SET status = 'expired',
        expired_at = pg_catalog.now(),
        ended_reason = 'ttl_expired',
        current_latitude = NULL,
        current_longitude = NULL,
        current_zone_id = NULL,
        last_active = pg_catalog.now()
    WHERE session_id = p_session_id;
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.live-location',
      'session_id', p_session_id,
      'status', 'expired',
      'error_code', 'SESSION_EXPIRED'
    );
  END IF;

  normalized_lat := pg_catalog.round(p_lat::NUMERIC, 5)::DOUBLE PRECISION;
  normalized_lng := pg_catalog.round(p_lng::NUMERIC, 5)::DOUBLE PRECISION;
  SELECT *
  INTO safety_record
  FROM private.campnavi_active_safety(normalized_lat, normalized_lng);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NO_ACTIVE_MAP';
  END IF;

  should_store := session_record.last_location_at IS NULL
    OR captured_at_value >= session_record.last_location_at + INTERVAL '5 seconds'
    OR session_record.is_geofenced IS DISTINCT FROM safety_record.is_within_geofence
    OR session_record.is_in_restricted_zone IS DISTINCT FROM safety_record.is_in_restricted_zone;

  UPDATE public.active_sessions
  SET current_latitude = normalized_lat,
      current_longitude = normalized_lng,
      is_geofenced = safety_record.is_within_geofence,
      is_in_restricted_zone = safety_record.is_in_restricted_zone,
      current_zone_id = safety_record.zone_id,
      last_active = pg_catalog.now(),
      last_location_at = CASE WHEN should_store THEN captured_at_value ELSE last_location_at END,
      map_canvas_id = safety_record.map_canvas_id,
      map_version = safety_record.map_version
  WHERE session_id = p_session_id;

  IF should_store THEN
    INSERT INTO public.location_logs (
      id, session_id, latitude, longitude, timestamp,
      is_within_geofence, is_in_restricted_zone, zone_id,
      map_canvas_id, map_version, retention_until
    ) VALUES (
      'loc_' || pg_catalog.md5(
        p_session_id || ':' || captured_at_value::TEXT || ':' || pg_catalog.random()::TEXT
      ),
      p_session_id, normalized_lat, normalized_lng, captured_at_value,
      safety_record.is_within_geofence, safety_record.is_in_restricted_zone,
      safety_record.zone_id, safety_record.map_canvas_id, safety_record.map_version,
      pg_catalog.now() + INTERVAL '7 days'
    );
  END IF;

  IF session_record.is_geofenced AND NOT safety_record.is_within_geofence THEN
    alert_kind := 'geofence';
    alert_severity := 'warning';
    alert_message := 'A live session left the active published map boundary.';
    alert_id_value := 'alert_' || pg_catalog.md5(
      p_session_id || ':geofence:' || captured_at_value::TEXT || pg_catalog.random()::TEXT
    );
    INSERT INTO public.alerts (
      id, session_id, user_name, user_type, message, severity, kind,
      created_at, status, map_canvas_id, map_version, zone_id, retention_until, updated_at
    ) VALUES (
      alert_id_value, p_session_id, session_record.user_name, session_record.user_type,
      alert_message, alert_severity, alert_kind, captured_at_value, 'open',
      safety_record.map_canvas_id, safety_record.map_version, safety_record.zone_id,
      pg_catalog.now() + INTERVAL '30 days', pg_catalog.now()
    );
    alert_payload := alert_payload || jsonb_build_array(jsonb_build_object(
      'id', alert_id_value, 'kind', alert_kind, 'severity', alert_severity,
      'message', alert_message, 'created_at', captured_at_value
    ));
  END IF;

  IF NOT session_record.is_in_restricted_zone AND safety_record.is_in_restricted_zone THEN
    alert_kind := 'restricted';
    alert_severity := CASE WHEN session_record.user_type = 'civilian' THEN 'critical' ELSE 'info' END;
    alert_message := 'A live session entered an active restricted area.';
    alert_id_value := 'alert_' || pg_catalog.md5(
      p_session_id || ':restricted:' || captured_at_value::TEXT || pg_catalog.random()::TEXT
    );
    INSERT INTO public.alerts (
      id, session_id, user_name, user_type, message, severity, kind,
      created_at, status, map_canvas_id, map_version, zone_id, retention_until, updated_at
    ) VALUES (
      alert_id_value, p_session_id, session_record.user_name, session_record.user_type,
      alert_message, alert_severity, alert_kind, captured_at_value, 'open',
      safety_record.map_canvas_id, safety_record.map_version, safety_record.zone_id,
      pg_catalog.now() + INTERVAL '30 days', pg_catalog.now()
    );
    alert_payload := alert_payload || jsonb_build_array(jsonb_build_object(
      'id', alert_id_value, 'kind', alert_kind, 'severity', alert_severity,
      'message', alert_message, 'created_at', captured_at_value,
      'zone_id', safety_record.zone_id
    ));
  END IF;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-location',
    'session_id', p_session_id,
    'status', 'active',
    'latitude', normalized_lat,
    'longitude', normalized_lng,
    'is_within_geofence', safety_record.is_within_geofence,
    'is_in_restricted_zone', safety_record.is_in_restricted_zone,
    'zone_id', safety_record.zone_id,
    'map_canvas_id', safety_record.map_canvas_id,
    'map_version', safety_record.map_version,
    'captured_at', captured_at_value,
    'stored_location', should_store,
    'alerts', alert_payload
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.check_out_live_session_v1(
  p_session_id TEXT,
  p_user_id TEXT,
  p_reason TEXT DEFAULT 'client'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  session_record RECORD;
  exit_alert_id TEXT;
BEGIN
  IF NOT private.campnavi_is_session_actor(p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;
  IF p_reason IS NULL OR p_reason !~ '^[A-Za-z0-9_.:-]{1,40}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_END_REASON';
  END IF;

  SELECT *
  INTO session_record
  FROM public.active_sessions AS s
  WHERE s.session_id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'SESSION_NOT_FOUND';
  END IF;
  IF session_record.user_id <> p_user_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;
  IF session_record.status <> 'active' THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.live-session-checkout',
      'session_id', p_session_id,
      'status', session_record.status,
      'idempotent', true
    );
  END IF;

  UPDATE public.active_sessions
  SET status = 'checked_out',
      checked_out_at = pg_catalog.now(),
      ended_reason = p_reason,
      current_latitude = NULL,
      current_longitude = NULL,
      current_zone_id = NULL,
      last_active = pg_catalog.now(),
      retention_until = pg_catalog.now() + INTERVAL '30 days'
  WHERE session_id = p_session_id;

  exit_alert_id := 'alert_' || pg_catalog.md5(
    p_session_id || ':exit:' || pg_catalog.clock_timestamp()::TEXT || pg_catalog.random()::TEXT
  );
  INSERT INTO public.alerts (
    id, session_id, user_name, user_type, message, severity, kind,
    created_at, status, map_canvas_id, map_version, retention_until, updated_at
  ) VALUES (
    exit_alert_id, p_session_id, session_record.user_name, session_record.user_type,
    'A live navigation session checked out.', 'info', 'exit', pg_catalog.now(),
    'open', session_record.map_canvas_id, session_record.map_version,
    pg_catalog.now() + INTERVAL '30 days', pg_catalog.now()
  );

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-session-checkout',
    'session_id', p_session_id,
    'status', 'checked_out',
    'checked_out_at', pg_catalog.now(),
    'alert_id', exit_alert_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.expire_live_sessions_v1(
  p_now TIMESTAMPTZ DEFAULT NULL,
  p_limit INTEGER DEFAULT 500
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  now_value TIMESTAMPTZ := COALESCE(p_now, pg_catalog.now());
  limit_value INTEGER := LEAST(GREATEST(COALESCE(p_limit, 500), 1), 1000);
  expired_ids JSONB;
BEGIN
  IF NOT private.campnavi_is_admin_actor() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;

  WITH candidates AS (
    SELECT s.session_id
    FROM public.active_sessions AS s
    WHERE s.status = 'active' AND s.expires_at <= now_value
    ORDER BY s.expires_at, s.session_id
    LIMIT limit_value
    FOR UPDATE SKIP LOCKED
  ), updated AS (
    UPDATE public.active_sessions AS s
    SET status = 'expired',
        expired_at = now_value,
        ended_reason = 'ttl_expired',
        current_latitude = NULL,
        current_longitude = NULL,
        current_zone_id = NULL,
        last_active = now_value
    FROM candidates
    WHERE s.session_id = candidates.session_id
    RETURNING s.session_id
  )
  SELECT COALESCE(pg_catalog.jsonb_agg(updated.session_id ORDER BY updated.session_id), '[]'::JSONB)
  INTO expired_ids
  FROM updated;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-session-expiry',
    'expired_count', jsonb_array_length(expired_ids),
    'session_ids', expired_ids
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_live_data_v1(
  p_now TIMESTAMPTZ DEFAULT NULL,
  p_batch_size INTEGER DEFAULT 1000
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  now_value TIMESTAMPTZ := COALESCE(p_now, pg_catalog.now());
  batch_value INTEGER := LEAST(GREATEST(COALESCE(p_batch_size, 1000), 1), 10000);
  expiry_result JSONB;
  deleted_logs INTEGER := 0;
  deleted_alerts INTEGER := 0;
  deleted_sessions INTEGER := 0;
  deleted_qr INTEGER := 0;
BEGIN
  IF NOT private.campnavi_is_admin_actor() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;

  expiry_result := public.expire_live_sessions_v1(now_value, batch_value);

  DELETE FROM public.location_logs AS logs
  WHERE logs.id IN (
    SELECT candidate.id
    FROM public.location_logs AS candidate
    WHERE candidate.retention_until <= now_value
    ORDER BY candidate.retention_until, candidate.id
    LIMIT batch_value
  );
  GET DIAGNOSTICS deleted_logs = ROW_COUNT;

  DELETE FROM public.alerts AS alerts
  WHERE alerts.id IN (
    SELECT candidate.id
    FROM public.alerts AS candidate
    WHERE candidate.retention_until <= now_value
    ORDER BY candidate.retention_until, candidate.id
    LIMIT batch_value
  );
  GET DIAGNOSTICS deleted_alerts = ROW_COUNT;

  DELETE FROM public.active_sessions AS sessions
  WHERE sessions.session_id IN (
    SELECT candidate.session_id
    FROM public.active_sessions AS candidate
    WHERE candidate.status <> 'active'
      AND candidate.retention_until <= now_value
    ORDER BY candidate.retention_until, candidate.session_id
    LIMIT batch_value
  );
  GET DIAGNOSTICS deleted_sessions = ROW_COUNT;

  DELETE FROM public.live_qr_challenges AS challenges
  WHERE challenges.token_id IN (
    SELECT candidate.token_id
    FROM public.live_qr_challenges AS candidate
    WHERE candidate.retention_until <= now_value
       OR (candidate.expires_at <= now_value AND candidate.consumed_at IS NULL)
    ORDER BY candidate.retention_until, candidate.token_id
    LIMIT batch_value
  );
  GET DIAGNOSTICS deleted_qr = ROW_COUNT;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-data-cleanup',
    'expired', expiry_result,
    'deleted_location_logs', deleted_logs,
    'deleted_alerts', deleted_alerts,
    'deleted_sessions', deleted_sessions,
    'deleted_qr_challenges', deleted_qr
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.campnavi_apply_alert_action(
  p_alert_id TEXT,
  p_action TEXT,
  p_assigned_admin_id UUID DEFAULT NULL,
  p_assistance_action TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  alert_record RECORD;
  actor_id_value UUID := COALESCE((SELECT auth.uid()), p_admin_id);
  next_status TEXT;
  now_value TIMESTAMPTZ := pg_catalog.now();
BEGIN
  IF NOT private.campnavi_is_admin_actor() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
  IF p_action NOT IN ('acknowledged', 'assigned', 'assistance_requested', 'resolved') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_ALERT_ACTION';
  END IF;
  IF p_notes IS NOT NULL AND length(p_notes) > 2000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_ALERT_NOTES';
  END IF;
  IF p_assistance_action IS NOT NULL
     AND (NULLIF(pg_catalog.btrim(p_assistance_action), '') IS NULL
          OR length(p_assistance_action) > 120) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_ASSISTANCE_ACTION';
  END IF;

  SELECT *
  INTO alert_record
  FROM public.alerts AS alert
  WHERE alert.id = p_alert_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'ALERT_NOT_FOUND';
  END IF;
  IF alert_record.status = 'resolved' AND p_action <> 'resolved' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ALERT_ALREADY_RESOLVED';
  END IF;

  next_status := CASE
    WHEN p_action = 'resolved' THEN 'resolved'
    WHEN p_action = 'assistance_requested' THEN 'assistance_requested'
    ELSE 'acknowledged'
  END;

  UPDATE public.alerts
  SET status = next_status,
      acknowledged_by = CASE
        WHEN p_action IN ('acknowledged', 'assigned', 'assistance_requested')
          THEN COALESCE(acknowledged_by, actor_id_value)
        ELSE acknowledged_by
      END,
      acknowledged_at = CASE
        WHEN p_action IN ('acknowledged', 'assigned', 'assistance_requested')
          THEN COALESCE(acknowledged_at, now_value)
        ELSE acknowledged_at
      END,
      assigned_admin_id = COALESCE(p_assigned_admin_id, assigned_admin_id),
      assistance_action = COALESCE(p_assistance_action, assistance_action),
      assistance_at = CASE
        WHEN p_action = 'assistance_requested' THEN now_value ELSE assistance_at END,
      assistance_notes = CASE
        WHEN p_action = 'assistance_requested' AND p_notes IS NOT NULL THEN p_notes
        ELSE assistance_notes END,
      resolved_by = CASE WHEN p_action = 'resolved' THEN actor_id_value ELSE resolved_by END,
      resolved_at = CASE WHEN p_action = 'resolved' THEN now_value ELSE resolved_at END,
      operator_notes = COALESCE(p_notes, operator_notes),
      updated_at = now_value
  WHERE id = p_alert_id;

  INSERT INTO public.alert_action_events (
    alert_id, action, actor_id, assigned_admin_id, assistance_action, notes, created_at
  ) VALUES (
    p_alert_id, p_action, actor_id_value, p_assigned_admin_id,
    p_assistance_action, p_notes, now_value
  );

  SELECT *
  INTO alert_record
  FROM public.alerts AS alert
  WHERE alert.id = p_alert_id;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.alert-action',
    'action', p_action,
    'alert', jsonb_build_object(
      'id', alert_record.id,
      'status', alert_record.status,
      'acknowledged_by', alert_record.acknowledged_by,
      'acknowledged_at', alert_record.acknowledged_at,
      'assigned_admin_id', alert_record.assigned_admin_id,
      'assistance_action', alert_record.assistance_action,
      'assistance_at', alert_record.assistance_at,
      'assistance_notes', alert_record.assistance_notes,
      'resolved_by', alert_record.resolved_by,
      'resolved_at', alert_record.resolved_at,
      'operator_notes', alert_record.operator_notes,
      'updated_at', alert_record.updated_at
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_alert_v1(
  p_alert_id TEXT,
  p_note TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.campnavi_apply_alert_action(
    p_alert_id, 'acknowledged', NULL, NULL, p_note, p_admin_id
  );
$$;

CREATE OR REPLACE FUNCTION public.assign_alert_v1(
  p_alert_id TEXT,
  p_assigned_admin_id UUID,
  p_note TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.campnavi_apply_alert_action(
    p_alert_id, 'assigned', p_assigned_admin_id, NULL, p_note, p_admin_id
  );
$$;

CREATE OR REPLACE FUNCTION public.record_alert_assistance_v1(
  p_alert_id TEXT,
  p_assistance_action TEXT,
  p_notes TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.campnavi_apply_alert_action(
    p_alert_id, 'assistance_requested', NULL, p_assistance_action, p_notes, p_admin_id
  );
$$;

CREATE OR REPLACE FUNCTION public.resolve_alert_v1(
  p_alert_id TEXT,
  p_note TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.campnavi_apply_alert_action(
    p_alert_id, 'resolved', NULL, NULL, p_note, p_admin_id
  );
$$;

REVOKE ALL ON FUNCTION private.campnavi_apply_alert_action(TEXT, TEXT, UUID, TEXT, TEXT, UUID)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.start_live_session_v1(
  TEXT, TEXT, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, INTEGER, UUID, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_live_session_v1(
  TEXT, TEXT, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, INTEGER, UUID, TEXT
) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_live_location_v1(
  TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_live_location_v1(
  TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ
) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.check_out_live_session_v1(TEXT, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_out_live_session_v1(TEXT, TEXT, TEXT)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.expire_live_sessions_v1(TIMESTAMPTZ, INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.expire_live_sessions_v1(TIMESTAMPTZ, INTEGER)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.cleanup_live_data_v1(TIMESTAMPTZ, INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cleanup_live_data_v1(TIMESTAMPTZ, INTEGER)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.acknowledge_alert_v1(TEXT, TEXT, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acknowledge_alert_v1(TEXT, TEXT, UUID)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.assign_alert_v1(TEXT, UUID, TEXT, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_alert_v1(TEXT, UUID, TEXT, UUID)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_alert_assistance_v1(TEXT, TEXT, TEXT, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_alert_assistance_v1(TEXT, TEXT, TEXT, UUID)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.resolve_alert_v1(TEXT, TEXT, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_alert_v1(TEXT, TEXT, UUID)
  TO authenticated, service_role;

-- Runtime tables are invisible to anon/non-admin authenticated callers. The
-- Node service uses service_role after verifying the request's access token.
ALTER TABLE public.active_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alert_action_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_qr_challenges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS active_sessions_admin_select ON public.active_sessions;
CREATE POLICY active_sessions_admin_select ON public.active_sessions
FOR SELECT TO authenticated
USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);
DROP POLICY IF EXISTS location_logs_admin_select ON public.location_logs;
CREATE POLICY location_logs_admin_select ON public.location_logs
FOR SELECT TO authenticated
USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);
DROP POLICY IF EXISTS alerts_admin_select ON public.alerts;
CREATE POLICY alerts_admin_select ON public.alerts
FOR SELECT TO authenticated
USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);
DROP POLICY IF EXISTS alert_action_events_admin_select ON public.alert_action_events;
CREATE POLICY alert_action_events_admin_select ON public.alert_action_events
FOR SELECT TO authenticated
USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);

REVOKE ALL ON TABLE public.active_sessions, public.location_logs, public.alerts,
  public.alert_action_events, public.live_qr_challenges
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.active_sessions, public.location_logs, public.alerts,
  public.alert_action_events TO authenticated;
GRANT ALL ON TABLE public.active_sessions, public.location_logs, public.alerts,
  public.alert_action_events, public.live_qr_challenges TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.alert_action_events_id_seq TO service_role;

COMMENT ON TABLE public.active_sessions IS
  'Authorized live visitor sessions. One active session per user and a bounded expiry are enforced.';
COMMENT ON TABLE public.alerts IS
  'Operational alerts with persisted acknowledgement, assignment, assistance, and resolution state.';
COMMENT ON COLUMN public.alerts.status IS
  'open, acknowledged, assistance_requested, or resolved; transitions are written to alert_action_events.';

-- Cycle 7: administrator-managed area metadata and a single sanitized
-- analytics snapshot contract for the live dashboard.
CREATE TABLE IF NOT EXISTS public.analytics_area_configs (
  id                   BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  area_code            TEXT NOT NULL,
  name                 TEXT NOT NULL,
  description          TEXT NOT NULL DEFAULT '',
  facility_building_id BIGINT REFERENCES public.facility_buildings(id) ON DELETE SET NULL,
  building_code        TEXT,
  capacity_limit       INTEGER,
  display_order        INTEGER NOT NULL DEFAULT 0,
  is_enabled           BOOLEAN NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  CONSTRAINT analytics_area_configs_area_code_check
    CHECK (pg_catalog.length(pg_catalog.btrim(area_code)) > 0),
  CONSTRAINT analytics_area_configs_name_check
    CHECK (pg_catalog.length(pg_catalog.btrim(name)) > 0),
  CONSTRAINT analytics_area_configs_capacity_check
    CHECK (capacity_limit IS NULL OR capacity_limit > 0),
  CONSTRAINT analytics_area_configs_mapping_check
    CHECK (
      facility_building_id IS NOT NULL
      OR NULLIF(pg_catalog.btrim(building_code), '') IS NOT NULL
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS analytics_area_configs_area_code_uidx
  ON public.analytics_area_configs (area_code);
CREATE INDEX IF NOT EXISTS analytics_area_configs_enabled_order_idx
  ON public.analytics_area_configs (is_enabled, display_order, area_code);
CREATE INDEX IF NOT EXISTS analytics_area_configs_building_idx
  ON public.analytics_area_configs (facility_building_id, building_code);

ALTER TABLE public.analytics_area_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS analytics_area_configs_admin_select
  ON public.analytics_area_configs;
CREATE POLICY analytics_area_configs_admin_select
ON public.analytics_area_configs
FOR SELECT TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS analytics_area_configs_admin_insert
  ON public.analytics_area_configs;
CREATE POLICY analytics_area_configs_admin_insert
ON public.analytics_area_configs
FOR INSERT TO authenticated
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS analytics_area_configs_admin_update
  ON public.analytics_area_configs;
CREATE POLICY analytics_area_configs_admin_update
ON public.analytics_area_configs
FOR UPDATE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS analytics_area_configs_admin_delete
  ON public.analytics_area_configs;
CREATE POLICY analytics_area_configs_admin_delete
ON public.analytics_area_configs
FOR DELETE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

REVOKE ALL ON TABLE public.analytics_area_configs
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.analytics_area_configs TO authenticated;
GRANT ALL ON TABLE public.analytics_area_configs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.analytics_area_configs_id_seq
  TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_admin_analytics_snapshot_v1(
  p_now TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  effective_now       TIMESTAMPTZ := COALESCE(p_now, pg_catalog.now());
  business_day_start  TIMESTAMPTZ;
  business_day_end    TIMESTAMPTZ;
  active_count        BIGINT := 0;
  civilian_count      BIGINT := 0;
  security_count      BIGINT := 0;
  outside_count       BIGINT := 0;
  route_notice_count  BIGINT := 0;
  checkins_today      BIGINT := 0;
  active_canvas_id    UUID;
  active_map_version  BIGINT;
  gate_traffic        JSONB := '[]'::JSONB;
  facility_areas      JSONB := '[]'::JSONB;
BEGIN
  business_day_start :=
    pg_catalog.date_trunc(
      'day',
      effective_now AT TIME ZONE 'Asia/Manila'
    ) AT TIME ZONE 'Asia/Manila';
  business_day_end := business_day_start + INTERVAL '1 day';

  SELECT canvas.id, canvas.version
  INTO active_canvas_id, active_map_version
  FROM public.map_canvases AS canvas
  WHERE canvas.is_active
  ORDER BY canvas.version DESC
  LIMIT 1;

  WITH active_live AS (
    SELECT sessions.*
    FROM public.active_sessions AS sessions
    WHERE sessions.status = 'active'
      AND sessions.expires_at > effective_now
  )
  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE user_type = 'civilian'),
    COUNT(*) FILTER (WHERE user_type = 'security_personnel'),
    COUNT(*) FILTER (WHERE NOT is_geofenced)
  INTO active_count, civilian_count, security_count, outside_count
  FROM active_live;

  SELECT COUNT(*)
  INTO checkins_today
  FROM public.alerts AS alerts
  WHERE alerts.kind = 'checkin'
    AND alerts.created_at >= business_day_start
    AND alerts.created_at < business_day_end
    AND alerts.retention_until > effective_now;

  SELECT COUNT(*)
  INTO route_notice_count
  FROM public.alerts AS alerts
  WHERE alerts.kind IN ('geofence', 'restricted')
    AND alerts.status IN ('open', 'acknowledged', 'assistance_requested')
    AND alerts.retention_until > effective_now;

  WITH active_live AS (
    SELECT sessions.gate_code, COUNT(*) AS active_count
    FROM public.active_sessions AS sessions
    WHERE sessions.status = 'active'
      AND sessions.expires_at > effective_now
    GROUP BY sessions.gate_code
  ), checkins_by_gate AS (
    SELECT sessions.gate_code, COUNT(*) AS checkins_today
    FROM public.alerts AS alerts
    JOIN public.active_sessions AS sessions
      ON sessions.session_id = alerts.session_id
    WHERE alerts.kind = 'checkin'
      AND alerts.created_at >= business_day_start
      AND alerts.created_at < business_day_end
      AND alerts.retention_until > effective_now
    GROUP BY sessions.gate_code
  )
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'gate_code', gates.code,
        'gate_name', gates.name,
        'active_count', COALESCE(active_live.active_count, 0),
        'checkins_today', COALESCE(checkins_by_gate.checkins_today, 0)
      )
      ORDER BY gates.id
    ),
    '[]'::JSONB
  )
  INTO gate_traffic
  FROM public.gates AS gates
  LEFT JOIN active_live
    ON active_live.gate_code = gates.code
  LEFT JOIN checkins_by_gate
    ON checkins_by_gate.gate_code = gates.code;

  WITH area_counts AS (
    SELECT
      configs.area_code,
      configs.name,
      configs.description,
      configs.capacity_limit,
      configs.display_order,
      COUNT(sessions.session_id) AS active_count
    FROM public.analytics_area_configs AS configs
    LEFT JOIN public.facility_buildings AS buildings
      ON buildings.canvas_id = active_canvas_id
      AND (
        buildings.id = configs.facility_building_id
        OR (
          configs.facility_building_id IS NULL
          AND NULLIF(pg_catalog.btrim(configs.building_code), '') IS NOT NULL
          AND buildings.code = configs.building_code
        )
      )
    LEFT JOIN public.active_sessions AS sessions
      ON sessions.status = 'active'
      AND sessions.expires_at > effective_now
      AND sessions.current_latitude IS NOT NULL
      AND sessions.current_longitude IS NOT NULL
      AND buildings.id IS NOT NULL
      AND extensions.ST_Covers(
        buildings.geom,
        extensions.ST_SetSRID(
          extensions.ST_Point(
            sessions.current_longitude,
            sessions.current_latitude
          ),
          4326
        )
      )
    WHERE configs.is_enabled
    GROUP BY
      configs.area_code,
      configs.name,
      configs.description,
      configs.capacity_limit,
      configs.display_order
  )
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'code', area_counts.area_code,
        'name', area_counts.name,
        'description', area_counts.description,
        'active_count', area_counts.active_count,
        'capacity_limit', area_counts.capacity_limit,
        'capacity_percent', CASE
          WHEN area_counts.capacity_limit IS NULL THEN NULL
          ELSE LEAST(
            100,
            ROUND(
              (area_counts.active_count::NUMERIC
                / NULLIF(area_counts.capacity_limit, 0)) * 100,
              1
            )
          )
        END
      )
      ORDER BY area_counts.display_order, area_counts.area_code
    ),
    '[]'::JSONB
  )
  INTO facility_areas
  FROM area_counts;

  RETURN pg_catalog.jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.analytics-snapshot',
    'as_of', effective_now,
    'business_timezone', 'Asia/Manila',
    'active_map_canvas_id', active_canvas_id,
    'active_map_version', active_map_version,
    'total_checkins_today', checkins_today,
    'current_active_users', active_count,
    'civilian_count', civilian_count,
    'security_count', security_count,
    'outside_boundary_count', outside_count,
    'route_notice_count', route_notice_count,
    'gate_traffic', gate_traffic,
    'facility_areas', facility_areas
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_analytics_snapshot_v1(TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_analytics_snapshot_v1(TIMESTAMPTZ)
  TO service_role;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication
    WHERE pubname = 'supabase_realtime'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'active_sessions'
    ) THEN
      EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.active_sessions';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'alerts'
    ) THEN
      EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.alerts';
    END IF;
  END IF;
END;
$$;

COMMENT ON TABLE public.analytics_area_configs IS
  'Administrator-managed facility capacity metadata used by the live analytics snapshot.';
COMMENT ON FUNCTION public.get_admin_analytics_snapshot_v1(TIMESTAMPTZ) IS
  'Admin live analytics snapshot. Counts current sessions, Manila-day check-ins, open safety notices, gates, and configured facility areas.';


-- ============================================================================
-- CONSOLIDATED CYCLE 8 & SECURITY MIGRATIONS (August - September 2026)
-- ============================================================================

-- Cycle 8: temporary civilian visitor onboarding, protected media, and
-- visit-to-live-session linkage.
--
-- This migration is intentionally forward-only. The Supabase CLI was not
-- available in the implementation workspace, so the filename follows the
-- repository's timestamped migration convention and must be reviewed/applied
-- with the normal Supabase deployment process.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

CREATE TABLE IF NOT EXISTS public.visitor_visits (
  id                                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  anonymous_user_id                   UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  qr_token_id                         UUID NOT NULL REFERENCES public.live_qr_challenges(token_id) ON DELETE RESTRICT,
  gate_code                           TEXT NOT NULL REFERENCES public.gates(code) ON UPDATE CASCADE,
  session_id                          TEXT,
  full_name                           TEXT,
  purpose                             TEXT,
  status                              TEXT NOT NULL DEFAULT 'draft',
  terms_version                       TEXT,
  privacy_notice_version              TEXT,
  terms_accepted_at                   TIMESTAMPTZ,
  privacy_notice_acknowledged_at     TIMESTAMPTZ,
  draft_expires_at                    TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '15 minutes'),
  submitted_at                        TIMESTAMPTZ,
  activated_at                        TIMESTAMPTZ,
  checked_out_at                      TIMESTAMPTZ,
  destination_facility_id             BIGINT REFERENCES public.facility_buildings(id) ON DELETE SET NULL,
  destination_name                    TEXT,
  destination_entrance_location_id    BIGINT REFERENCES public.locations(id) ON DELETE SET NULL,
  retention_until                     TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 days'),
  media_retention_until                TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '24 hours'),
  created_at                          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT visitor_visits_status_check CHECK (
    status IN ('draft', 'capturing_media', 'ready_for_review', 'submitted',
               'active', 'checked_out', 'expired', 'cancelled')
  ),
  CONSTRAINT visitor_visits_name_length_check CHECK (
    full_name IS NULL OR (length(btrim(full_name)) BETWEEN 2 AND 80)
  ),
  CONSTRAINT visitor_visits_purpose_length_check CHECK (
    purpose IS NULL OR (length(btrim(purpose)) BETWEEN 5 AND 500)
  ),
  CONSTRAINT visitor_visits_destination_check CHECK (
    status NOT IN ('active', 'checked_out')
    OR (
      destination_facility_id IS NOT NULL
      AND NULLIF(btrim(destination_name), '') IS NOT NULL
    )
  )
);

CREATE INDEX IF NOT EXISTS visitor_visits_owner_status_idx
  ON public.visitor_visits (anonymous_user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS visitor_visits_retention_idx
  ON public.visitor_visits (retention_until, id);
CREATE INDEX IF NOT EXISTS visitor_visits_session_idx
  ON public.visitor_visits (session_id)
  WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS visitor_visits_destination_idx
  ON public.visitor_visits (destination_facility_id, activated_at DESC)
  WHERE destination_facility_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS visitor_visits_one_open_qr_reservation_idx
  ON public.visitor_visits (qr_token_id)
  WHERE status IN ('draft', 'capturing_media', 'ready_for_review', 'submitted', 'active');

CREATE TABLE IF NOT EXISTS public.visitor_media (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  visitor_visit_id    UUID NOT NULL REFERENCES public.visitor_visits(id) ON DELETE CASCADE,
  kind                TEXT NOT NULL,
  storage_path        TEXT NOT NULL,
  mime_type           TEXT NOT NULL,
  byte_size           INTEGER NOT NULL,
  captured_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  retention_until     TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '24 hours'),
  deleted_at          TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT visitor_media_kind_check CHECK (kind IN ('id_front', 'id_back', 'current_photo')),
  CONSTRAINT visitor_media_mime_check CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT visitor_media_size_check CHECK (byte_size > 0 AND byte_size <= 5242880),
  CONSTRAINT visitor_media_path_check CHECK (length(storage_path) BETWEEN 10 AND 300),
  CONSTRAINT visitor_media_visit_kind_unique UNIQUE (visitor_visit_id, kind)
);

CREATE INDEX IF NOT EXISTS visitor_media_retention_idx
  ON public.visitor_media (retention_until, id)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS visitor_media_visit_idx
  ON public.visitor_media (visitor_visit_id, kind);

CREATE TABLE IF NOT EXISTS public.visitor_profile_access_events (
  id                BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  admin_user_id     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  visitor_visit_id  UUID NOT NULL REFERENCES public.visitor_visits(id) ON DELETE CASCADE,
  action            TEXT NOT NULL,
  media_kind        TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT visitor_profile_access_action_check CHECK (
    action IN ('profile_opened', 'media_viewed', 'record_opened')
  ),
  CONSTRAINT visitor_profile_access_media_check CHECK (
    media_kind IS NULL OR media_kind IN ('id_front', 'id_back', 'current_photo')
  )
);

CREATE INDEX IF NOT EXISTS visitor_profile_access_visit_idx
  ON public.visitor_profile_access_events (visitor_visit_id, created_at DESC);
CREATE INDEX IF NOT EXISTS visitor_profile_access_retention_idx
  ON public.visitor_profile_access_events (created_at, id);

CREATE TABLE IF NOT EXISTS public.visitor_anonymous_auth_cleanup (
  anonymous_user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  eligible_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS visitor_anonymous_auth_cleanup_idx
  ON public.visitor_anonymous_auth_cleanup (eligible_at, anonymous_user_id);

ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS visitor_visit_id UUID
    REFERENCES public.visitor_visits(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conname = 'visitor_visits_session_id_fkey'
      AND conrelid = 'public.visitor_visits'::regclass
  ) THEN
    ALTER TABLE public.visitor_visits
      ADD CONSTRAINT visitor_visits_session_id_fkey
      FOREIGN KEY (session_id)
      REFERENCES public.active_sessions(session_id)
      ON DELETE SET NULL;
  END IF;
END;
$$;

ALTER TABLE public.active_sessions
  ALTER COLUMN expires_at SET DEFAULT (now() + INTERVAL '8 hours');

CREATE OR REPLACE FUNCTION public.sync_visitor_visit_session_status_v1()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IN ('checked_out', 'expired')
     AND NEW.status IS DISTINCT FROM OLD.status
     AND NEW.visitor_visit_id IS NOT NULL THEN
    UPDATE public.visitor_visits
    SET status = CASE WHEN NEW.status = 'expired' THEN 'expired' ELSE 'checked_out' END,
        checked_out_at = COALESCE(checked_out_at, NEW.checked_out_at, pg_catalog.now()),
        updated_at = pg_catalog.now()
    WHERE id = NEW.visitor_visit_id
      AND status = 'active';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_visitor_visit_session_status ON public.active_sessions;
CREATE TRIGGER sync_visitor_visit_session_status
AFTER UPDATE OF status ON public.active_sessions
FOR EACH ROW
EXECUTE FUNCTION public.sync_visitor_visit_session_status_v1();

-- A location history row represents a meaningful movement/safety event. The
-- current marker is still refreshed on every accepted coordinate, while
-- stationary heartbeat traffic never creates a history row.
ALTER TABLE public.location_logs
  ALTER COLUMN retention_until SET DEFAULT (now() + INTERVAL '72 hours');
UPDATE public.location_logs
SET retention_until = timestamp + INTERVAL '72 hours'
WHERE retention_until > timestamp + INTERVAL '72 hours';
COMMENT ON COLUMN public.location_logs.retention_until IS
  'Location history is retained for 72 hours by default; current coordinates are cleared at checkout or expiry.';

CREATE OR REPLACE FUNCTION public.enforce_live_location_retention_v1()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.retention_until := LEAST(
    COALESCE(NEW.retention_until, pg_catalog.now() + INTERVAL '72 hours'),
    pg_catalog.now() + INTERVAL '72 hours'
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_live_location_retention ON public.location_logs;
CREATE TRIGGER enforce_live_location_retention
BEFORE INSERT OR UPDATE OF retention_until ON public.location_logs
FOR EACH ROW
EXECUTE FUNCTION public.enforce_live_location_retention_v1();

COMMENT ON TABLE public.visitor_visits IS
  'One temporary, one-visit civilian onboarding record. No permanent civilian account is created.';
COMMENT ON TABLE public.visitor_media IS
  'Metadata for private ID and current-photo objects. Binary content is stored only in private Storage.';
COMMENT ON TABLE public.visitor_anonymous_auth_cleanup IS
  'Service-role queue for deleting temporary anonymous Supabase Auth identities after their visit data and media are gone.';
COMMENT ON COLUMN public.active_sessions.visitor_visit_id IS
  'The civilian visit record shown when an authorized admin opens a live map marker.';
COMMENT ON COLUMN public.visitor_visits.media_retention_until IS
  'Default deletion deadline for ID images and current face photo; subject to an approved incident hold policy.';

ALTER TABLE public.visitor_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_profile_access_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_anonymous_auth_cleanup ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS visitor_visits_owner_select ON public.visitor_visits;
CREATE POLICY visitor_visits_owner_select ON public.visitor_visits
FOR SELECT TO authenticated
USING (
  anonymous_user_id = (SELECT auth.uid())
  OR ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);

DROP POLICY IF EXISTS visitor_visits_owner_update ON public.visitor_visits;
CREATE POLICY visitor_visits_owner_update ON public.visitor_visits
FOR UPDATE TO authenticated
USING (anonymous_user_id = (SELECT auth.uid()))
WITH CHECK (anonymous_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS visitor_visits_admin_update ON public.visitor_visits;
CREATE POLICY visitor_visits_admin_update ON public.visitor_visits
FOR UPDATE TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS visitor_media_owner_select ON public.visitor_media;
CREATE POLICY visitor_media_owner_select ON public.visitor_media
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.visitor_visits AS visits
    WHERE visits.id = visitor_media.visitor_visit_id
      AND (
        visits.anonymous_user_id = (SELECT auth.uid())
        OR ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
      )
  )
);

DROP POLICY IF EXISTS visitor_profile_access_admin_select ON public.visitor_profile_access_events;
CREATE POLICY visitor_profile_access_admin_select ON public.visitor_profile_access_events
FOR SELECT TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

REVOKE ALL ON TABLE public.visitor_visits, public.visitor_media,
  public.visitor_profile_access_events, public.visitor_anonymous_auth_cleanup
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.visitor_visits, public.visitor_media TO authenticated;
GRANT SELECT ON TABLE public.visitor_profile_access_events TO authenticated;
GRANT ALL ON TABLE public.visitor_visits, public.visitor_media,
  public.visitor_profile_access_events, public.visitor_anonymous_auth_cleanup
  TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.visitor_profile_access_events_id_seq
  TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'visitor-verification',
  'visitor-verification',
  false,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS visitor_verification_owner_insert ON storage.objects;
CREATE POLICY visitor_verification_owner_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'visitor-verification'
  AND split_part(name, '/', 1) = (SELECT auth.uid())::TEXT
  AND COALESCE((SELECT auth.jwt()) ->> 'is_anonymous', 'false') = 'true'
  AND split_part(name, '/', 3) IN ('id_front.jpg', 'id_back.jpg', 'current_photo.jpg')
  AND EXISTS (
    SELECT 1
    FROM public.visitor_visits AS visits
    WHERE visits.id::TEXT = split_part(name, '/', 2)
      AND visits.anonymous_user_id = (SELECT auth.uid())
      AND visits.status IN ('capturing_media', 'ready_for_review')
      AND visits.draft_expires_at > pg_catalog.now()
  )
);

DROP POLICY IF EXISTS visitor_verification_owner_select ON storage.objects;
CREATE POLICY visitor_verification_owner_select ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'visitor-verification'
  AND (
    (
      split_part(name, '/', 1) = (SELECT auth.uid())::TEXT
      AND EXISTS (
        SELECT 1
        FROM public.visitor_visits AS visits
        WHERE visits.id::TEXT = split_part(name, '/', 2)
          AND visits.anonymous_user_id = (SELECT auth.uid())
      )
    )
    OR ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  )
);

DROP POLICY IF EXISTS visitor_verification_admin_delete ON storage.objects;
CREATE POLICY visitor_verification_admin_delete ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'visitor-verification'
  AND ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);

CREATE OR REPLACE FUNCTION public.create_visitor_draft_v1(
  p_qr_token_id UUID,
  p_qr_token_hash TEXT,
  p_gate_code TEXT,
  p_terms_version TEXT,
  p_privacy_notice_version TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID := (SELECT auth.uid());
  qr_record RECORD;
  existing_record RECORD;
  new_record RECORD;
BEGIN
  IF actor_id IS NULL
     OR COALESCE((SELECT auth.jwt()) ->> 'is_anonymous', 'false') <> 'true' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ANONYMOUS_VISITOR_REQUIRED';
  END IF;
  IF p_qr_token_id IS NULL OR length(COALESCE(p_qr_token_hash, '')) <> 64 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'QR_TOKEN_INVALID';
  END IF;
  IF length(btrim(COALESCE(p_terms_version, ''))) > 40
     OR length(btrim(COALESCE(p_privacy_notice_version, ''))) > 40
     OR NULLIF(btrim(p_terms_version), '') IS NULL
     OR NULLIF(btrim(p_privacy_notice_version), '') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'CONSENT_VERSION_REQUIRED';
  END IF;

  SELECT q.*
  INTO qr_record
  FROM public.live_qr_challenges AS q
  WHERE q.token_id = p_qr_token_id
    AND q.token_hash = p_qr_token_hash
    AND q.gate_code = p_gate_code
  FOR UPDATE;
  IF NOT FOUND OR qr_record.consumed_at IS NOT NULL OR qr_record.expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'QR_TOKEN_INVALID';
  END IF;

  SELECT v.*
  INTO existing_record
  FROM public.visitor_visits AS v
  WHERE v.qr_token_id = p_qr_token_id
    AND v.status IN ('draft', 'capturing_media', 'ready_for_review', 'submitted', 'active')
  FOR UPDATE;
  IF FOUND THEN
    IF existing_record.anonymous_user_id <> actor_id THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'QR_TOKEN_RESERVED';
    END IF;
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.visitor-draft',
      'visit_id', existing_record.id,
      'gate_code', existing_record.gate_code,
      'status', existing_record.status,
      'draft_expires_at', existing_record.draft_expires_at
    );
  END IF;

  INSERT INTO public.visitor_visits (
    anonymous_user_id, qr_token_id, gate_code, status,
    terms_version, privacy_notice_version,
    terms_accepted_at, privacy_notice_acknowledged_at,
    draft_expires_at, retention_until, media_retention_until
  ) VALUES (
    actor_id, p_qr_token_id, p_gate_code, 'draft',
    btrim(p_terms_version), btrim(p_privacy_notice_version),
    pg_catalog.now(), pg_catalog.now(),
    pg_catalog.now() + INTERVAL '15 minutes',
    pg_catalog.now() + INTERVAL '30 days',
    pg_catalog.now() + INTERVAL '24 hours'
  )
  RETURNING * INTO new_record;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-draft',
    'visit_id', new_record.id,
    'gate_code', new_record.gate_code,
    'status', new_record.status,
    'draft_expires_at', new_record.draft_expires_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_visitor_draft_v1(
  p_visit_id UUID,
  p_full_name TEXT,
  p_purpose TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID := (SELECT auth.uid());
  visit_record RECORD;
BEGIN
  SELECT v.* INTO visit_record
  FROM public.visitor_visits AS v
  WHERE v.id = p_visit_id
  FOR UPDATE;
  IF NOT FOUND OR visit_record.anonymous_user_id <> actor_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITOR_VISIT_OWNER_REQUIRED';
  END IF;
  IF visit_record.status NOT IN ('draft', 'capturing_media', 'ready_for_review')
     OR visit_record.draft_expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'VISITOR_DRAFT_EXPIRED';
  END IF;
  IF length(btrim(COALESCE(p_full_name, ''))) NOT BETWEEN 2 AND 80 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_VISITOR_NAME';
  END IF;
  IF length(btrim(COALESCE(p_purpose, ''))) NOT BETWEEN 5 AND 500 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_VISIT_PURPOSE';
  END IF;

  UPDATE public.visitor_visits
  SET full_name = btrim(p_full_name),
      purpose = btrim(p_purpose),
      status = 'capturing_media',
      updated_at = pg_catalog.now()
  WHERE id = p_visit_id;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-draft-updated',
    'visit_id', p_visit_id,
    'status', 'capturing_media'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_visitor_media_v1(
  p_visit_id UUID,
  p_kind TEXT,
  p_storage_path TEXT,
  p_mime_type TEXT,
  p_byte_size INTEGER,
  p_captured_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID := (SELECT auth.uid());
  expected_path TEXT;
BEGIN
  IF p_kind NOT IN ('id_front', 'id_back', 'current_photo') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_VISITOR_MEDIA_KIND';
  END IF;
  expected_path := actor_id::TEXT || '/' || p_visit_id::TEXT || '/' || p_kind || '.jpg';
  IF p_storage_path <> expected_path THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_VISITOR_MEDIA_PATH';
  END IF;
  IF p_mime_type NOT IN ('image/jpeg', 'image/png', 'image/webp')
     OR p_byte_size IS NULL OR p_byte_size NOT BETWEEN 1 AND 5242880 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_VISITOR_MEDIA';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.visitor_visits AS v
    WHERE v.id = p_visit_id
      AND v.anonymous_user_id = actor_id
      AND v.status IN ('capturing_media', 'ready_for_review')
      AND v.draft_expires_at > pg_catalog.now()
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITOR_VISIT_OWNER_REQUIRED';
  END IF;

  INSERT INTO public.visitor_media (
    visitor_visit_id, kind, storage_path, mime_type, byte_size,
    captured_at, retention_until
  ) VALUES (
    p_visit_id, p_kind, p_storage_path, p_mime_type, p_byte_size,
    COALESCE(p_captured_at, pg_catalog.now()),
    pg_catalog.now() + INTERVAL '24 hours'
  )
  ON CONFLICT (visitor_visit_id, kind) DO UPDATE
  SET storage_path = EXCLUDED.storage_path,
      mime_type = EXCLUDED.mime_type,
      byte_size = EXCLUDED.byte_size,
      captured_at = EXCLUDED.captured_at,
      retention_until = EXCLUDED.retention_until,
      deleted_at = NULL,
      created_at = pg_catalog.now();

  UPDATE public.visitor_visits
  SET status = 'ready_for_review', updated_at = pg_catalog.now()
  WHERE id = p_visit_id;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-media-recorded',
    'visit_id', p_visit_id,
    'media_kind', p_kind,
    'storage_path', p_storage_path
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_visitor_visit_v1(p_visit_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID := (SELECT auth.uid());
  visit_record RECORD;
  media_count INTEGER;
BEGIN
  SELECT v.* INTO visit_record
  FROM public.visitor_visits AS v
  WHERE v.id = p_visit_id
  FOR UPDATE;
  IF NOT FOUND OR visit_record.anonymous_user_id <> actor_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITOR_VISIT_OWNER_REQUIRED';
  END IF;
  SELECT count(*)::INTEGER INTO media_count
  FROM public.visitor_media AS media
  WHERE media.visitor_visit_id = p_visit_id
    AND media.deleted_at IS NULL;
  IF visit_record.status <> 'ready_for_review' OR media_count < 3
     OR visit_record.full_name IS NULL OR visit_record.purpose IS NULL
     OR visit_record.terms_accepted_at IS NULL
     OR visit_record.privacy_notice_acknowledged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'VISITOR_VISIT_INCOMPLETE';
  END IF;

  UPDATE public.visitor_visits
  SET status = 'submitted', submitted_at = pg_catalog.now(), updated_at = pg_catalog.now()
  WHERE id = p_visit_id;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-visit-submitted',
    'visit_id', p_visit_id,
    'status', 'submitted'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.activate_visitor_visit_v1(
  p_visit_id UUID,
  p_session_id TEXT,
  p_destination_facility_id BIGINT,
  p_destination_name TEXT,
  p_destination_entrance_location_id BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID := (SELECT auth.uid());
  visit_record RECORD;
  session_record RECORD;
  building_record RECORD;
BEGIN
  SELECT v.* INTO visit_record
  FROM public.visitor_visits AS v
  WHERE v.id = p_visit_id
  FOR UPDATE;
  IF NOT FOUND OR visit_record.anonymous_user_id <> actor_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITOR_VISIT_OWNER_REQUIRED';
  END IF;
  IF visit_record.status NOT IN ('submitted', 'active') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'VISITOR_VISIT_NOT_SUBMITTED';
  END IF;

  SELECT s.* INTO session_record
  FROM public.active_sessions AS s
  WHERE s.session_id = p_session_id
    AND s.user_id = actor_id::TEXT
    AND s.status = 'active'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'LIVE_SESSION_REQUIRED';
  END IF;

  SELECT b.id, b.name, b.is_public, b.access_level
  INTO building_record
  FROM public.facility_buildings AS b
  WHERE b.id = p_destination_facility_id
    AND b.is_public
    AND b.access_level = 'civilian';
  IF NOT FOUND OR NULLIF(btrim(COALESCE(p_destination_name, '')), '') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_VISITOR_DESTINATION';
  END IF;

  UPDATE public.visitor_visits
  SET status = 'active',
      session_id = p_session_id,
      destination_facility_id = building_record.id,
      destination_name = btrim(p_destination_name),
      destination_entrance_location_id = p_destination_entrance_location_id,
      activated_at = COALESCE(activated_at, pg_catalog.now()),
      media_retention_until = pg_catalog.now() + INTERVAL '24 hours',
      updated_at = pg_catalog.now()
  WHERE id = p_visit_id;

  UPDATE public.active_sessions
  SET visitor_visit_id = p_visit_id
  WHERE session_id = p_session_id;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-visit-activated',
    'visit_id', p_visit_id,
    'session_id', p_session_id,
    'status', 'active',
    'destination_name', btrim(p_destination_name)
  );
END;
$$;

-- Replace the Cycle 6 sampler with the visitor policy: current coordinates
-- may refresh on each accepted update, but history is appended only for the
-- first point, movement greater than 10 metres, a zone transition, or a
-- safety-state transition. This is a server-side backstop for the browser
-- sampler and prevents stationary civilians from creating rows.
CREATE OR REPLACE FUNCTION public.record_live_location_v1(
  p_session_id TEXT,
  p_user_id TEXT,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_captured_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  session_record RECORD;
  safety_record RECORD;
  captured_at_value TIMESTAMPTZ := COALESCE(p_captured_at, pg_catalog.now());
  normalized_lat DOUBLE PRECISION;
  normalized_lng DOUBLE PRECISION;
  should_store BOOLEAN;
  alert_id_value TEXT;
  alert_severity TEXT;
  alert_message TEXT;
  alert_kind TEXT;
  alert_payload JSONB := '[]'::JSONB;
BEGIN
  IF NOT private.campnavi_is_session_actor(p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;
  IF p_lat IS NULL OR p_lat NOT BETWEEN -90 AND 90 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_LATITUDE';
  END IF;
  IF p_lng IS NULL OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_LONGITUDE';
  END IF;
  IF captured_at_value < pg_catalog.now() - INTERVAL '5 minutes'
     OR captured_at_value > pg_catalog.now() + INTERVAL '1 minute' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_CAPTURE_TIME';
  END IF;

  SELECT *
  INTO session_record
  FROM public.active_sessions AS s
  WHERE s.session_id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'SESSION_NOT_FOUND';
  END IF;
  IF session_record.user_id <> p_user_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;
  IF session_record.status <> 'active' THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.live-location',
      'session_id', p_session_id,
      'status', session_record.status,
      'error_code', 'SESSION_NOT_ACTIVE'
    );
  END IF;
  IF session_record.expires_at <= pg_catalog.now() THEN
    UPDATE public.active_sessions
    SET status = 'expired',
        expired_at = pg_catalog.now(),
        ended_reason = 'ttl_expired',
        current_latitude = NULL,
        current_longitude = NULL,
        current_zone_id = NULL,
        last_active = pg_catalog.now()
    WHERE session_id = p_session_id;
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.live-location',
      'session_id', p_session_id,
      'status', 'expired',
      'error_code', 'SESSION_EXPIRED'
    );
  END IF;

  normalized_lat := pg_catalog.round(p_lat::NUMERIC, 5)::DOUBLE PRECISION;
  normalized_lng := pg_catalog.round(p_lng::NUMERIC, 5)::DOUBLE PRECISION;
  SELECT *
  INTO safety_record
  FROM private.campnavi_active_safety(normalized_lat, normalized_lng);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NO_ACTIVE_MAP';
  END IF;

  should_store := session_record.last_location_at IS NULL
    OR session_record.current_latitude IS NULL
    OR session_record.current_longitude IS NULL
    OR extensions.ST_Distance(
      extensions.ST_SetSRID(
        extensions.ST_MakePoint(session_record.current_longitude, session_record.current_latitude),
        4326
      )::extensions.geography,
      extensions.ST_SetSRID(
        extensions.ST_MakePoint(normalized_lng, normalized_lat),
        4326
      )::extensions.geography
    ) > 10
    OR session_record.is_geofenced IS DISTINCT FROM safety_record.is_within_geofence
    OR session_record.is_in_restricted_zone IS DISTINCT FROM safety_record.is_in_restricted_zone
    OR session_record.current_zone_id IS DISTINCT FROM safety_record.zone_id;

  UPDATE public.active_sessions
  SET current_latitude = normalized_lat,
      current_longitude = normalized_lng,
      is_geofenced = safety_record.is_within_geofence,
      is_in_restricted_zone = safety_record.is_in_restricted_zone,
      current_zone_id = safety_record.zone_id,
      last_active = pg_catalog.now(),
      last_location_at = CASE WHEN should_store THEN captured_at_value ELSE last_location_at END,
      map_canvas_id = safety_record.map_canvas_id,
      map_version = safety_record.map_version
  WHERE session_id = p_session_id;

  IF should_store THEN
    INSERT INTO public.location_logs (
      id, session_id, latitude, longitude, timestamp,
      is_within_geofence, is_in_restricted_zone, zone_id,
      map_canvas_id, map_version, retention_until
    ) VALUES (
      'loc_' || pg_catalog.md5(
        p_session_id || ':' || captured_at_value::TEXT || ':' || pg_catalog.random()::TEXT
      ),
      p_session_id, normalized_lat, normalized_lng, captured_at_value,
      safety_record.is_within_geofence, safety_record.is_in_restricted_zone,
      safety_record.zone_id, safety_record.map_canvas_id, safety_record.map_version,
      pg_catalog.now() + INTERVAL '72 hours'
    );
  END IF;

  IF session_record.is_geofenced AND NOT safety_record.is_within_geofence THEN
    alert_kind := 'geofence';
    alert_severity := 'warning';
    alert_message := 'A live session left the active published map boundary.';
    alert_id_value := 'alert_' || pg_catalog.md5(
      p_session_id || ':geofence:' || captured_at_value::TEXT || pg_catalog.random()::TEXT
    );
    INSERT INTO public.alerts (
      id, session_id, user_name, user_type, message, severity, kind,
      created_at, status, map_canvas_id, map_version, zone_id, retention_until, updated_at
    ) VALUES (
      alert_id_value, p_session_id, session_record.user_name, session_record.user_type,
      alert_message, alert_severity, alert_kind, captured_at_value, 'open',
      safety_record.map_canvas_id, safety_record.map_version, safety_record.zone_id,
      pg_catalog.now() + INTERVAL '30 days', pg_catalog.now()
    );
    alert_payload := alert_payload || jsonb_build_array(jsonb_build_object(
      'id', alert_id_value, 'kind', alert_kind, 'severity', alert_severity,
      'message', alert_message, 'created_at', captured_at_value
    ));
  END IF;

  IF NOT session_record.is_in_restricted_zone AND safety_record.is_in_restricted_zone THEN
    alert_kind := 'restricted';
    alert_severity := CASE WHEN session_record.user_type = 'civilian' THEN 'critical' ELSE 'info' END;
    alert_message := 'A live session entered an active restricted area.';
    alert_id_value := 'alert_' || pg_catalog.md5(
      p_session_id || ':restricted:' || captured_at_value::TEXT || pg_catalog.random()::TEXT
    );
    INSERT INTO public.alerts (
      id, session_id, user_name, user_type, message, severity, kind,
      created_at, status, map_canvas_id, map_version, zone_id, retention_until, updated_at
    ) VALUES (
      alert_id_value, p_session_id, session_record.user_name, session_record.user_type,
      alert_message, alert_severity, alert_kind, captured_at_value, 'open',
      safety_record.map_canvas_id, safety_record.map_version, safety_record.zone_id,
      pg_catalog.now() + INTERVAL '30 days', pg_catalog.now()
    );
    alert_payload := alert_payload || jsonb_build_array(jsonb_build_object(
      'id', alert_id_value, 'kind', alert_kind, 'severity', alert_severity,
      'message', alert_message, 'created_at', captured_at_value,
      'zone_id', safety_record.zone_id
    ));
  END IF;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-location',
    'session_id', p_session_id,
    'status', 'active',
    'latitude', normalized_lat,
    'longitude', normalized_lng,
    'is_within_geofence', safety_record.is_within_geofence,
    'is_in_restricted_zone', safety_record.is_in_restricted_zone,
    'zone_id', safety_record.zone_id,
    'map_canvas_id', safety_record.map_canvas_id,
    'map_version', safety_record.map_version,
    'captured_at', captured_at_value,
    'stored_location', should_store,
    'alerts', alert_payload
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.close_visitor_visit_v1(
  p_visit_id UUID,
  p_session_id TEXT,
  p_reason TEXT DEFAULT 'client_exit'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID := (SELECT auth.uid());
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.visitor_visits AS v
    WHERE v.id = p_visit_id
      AND v.anonymous_user_id = actor_id
      AND (v.session_id = p_session_id OR v.session_id IS NULL)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITOR_VISIT_OWNER_REQUIRED';
  END IF;
  UPDATE public.visitor_visits
  SET status = CASE WHEN status = 'active' THEN 'checked_out' ELSE status END,
      checked_out_at = CASE WHEN status = 'active' THEN pg_catalog.now() ELSE checked_out_at END,
      updated_at = pg_catalog.now()
  WHERE id = p_visit_id;

  -- Keep the visitor RPC safe if the client closes the visit before the live
  -- session checkout request completes. This also guarantees that subsequent
  -- coordinate writes are rejected and current coordinates are cleared.
  UPDATE public.active_sessions
  SET status = 'checked_out',
      checked_out_at = pg_catalog.now(),
      ended_reason = p_reason,
      current_latitude = NULL,
      current_longitude = NULL,
      current_zone_id = NULL,
      last_active = pg_catalog.now()
  WHERE session_id = p_session_id
    AND user_id = actor_id::TEXT
    AND status = 'active';
  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-visit-closed',
    'visit_id', p_visit_id,
    'status', 'checked_out',
    'reason', p_reason
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.touch_live_session_v1(
  p_session_id TEXT,
  p_user_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  session_record RECORD;
BEGIN
  IF NOT private.campnavi_is_session_actor(p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;
  SELECT s.status, s.expires_at
  INTO session_record
  FROM public.active_sessions AS s
  WHERE s.session_id = p_session_id AND s.user_id = p_user_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'SESSION_NOT_FOUND';
  END IF;
  IF session_record.status <> 'active' OR session_record.expires_at <= pg_catalog.now() THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.live-session-heartbeat',
      'session_id', p_session_id,
      'status', CASE WHEN session_record.expires_at <= pg_catalog.now() THEN 'expired' ELSE session_record.status END
    );
  END IF;
  UPDATE public.active_sessions
  SET last_active = pg_catalog.now()
  WHERE session_id = p_session_id;
  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-session-heartbeat',
    'session_id', p_session_id,
    'status', 'active',
    'last_active', pg_catalog.now()
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_visitor_profile_access_v1(
  p_visit_id UUID,
  p_action TEXT,
  p_media_kind TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.campnavi_is_admin_actor() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
  IF p_action NOT IN ('profile_opened', 'media_viewed', 'record_opened') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_PROFILE_ACCESS_ACTION';
  END IF;
  IF p_media_kind IS NOT NULL
     AND p_media_kind NOT IN ('id_front', 'id_back', 'current_photo') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_PROFILE_MEDIA_KIND';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.visitor_visits WHERE id = p_visit_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'VISITOR_VISIT_NOT_FOUND';
  END IF;
  INSERT INTO public.visitor_profile_access_events (
    admin_user_id, visitor_visit_id, action, media_kind
  ) VALUES (
    (SELECT auth.uid()), p_visit_id, p_action, p_media_kind
  );
  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-profile-access-recorded',
    'visit_id', p_visit_id,
    'action', p_action
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_visitor_access_v1(
  p_now TIMESTAMPTZ DEFAULT NULL,
  p_batch_size INTEGER DEFAULT 1000
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  now_value TIMESTAMPTZ := COALESCE(p_now, pg_catalog.now());
  batch_value INTEGER := LEAST(GREATEST(COALESCE(p_batch_size, 1000), 1), 10000);
  expired_drafts INTEGER := 0;
  deleted_access_events INTEGER := 0;
  deleted_visits INTEGER := 0;
  queued_anonymous_users INTEGER := 0;
BEGIN
  IF NOT private.campnavi_is_admin_actor() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;

  UPDATE public.visitor_visits
  SET status = 'expired', updated_at = now_value
  WHERE id IN (
    SELECT id FROM public.visitor_visits
    WHERE status = 'draft' AND draft_expires_at <= now_value
    ORDER BY draft_expires_at, id
    LIMIT batch_value
  );
  GET DIAGNOSTICS expired_drafts = ROW_COUNT;

  DELETE FROM public.visitor_profile_access_events
  WHERE id IN (
    SELECT id FROM public.visitor_profile_access_events
    WHERE created_at <= now_value - INTERVAL '90 days'
    ORDER BY created_at, id
    LIMIT batch_value
  );
  GET DIAGNOSTICS deleted_access_events = ROW_COUNT;

  INSERT INTO public.visitor_anonymous_auth_cleanup (anonymous_user_id, eligible_at)
  SELECT DISTINCT anonymous_user_id, now_value
  FROM public.visitor_visits AS visits
  WHERE visits.retention_until <= now_value
    AND visits.status <> 'active'
    AND NOT EXISTS (
      SELECT 1
      FROM public.visitor_media AS media
      WHERE media.visitor_visit_id = visits.id
    )
  ON CONFLICT (anonymous_user_id) DO UPDATE
  SET eligible_at = LEAST(visitor_anonymous_auth_cleanup.eligible_at, EXCLUDED.eligible_at);
  GET DIAGNOSTICS queued_anonymous_users = ROW_COUNT;

  DELETE FROM public.visitor_visits
  WHERE id IN (
    SELECT candidates.id FROM public.visitor_visits AS candidates
    WHERE candidates.retention_until <= now_value
      AND candidates.status <> 'active'
      AND NOT EXISTS (
        SELECT 1
        FROM public.visitor_media AS media
        WHERE media.visitor_visit_id = candidates.id
      )
    ORDER BY candidates.retention_until, candidates.id
    LIMIT batch_value
  );
  GET DIAGNOSTICS deleted_visits = ROW_COUNT;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-access-cleanup',
    'expired_drafts', expired_drafts,
    'deleted_media_metadata', 0,
    'deleted_profile_access_events', deleted_access_events,
    'deleted_visitor_visits', deleted_visits,
    'queued_anonymous_users', queued_anonymous_users
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_visitor_draft_v1(UUID, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_visitor_draft_v1(UUID, TEXT, TEXT, TEXT, TEXT)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.update_visitor_draft_v1(UUID, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_visitor_draft_v1(UUID, TEXT, TEXT)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_visitor_media_v1(UUID, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_visitor_media_v1(UUID, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.submit_visitor_visit_v1(UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_visitor_visit_v1(UUID)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.activate_visitor_visit_v1(UUID, TEXT, BIGINT, TEXT, BIGINT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_visitor_visit_v1(UUID, TEXT, BIGINT, TEXT, BIGINT)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.close_visitor_visit_v1(UUID, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_visitor_visit_v1(UUID, TEXT, TEXT)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.touch_live_session_v1(TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.touch_live_session_v1(TEXT, TEXT)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_visitor_profile_access_v1(UUID, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_visitor_profile_access_v1(UUID, TEXT, TEXT)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.cleanup_visitor_access_v1(TIMESTAMPTZ, INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cleanup_visitor_access_v1(TIMESTAMPTZ, INTEGER)
  TO authenticated, service_role;

COMMENT ON FUNCTION public.touch_live_session_v1(TEXT, TEXT) IS
  'Coordinate-free visitor heartbeat. Updates last_active only and never appends location history.';
COMMENT ON FUNCTION public.cleanup_visitor_access_v1(TIMESTAMPTZ, INTEGER) IS
  'Marks abandoned drafts and removes expired visitor records and access events. The server deletes Storage objects and their media metadata before calling this RPC.';
REVOKE ALL ON FUNCTION public.sync_visitor_visit_session_status_v1()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.enforce_live_location_retention_v1()
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;


-- Cycle 8: reduce the application to civilian and admin roles.
-- Live navigation sessions are civilian visits; admin accounts operate the
-- console and never register as visitor sessions.

BEGIN;

-- Normalize legacy runtime rows before adding the civilian-only constraints.
UPDATE public.active_sessions
SET user_type = 'civilian'
WHERE user_type IS DISTINCT FROM 'civilian';

UPDATE public.alerts
SET user_type = 'civilian'
WHERE user_type IS DISTINCT FROM 'civilian';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.active_sessions'::pg_catalog.regclass
      AND conname = 'active_sessions_civilian_user_type_check'
  ) THEN
    ALTER TABLE public.active_sessions
      ADD CONSTRAINT active_sessions_civilian_user_type_check
      CHECK (user_type = 'civilian');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.alerts'::pg_catalog.regclass
      AND conname = 'alerts_civilian_user_type_check'
  ) THEN
    ALTER TABLE public.alerts
      ADD CONSTRAINT alerts_civilian_user_type_check
      CHECK (user_type = 'civilian');
  END IF;
END;
$$;

-- Keep direct Supabase RPC calls aligned with the Node gateway: accounts with
-- an unsupported explicit app_metadata role cannot create live sessions.
CREATE OR REPLACE FUNCTION private.campnavi_is_session_actor(p_user_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    (
      (SELECT auth.uid()) IS NOT NULL
      AND (SELECT auth.uid())::TEXT = p_user_id
      AND COALESCE(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', ''), 'civilian') = 'civilian'
    )
    OR COALESCE((SELECT auth.jwt()) ->> 'role', '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin');
$$;

COMMENT ON CONSTRAINT active_sessions_civilian_user_type_check ON public.active_sessions
  IS 'Live navigation sessions are civilian visits; admins use the console.';
COMMENT ON CONSTRAINT alerts_civilian_user_type_check ON public.alerts
  IS 'Runtime alerts belong to civilian navigation visits.';

COMMIT;


-- ============================================================================
-- Lockdown Restricted Zones RLS
-- Revokes civilian/anonymous access to sensitive police restricted zone geometry.
-- Restricted zones are only evaluated server-side in calculate_safe_route and
-- must not be readable directly over PostgREST by non-admin callers.
-- ============================================================================

DROP POLICY IF EXISTS "public_read_restricted_areas" ON public.restricted_areas;
DROP POLICY IF EXISTS restricted_zones_public_read ON public.restricted_zones;
DROP POLICY IF EXISTS restricted_zones_admin_read ON public.restricted_zones;

-- Only authenticated administrators may inspect restricted zone records directly
CREATE POLICY restricted_zones_admin_read ON public.restricted_zones
FOR SELECT TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

-- Revoke direct table SELECT from anon on restricted_zones
REVOKE SELECT ON public.restricted_zones FROM anon;

-- Ensure service_role and admin authenticated users retain access
GRANT SELECT, INSERT, UPDATE, DELETE ON public.restricted_zones TO authenticated;
GRANT ALL ON public.restricted_zones TO service_role;


-- Property mapping authoring workspaces (2026-10-16)
-- Private, mutable work-in-progress is separate from immutable validated map versions.
BEGIN;

CREATE TABLE public.map_builder_workspaces (
  owner_id UUID PRIMARY KEY DEFAULT auth.uid(),
  workspace JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT map_builder_workspace_size CHECK (octet_length(workspace::TEXT) <= 8388608),
  CONSTRAINT map_builder_workspace_format CHECK (COALESCE((
    jsonb_typeof(workspace) = 'object' AND workspace ->> 'version' = '1'
    AND jsonb_typeof(workspace -> 'name') = 'string'
    AND jsonb_typeof(workspace -> 'canvas') = 'object'
    AND jsonb_typeof(workspace -> 'layout') = 'object'
    AND jsonb_typeof(workspace #> '{layout,locations}') = 'array'
    AND jsonb_typeof(workspace #> '{layout,pathways}') = 'array'
    AND jsonb_typeof(workspace #> '{layout,facility_buildings}') = 'array'
    AND jsonb_typeof(workspace #> '{layout,restricted_zones}') = 'array'
  ), false))
);
ALTER TABLE public.map_builder_workspaces ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.map_builder_workspaces FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.map_builder_workspaces TO authenticated;
GRANT ALL ON public.map_builder_workspaces TO service_role;
CREATE POLICY map_builder_workspace_owner ON public.map_builder_workspaces
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()) AND (SELECT auth.jwt()) #>> '{app_metadata,role}' = 'admin')
  WITH CHECK (owner_id = (SELECT auth.uid()) AND (SELECT auth.jwt()) #>> '{app_metadata,role}' = 'admin');

CREATE FUNCTION public.save_map_builder_workspace_v1(p_workspace JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE saved_at TIMESTAMPTZ;
BEGIN
  IF auth.uid() IS NULL OR (SELECT auth.jwt()) #>> '{app_metadata,role}' IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
  IF p_workspace IS NULL OR jsonb_typeof(p_workspace) <> 'object'
    OR octet_length(p_workspace::TEXT) > 8388608 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_BUILDER_WORKSPACE';
  END IF;
  INSERT INTO public.map_builder_workspaces(owner_id, workspace, updated_at)
    VALUES (auth.uid(), p_workspace, clock_timestamp())
    ON CONFLICT (owner_id) DO UPDATE SET workspace = EXCLUDED.workspace, updated_at = EXCLUDED.updated_at
    RETURNING updated_at INTO saved_at;
  RETURN jsonb_build_object('saved_at', saved_at);
END;
$$;

CREATE FUNCTION public.get_map_builder_workspace_v1()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR (SELECT auth.jwt()) #>> '{app_metadata,role}' IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
  RETURN (SELECT jsonb_build_object('workspace', workspace, 'saved_at', updated_at)
    FROM public.map_builder_workspaces WHERE owner_id = auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION public.save_map_builder_workspace_v1(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_map_builder_workspace_v1() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_map_builder_workspace_v1(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_map_builder_workspace_v1() TO authenticated;

-- Keep one routing engine. Change only canvas selection in the existing V2
-- implementation; all geometry, wall, restricted-zone, snapping and pgRouting
-- checks continue to execute in that implementation. The preview override is
-- honored only for a JWT-authorized administrator and only for a draft.
DO $migration$
DECLARE
  definition TEXT := pg_get_functiondef('public.calculate_safe_route_v2(double precision,double precision,double precision,double precision,double precision,bigint,text)'::regprocedure);
  original_filter TEXT := E'WHERE c.is_active\n    AND c.status = ''published''';
  preview_filter TEXT := E'WHERE (\n    (COALESCE((SELECT auth.jwt()) #>> ''{app_metadata,role}'', '''') = ''admin''\n      AND NULLIF(current_setting(''campnavi.admin_preview_canvas'', true), '''') IS NOT NULL\n      AND c.id::TEXT = current_setting(''campnavi.admin_preview_canvas'', true)\n      AND c.status = ''draft'')\n    OR (NULLIF(current_setting(''campnavi.admin_preview_canvas'', true), '''') IS NULL\n      AND c.is_active AND c.status = ''published'')\n  )';
BEGIN
  definition := replace(definition, E'\r\n', E'\n');
  IF strpos(definition, 'campnavi.admin_preview_canvas') = 0 THEN
    IF strpos(definition, original_filter) = 0 THEN
      RAISE EXCEPTION 'Safe-route canvas selection changed; review the draft-preview migration before applying.';
    END IF;
    EXECUTE replace(definition, original_filter, preview_filter);
  END IF;
END;
$migration$;

CREATE FUNCTION public.calculate_draft_route_v1(
  p_canvas_id UUID, start_lat DOUBLE PRECISION, start_lng DOUBLE PRECISION,
  dest_lat DOUBLE PRECISION, dest_lng DOUBLE PRECISION,
  p_expected_map_version BIGINT, p_request_id TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  validation JSONB;
  route JSONB;
  previous_preview TEXT := current_setting('campnavi.admin_preview_canvas', true);
BEGIN
  IF auth.uid() IS NULL OR (SELECT auth.jwt()) #>> '{app_metadata,role}' IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
  -- Prevent activation or geometry changes while this snapshot is being tested.
  PERFORM 1 FROM public.map_canvases
    WHERE id = p_canvas_id AND status = 'draft' AND version = p_expected_map_version FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'DRAFT_VERSION_REQUIRED';
  END IF;
  validation := public.validate_map_version(p_canvas_id);
  IF NOT COALESCE((validation ->> 'valid')::BOOLEAN, false) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'MAP_LAYOUT_INVALID',
      DETAIL = 'Check and repair this draft before testing its routes.';
  END IF;
  PERFORM set_config('campnavi.admin_preview_canvas', p_canvas_id::TEXT, true);
  route := public.calculate_safe_route_v2(start_lat, start_lng, dest_lat, dest_lng,
    50.0, p_expected_map_version, p_request_id);
  PERFORM set_config('campnavi.admin_preview_canvas', COALESCE(previous_preview, ''), true);
  RETURN route;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('campnavi.admin_preview_canvas', COALESCE(previous_preview, ''), true);
  RAISE;
END;
$$;
REVOKE ALL ON FUNCTION public.calculate_draft_route_v1(UUID,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,BIGINT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calculate_draft_route_v1(UUID,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,BIGINT,TEXT) TO authenticated;

COMMENT ON TABLE public.map_builder_workspaces IS 'Administrator-owned incomplete work. Never consumed by public map or routing reads.';
COMMENT ON FUNCTION public.calculate_draft_route_v1(UUID,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,BIGINT,TEXT)
  IS 'Tests a validated draft using the V2 routing engine without publishing or activating it.';
COMMIT;

