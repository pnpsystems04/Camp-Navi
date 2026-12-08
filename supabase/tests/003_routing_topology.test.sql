BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(7);

TRUNCATE TABLE public.map_canvases RESTART IDENTITY CASCADE;

CREATE OR REPLACE FUNCTION public.cycle4_test_create_routing_canvas(
  p_name TEXT,
  p_closure_count INTEGER
)
RETURNS UUID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  new_canvas_id UUID;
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
    created_by
  ) VALUES (
    p_name,
    'cycle-2/routing.png',
    'routing.png',
    'image/png',
    14.59,
    121.03,
    14.62,
    121.06,
    NULL
  )
  RETURNING id INTO new_canvas_id;

  INSERT INTO public.pathways (canvas_id, name, geom)
  SELECT
    new_canvas_id,
    edge.name,
    extensions.ST_GeomFromText(edge.wkt, 4326)::extensions.geometry(LineString, 4326)
  FROM (
    VALUES
      ('direct', 'LINESTRING(121.0400 14.6000, 121.0420 14.6000)'),
      ('west detour', 'LINESTRING(121.0400 14.6000, 121.0400 14.6010)'),
      ('north detour', 'LINESTRING(121.0400 14.6010, 121.0420 14.6010)'),
      ('east detour', 'LINESTRING(121.0420 14.6010, 121.0420 14.6000)')
  ) AS edge(name, wkt);

  IF p_closure_count >= 1 THEN
    INSERT INTO public.restricted_zones (canvas_id, name, geom)
    VALUES (
      new_canvas_id,
      'Direct edge closure',
      extensions.ST_GeomFromText(
        'POLYGON((121.0408 14.5998,121.0412 14.5998,121.0412 14.6002,121.0408 14.6002,121.0408 14.5998))',
        4326
      )::extensions.geometry(Polygon, 4326)
    );
  END IF;

  IF p_closure_count >= 2 THEN
    INSERT INTO public.restricted_zones (canvas_id, name, geom)
    VALUES (
      new_canvas_id,
      'North edge closure',
      extensions.ST_GeomFromText(
        'POLYGON((121.0408 14.6008,121.0412 14.6008,121.0412 14.6012,121.0408 14.6012,121.0408 14.6008))',
        4326
      )::extensions.geometry(Polygon, 4326)
    );
  END IF;

  IF p_closure_count >= 3 THEN
    INSERT INTO public.restricted_zones (canvas_id, name, geom)
    VALUES (
      new_canvas_id,
      'Complete network closure',
      extensions.ST_GeomFromText(
        'POLYGON((121.0398 14.5998,121.0422 14.5998,121.0422 14.6012,121.0398 14.6012,121.0398 14.5998))',
        4326
      )::extensions.geometry(Polygon, 4326)
    );
  END IF;

  PERFORM set_config('campnavi.audit_context', 'publication_rpc', true);
  UPDATE public.map_canvases SET is_active = false WHERE is_active;
  UPDATE public.map_canvases
  SET status = 'published',
      published_at = now(),
      is_active = true
  WHERE id = new_canvas_id;

  RETURN new_canvas_id;
END;
$$;

SELECT throws_ok(
  $test$
    SELECT *
    FROM public.calculate_safe_route(14.6000, 121.0400, 14.6000, 121.0420)
  $test$,
  'P0001',
  'NO_ACTIVE_MAP',
  'routing reports the stable error when no map is active'
);

CREATE TEMP TABLE routing_canvas_state (
  scenario TEXT PRIMARY KEY,
  canvas_id UUID NOT NULL
) ON COMMIT DROP;

INSERT INTO routing_canvas_state (scenario, canvas_id)
VALUES ('detour', public.cycle4_test_create_routing_canvas('Routing detour fixture', 1));

SELECT ok(
  (
    SELECT bool_and(source IS NOT NULL AND target IS NOT NULL)
    FROM public.pathways
    WHERE canvas_id = (
      SELECT canvas_id FROM routing_canvas_state WHERE scenario = 'detour'
    )
  ),
  'the pathway write trigger creates source and target topology'
);

SELECT is(
  (
    SELECT count(DISTINCT vertex_id)
    FROM public.pathways
    CROSS JOIN LATERAL (VALUES (source), (target)) AS vertices(vertex_id)
    WHERE canvas_id = (
      SELECT canvas_id FROM routing_canvas_state WHERE scenario = 'detour'
    )
  ),
  4::BIGINT,
  'shared endpoints collapse into four routable vertices'
);

SELECT is(
  (
    SELECT count(*)
    FROM public.pathways AS p
    JOIN public.restricted_zones AS rz
      ON rz.canvas_id = p.canvas_id AND rz.is_active
    WHERE p.canvas_id = (
      SELECT canvas_id FROM routing_canvas_state WHERE scenario = 'detour'
    )
      AND extensions.ST_Intersects(p.geom, rz.geom)
  ),
  1::BIGINT,
  'the first closure intersects only the direct edge'
);

SELECT ok(
  (
    SELECT total_length_m > 300
    FROM public.calculate_safe_route(14.6000, 121.0400, 14.6000, 121.0420)
  ),
  'routing excludes the restricted direct edge and uses the longer detour'
);

INSERT INTO routing_canvas_state (scenario, canvas_id)
VALUES ('split', public.cycle4_test_create_routing_canvas('Routing split fixture', 2));

SELECT throws_ok(
  $test$
    SELECT *
    FROM public.calculate_safe_route(14.6000, 121.0400, 14.6000, 121.0420)
  $test$,
  'P0001',
  'NO_SAFE_ROUTE',
  'routing reports NO_SAFE_ROUTE when restrictions split the graph'
);

INSERT INTO routing_canvas_state (scenario, canvas_id)
VALUES ('closed', public.cycle4_test_create_routing_canvas('Routing closed fixture', 3));

SELECT throws_ok(
  $test$
    SELECT *
    FROM public.calculate_safe_route(14.6000, 121.0400, 14.6000, 121.0420)
  $test$,
  'P0001',
  'NO_USABLE_NETWORK',
  'routing reports NO_USABLE_NETWORK when every edge is restricted'
);

SELECT * FROM finish();
ROLLBACK;
