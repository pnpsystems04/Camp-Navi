-- Forward-only correction. Never activates a release or replaces a workspace.
-- Generated source geometry still needs review if a connector or review metadata
-- was removed from an imported backup. Legacy hand-authored graphs remain valid.
CREATE FUNCTION camp_navigation.requires_verified_review(g JSONB) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT COALESCE(g#>>'{review,status}','')='proposed'
    OR (COALESCE(g#>>'{review,status}','')<>'verified' AND EXISTS(
      SELECT 1 FROM jsonb_array_elements(g->'edges') AS e(item)
      WHERE COALESCE(e.item->>'sourceUrl','')<>'' OR e.item->>'id' ~ '^(campus-|starter-|osm-way-)'
    ));
$$;
REVOKE ALL ON FUNCTION camp_navigation.requires_verified_review(JSONB) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION camp_navigation.public_network(g JSONB) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH permitted AS (SELECT NOT camp_navigation.requires_verified_review(g) AS ok),
  places AS (
    SELECT p.item FROM jsonb_array_elements(g->'places') AS p(item), permitted
    WHERE permitted.ok AND p.item->>'access'='public' AND p.item->'point'<>'null'::JSONB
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
REVOKE ALL ON FUNCTION camp_navigation.public_network(JSONB) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.activate_navigation_network_v1(p_network JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE reached TEXT[]; e JSONB; entrance JSONB;
BEGIN
  PERFORM camp_navigation.assert_admin(); PERFORM camp_navigation.assert_network(p_network); PERFORM camp_navigation.assert_review(p_network);
  IF camp_navigation.requires_verified_review(p_network) THEN RAISE EXCEPTION 'REVIEW_REQUIRED'; END IF;
  reached:=camp_navigation.reachable_nodes(camp_navigation.routing_network(p_network));
  FOR e IN SELECT x FROM jsonb_array_elements(p_network->'edges') x WHERE x->>'access'='public' AND (x->>'open')::BOOLEAN LOOP
    IF camp_navigation.edge_blocked(p_network,e) THEN RAISE EXCEPTION 'RESTRICTED_PATH'; END IF;
    IF NOT (e->>'source'=ANY(reached) AND e->>'target'=ANY(reached)) THEN RAISE EXCEPTION 'PUBLIC_PATH_DISCONNECTED'; END IF;
  END LOOP;
  FOR entrance IN SELECT x FROM jsonb_array_elements(p_network->'entrances') x WHERE (x->>'approved')::BOOLEAN AND EXISTS(SELECT 1 FROM jsonb_array_elements(p_network->'places') p WHERE p->>'id'=x->>'placeId' AND p->>'access'='public' AND p->'point'<>'null'::JSONB) LOOP
    IF NOT entrance->>'nodeId'=ANY(reached) THEN RAISE EXCEPTION 'ENTRANCE_UNREACHABLE'; END IF;
  END LOOP;
  RETURN camp_navigation.activate_reviewed_network(p_network);
END $$;
REVOKE ALL ON FUNCTION public.activate_navigation_network_v1(JSONB) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.activate_navigation_network_v1(JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.navigation_network_policy_v1() RETURNS JSONB
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT '{"version":3}'::JSONB $$;
REVOKE ALL ON FUNCTION public.navigation_network_policy_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.navigation_network_policy_v1() TO anon,authenticated;
