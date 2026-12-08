-- Qualify correlated JSON records so nodes/entrances refer to the outer
-- record rather than an inner CTE column with the same name.
CREATE OR REPLACE FUNCTION camp_navigation.public_network(g JSONB) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH places AS (
    SELECT p.item FROM jsonb_array_elements(g->'places') AS p(item)
    WHERE p.item->>'access'='public' AND p.item->'point'<>'null'::JSONB
  ), entrances AS (
    SELECT e.item FROM jsonb_array_elements(g->'entrances') AS e(item)
    WHERE (e.item->>'approved')::BOOLEAN
      AND EXISTS(SELECT 1 FROM places p WHERE p.item->>'id'=e.item->>'placeId')
  ), edges AS (
    SELECT e.item FROM jsonb_array_elements(g->'edges') AS e(item) WHERE e.item->>'access'='public'
  ), nodes AS (
    SELECT n.item FROM jsonb_array_elements(g->'nodes') AS n(item)
    WHERE n.item->>'id'=g->>'entryNodeId'
      OR EXISTS(SELECT 1 FROM edges e WHERE n.item->>'id' IN (e.item->>'source',e.item->>'target'))
      OR EXISTS(SELECT 1 FROM entrances e WHERE n.item->>'id'=e.item->>'nodeId')
  )
  SELECT jsonb_build_object('version',1,'name',g->>'name','entryNodeId',g->>'entryNodeId',
    'nodes',COALESCE((SELECT jsonb_agg(item) FROM nodes),'[]'::JSONB),
    'edges',COALESCE((SELECT jsonb_agg(item) FROM edges),'[]'::JSONB),
    'places',COALESCE((SELECT jsonb_agg(item) FROM places),'[]'::JSONB),
    'entrances',COALESCE((SELECT jsonb_agg(item) FROM entrances),'[]'::JSONB));
$$;
