/** Isolated local PostGIS/pgRouting verification. Never connects to a hosted project. */
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { createCrameArterialNetwork } from "../src/features/network/crameArterialNetwork";
import { createCrameCampusNetwork } from "../src/features/network/crameCampusNetwork";
import { confirmNetworkReview, draftRouteNetwork } from "../src/features/network/networkReview";
import { solveClientNavigationRoute } from "../src/features/network/clientRouteSolver";
import type { NavigationNetwork } from "../src/features/network/types";

const container = process.env.CAMP_NAVI_TEST_CONTAINER ?? "camp-navi-postgres";
const database = `campnavi_navigation_qa_${process.pid}`;
const literal = (value: unknown) => `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`;
function psql(db: string, sql: string) {
  const result = spawnSync("docker", ["exec", "-i", container, "psql", "-X", "-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1", "-q", "-A", "-t"], { input: sql, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(result.stderr || result.error?.message || "Local PostGIS verification failed.");
  return result.stdout.trim();
}
let created = false;
try {
  psql("postgres", `CREATE DATABASE "${database}";`); created = true;
  const starter = process.argv.includes("--campus") ? createCrameCampusNetwork() : createCrameArterialNetwork();
  const reviewed = confirmNetworkReview(starter, "qa-fixture", "Isolated automated fixture review; not an operational field approval");
  const bent: NavigationNetwork = {version:1,name:"Synthetic projection fixture",entryNodeId:"a",nodes:[{id:"a",point:[121.053,14.608]},{id:"c",point:[121.0533,14.6077]}],edges:[{id:"bent",source:"a",target:"c",coordinates:[[121.053,14.608],[121.0533,14.608],[121.0533,14.6077]],access:"public",open:true,direction:"both"}],places:[{id:"target",name:"Fixture",code:"QA",aliases:[],point:[121.0533,14.6077],access:"public"}],entrances:[{id:"door",placeId:"target",nodeId:"c",name:"Fixture door",approved:true}]};
  const bendRoute=solveClientNavigationRoute({network:bent,destinations:["target"],startPoint:[121.0533,14.608]});
  const migrationName = readdirSync("supabase/migrations").find((name) => name.endsWith("_navigation_review_and_visibility.sql"))!;
  const sourceReviewMigration = readdirSync("supabase/migrations").find((name) => name.endsWith("_navigation_source_review_guard.sql"))!;
  const migrations = ["20261017064654_navigation_network_builder.sql", "20261017064744_navigation_pgrouting_search_path.sql", "20261017070144_navigation_entry_coordinate.sql", "20261017070407_navigation_public_projection.sql", migrationName, sourceReviewMigration].map((name) => readFileSync(`supabase/migrations/${name}`, "utf8")).join("\n");
  const missingReviewCases = [createCrameArterialNetwork(), createCrameCampusNetwork()].flatMap((network) => {
    const missing = draftRouteNetwork(network);
    return [missing, { ...missing, edges: missing.edges.filter((edge) => !edge.id.endsWith("gate-connection")) }];
  });
  const missingReviewChecks = missingReviewCases.map((network) => `
    candidate:=${literal(network)};
    IF jsonb_array_length(camp_navigation.public_network(candidate)->'edges')<>0
      OR jsonb_array_length(camp_navigation.public_network(candidate)->'places')<>0
      OR jsonb_array_length(camp_navigation.public_network(candidate)->'entrances')<>0 THEN RAISE EXCEPTION 'Missing review source content leaked'; END IF;
    BEGIN PERFORM public.activate_navigation_network_v1(candidate); RAISE EXCEPTION 'Missing review source graph activated';
      EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REVIEW_REQUIRED' THEN RAISE; END IF; END;`).join("\n");
  const routeChecks = starter.entrances.map((entrance) => {
    const client = solveClientNavigationRoute({ network: draftRouteNetwork(starter), destinations: [entrance.placeId, "@gate"] });
    return `r:=public.calculate_navigation_route_v1(ARRAY['${entrance.placeId}','@gate'],NULL,NULL,g,NULL);
      IF abs((r->>'distanceM')::float8-${client.distanceM})>greatest(1,${client.distanceM}*0.01) OR jsonb_array_length(r->'legs')<>2 THEN RAISE EXCEPTION 'Client/server route mismatch'; END IF;`;
  }).join("\n");
  const sql = `BEGIN;
    DO $$ BEGIN IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; END $$;
    CREATE SCHEMA extensions; CREATE EXTENSION postgis WITH SCHEMA extensions; CREATE EXTENSION pgrouting WITH SCHEMA extensions;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id UUID PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub',true),'')::UUID $$;
    CREATE FUNCTION auth.jwt() RETURNS JSONB LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claims',true),''),'{}')::JSONB $$;
    ${migrations}
    INSERT INTO auth.users VALUES('00000000-0000-4000-8000-000000000001');
    SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
    SELECT set_config('request.jwt.claims','{"app_metadata":{"role":"admin"}}',true);
    DO $$ DECLARE r JSONB; candidate JSONB; projected JSONB; item JSONB; g JSONB:=${literal(starter)}; checked JSONB:=${literal(reviewed)}; BEGIN
      PERFORM public.save_navigation_network_v1(g);
      IF jsonb_array_length(camp_navigation.public_network(g)->'edges')<>0 THEN RAISE EXCEPTION 'Proposed paths leaked'; END IF;
      BEGIN PERFORM public.activate_navigation_network_v1(g); RAISE EXCEPTION 'Proposed graph activated'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REVIEW_REQUIRED' THEN RAISE; END IF; END;
      ${missingReviewChecks}
      ${routeChecks}
      r:=public.calculate_navigation_route_v1(ARRAY['target'],NULL,'[121.0533,14.608]',${literal(bent)},NULL);
      IF r->'coordinates'->0<>'[121.0533,14.608]'::JSONB OR abs((r->>'distanceM')::float8-${bendRoute.distanceM})>1 THEN RAISE EXCEPTION 'Interior vertex projection mismatch'; END IF;
      IF (public.navigation_network_policy_v1()->>'version')::INTEGER<>3 THEN RAISE EXCEPTION 'Policy version missing'; END IF;
      r:=public.activate_navigation_network_v1(checked);
      IF r->>'networkId' IS NULL THEN RAISE EXCEPTION 'No release identity'; END IF;
      IF jsonb_array_length(public.get_navigation_network_v1(false)->'network'->'edges')=0 THEN RAISE EXCEPTION 'Reviewed public map missing'; END IF;
      projected:=public.get_navigation_network_v1(false)->'network';
      FOR item IN SELECT value FROM jsonb_array_elements(projected->'edges') LOOP
        IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(projected->'nodes') AS n(value) WHERE n.value->>'id'=item->>'source')
          OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(projected->'nodes') AS n(value) WHERE n.value->>'id'=item->>'target') THEN RAISE EXCEPTION 'Public edge endpoint missing from projected nodes'; END IF;
      END LOOP;
      FOR item IN SELECT value FROM jsonb_array_elements(projected->'entrances') LOOP
        IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(projected->'nodes') AS n(value) WHERE n.value->>'id'=item->>'nodeId') THEN RAISE EXCEPTION 'Public entrance node missing from projection'; END IF;
      END LOOP;
      BEGIN PERFORM public.calculate_navigation_route_v1(ARRAY['starter-hospital'],NULL,NULL,NULL,'wrong-version'); RAISE EXCEPTION 'Version check bypassed'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'NETWORK_CHANGED' THEN RAISE; END IF; END;
      g:=jsonb_set(checked,'{restrictedAreas}','[{"id":"fixture-zone","coordinates":[[121.05299,14.60970],[121.05302,14.60970],[121.05302,14.60972],[121.05299,14.60972],[121.05299,14.60970]]}]');
      IF jsonb_array_length(camp_navigation.public_network(g)->'edges')>=jsonb_array_length(checked->'edges') THEN RAISE EXCEPTION 'Restriction did not filter'; END IF;
      IF camp_navigation.public_network(g) ? 'restrictedAreas' OR camp_navigation.public_network(g) ? 'review' THEN RAISE EXCEPTION 'Private review data leaked'; END IF;
      BEGIN PERFORM public.activate_navigation_network_v1(g); RAISE EXCEPTION 'Restricted path activated'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'RESTRICTED_PATH' THEN RAISE; END IF; END;
    END $$;
    CREATE TABLE public.map_canvases(id UUID PRIMARY KEY,is_active BOOLEAN,status TEXT);
    CREATE TABLE public.restricted_zones(canvas_id UUID, is_active BOOLEAN,geom extensions.geometry);
    INSERT INTO public.map_canvases VALUES('00000000-0000-4000-8000-000000000002',true,'published');
    INSERT INTO public.restricted_zones VALUES('00000000-0000-4000-8000-000000000002',true,extensions.ST_GeomFromText('POLYGON((121.05299 14.60970,121.05302 14.60970,121.05302 14.60972,121.05299 14.60972,121.05299 14.60970))',4326));
    DO $$ BEGIN IF jsonb_array_length(public.get_navigation_network_v1(false)->'network'->'edges')>=${reviewed.edges.length} THEN RAISE EXCEPTION 'Operational restricted zone was ignored'; END IF; END $$;
    SET LOCAL ROLE anon;
    SELECT CASE WHEN jsonb_array_length(public.get_navigation_network_v1(false)->'network'->'edges')>0 THEN 'Anonymous public projection passed' ELSE 'FAIL' END;
    DO $$ BEGIN BEGIN PERFORM public.activate_navigation_network_v1('{}'); RAISE EXCEPTION 'Anonymous activation allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
    RESET ROLE;
    SELECT 'PostGIS/pgRouting: source routes, GPS projection, missing-review guards, complete public nodes, publication, version checks, draft/operational restrictions, and anonymous access passed';
    ROLLBACK;`;
  console.log(psql(database, sql));
} finally {
  if (created) psql("postgres", `DROP DATABASE "${database}";`);
}
