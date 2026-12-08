-- Cycle 2: complete the alert FK index and make route failures machine-readable.
BEGIN;

CREATE INDEX IF NOT EXISTS idx_alerts_session_id
  ON public.alerts (session_id);

-- CREATE OR REPLACE preserves existing ACLs. Remove any direct anon grants
-- left by the historical default-function privileges on administrative RPCs.
REVOKE ALL ON FUNCTION public.publish_map_features(JSONB, JSONB, JSONB)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.publish_map_layout(
  TEXT, TEXT, TEXT, TEXT,
  DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  JSONB, JSONB, JSONB, JSONB
) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.activate_map_canvas(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_map_layout_version(UUID) FROM PUBLIC, anon;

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

  start_point := extensions.ST_SetSRID(
    extensions.ST_MakePoint(start_lng, start_lat),
    4326
  );
  dest_point := extensions.ST_SetSRID(
    extensions.ST_MakePoint(dest_lng, dest_lat),
    4326
  );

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

COMMIT;
