-- Fresh navigation authoring. No legacy map data or active map is changed.
-- Workspaces retain incomplete records; immutable releases feed one routing
-- implementation for both administrator previews and public navigation.
CREATE SCHEMA IF NOT EXISTS camp_navigation;
REVOKE ALL ON SCHEMA camp_navigation FROM PUBLIC, anon, authenticated;

CREATE TABLE camp_navigation.workspaces (
  owner_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  network JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE camp_navigation.releases (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  network JSONB NOT NULL,
  active BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX camp_navigation_one_active ON camp_navigation.releases(active) WHERE active;
ALTER TABLE camp_navigation.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE camp_navigation.releases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA camp_navigation FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA camp_navigation FROM PUBLIC, anon, authenticated;

CREATE FUNCTION camp_navigation.assert_admin() RETURNS VOID
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.jwt() #>> '{app_metadata,role}' IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
END $$;

CREATE FUNCTION camp_navigation.point(p JSONB) RETURNS extensions.geometry
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE geom extensions.geometry;
BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'array' OR jsonb_array_length(p) <> 2
    OR jsonb_typeof(p->0) IS DISTINCT FROM 'number' OR jsonb_typeof(p->1) IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'INVALID_COORDINATE';
  END IF;
  geom := extensions.ST_SetSRID(extensions.ST_MakePoint((p->>0)::DOUBLE PRECISION,(p->>1)::DOUBLE PRECISION),4326);
  IF NOT extensions.ST_Covers(extensions.ST_GeomFromText(
    'POLYGON((121.050085 14.609657,121.054872 14.610760,121.056697 14.606704,121.052081 14.604571,121.050085 14.609657))',4326),geom) THEN
    RAISE EXCEPTION 'COORDINATE_OUTSIDE_CAMP';
  END IF;
  RETURN geom;
END $$;

CREATE FUNCTION camp_navigation.assert_network(g JSONB) RETURNS VOID
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE key TEXT; item JSONB; endpoint JSONB; geom extensions.geometry; n INTEGER; a JSONB; b JSONB;
BEGIN
  IF pg_column_size(g) > 8388608 OR g->>'version' IS DISTINCT FROM '1'
    OR jsonb_typeof(g->'name') IS DISTINCT FROM 'string' OR length(btrim(g->>'name')) NOT BETWEEN 1 AND 160
    OR COALESCE(g->>'entryNodeId','') !~ '^[a-zA-Z0-9_-]{1,100}$' THEN RAISE EXCEPTION 'INVALID_NETWORK'; END IF;
  FOREACH key IN ARRAY ARRAY['nodes','edges','places','entrances'] LOOP
    IF jsonb_typeof(g->key) IS DISTINCT FROM 'array' OR jsonb_array_length(g->key) > (CASE WHEN key='edges' THEN 5000 ELSE 2000 END) THEN RAISE EXCEPTION 'INVALID_NETWORK_COLLECTION'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(g->key) x WHERE jsonb_typeof(x) <> 'object' OR COALESCE(x->>'id','') !~ '^[a-zA-Z0-9_-]{1,100}$')
      OR (SELECT count(*) FROM jsonb_array_elements(g->key)) <> (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(g->key) x) THEN RAISE EXCEPTION 'DUPLICATE_OR_INVALID_ID'; END IF;
  END LOOP;
  IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(g->'nodes') x WHERE x->>'id'=g->>'entryNodeId') THEN RAISE EXCEPTION 'ENTRY_NODE_REQUIRED'; END IF;
  FOR item IN SELECT * FROM jsonb_array_elements(g->'nodes') LOOP PERFORM camp_navigation.point(item->'point'); END LOOP;
  FOR item IN SELECT * FROM jsonb_array_elements(g->'places') LOOP
    IF jsonb_typeof(item->'name') IS DISTINCT FROM 'string' OR length(btrim(item->>'name')) NOT BETWEEN 1 AND 250
      OR jsonb_typeof(item->'code') IS DISTINCT FROM 'string' OR length(item->>'code')>80
      OR COALESCE(item->>'access','') NOT IN ('public','personnel','restricted')
      OR jsonb_typeof(item->'aliases') IS DISTINCT FROM 'array' OR jsonb_array_length(item->'aliases')>20
      OR EXISTS(SELECT 1 FROM jsonb_array_elements(item->'aliases') alias WHERE jsonb_typeof(alias)<>'string' OR length(alias#>>'{}')>250) THEN RAISE EXCEPTION 'INVALID_PLACE'; END IF;
    IF item->'point' IS DISTINCT FROM 'null'::JSONB THEN PERFORM camp_navigation.point(item->'point'); END IF;
    IF item ? 'height' AND (jsonb_typeof(item->'height') <> 'number' OR (item->>'height')::DOUBLE PRECISION NOT BETWEEN 0.1 AND 150) THEN RAISE EXCEPTION 'INVALID_HEIGHT'; END IF;
    IF item ? 'footprint' THEN
      IF jsonb_typeof(item->'footprint')<>'array' OR jsonb_array_length(item->'footprint') NOT BETWEEN 4 AND 500 THEN RAISE EXCEPTION 'INVALID_FOOTPRINT'; END IF;
      FOR endpoint IN SELECT * FROM jsonb_array_elements(item->'footprint') LOOP PERFORM camp_navigation.point(endpoint); END LOOP;
      geom := extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(jsonb_build_object('type','Polygon','coordinates',jsonb_build_array(item->'footprint'))::TEXT),4326);
      IF NOT extensions.ST_IsValid(geom) OR extensions.ST_IsEmpty(geom) THEN RAISE EXCEPTION 'INVALID_FOOTPRINT'; END IF;
    END IF;
  END LOOP;
  FOR item IN SELECT * FROM jsonb_array_elements(g->'edges') LOOP
    IF COALESCE(item->>'access','') NOT IN ('public','personnel','restricted') OR jsonb_typeof(item->'open') IS DISTINCT FROM 'boolean'
      OR COALESCE(item->>'direction','') NOT IN ('both','forward','reverse') OR item->>'source'=item->>'target'
      OR jsonb_typeof(item->'coordinates') IS DISTINCT FROM 'array' OR jsonb_array_length(item->'coordinates') NOT BETWEEN 2 AND 1000 THEN RAISE EXCEPTION 'INVALID_PATH'; END IF;
    SELECT x->'point' INTO a FROM jsonb_array_elements(g->'nodes') x WHERE x->>'id'=item->>'source';
    SELECT x->'point' INTO b FROM jsonb_array_elements(g->'nodes') x WHERE x->>'id'=item->>'target';
    IF a IS NULL OR b IS NULL THEN RAISE EXCEPTION 'PATH_NODE_MISSING'; END IF;
    n := jsonb_array_length(item->'coordinates');
    IF extensions.ST_Distance(camp_navigation.point(a)::extensions.geography,camp_navigation.point(item->'coordinates'->0)::extensions.geography)>0.05
      OR extensions.ST_Distance(camp_navigation.point(b)::extensions.geography,camp_navigation.point(item->'coordinates'->(n-1))::extensions.geography)>0.05 THEN RAISE EXCEPTION 'PATH_ENDPOINT_MISMATCH'; END IF;
    FOR endpoint IN SELECT * FROM jsonb_array_elements(item->'coordinates') LOOP PERFORM camp_navigation.point(endpoint); END LOOP;
    geom := extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(jsonb_build_object('type','LineString','coordinates',item->'coordinates')::TEXT),4326);
    IF NOT extensions.ST_IsSimple(geom) OR extensions.ST_Length(geom::extensions.geography)<0.05 THEN RAISE EXCEPTION 'INVALID_PATH_GEOMETRY'; END IF;
  END LOOP;
  FOR item IN SELECT * FROM jsonb_array_elements(g->'entrances') LOOP
    IF jsonb_typeof(item->'approved') IS DISTINCT FROM 'boolean' OR jsonb_typeof(item->'name') IS DISTINCT FROM 'string' OR length(item->>'name')>250
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(g->'places') p WHERE p->>'id'=item->>'placeId')
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(g->'nodes') p WHERE p->>'id'=item->>'nodeId') THEN RAISE EXCEPTION 'INVALID_ENTRANCE'; END IF;
  END LOOP;
END $$;

CREATE FUNCTION camp_navigation.public_network(g JSONB) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH places AS (SELECT x FROM jsonb_array_elements(g->'places') x WHERE x->>'access'='public' AND x->'point'<>'null'::JSONB),
  entrances AS (SELECT x FROM jsonb_array_elements(g->'entrances') x WHERE (x->>'approved')::BOOLEAN AND EXISTS(SELECT 1 FROM places p WHERE p.x->>'id'=x->>'placeId')),
  edges AS (SELECT x FROM jsonb_array_elements(g->'edges') x WHERE x->>'access'='public'),
  nodes AS (SELECT x FROM jsonb_array_elements(g->'nodes') x WHERE x->>'id'=g->>'entryNodeId'
    OR EXISTS(SELECT 1 FROM edges e WHERE x->>'id' IN (e.x->>'source',e.x->>'target'))
    OR EXISTS(SELECT 1 FROM entrances e WHERE x->>'id'=e.x->>'nodeId'))
  SELECT jsonb_build_object('version',1,'name',g->>'name','entryNodeId',g->>'entryNodeId',
    'nodes',COALESCE((SELECT jsonb_agg(x) FROM nodes),'[]'::JSONB), 'edges',COALESCE((SELECT jsonb_agg(x) FROM edges),'[]'::JSONB),
    'places',COALESCE((SELECT jsonb_agg(x) FROM places),'[]'::JSONB),'entrances',COALESCE((SELECT jsonb_agg(x) FROM entrances),'[]'::JSONB));
$$;

CREATE FUNCTION camp_navigation.route_leg(g JSONB, start_id TEXT, end_id TEXT) RETURNS JSONB
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE start_vertex BIGINT; end_vertex BIGINT; edge_sql TEXT; step RECORD; edge JSONB; point JSONB;
  coords JSONB := '[]'; edge_ids JSONB := '[]'; total DOUBLE PRECISION := 0; forward BOOLEAN;
BEGIN
  SELECT ord INTO start_vertex FROM jsonb_array_elements(g->'nodes') WITH ORDINALITY AS n(x,ord) WHERE x->>'id'=start_id;
  SELECT ord INTO end_vertex FROM jsonb_array_elements(g->'nodes') WITH ORDINALITY AS n(x,ord) WHERE x->>'id'=end_id;
  IF start_vertex IS NULL OR end_vertex IS NULL THEN RETURN NULL; END IF;
  IF start_vertex=end_vertex THEN
    RETURN jsonb_build_object('distanceM',0,'coordinates',jsonb_build_array(g->'nodes'->(start_vertex::INTEGER-1)->'point'),'edgeIds','[]'::JSONB);
  END IF;
  edge_sql := format($query$
    WITH data AS (SELECT %L::JSONB AS g),
    nodes AS (SELECT x->>'id' id,ord::BIGINT vertex FROM data,jsonb_array_elements(g->'nodes') WITH ORDINALITY AS n(x,ord)),
    edges AS (SELECT x,ord::BIGINT id,extensions.ST_Length(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(jsonb_build_object('type','LineString','coordinates',x->'coordinates')::TEXT),4326)::extensions.geography) meters
      FROM data,jsonb_array_elements(g->'edges') WITH ORDINALITY AS e(x,ord) WHERE x->>'access'='public' AND (x->>'open')::BOOLEAN)
    SELECT e.id,a.vertex source,b.vertex target,CASE WHEN x->>'direction'='reverse' THEN -1 ELSE meters END cost,
      CASE WHEN x->>'direction'='forward' THEN -1 ELSE meters END reverse_cost FROM edges e JOIN nodes a ON a.id=x->>'source' JOIN nodes b ON b.id=x->>'target'
  $query$,g::TEXT);
  FOR step IN SELECT * FROM extensions.pgr_dijkstra(edge_sql,start_vertex,end_vertex,true) LOOP
    IF step.edge=-1 THEN CONTINUE; END IF;
    edge := g->'edges'->(step.edge::INTEGER-1);
    forward := g->'nodes'->(step.node::INTEGER-1)->>'id'=edge->>'source';
    FOR point IN SELECT x FROM jsonb_array_elements(edge->'coordinates') WITH ORDINALITY AS c(x,ord) ORDER BY CASE WHEN forward THEN ord ELSE -ord END LOOP
      IF jsonb_array_length(coords)=0 OR coords->(jsonb_array_length(coords)-1)<>point THEN coords:=coords||jsonb_build_array(point); END IF;
    END LOOP;
    total:=total+step.cost; edge_ids:=edge_ids||jsonb_build_array(edge->>'id');
  END LOOP;
  IF jsonb_array_length(coords)=0 THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('distanceM',total,'coordinates',coords,'edgeIds',edge_ids);
END $$;

CREATE FUNCTION public.save_navigation_network_v1(p_network JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE stamp TIMESTAMPTZ;
BEGIN
  PERFORM camp_navigation.assert_admin(); PERFORM camp_navigation.assert_network(p_network);
  INSERT INTO camp_navigation.workspaces(owner_id,network) VALUES(auth.uid(),p_network)
    ON CONFLICT(owner_id) DO UPDATE SET network=EXCLUDED.network,updated_at=now() RETURNING updated_at INTO stamp;
  RETURN jsonb_build_object('savedAt',stamp);
END $$;

CREATE FUNCTION public.get_navigation_network_v1(p_draft BOOLEAN DEFAULT false) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result JSONB;
BEGIN
  IF p_draft THEN
    PERFORM camp_navigation.assert_admin();
    SELECT jsonb_build_object('network',network,'savedAt',updated_at,'networkId',NULL) INTO result FROM camp_navigation.workspaces WHERE owner_id=auth.uid();
  ELSE
    SELECT jsonb_build_object('network',camp_navigation.public_network(network),'networkId',id::TEXT,'savedAt',created_at) INTO result FROM camp_navigation.releases WHERE active;
  END IF;
  RETURN result;
END $$;

CREATE FUNCTION public.activate_navigation_network_v1(p_network JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE place JSONB; entrance JSONB; reachable BOOLEAN; release_id BIGINT; placed INTEGER:=0;
BEGIN
  PERFORM camp_navigation.assert_admin(); PERFORM camp_navigation.assert_network(p_network);
  FOR place IN SELECT x FROM jsonb_array_elements(p_network->'places') x WHERE x->>'access'='public' AND x->'point'<>'null'::JSONB LOOP
    reachable:=false; placed:=placed+1;
    FOR entrance IN SELECT x FROM jsonb_array_elements(p_network->'entrances') x WHERE x->>'placeId'=place->>'id' AND (x->>'approved')::BOOLEAN LOOP
      IF camp_navigation.route_leg(p_network-'reference',p_network->>'entryNodeId',entrance->>'nodeId') IS NOT NULL THEN reachable:=true; EXIT; END IF;
    END LOOP;
    IF NOT reachable THEN RAISE EXCEPTION 'ENTRANCE_UNREACHABLE: %',place->>'name'; END IF;
  END LOOP;
  IF placed=0 THEN RAISE EXCEPTION 'PUBLIC_DESTINATION_REQUIRED'; END IF;
  -- Serialize activation; no existing release or work-in-progress is deleted.
  PERFORM pg_advisory_xact_lock(17092026);
  UPDATE camp_navigation.releases SET active=false,updated_at=now() WHERE active;
  INSERT INTO camp_navigation.releases(owner_id,network,active) VALUES(auth.uid(),p_network-'reference',true) RETURNING id INTO release_id;
  RETURN jsonb_build_object('networkId',release_id::TEXT);
END $$;

CREATE FUNCTION public.calculate_navigation_route_v1(p_destinations TEXT[], p_start_node TEXT DEFAULT NULL,
  p_start_point JSONB DEFAULT NULL,p_draft JSONB DEFAULT NULL,p_expected_network_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE g JSONB; release_id TEXT; current_node TEXT; destination TEXT; entrance JSONB; best JSONB; leg JSONB; best_node TEXT;
  legs JSONB:='[]'; coords JSONB:='[]'; edge_ids JSONB:='[]'; total DOUBLE PRECISION:=0; part JSONB;
  start_geom extensions.geometry; geom extensions.geometry; candidate extensions.geometry; nearest JSONB; best_distance DOUBLE PRECISION:=3.01;
  distance DOUBLE PRECISION; fraction DOUBLE PRECISION; gps_id TEXT; left_edge JSONB; right_edge JSONB;
BEGIN
  IF p_destinations IS NULL OR cardinality(p_destinations) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'CHOOSE_DESTINATION'; END IF;
  IF p_draft IS NOT NULL THEN
    PERFORM camp_navigation.assert_admin(); PERFORM camp_navigation.assert_network(p_draft); g:=p_draft-'reference';
  ELSE
    SELECT network,id::TEXT INTO g,release_id FROM camp_navigation.releases WHERE active;
    IF g IS NULL THEN RAISE EXCEPTION 'NETWORK_UNAVAILABLE'; END IF;
    IF p_expected_network_id IS NOT NULL AND p_expected_network_id<>release_id THEN RAISE EXCEPTION 'NETWORK_CHANGED'; END IF;
    g:=camp_navigation.public_network(g);
    IF p_start_node IS NOT NULL AND p_start_node<>g->>'entryNodeId' THEN RAISE EXCEPTION 'INVALID_PUBLIC_START'; END IF;
  END IF;
  current_node:=COALESCE(p_start_node,g->>'entryNodeId');
  IF p_start_point IS NOT NULL THEN
    start_geom:=camp_navigation.point(p_start_point);
    FOR part IN SELECT x FROM jsonb_array_elements(g->'edges') x WHERE x->>'access'='public' AND (x->>'open')::BOOLEAN LOOP
      geom:=extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(jsonb_build_object('type','LineString','coordinates',part->'coordinates')::TEXT),4326);
      distance:=extensions.ST_Distance(start_geom::extensions.geography,geom::extensions.geography);
      IF distance<best_distance THEN best_distance:=distance; nearest:=part; candidate:=geom; END IF;
    END LOOP;
    -- Conservative on-path starts only. No fabricated off-network connector.
    IF nearest IS NULL OR best_distance>3 THEN RAISE EXCEPTION 'START_OFF_NETWORK'; END IF;
    fraction:=extensions.ST_LineLocatePoint(candidate,start_geom);
    IF fraction<0.000001 THEN current_node:=nearest->>'source';
    ELSIF fraction>0.999999 THEN current_node:=nearest->>'target';
    ELSE
      gps_id:='gps_'||replace(gen_random_uuid()::TEXT,'-',''); current_node:=gps_id;
      g:=jsonb_set(g,'{nodes}',g->'nodes'||jsonb_build_array(jsonb_build_object('id',gps_id,'point',extensions.ST_AsGeoJSON(extensions.ST_LineInterpolatePoint(candidate,fraction))::JSONB->'coordinates')));
      left_edge:=nearest||jsonb_build_object('id',gps_id||'_a','target',gps_id,'coordinates',extensions.ST_AsGeoJSON(extensions.ST_LineSubstring(candidate,0,fraction))::JSONB->'coordinates');
      right_edge:=nearest||jsonb_build_object('id',gps_id||'_b','source',gps_id,'coordinates',extensions.ST_AsGeoJSON(extensions.ST_LineSubstring(candidate,fraction,1))::JSONB->'coordinates');
      g:=jsonb_set(g,'{edges}',(SELECT COALESCE(jsonb_agg(x),'[]'::JSONB) FROM jsonb_array_elements(g->'edges') x WHERE x->>'id'<>nearest->>'id')||jsonb_build_array(left_edge,right_edge));
    END IF;
  END IF;
  FOREACH destination IN ARRAY p_destinations LOOP
    best:=NULL; best_node:=NULL;
    IF destination='@gate' THEN best:=camp_navigation.route_leg(g,current_node,g->>'entryNodeId'); best_node:=g->>'entryNodeId';
    ELSE
      IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(g->'places') x WHERE x->>'id'=destination AND x->>'access'='public' AND x->'point'<>'null'::JSONB) THEN RAISE EXCEPTION 'DESTINATION_UNAVAILABLE'; END IF;
      FOR entrance IN SELECT x FROM jsonb_array_elements(g->'entrances') x WHERE x->>'placeId'=destination AND (x->>'approved')::BOOLEAN LOOP
        leg:=camp_navigation.route_leg(g,current_node,entrance->>'nodeId');
        IF leg IS NOT NULL AND (best IS NULL OR (leg->>'distanceM')::DOUBLE PRECISION<(best->>'distanceM')::DOUBLE PRECISION) THEN best:=leg; best_node:=entrance->>'nodeId'; END IF;
      END LOOP;
    END IF;
    IF best IS NULL THEN RAISE EXCEPTION 'NO_AVAILABLE_ROUTE'; END IF;
    legs:=legs||jsonb_build_array(best||jsonb_build_object('placeId',destination));
    FOR part IN SELECT * FROM jsonb_array_elements(best->'coordinates') LOOP
      IF jsonb_array_length(coords)=0 OR coords->(jsonb_array_length(coords)-1)<>part THEN coords:=coords||jsonb_build_array(part); END IF;
    END LOOP;
    edge_ids:=edge_ids||(best->'edgeIds'); total:=total+(best->>'distanceM')::DOUBLE PRECISION; current_node:=best_node;
  END LOOP;
  RETURN jsonb_build_object('status',CASE WHEN total=0 THEN 'already_there' ELSE 'found' END,'networkId',release_id,
    'coordinates',coords,'distanceM',total,'edgeIds',edge_ids,'stops',to_jsonb(p_destinations),'legs',legs);
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA camp_navigation FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_navigation_network_v1(JSONB) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.get_navigation_network_v1(BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.activate_navigation_network_v1(JSONB) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.calculate_navigation_route_v1(TEXT[],TEXT,JSONB,JSONB,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_navigation_network_v1(JSONB),public.activate_navigation_network_v1(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_navigation_network_v1(BOOLEAN),public.calculate_navigation_route_v1(TEXT[],TEXT,JSONB,JSONB,TEXT) TO anon,authenticated;
