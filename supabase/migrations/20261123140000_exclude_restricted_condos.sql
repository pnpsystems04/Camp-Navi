-- Exclude restricted officer condominiums from public navigation projections
-- and strip them from existing saved map drafts and workspaces.
-- Releases remain immutable; public_network() filters them on read.

CREATE OR REPLACE FUNCTION camp_navigation.is_restricted_condo_place(p JSONB) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT COALESCE(p->>'id', '') IN (
    'reference-5f706ee3b367bd6b',
    'campus-reference-5f706ee3b367bd6b',
    'reference-4913a4292cccdfdc',
    'campus-reference-4913a4292cccdfdc'
  )
  OR COALESCE(p->>'name', '') ~* '\mcondo(minium)?s?\M'
  OR COALESCE(p->>'code', '') ~* '\mcondo(minium)?s?\M'
  OR (
    jsonb_typeof(p->'aliases') = 'array'
    AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements_text(p->'aliases') AS a(val)
      WHERE a.val ~* '\mcondo(minium)?s?\M'
    )
  );
$$;
REVOKE ALL ON FUNCTION camp_navigation.is_restricted_condo_place(JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION camp_navigation.strip_restricted_condos(g JSONB) RETURNS JSONB
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  WITH remaining_places AS (
    SELECT p.item
    FROM jsonb_array_elements(COALESCE(g->'places', '[]'::JSONB)) AS p(item)
    WHERE NOT camp_navigation.is_restricted_condo_place(p.item)
  ),
  remaining_entrances AS (
    SELECT e.item
    FROM jsonb_array_elements(COALESCE(g->'entrances', '[]'::JSONB)) AS e(item)
    WHERE EXISTS (
      SELECT 1
      FROM remaining_places p
      WHERE p.item->>'id' = e.item->>'placeId'
    )
  )
  SELECT jsonb_set(
    jsonb_set(
      g,
      '{places}',
      COALESCE((SELECT jsonb_agg(item) FROM remaining_places), '[]'::JSONB)
    ),
    '{entrances}',
    COALESCE((SELECT jsonb_agg(item) FROM remaining_entrances), '[]'::JSONB)
  );
$$;
REVOKE ALL ON FUNCTION camp_navigation.strip_restricted_condos(JSONB) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION camp_navigation.public_network(g JSONB) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH permitted AS (SELECT NOT camp_navigation.requires_verified_review(g) AS ok),
  places AS (
    SELECT p.item FROM jsonb_array_elements(g->'places') AS p(item), permitted
    WHERE permitted.ok AND p.item->>'access'='public' AND p.item->'point'<>'null'::JSONB
      AND NOT camp_navigation.is_restricted_condo_place(p.item)
  ), entrances AS (
    SELECT e.item FROM jsonb_array_elements(g->'entrances') AS e(item)
    WHERE (e.item->>'approved')::BOOLEAN AND EXISTS(SELECT 1 FROM places p WHERE p.item->>'id'=e.item->>'placeId')
  ), edges AS (
    SELECT e.item FROM jsonb_array_elements(g->'edges') AS e(item), permitted
    WHERE permitted.ok AND e.item->>'access'='public' AND NOT camp_navigation.edge_blocked(g,e.item)
  ), nodes AS (
    SELECT n.item FROM jsonb_array_elements(g->'nodes') AS n(item)
    WHERE n.item->>'id'=g->>'entryNodeId'
      OR EXISTS(SELECT 1 FROM edges e WHERE n.item->>'id' IN(e.item->>'source',e.item->>'target'))
      OR EXISTS(SELECT 1 FROM entrances e WHERE n.item->>'id'=e.item->>'nodeId')
  )
  SELECT jsonb_build_object('version',1,'name',g->>'name','entryNodeId',g->>'entryNodeId',
    'nodes',COALESCE((SELECT jsonb_agg(item) FROM nodes),'[]'::JSONB),
    'edges',COALESCE((SELECT jsonb_agg(item) FROM edges),'[]'::JSONB),
    'places',COALESCE((SELECT jsonb_agg(item) FROM places),'[]'::JSONB),
    'entrances',COALESCE((SELECT jsonb_agg(item) FROM entrances),'[]'::JSONB));
$$;
REVOKE ALL ON FUNCTION camp_navigation.public_network(JSONB) FROM PUBLIC, anon, authenticated;

UPDATE camp_navigation.map_versions
SET network = camp_navigation.strip_restricted_condos(network)
WHERE EXISTS (
  SELECT 1
  FROM jsonb_array_elements(COALESCE(network->'places', '[]'::JSONB)) AS p(item)
  WHERE camp_navigation.is_restricted_condo_place(p.item)
);

UPDATE camp_navigation.workspaces
SET network = camp_navigation.strip_restricted_condos(network),
    updated_at = now()
WHERE EXISTS (
  SELECT 1
  FROM jsonb_array_elements(COALESCE(network->'places', '[]'::JSONB)) AS p(item)
  WHERE camp_navigation.is_restricted_condo_place(p.item)
);
