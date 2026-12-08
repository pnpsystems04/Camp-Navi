-- Forward-only policy extension. No release is activated and no workspace is replaced.
CREATE FUNCTION public.navigation_network_policy_v1() RETURNS JSONB
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT '{"version":2}'::JSONB $$;
REVOKE ALL ON FUNCTION public.navigation_network_policy_v1() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.navigation_network_policy_v1() TO anon,authenticated;

CREATE FUNCTION camp_navigation.assert_review(g JSONB) RETURNS VOID
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE r JSONB; zone JSONB; p JSONB; geom extensions.geometry;
BEGIN
  IF g ? 'review' THEN
    r:=g->'review';
    IF jsonb_typeof(r)<>'object' OR COALESCE(r->>'status','') NOT IN ('proposed','verified')
      OR jsonb_typeof(r->'source') IS DISTINCT FROM 'string' OR length(r->>'source')>2000
      OR jsonb_typeof(r->'note') IS DISTINCT FROM 'string' OR length(r->>'note')>4000 THEN RAISE EXCEPTION 'INVALID_REVIEW'; END IF;
    IF r->>'status'='verified' THEN
      IF COALESCE(length(btrim(r->>'reviewedBy')),0) NOT BETWEEN 1 AND 200 OR jsonb_typeof(r->'reviewedAt') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'INVALID_REVIEW'; END IF;
      PERFORM (r->>'reviewedAt')::TIMESTAMPTZ;
    END IF;
  END IF;
  IF g ? 'restrictedAreas' THEN
    IF jsonb_typeof(g->'restrictedAreas') IS DISTINCT FROM 'array' OR jsonb_array_length(g->'restrictedAreas')>200 THEN RAISE EXCEPTION 'INVALID_RESTRICTED_AREA'; END IF;
    FOR zone IN SELECT x FROM jsonb_array_elements(g->'restrictedAreas') x LOOP
      IF COALESCE(zone->>'id','') !~ '^[a-zA-Z0-9_-]{1,100}$' OR jsonb_typeof(zone->'coordinates') IS DISTINCT FROM 'array' OR jsonb_array_length(zone->'coordinates') NOT BETWEEN 4 AND 500 THEN RAISE EXCEPTION 'INVALID_RESTRICTED_AREA'; END IF;
      FOR p IN SELECT x FROM jsonb_array_elements(zone->'coordinates') x LOOP PERFORM camp_navigation.point(p); END LOOP;
      geom:=extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(jsonb_build_object('type','Polygon','coordinates',jsonb_build_array(zone->'coordinates'))::TEXT),4326);
      IF NOT extensions.ST_IsValid(geom) OR extensions.ST_IsEmpty(geom) THEN RAISE EXCEPTION 'INVALID_RESTRICTED_AREA'; END IF;
    END LOOP;
  END IF;
END $$;

CREATE FUNCTION camp_navigation.edge_blocked(g JSONB, edge JSONB) RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE geom extensions.geometry; zone JSONB; blocked BOOLEAN:=false;
BEGIN
  geom:=extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(jsonb_build_object('type','LineString','coordinates',edge->'coordinates')::TEXT),4326);
  FOR zone IN SELECT x FROM jsonb_array_elements(COALESCE(g->'restrictedAreas','[]'::JSONB)) x LOOP
    IF extensions.ST_Intersects(geom,extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(jsonb_build_object('type','Polygon','coordinates',jsonb_build_array(zone->'coordinates'))::TEXT),4326)) THEN RETURN true; END IF;
  END LOOP;
  -- Keep the retained operational restriction owner authoritative. Nothing private is returned.
  IF to_regclass('public.restricted_zones') IS NOT NULL AND to_regclass('public.map_canvases') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.restricted_zones z JOIN public.map_canvases c ON c.id=z.canvas_id WHERE z.is_active AND c.is_active AND c.status=''published'' AND extensions.ST_Intersects($1,z.geom))' INTO blocked USING geom;
  END IF;
  RETURN blocked;
END $$;

CREATE FUNCTION camp_navigation.routing_network(g JSONB) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_set(g,'{edges}',COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(g->'edges') e WHERE NOT camp_navigation.edge_blocked(g,e)),'[]'::JSONB));
$$;

CREATE OR REPLACE FUNCTION camp_navigation.public_network(g JSONB) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH permitted AS (SELECT NOT (COALESCE(g#>>'{review,status}','')='proposed' OR (EXISTS(SELECT 1 FROM jsonb_array_elements(g->'edges') e WHERE e->>'id'='starter-gate-connection') AND COALESCE(g#>>'{review,status}','')<>'verified')) AS ok),
  places AS (SELECT x FROM jsonb_array_elements(g->'places') x,permitted WHERE permitted.ok AND x->>'access'='public' AND x->'point'<>'null'::JSONB),
  entrances AS (SELECT x FROM jsonb_array_elements(g->'entrances') x WHERE (x->>'approved')::BOOLEAN AND EXISTS(SELECT 1 FROM places p WHERE p.x->>'id'=x->>'placeId')),
  edges AS (SELECT x FROM jsonb_array_elements(g->'edges') x,permitted WHERE permitted.ok AND x->>'access'='public' AND NOT camp_navigation.edge_blocked(g,x)),
  nodes AS (SELECT x FROM jsonb_array_elements(g->'nodes') x WHERE x->>'id'=g->>'entryNodeId' OR EXISTS(SELECT 1 FROM edges e WHERE x->>'id' IN(e.x->>'source',e.x->>'target')) OR EXISTS(SELECT 1 FROM entrances e WHERE x->>'id'=e.x->>'nodeId'))
  SELECT jsonb_build_object('version',1,'name',g->>'name','entryNodeId',g->>'entryNodeId','nodes',COALESCE((SELECT jsonb_agg(x) FROM nodes),'[]'::JSONB),'edges',COALESCE((SELECT jsonb_agg(x) FROM edges),'[]'::JSONB),'places',COALESCE((SELECT jsonb_agg(x) FROM places),'[]'::JSONB),'entrances',COALESCE((SELECT jsonb_agg(x) FROM entrances),'[]'::JSONB));
$$;

CREATE FUNCTION camp_navigation.reachable_nodes(g JSONB) RETURNS TEXT[]
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH RECURSIVE links AS (
    SELECT e->>'source' a,e->>'target' b FROM jsonb_array_elements(g->'edges') e WHERE e->>'access'='public' AND (e->>'open')::BOOLEAN AND e->>'direction'<>'reverse'
    UNION ALL SELECT e->>'target',e->>'source' FROM jsonb_array_elements(g->'edges') e WHERE e->>'access'='public' AND (e->>'open')::BOOLEAN AND e->>'direction'<>'forward'
  ), reached(id) AS (SELECT g->>'entryNodeId' UNION SELECT links.b FROM links JOIN reached ON links.a=reached.id)
  SELECT array_agg(id) FROM reached;
$$;

CREATE OR REPLACE FUNCTION public.save_navigation_network_v1(p_network JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE stamp TIMESTAMPTZ;
BEGIN
  PERFORM camp_navigation.assert_admin(); PERFORM camp_navigation.assert_network(p_network); PERFORM camp_navigation.assert_review(p_network);
  INSERT INTO camp_navigation.workspaces(owner_id,network) VALUES(auth.uid(),p_network) ON CONFLICT(owner_id) DO UPDATE SET network=EXCLUDED.network,updated_at=now() RETURNING updated_at INTO stamp;
  RETURN jsonb_build_object('savedAt',stamp);
END $$;

-- Keep the existing activation implementation private; its old RPC name cannot bypass review.
ALTER FUNCTION public.activate_navigation_network_v1(JSONB) SET SCHEMA camp_navigation;
ALTER FUNCTION camp_navigation.activate_navigation_network_v1(JSONB) RENAME TO activate_reviewed_network;
REVOKE ALL ON FUNCTION camp_navigation.activate_reviewed_network(JSONB) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.activate_navigation_network_v1(p_network JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE reached TEXT[]; e JSONB; entrance JSONB;
BEGIN
  PERFORM camp_navigation.assert_admin(); PERFORM camp_navigation.assert_network(p_network); PERFORM camp_navigation.assert_review(p_network);
  IF p_network#>>'{review,status}'='proposed' OR (EXISTS(SELECT 1 FROM jsonb_array_elements(p_network->'edges') x WHERE x->>'id'='starter-gate-connection') AND COALESCE(p_network#>>'{review,status}','')<>'verified') THEN RAISE EXCEPTION 'REVIEW_REQUIRED'; END IF;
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

-- Preserve the deployed routing fixes while inserting restriction filtering before GPS projection.
DO $$
DECLARE definition TEXT; anchor TEXT:='current_node:=COALESCE(p_start_node,g->>''entryNodeId'');';
BEGIN
  SELECT pg_get_functiondef('public.calculate_navigation_route_v1(text[],text,jsonb,jsonb,text)'::regprocedure) INTO definition;
  IF position(anchor IN definition)=0 THEN RAISE EXCEPTION 'Navigation route function differs from the supported migration. Review before applying.'; END IF;
  definition:=replace(definition,anchor,'PERFORM camp_navigation.assert_review(g); g:=camp_navigation.routing_network(g); '||anchor);
  EXECUTE definition;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA camp_navigation FROM PUBLIC,anon,authenticated;
