-- Cycle 5 repeatable database benchmark.
--
-- The synthetic fixture covers a representative Camp Crame-sized WGS84
-- envelope with 760 pathway segments, 400 graph vertices, 8 active closures,
-- and 50 building footprints. It intentionally measures the current full-map
-- topology rebuild before proposing narrower rebuild machinery.
--
-- Database targets:
--   full topology rebuild: <= 2,000 ms
--   safe-route v2 p95:     <=   250 ms
--
-- The companion phone target (DEV-1 measurement): end-to-end route p95
-- <= 1,500 ms on the agreed low-end Android test device.

BEGIN;
SET LOCAL statement_timeout = '90s';
SELECT set_config('campnavi.audit_context', 'publication_rpc', true);

TRUNCATE TABLE public.map_canvases RESTART IDENTITY CASCADE;

CREATE TEMP TABLE cycle5_benchmark_canvas ON COMMIT DROP AS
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
    'Cycle 5 Camp Crame-scale benchmark',
    'benchmark/cycle-5-grid.png',
    'cycle-5-grid.png',
    'image/png',
    14.599,
    121.044,
    14.621,
    121.066,
    NULL
  )
  RETURNING id, version
)
SELECT id, version FROM inserted;

CREATE TEMP TABLE cycle5_benchmark_samples (
  metric TEXT NOT NULL,
  run_number INTEGER,
  elapsed_ms DOUBLE PRECISION NOT NULL
) ON COMMIT DROP;

DO $$
DECLARE
  started_at TIMESTAMPTZ;
BEGIN
  started_at := clock_timestamp();

  WITH grid AS (
    SELECT
      121.045::DOUBLE PRECISION AS west,
      14.600::DOUBLE PRECISION AS south,
      0.001::DOUBLE PRECISION AS step
  ), edges AS (
    SELECT
      pg_catalog.format('horizontal-%s-%s', row_number, column_number) AS name,
      extensions.ST_MakeLine(
        extensions.ST_SetSRID(extensions.ST_MakePoint(
          grid.west + column_number * grid.step,
          grid.south + row_number * grid.step
        ), 4326),
        extensions.ST_SetSRID(extensions.ST_MakePoint(
          grid.west + (column_number + 1) * grid.step,
          grid.south + row_number * grid.step
        ), 4326)
      )::extensions.geometry(LineString, 4326) AS geom
    FROM grid
    CROSS JOIN generate_series(0, 19) AS rows(row_number)
    CROSS JOIN generate_series(0, 18) AS columns(column_number)
    UNION ALL
    SELECT
      pg_catalog.format('vertical-%s-%s', row_number, column_number),
      extensions.ST_MakeLine(
        extensions.ST_SetSRID(extensions.ST_MakePoint(
          grid.west + column_number * grid.step,
          grid.south + row_number * grid.step
        ), 4326),
        extensions.ST_SetSRID(extensions.ST_MakePoint(
          grid.west + column_number * grid.step,
          grid.south + (row_number + 1) * grid.step
        ), 4326)
      )::extensions.geometry(LineString, 4326)
    FROM grid
    CROSS JOIN generate_series(0, 18) AS rows(row_number)
    CROSS JOIN generate_series(0, 19) AS columns(column_number)
  )
  INSERT INTO public.pathways (canvas_id, name, geom)
  SELECT canvas.id, edge.name, edge.geom
  FROM cycle5_benchmark_canvas AS canvas
  CROSS JOIN edges AS edge;

  INSERT INTO pg_temp.cycle5_benchmark_samples (
    metric,
    run_number,
    elapsed_ms
  ) VALUES (
    'initial_insert_and_topology',
    1,
    extract(epoch FROM (clock_timestamp() - started_at)) * 1000
  );
END;
$$;

INSERT INTO public.restricted_zones (canvas_id, name, geom)
SELECT
  canvas.id,
  pg_catalog.format('benchmark-closure-%s', closure_number),
  extensions.ST_MakeEnvelope(
    121.045 + closure_number * 0.002 - 0.00008,
    14.608 - 0.00008,
    121.045 + closure_number * 0.002 + 0.00008,
    14.608 + 0.00008,
    4326
  )::extensions.geometry(Polygon, 4326)
FROM cycle5_benchmark_canvas AS canvas
CROSS JOIN generate_series(1, 8) AS closures(closure_number);

INSERT INTO public.facility_buildings (
  canvas_id,
  name,
  code,
  is_public,
  access_level,
  geom
)
SELECT
  canvas.id,
  pg_catalog.format('Benchmark building %s', building_number),
  pg_catalog.format('BENCH_%s', building_number),
  false,
  'restricted',
  extensions.ST_MakeEnvelope(
    121.04515 + (building_number % 10) * 0.0018,
    14.60015 + (building_number / 10) * 0.0018,
    121.04555 + (building_number % 10) * 0.0018,
    14.60055 + (building_number / 10) * 0.0018,
    4326
  )::extensions.geometry(Polygon, 4326)
FROM cycle5_benchmark_canvas AS canvas
CROSS JOIN generate_series(0, 49) AS buildings(building_number);

DO $$
DECLARE
  started_at TIMESTAMPTZ;
BEGIN
  started_at := clock_timestamp();
  UPDATE public.pathways
  SET geom = geom
  WHERE canvas_id = (SELECT id FROM pg_temp.cycle5_benchmark_canvas);

  INSERT INTO pg_temp.cycle5_benchmark_samples (
    metric,
    run_number,
    elapsed_ms
  ) VALUES (
    'full_topology_rebuild',
    1,
    extract(epoch FROM (clock_timestamp() - started_at)) * 1000
  );
END;
$$;

UPDATE public.map_canvases
SET status = 'published',
    published_at = now(),
    is_active = true
WHERE id = (SELECT id FROM cycle5_benchmark_canvas);

-- Warm caches and extension code paths before collecting route samples.
SELECT public.calculate_safe_route_v2(
  14.600,
  121.045,
  14.619,
  121.064,
  10,
  (SELECT version FROM cycle5_benchmark_canvas),
  'benchmark-warmup'
);

DO $$
DECLARE
  iteration INTEGER;
  started_at TIMESTAMPTZ;
BEGIN
  FOR iteration IN 1..25 LOOP
    started_at := clock_timestamp();
    PERFORM public.calculate_safe_route_v2(
      14.600,
      121.045,
      14.619,
      121.064,
      10,
      (SELECT version FROM pg_temp.cycle5_benchmark_canvas),
      'benchmark-' || iteration
    );

    INSERT INTO pg_temp.cycle5_benchmark_samples (
      metric,
      run_number,
      elapsed_ms
    ) VALUES (
      'safe_route_v2',
      iteration,
      extract(epoch FROM (clock_timestamp() - started_at)) * 1000
    );
  END LOOP;
END;
$$;

WITH route_stats AS (
  SELECT
    avg(elapsed_ms) AS mean_ms,
    percentile_cont(0.50) WITHIN GROUP (ORDER BY elapsed_ms) AS p50_ms,
    percentile_cont(0.95) WITHIN GROUP (ORDER BY elapsed_ms) AS p95_ms,
    max(elapsed_ms) AS max_ms
  FROM cycle5_benchmark_samples
  WHERE metric = 'safe_route_v2'
), topology_stats AS (
  SELECT elapsed_ms AS rebuild_ms
  FROM cycle5_benchmark_samples
  WHERE metric = 'full_topology_rebuild'
), initial_stats AS (
  SELECT elapsed_ms AS insert_and_topology_ms
  FROM cycle5_benchmark_samples
  WHERE metric = 'initial_insert_and_topology'
)
SELECT jsonb_build_object(
  'fixture', jsonb_build_object(
    'description', 'Camp Crame-scale 20x20 grid',
    'pathways', (SELECT count(*) FROM public.pathways),
    'vertices', (
      SELECT count(DISTINCT node_id)
      FROM public.pathways
      CROSS JOIN LATERAL (VALUES (source), (target)) AS nodes(node_id)
    ),
    'restricted_zones', (SELECT count(*) FROM public.restricted_zones),
    'facility_buildings', (SELECT count(*) FROM public.facility_buildings)
  ),
  'topology', jsonb_build_object(
    'initial_insert_and_topology_ms', initial_stats.insert_and_topology_ms,
    'full_rebuild_ms', topology_stats.rebuild_ms,
    'target_ms', 2000,
    'target_met', topology_stats.rebuild_ms <= 2000
  ),
  'route', jsonb_build_object(
    'iterations', 25,
    'mean_ms', route_stats.mean_ms,
    'p50_ms', route_stats.p50_ms,
    'p95_ms', route_stats.p95_ms,
    'max_ms', route_stats.max_ms,
    'target_p95_ms', 250,
    'target_met', route_stats.p95_ms <= 250
  )
) AS cycle_5_benchmark
FROM route_stats
CROSS JOIN topology_stats
CROSS JOIN initial_stats;

ROLLBACK;
