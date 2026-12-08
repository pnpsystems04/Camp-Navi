-- Separate travel graphs without replacing a workspace or activating any release.
-- Legacy paths and entrances remain walking-only until explicitly classified.
ALTER FUNCTION camp_navigation.assert_network(JSONB) RENAME TO assert_network_geometry;
CREATE FUNCTION camp_navigation.assert_network(g JSONB) RETURNS VOID
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE item JSONB; modes JSONB;
BEGIN
  PERFORM camp_navigation.assert_network_geometry(g);
  FOR item IN SELECT value FROM jsonb_array_elements((g->'edges') || (g->'entrances')) LOOP
    IF item ? 'modes' THEN
      modes:=item->'modes';
      IF jsonb_typeof(modes) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_TRAVEL_PERMISSIONS'; END IF;
      IF jsonb_array_length(modes) NOT BETWEEN 1 AND 2
        OR EXISTS(SELECT 1 FROM jsonb_array_elements(modes) m WHERE jsonb_typeof(m) IS DISTINCT FROM 'string' OR m #>> '{}' NOT IN ('walk','vehicle'))
        OR (SELECT count(*) FROM jsonb_array_elements(modes)) <> (SELECT count(DISTINCT m) FROM jsonb_array_elements(modes) m)
      THEN RAISE EXCEPTION 'INVALID_TRAVEL_PERMISSIONS'; END IF;
    END IF;
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(g->'edges') LOOP
    IF (item ? 'pathType' AND COALESCE(item->>'pathType','') NOT IN ('road','footway','crossing','steps'))
      OR (COALESCE(item->'modes','["walk"]'::JSONB) ? 'vehicle' AND COALESCE(item->>'pathType','') <> 'road')
      OR (item ? 'vehicleDirection' AND COALESCE(item->>'vehicleDirection','') NOT IN ('both','forward','reverse'))
    THEN RAISE EXCEPTION 'INVALID_TRAVEL_PERMISSIONS'; END IF;
  END LOOP;
END $$;

CREATE FUNCTION camp_navigation.for_travel_mode(g JSONB, mode TEXT) RETURNS JSONB
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT jsonb_set(jsonb_set(g,'{edges}',COALESCE((
    SELECT jsonb_agg(CASE WHEN mode='vehicle' THEN e || jsonb_build_object('direction',COALESCE(e->>'vehicleDirection',e->>'direction')) ELSE e END)
    FROM jsonb_array_elements(g->'edges') e
    WHERE COALESCE(e->'modes','["walk"]'::JSONB) ? mode
      AND (mode<>'vehicle' OR e->>'pathType'='road')
  ),'[]'::JSONB)),'{entrances}',COALESCE((
    SELECT jsonb_agg(e) FROM jsonb_array_elements(g->'entrances') e WHERE COALESCE(e->'modes','["walk"]'::JSONB) ? mode
  ),'[]'::JSONB));
$$;

CREATE FUNCTION public.calculate_navigation_route_v2(p_destinations TEXT[], p_start_node TEXT DEFAULT NULL,
  p_start_point JSONB DEFAULT NULL,p_draft JSONB DEFAULT NULL,p_expected_network_id TEXT DEFAULT NULL,p_travel_mode TEXT DEFAULT 'walk') RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE g JSONB; release_id TEXT; current_node TEXT; destination TEXT; entrance JSONB; best JSONB; leg JSONB; best_node TEXT;
  legs JSONB:='[]'; coords JSONB:='[]'; edge_ids JSONB:='[]'; total DOUBLE PRECISION:=0; part JSONB;
  start_geom extensions.geometry; geom extensions.geometry; candidate extensions.geometry; nearest JSONB; best_distance DOUBLE PRECISION:=3.01;
  distance DOUBLE PRECISION; fraction DOUBLE PRECISION; gps_id TEXT; left_edge JSONB; right_edge JSONB;
BEGIN
  IF p_travel_mode IS NULL OR p_travel_mode NOT IN ('walk','vehicle') THEN RAISE EXCEPTION 'INVALID_TRAVEL_MODE'; END IF;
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
  PERFORM camp_navigation.assert_review(g);
  g:=camp_navigation.for_travel_mode(camp_navigation.routing_network(g),p_travel_mode);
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
  RETURN jsonb_build_object('travelMode',p_travel_mode,'status',CASE WHEN total=0 THEN 'already_there' ELSE 'found' END,'networkId',release_id,
    'coordinates',coords,'distanceM',total,'edgeIds',edge_ids,'stops',to_jsonb(p_destinations),'legs',legs);
END $$;

-- Old clients get a walking graph; this endpoint cannot mix vehicle-only roads into a walk.
CREATE OR REPLACE FUNCTION public.calculate_navigation_route_v1(p_destinations TEXT[], p_start_node TEXT DEFAULT NULL,
  p_start_point JSONB DEFAULT NULL,p_draft JSONB DEFAULT NULL,p_expected_network_id TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.calculate_navigation_route_v2(p_destinations,p_start_node,p_start_point,p_draft,p_expected_network_id,'walk');
$$;
CREATE OR REPLACE FUNCTION public.navigation_network_policy_v1() RETURNS JSONB
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT '{"version":4}'::JSONB $$;
REVOKE ALL ON FUNCTION camp_navigation.assert_network(JSONB), camp_navigation.assert_network_geometry(JSONB), camp_navigation.for_travel_mode(JSONB,TEXT) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.calculate_navigation_route_v2(TEXT[],TEXT,JSONB,JSONB,TEXT,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_navigation_route_v2(TEXT[],TEXT,JSONB,JSONB,TEXT,TEXT) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.calculate_navigation_route_v1(TEXT[],TEXT,JSONB,JSONB,TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.calculate_navigation_route_v1(TEXT[],TEXT,JSONB,JSONB,TEXT) TO anon,authenticated;
