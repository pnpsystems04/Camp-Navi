-- Private, mutable work-in-progress is separate from immutable validated map versions.
BEGIN;

CREATE TABLE public.map_builder_workspaces (
  owner_id UUID PRIMARY KEY DEFAULT auth.uid(),
  workspace JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT map_builder_workspace_size CHECK (octet_length(workspace::TEXT) <= 8388608),
  CONSTRAINT map_builder_workspace_format CHECK (COALESCE((
    jsonb_typeof(workspace) = 'object' AND workspace ->> 'version' = '1'
    AND jsonb_typeof(workspace -> 'name') = 'string'
    AND jsonb_typeof(workspace -> 'canvas') = 'object'
    AND jsonb_typeof(workspace -> 'layout') = 'object'
    AND jsonb_typeof(workspace #> '{layout,locations}') = 'array'
    AND jsonb_typeof(workspace #> '{layout,pathways}') = 'array'
    AND jsonb_typeof(workspace #> '{layout,facility_buildings}') = 'array'
    AND jsonb_typeof(workspace #> '{layout,restricted_zones}') = 'array'
  ), false))
);
ALTER TABLE public.map_builder_workspaces ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.map_builder_workspaces FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.map_builder_workspaces TO authenticated;
GRANT ALL ON public.map_builder_workspaces TO service_role;
CREATE POLICY map_builder_workspace_owner ON public.map_builder_workspaces
  FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()) AND (SELECT auth.jwt()) #>> '{app_metadata,role}' = 'admin')
  WITH CHECK (owner_id = (SELECT auth.uid()) AND (SELECT auth.jwt()) #>> '{app_metadata,role}' = 'admin');

CREATE FUNCTION public.save_map_builder_workspace_v1(p_workspace JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE saved_at TIMESTAMPTZ;
BEGIN
  IF auth.uid() IS NULL OR (SELECT auth.jwt()) #>> '{app_metadata,role}' IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
  IF p_workspace IS NULL OR jsonb_typeof(p_workspace) <> 'object'
    OR octet_length(p_workspace::TEXT) > 8388608 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_BUILDER_WORKSPACE';
  END IF;
  INSERT INTO public.map_builder_workspaces(owner_id, workspace, updated_at)
    VALUES (auth.uid(), p_workspace, clock_timestamp())
    ON CONFLICT (owner_id) DO UPDATE SET workspace = EXCLUDED.workspace, updated_at = EXCLUDED.updated_at
    RETURNING updated_at INTO saved_at;
  RETURN jsonb_build_object('saved_at', saved_at);
END;
$$;

CREATE FUNCTION public.get_map_builder_workspace_v1()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR (SELECT auth.jwt()) #>> '{app_metadata,role}' IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
  RETURN (SELECT jsonb_build_object('workspace', workspace, 'saved_at', updated_at)
    FROM public.map_builder_workspaces WHERE owner_id = auth.uid());
END;
$$;
REVOKE ALL ON FUNCTION public.save_map_builder_workspace_v1(JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_map_builder_workspace_v1() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_map_builder_workspace_v1(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_map_builder_workspace_v1() TO authenticated;

-- Keep one routing engine. Change only canvas selection in the existing V2
-- implementation; all geometry, wall, restricted-zone, snapping and pgRouting
-- checks continue to execute in that implementation. The preview override is
-- honored only for a JWT-authorized administrator and only for a draft.
DO $migration$
DECLARE
  definition TEXT := pg_get_functiondef('public.calculate_safe_route_v2(double precision,double precision,double precision,double precision,double precision,bigint,text)'::regprocedure);
  original_filter TEXT := E'WHERE c.is_active\n    AND c.status = ''published''';
  preview_filter TEXT := E'WHERE (\n    (COALESCE((SELECT auth.jwt()) #>> ''{app_metadata,role}'', '''') = ''admin''\n      AND NULLIF(current_setting(''campnavi.admin_preview_canvas'', true), '''') IS NOT NULL\n      AND c.id::TEXT = current_setting(''campnavi.admin_preview_canvas'', true)\n      AND c.status = ''draft'')\n    OR (NULLIF(current_setting(''campnavi.admin_preview_canvas'', true), '''') IS NULL\n      AND c.is_active AND c.status = ''published'')\n  )';
BEGIN
  definition := replace(definition, E'\r\n', E'\n');
  IF strpos(definition, 'campnavi.admin_preview_canvas') = 0 THEN
    IF strpos(definition, original_filter) = 0 THEN
      RAISE EXCEPTION 'Safe-route canvas selection changed; review the draft-preview migration before applying.';
    END IF;
    EXECUTE replace(definition, original_filter, preview_filter);
  END IF;
END;
$migration$;

CREATE FUNCTION public.calculate_draft_route_v1(
  p_canvas_id UUID, start_lat DOUBLE PRECISION, start_lng DOUBLE PRECISION,
  dest_lat DOUBLE PRECISION, dest_lng DOUBLE PRECISION,
  p_expected_map_version BIGINT, p_request_id TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  validation JSONB;
  route JSONB;
  previous_preview TEXT := current_setting('campnavi.admin_preview_canvas', true);
BEGIN
  IF auth.uid() IS NULL OR (SELECT auth.jwt()) #>> '{app_metadata,role}' IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
  -- Prevent activation or geometry changes while this snapshot is being tested.
  PERFORM 1 FROM public.map_canvases
    WHERE id = p_canvas_id AND status = 'draft' AND version = p_expected_map_version FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'DRAFT_VERSION_REQUIRED';
  END IF;
  validation := public.validate_map_version(p_canvas_id);
  IF NOT COALESCE((validation ->> 'valid')::BOOLEAN, false) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'MAP_LAYOUT_INVALID',
      DETAIL = 'Check and repair this draft before testing its routes.';
  END IF;
  PERFORM set_config('campnavi.admin_preview_canvas', p_canvas_id::TEXT, true);
  route := public.calculate_safe_route_v2(start_lat, start_lng, dest_lat, dest_lng,
    50.0, p_expected_map_version, p_request_id);
  PERFORM set_config('campnavi.admin_preview_canvas', COALESCE(previous_preview, ''), true);
  RETURN route;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('campnavi.admin_preview_canvas', COALESCE(previous_preview, ''), true);
  RAISE;
END;
$$;
REVOKE ALL ON FUNCTION public.calculate_draft_route_v1(UUID,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,BIGINT,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calculate_draft_route_v1(UUID,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,BIGINT,TEXT) TO authenticated;

COMMENT ON TABLE public.map_builder_workspaces IS 'Administrator-owned incomplete work. Never consumed by public map or routing reads.';
COMMENT ON FUNCTION public.calculate_draft_route_v1(UUID,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,BIGINT,TEXT)
  IS 'Tests a validated draft using the V2 routing engine without publishing or activating it.';
COMMIT;
