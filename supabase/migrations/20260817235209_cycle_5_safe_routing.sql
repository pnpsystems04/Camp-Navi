-- Cycle 5: GPS-safe, version-aware routing and publish-time topology checks.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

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

COMMIT;
