import { readFileSync } from "node:fs";

export const OWNER = "11111111-1111-4111-8111-111111111111";
export const OTHER = "22222222-2222-4222-8222-222222222222";
export const VISIT = "33333333-3333-4333-8333-333333333333";
export const QR = "44444444-4444-4444-8444-444444444444";
export const HASH = "a".repeat(64);
export const hardeningMigration = readFileSync(new URL("../../supabase/migrations/20261104004837_prelaunch_session_media_integrity.sql", import.meta.url), "utf8");

export function productionFunction(file: string, name: string): string {
  const source = readFileSync(new URL(`../../supabase/migrations/${file}`, import.meta.url), "utf8");
  const start = source.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`);
  if (start < 0) throw new Error(`Missing production function ${name}`);
  return source.slice(start, source.indexOf("\n$$;", start) + 4);
}

/** Minimal application tables; production RPCs and RLS run unchanged.
 * PGlite uses spatial stand-ins. The isolated Supabase run uses real PostGIS/Storage/Auth. */
export function prelaunchSchema(realServices = false): string {
  return `
  ${realServices ? "" : `CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
  CREATE SCHEMA auth; CREATE SCHEMA storage;
  CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $$;
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(auth.jwt()->>'sub','')::uuid $$;
  CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text,metadata jsonb,UNIQUE(bucket_id,name));
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  GRANT USAGE ON SCHEMA storage,auth TO authenticated,anon,service_role;
  GRANT SELECT,INSERT,DELETE ON storage.objects TO authenticated;
  `}
  CREATE SCHEMA IF NOT EXISTS private; CREATE SCHEMA IF NOT EXISTS extensions;
  GRANT USAGE ON SCHEMA public,private TO authenticated,service_role;
  ${realServices ? "CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;" : `
  CREATE DOMAIN extensions.geography AS jsonb;
  CREATE FUNCTION extensions.ST_MakePoint(double precision,double precision) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_array($1,$2) $$;
  CREATE FUNCTION extensions.ST_SetSRID(jsonb,integer) RETURNS jsonb LANGUAGE sql AS $$ SELECT $1 $$;
  CREATE FUNCTION extensions.ST_Distance(extensions.geography,extensions.geography) RETURNS double precision LANGUAGE sql AS $$
    SELECT sqrt(power(($1->>0)::float-($2->>0)::float,2)+power(($1->>1)::float-($2->>1)::float,2))*111000 $$;
  `}
  CREATE TABLE public.gates(id text PRIMARY KEY,code text UNIQUE,name text,latitude float,longitude float);
  CREATE TABLE public.map_canvases(id uuid PRIMARY KEY,version bigint,is_active boolean,status text,south_west_lat float,south_west_lng float,north_east_lat float,north_east_lng float);
  CREATE TABLE public.facility_buildings(id bigint PRIMARY KEY,name text,is_public boolean,access_level text);
  CREATE TABLE public.active_sessions(
    session_id text PRIMARY KEY,user_id text,user_name text,user_type text,status text DEFAULT 'active',gate_id text,gate_code text,
    checked_in_at timestamptz,created_at timestamptz,last_active timestamptz,last_location_at timestamptz,
    expires_at timestamptz,expired_at timestamptz,checked_out_at timestamptz,ended_reason text,
    current_latitude float,current_longitude float,is_geofenced boolean,is_in_restricted_zone boolean,current_zone_id text,
    map_canvas_id uuid,map_version bigint,retention_until timestamptz,visitor_visit_id uuid
  );
  CREATE UNIQUE INDEX one_active_fixture_user ON public.active_sessions(user_id) WHERE status='active';
  CREATE TABLE public.location_logs(id text PRIMARY KEY,session_id text,latitude float,longitude float,timestamp timestamptz,
    is_within_geofence boolean,is_in_restricted_zone boolean,zone_id text,map_canvas_id uuid,map_version bigint,retention_until timestamptz);
  CREATE TABLE public.alerts(id text PRIMARY KEY,session_id text,user_name text,user_type text,message text,severity text,kind text,
    created_at timestamptz,status text,map_canvas_id uuid,map_version bigint,zone_id text,retention_until timestamptz,updated_at timestamptz);
  CREATE TABLE public.live_qr_challenges(token_id uuid PRIMARY KEY,gate_code text,token_hash text,expires_at timestamptz,consumed_at timestamptz,consumed_by text,retention_until timestamptz);
  CREATE TABLE public.visitor_visits(id uuid PRIMARY KEY,anonymous_user_id uuid,qr_token_id uuid REFERENCES public.live_qr_challenges(token_id) ON DELETE RESTRICT,
    gate_code text,status text,full_name text,purpose text,session_id text,draft_expires_at timestamptz,
    terms_accepted_at timestamptz,privacy_notice_acknowledged_at timestamptz,submitted_at timestamptz,activated_at timestamptz,checked_out_at timestamptz,
    destination_facility_id bigint,destination_name text,destination_entrance_location_id bigint,
    media_retention_until timestamptz,retention_until timestamptz,updated_at timestamptz);
  ALTER TABLE public.visitor_visits ENABLE ROW LEVEL SECURITY;
  GRANT SELECT ON public.visitor_visits TO authenticated;
  CREATE POLICY fixture_visit_owner ON public.visitor_visits FOR SELECT TO authenticated USING(anonymous_user_id=(SELECT auth.uid()));
  CREATE TABLE public.visitor_media(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),visitor_visit_id uuid REFERENCES public.visitor_visits(id),kind text,storage_path text,mime_type text,
    byte_size integer,captured_at timestamptz,retention_until timestamptz,deleted_at timestamptz,created_at timestamptz DEFAULT now(),UNIQUE(visitor_visit_id,kind));
  CREATE TABLE public.visitor_profile_access_events(id bigint,created_at timestamptz);
  CREATE TABLE public.visitor_anonymous_auth_cleanup(anonymous_user_id uuid PRIMARY KEY,eligible_at timestamptz);
  CREATE OR REPLACE FUNCTION private.campnavi_active_safety(float,float)
    RETURNS TABLE(is_within_geofence boolean,is_in_restricted_zone boolean,zone_id text,map_canvas_id uuid,map_version bigint)
    LANGUAGE sql AS $$ SELECT $1<14.62,$1>14.615,NULL::text,'55555555-5555-4555-8555-555555555555'::uuid,1::bigint $$;
  CREATE OR REPLACE FUNCTION private.campnavi_is_admin_actor() RETURNS boolean LANGUAGE sql AS $$ SELECT session_user IN ('postgres','supabase_admin') OR auth.jwt()->>'role'='service_role' $$;
  CREATE OR REPLACE FUNCTION public.expire_live_sessions_v1(p_now timestamptz,p_limit integer) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
  CREATE POLICY fixture_storage_owner_read ON storage.objects FOR SELECT TO authenticated
    USING(bucket_id='visitor-verification' AND split_part(name,'/',1)=(SELECT auth.uid())::text);
  INSERT INTO public.gates VALUES('gate_2','GATE_BONI_2','Gate 2',14.61,121.05);
  INSERT INTO public.map_canvases VALUES('55555555-5555-4555-8555-555555555555',1,true,'published',14.59,121.04,14.63,121.07);
  INSERT INTO public.facility_buildings VALUES(10,'Fixture office',true,'civilian');
  `;
}

export function seedVisit(owner = OWNER, visit = VISIT, qr = QR): string {
  return `INSERT INTO public.live_qr_challenges VALUES('${qr}','GATE_BONI_2','${HASH}',now()+interval '1 hour',NULL,NULL,now()+interval '1 day');
    INSERT INTO public.visitor_visits(id,anonymous_user_id,qr_token_id,gate_code,status,full_name,purpose,draft_expires_at,terms_accepted_at,privacy_notice_acknowledged_at,retention_until)
    VALUES('${visit}','${owner}','${qr}','GATE_BONI_2','capturing_media','Fixture visitor','Fixture visit',now()+interval '1 hour',now(),now(),now()+interval '30 days');`;
}

export function actorClaims(owner = OWNER): string {
  return JSON.stringify({ sub: owner, role: "authenticated", is_anonymous: true, app_metadata: { role: "civilian" } });
}
