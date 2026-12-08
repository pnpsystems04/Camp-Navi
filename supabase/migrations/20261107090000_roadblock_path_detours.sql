-- Add path closures without deleting legacy records or changing table grants.
ALTER TABLE public.camp_roadblocks
  ADD COLUMN path_edge_id text,
  ADD COLUMN path_coordinates jsonb,
  ADD CONSTRAINT roadblock_path_shape CHECK (
    (path_edge_id IS NULL AND path_coordinates IS NULL)
    OR (path_edge_id IS NOT NULL AND path_edge_id ~ '^[a-zA-Z0-9_-]{1,100}$'
      AND path_coordinates IS NOT NULL AND CASE WHEN jsonb_typeof(path_coordinates)='array'
        THEN jsonb_array_length(path_coordinates) BETWEEN 2 AND 1000 ELSE false END)
  );

-- Routing uses persisted active closures, never a caller-supplied exclusion list.
CREATE FUNCTION camp_navigation.avoid_saved_roadblocks(g JSONB) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH active_closures AS MATERIALIZED (
    SELECT path_edge_id, radius_meters,
      CASE WHEN path_coordinates IS NOT NULL THEN extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(
        jsonb_build_object('type','LineString','coordinates',path_coordinates)::TEXT),4326) END AS path_geom,
      extensions.ST_SetSRID(extensions.ST_MakePoint(longitude,latitude),4326)::extensions.geography AS center_geom
    FROM public.camp_roadblocks WHERE is_active AND starts_at<=now() AND expires_at>now()
  ), candidates AS (
    SELECT e.item, extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(
      jsonb_build_object('type','LineString','coordinates',e.item->'coordinates')::TEXT),4326) AS geom
    FROM jsonb_array_elements(g->'edges') AS e(item)
  )
  SELECT jsonb_set(g,'{edges}',COALESCE((SELECT jsonb_agg(c.item) FROM candidates c
    WHERE NOT EXISTS(SELECT 1 FROM active_closures b WHERE CASE WHEN b.path_geom IS NOT NULL
      THEN c.item->>'id'=b.path_edge_id OR extensions.ST_Length(extensions.ST_CollectionExtract(
        extensions.ST_Intersection(c.geom,b.path_geom),2)::extensions.geography)>0.05
      ELSE extensions.ST_DWithin(c.geom::extensions.geography,b.center_geom,b.radius_meters) END)
  ),'[]'::JSONB));
$$;
REVOKE ALL ON FUNCTION camp_navigation.avoid_saved_roadblocks(JSONB) FROM PUBLIC,anon,authenticated;

-- Apply before GPS snapping and Dijkstra. Publication validation stays independent of temporary closures.
DO $$
DECLARE definition TEXT; anchor TEXT:='g:=camp_navigation.for_travel_mode(camp_navigation.routing_network(g),p_travel_mode);';
BEGIN
  SELECT pg_get_functiondef('public.calculate_navigation_route_v2(text[],text,jsonb,jsonb,text,text)'::regprocedure) INTO definition;
  IF position(anchor IN definition)=0 THEN RAISE EXCEPTION 'Unsupported navigation route version; inspect before applying roadblock detours.'; END IF;
  EXECUTE replace(definition,anchor,anchor||' g:=camp_navigation.avoid_saved_roadblocks(g);');
END $$;
CREATE OR REPLACE FUNCTION public.navigation_network_policy_v1() RETURNS JSONB
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT '{"version":5,"roadblockDetours":true}'::JSONB $$;
