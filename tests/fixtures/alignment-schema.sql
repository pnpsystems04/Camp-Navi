-- Minimal pre-Cycle-9 provider fixture for executing the actual Cycle 9–11
-- migrations. V1 geometry storage/reads are stand-ins: this harness does not
-- claim to exercise PostGIS, pgRouting, or deployed Supabase policies.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE SCHEMA private;
GRANT USAGE ON SCHEMA public, auth, private TO anon, authenticated, service_role;
CREATE FUNCTION auth.jwt() RETURNS JSONB LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::JSONB, '{}'::JSONB);
$$;

CREATE TABLE public.map_canvases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version BIGINT GENERATED ALWAYS AS IDENTITY,
  name TEXT NOT NULL,
  storage_path TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  south_west_lat DOUBLE PRECISION NOT NULL,
  south_west_lng DOUBLE PRECISION NOT NULL,
  north_east_lat DOUBLE PRECISION NOT NULL,
  north_east_lng DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  is_active BOOLEAN NOT NULL DEFAULT false,
  source_canvas_id UUID REFERENCES public.map_canvases(id)
);
CREATE TABLE public.alignment_fixture_features (
  canvas_id UUID REFERENCES public.map_canvases(id),
  kind TEXT,
  payload JSONB
);
GRANT ALL ON public.map_canvases, public.alignment_fixture_features TO authenticated, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
GRANT SELECT ON public.map_canvases TO anon;
ALTER TABLE public.map_canvases ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_admin ON public.map_canvases FOR ALL TO authenticated
  USING ((auth.jwt() #>> '{app_metadata,role}') = 'admin')
  WITH CHECK ((auth.jwt() #>> '{app_metadata,role}') = 'admin');
CREATE POLICY fixture_active ON public.map_canvases FOR SELECT TO anon, authenticated
  USING (is_active AND status = 'published');

CREATE FUNCTION public.get_active_map_layout_v1() RETURNS JSONB
LANGUAGE sql STABLE SECURITY INVOKER AS $$
  SELECT jsonb_build_object('id', id, 'version', version)
  FROM public.map_canvases WHERE is_active AND status = 'published' LIMIT 1;
$$;
CREATE FUNCTION public.get_admin_map_layout_version_v1(p_canvas_id UUID) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY INVOKER AS $$
BEGIN
  IF current_user NOT IN ('postgres', 'service_role') AND auth.jwt() #>> '{app_metadata,role}' IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
  RETURN (SELECT jsonb_build_object('id', id, 'version', version)
    FROM public.map_canvases WHERE id = p_canvas_id);
END;
$$;

CREATE FUNCTION public.create_map_draft_v1(
  p_name TEXT, p_storage_path TEXT, p_original_filename TEXT, p_mime_type TEXT,
  p_south_west_lat DOUBLE PRECISION, p_south_west_lng DOUBLE PRECISION,
  p_north_east_lat DOUBLE PRECISION, p_north_east_lng DOUBLE PRECISION,
  p_locations JSONB DEFAULT '[]', p_pathways JSONB DEFAULT '[]',
  p_restricted_zones JSONB DEFAULT '[]', p_facility_buildings JSONB DEFAULT '[]',
  p_source_canvas_id UUID DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER AS $$
DECLARE new_id UUID;
DECLARE new_version BIGINT;
BEGIN
  INSERT INTO public.map_canvases(name, storage_path, original_filename, mime_type,
    south_west_lat, south_west_lng, north_east_lat, north_east_lng, source_canvas_id)
  VALUES(p_name, p_storage_path, p_original_filename, p_mime_type,
    p_south_west_lat, p_south_west_lng, p_north_east_lat, p_north_east_lng, p_source_canvas_id)
  RETURNING id, version INTO new_id, new_version;
  INSERT INTO public.alignment_fixture_features(canvas_id, kind, payload) VALUES
    (new_id, 'locations', p_locations), (new_id, 'pathways', p_pathways),
    (new_id, 'restricted_zones', p_restricted_zones), (new_id, 'facility_buildings', p_facility_buildings);
  RETURN jsonb_build_object('contract_version', 1, 'kind', 'campnavi.map-publication-operation',
    'ok', true, 'action', 'create_draft', 'canvas_id', new_id, 'version', new_version, 'status', 'draft');
END;
$$;
