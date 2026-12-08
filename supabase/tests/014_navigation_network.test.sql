-- Real PostGIS/pgRouting acceptance; every workspace/release write rolls back.
BEGIN;
DO $test$
DECLARE
  g JSONB := '{"version":1,"name":"Routing fixture","entryNodeId":"a","nodes":[{"id":"a","point":[121.053,14.608]},{"id":"b","point":[121.0532,14.608]},{"id":"c","point":[121.0534,14.608]},{"id":"d","point":[121.0532,14.6084]}],"places":[{"id":"place","name":"Fixture destination","code":"FIX","aliases":[],"point":[121.0534,14.608],"access":"public"}],"entrances":[{"id":"entry","placeId":"place","nodeId":"c","name":"Entrance","approved":true}],"edges":[{"id":"ab","source":"a","target":"b","coordinates":[[121.053,14.608],[121.0532,14.608]],"access":"public","open":true,"direction":"both"},{"id":"bc","source":"c","target":"b","coordinates":[[121.0534,14.608],[121.0532,14.608]],"access":"public","open":true,"direction":"both"},{"id":"ad","source":"a","target":"d","coordinates":[[121.053,14.608],[121.0532,14.6084]],"access":"public","open":true,"direction":"both"},{"id":"dc","source":"d","target":"c","coordinates":[[121.0532,14.6084],[121.0534,14.608]],"access":"public","open":true,"direction":"both"}]}'::JSONB;
  blocked JSONB; result JSONB; alternate JSONB; release JSONB; projected JSONB;
  admin_id UUID; denied BOOLEAN; original_releases BIGINT;
BEGIN
  SELECT id INTO admin_id FROM auth.users WHERE raw_app_meta_data->>'role'='admin' LIMIT 1;
  IF admin_id IS NULL THEN RAISE EXCEPTION 'A development administrator is required for this test'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'app_metadata',jsonb_build_object('role','admin'))::TEXT,true);
  SELECT count(*) INTO original_releases FROM camp_navigation.releases;
  result:=public.calculate_navigation_route_v1(ARRAY['place'],NULL,NULL,g);
  IF result->'edgeIds'<>'["ab","bc"]'::JSONB OR result->'coordinates'->0<>'[121.053,14.608]'::JSONB
    OR result->'coordinates'->2<>'[121.0534,14.608]'::JSONB THEN RAISE EXCEPTION 'Shortest route or reverse geometry failed'; END IF;

  blocked:=jsonb_set(g,'{edges,1,open}','false');
  alternate:=public.calculate_navigation_route_v1(ARRAY['place'],NULL,NULL,blocked);
  IF alternate->'edgeIds'<>'["ad","dc"]'::JSONB OR (alternate->>'distanceM')::FLOAT<=(result->>'distanceM')::FLOAT THEN RAISE EXCEPTION 'Closure did not reroute'; END IF;
  blocked:=jsonb_set(g,'{edges,1,access}','"restricted"');
  IF public.calculate_navigation_route_v1(ARRAY['place'],NULL,NULL,blocked)->'edgeIds'<>'["ad","dc"]'::JSONB THEN RAISE EXCEPTION 'Restricted edge was used'; END IF;
  blocked:=jsonb_set(g,'{edges,1,direction}','"forward"');
  IF public.calculate_navigation_route_v1(ARRAY['place'],NULL,NULL,blocked)->'edgeIds'<>'["ad","dc"]'::JSONB THEN RAISE EXCEPTION 'One-way rule failed'; END IF;

  blocked:=jsonb_set(jsonb_set(g,'{edges,1,open}','false'),'{edges,2,open}','false');
  denied:=false;
  BEGIN PERFORM public.calculate_navigation_route_v1(ARRAY['place'],NULL,NULL,blocked);
  EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%NO_AVAILABLE_ROUTE%' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'Disconnected entrance returned a route'; END IF;

  IF public.calculate_navigation_route_v1(ARRAY['place'],'c',NULL,g)->>'status'<>'already_there' THEN RAISE EXCEPTION 'Same-node handling failed'; END IF;
  alternate:=public.calculate_navigation_route_v1(ARRAY['place'],NULL,'[121.0531,14.608]'::JSONB,g);
  IF (alternate->>'distanceM')::FLOAT >= (result->>'distanceM')::FLOAT OR (alternate->>'distanceM')::FLOAT<1 THEN RAISE EXCEPTION 'GPS partial edge distance failed'; END IF;
  denied:=false;
  BEGIN PERFORM public.calculate_navigation_route_v1(ARRAY['place'],NULL,'[121.054,14.609]'::JSONB,g);
  EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%START_OFF_NETWORK%' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'Off-network GPS was accepted'; END IF;
  alternate:=public.calculate_navigation_route_v1(ARRAY['place','@gate'],NULL,NULL,g);
  IF jsonb_array_length(alternate->'legs')<>2 OR abs((alternate->>'distanceM')::FLOAT-2*(result->>'distanceM')::FLOAT)>0.01 THEN RAISE EXCEPTION 'Ordered itinerary failed'; END IF;

  blocked:=g||jsonb_build_object('reference',jsonb_build_object('private','image'),'nodes',g->'nodes'||'[{"id":"private","point":[121.0533,14.6082]}]'::JSONB,
    'edges',g->'edges'||'[{"id":"secret","source":"a","target":"private","coordinates":[[121.053,14.608],[121.0533,14.6082]],"access":"restricted","open":true,"direction":"both"}]'::JSONB,
    'places',g->'places'||'[{"id":"private-place","name":"Private place","code":"PRIVATE","aliases":[],"point":[121.0533,14.6082],"access":"restricted"}]'::JSONB);
  projected:=camp_navigation.public_network(blocked);
  IF projected ? 'reference' OR projected::TEXT LIKE '%private-place%' OR projected::TEXT LIKE '%secret%' OR projected::TEXT LIKE '%"private"%' THEN RAISE EXCEPTION 'Private data leaked'; END IF;

  PERFORM public.save_navigation_network_v1(g);
  IF public.get_navigation_network_v1(true)->'network'<>g THEN RAISE EXCEPTION 'Workspace did not round trip'; END IF;
  PERFORM set_config('request.jwt.claims','{"sub":"a0000000-0000-4000-8000-000000000002","app_metadata":{"role":"admin"}}',true);
  IF public.get_navigation_network_v1(true) IS NOT NULL THEN RAISE EXCEPTION 'Another admin could read the workspace'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'app_metadata',jsonb_build_object('role','civilian'))::TEXT,true);
  denied:=false;
  BEGIN PERFORM public.calculate_navigation_route_v1(ARRAY['place'],NULL,NULL,g);
  EXCEPTION WHEN insufficient_privilege THEN denied:=true; END;
  IF NOT denied THEN RAISE EXCEPTION 'Civilian could submit a private graph'; END IF;
  IF has_table_privilege('anon','camp_navigation.workspaces','SELECT') OR has_table_privilege('authenticated','camp_navigation.releases','SELECT')
    OR has_function_privilege('anon','public.save_navigation_network_v1(jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected private access'; END IF;

  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin_id,'app_metadata',jsonb_build_object('role','admin'))::TEXT,true);
  release:=public.activate_navigation_network_v1(g);
  PERFORM set_config('request.jwt.claims','{}',true);
  alternate:=public.calculate_navigation_route_v1(ARRAY['place'],NULL,NULL,NULL,release->>'networkId');
  IF alternate->'edgeIds'<>result->'edgeIds' THEN RAISE EXCEPTION 'Public and draft routing disagree'; END IF;
  denied:=false;
  BEGIN PERFORM public.calculate_navigation_route_v1(ARRAY['place'],NULL,NULL,NULL,'stale-release');
  EXCEPTION WHEN OTHERS THEN IF SQLERRM LIKE '%NETWORK_CHANGED%' THEN denied:=true; ELSE RAISE; END IF; END;
  IF NOT denied THEN RAISE EXCEPTION 'Stale release accepted'; END IF;
END
$test$;
SELECT 'PASS: shortest path, orientation, closures, restrictions, one-way, unreachable, same-node, GPS partial/off-network, itinerary, privacy, workspace isolation, public/draft parity, stale-release checks' AS navigation_acceptance;
ROLLBACK;
