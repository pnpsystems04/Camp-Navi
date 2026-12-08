-- Phase 2: the map canvas is the version boundary for geometry and presentation.
-- Additive migration: legacy RPCs continue to work and old rows receive safe defaults.

CREATE OR REPLACE FUNCTION public.is_valid_map_presentation_v1(p_presentation JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  public_settings JSONB;
  layers JSONB;
BEGIN
  IF p_presentation IS NULL OR jsonb_typeof(p_presentation) <> 'object'
     OR p_presentation -> 'version' <> '1'::JSONB
     OR NOT (p_presentation ?& ARRAY['version', 'public'])
     OR p_presentation - 'version' - 'public' <> '{}'::JSONB THEN
    RETURN false;
  END IF;

  public_settings := p_presentation -> 'public';
  IF jsonb_typeof(public_settings) <> 'object'
     OR NOT (public_settings ?& ARRAY['style_token', 'layers'])
     OR public_settings - 'style_token' - 'layers' <> '{}'::JSONB
     OR jsonb_typeof(public_settings -> 'style_token') IS DISTINCT FROM 'string'
     OR public_settings ->> 'style_token' NOT IN ('standard', 'high-contrast') THEN
    RETURN false;
  END IF;

  layers := public_settings -> 'layers';
  IF jsonb_typeof(layers) <> 'object'
     OR NOT (layers ?& ARRAY['buildings', 'facility_labels', 'gates', 'entrances', 'pathways'])
     OR layers - 'buildings' - 'facility_labels' - 'gates' - 'entrances' - 'pathways' <> '{}'::JSONB
     OR jsonb_typeof(layers -> 'buildings') <> 'boolean'
     OR jsonb_typeof(layers -> 'facility_labels') <> 'boolean'
     OR layers -> 'gates' <> 'true'::JSONB
     OR layers -> 'entrances' <> 'true'::JSONB
     OR layers -> 'pathways' <> 'true'::JSONB THEN
    RETURN false;
  END IF;
  RETURN true;
END;
$$;

ALTER TABLE public.map_canvases
  ADD COLUMN IF NOT EXISTS presentation JSONB NOT NULL DEFAULT
  '{"version":1,"public":{"style_token":"standard","layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true}}}'::JSONB;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.map_canvases'::regclass
      AND conname = 'map_canvases_presentation_valid'
  ) THEN
    ALTER TABLE public.map_canvases
      ADD CONSTRAINT map_canvases_presentation_valid
      CHECK (public.is_valid_map_presentation_v1(presentation) IS TRUE);
  END IF;
END;
$$;

COMMENT ON COLUMN public.map_canvases.presentation IS
  'Immutable once published; versioned public-safe 2D style token and layer visibility, switched atomically with map geometry.';

-- The document contains no admin-only fields. Existing map-canvas RLS limits
-- civilian reads to the active version and writes to administrators.
GRANT SELECT (presentation) ON public.map_canvases TO anon, authenticated, service_role;
GRANT UPDATE (presentation) ON public.map_canvases TO authenticated, service_role;

-- Existing published-row immutability trigger compares every column except is_active,
-- so presentation cannot drift after publication. Existing activation/rollback RPCs
-- switch the complete canvas version and need no replacement.

CREATE OR REPLACE FUNCTION public.get_active_map_layout_with_presentation_v1()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH base AS (SELECT public.get_active_map_layout_v1() AS layout)
  SELECT CASE WHEN base.layout IS NULL THEN NULL
    ELSE base.layout || jsonb_build_object('presentation', canvas.presentation)
  END
  FROM base
  LEFT JOIN public.map_canvases AS canvas
    ON canvas.id = (base.layout ->> 'id')::UUID
   AND canvas.is_active AND canvas.status = 'published';
$$;

CREATE OR REPLACE FUNCTION public.get_admin_map_layout_with_presentation_v1(p_canvas_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH base AS (SELECT public.get_admin_map_layout_version_v1(p_canvas_id) AS layout)
  SELECT CASE WHEN base.layout IS NULL THEN NULL
    ELSE base.layout || jsonb_build_object('presentation', canvas.presentation)
  END
  FROM base
  LEFT JOIN public.map_canvases AS canvas
    ON canvas.id = p_canvas_id AND canvas.id = (base.layout ->> 'id')::UUID;
$$;

CREATE OR REPLACE FUNCTION public.create_map_draft_with_presentation_v1(
  p_name TEXT,
  p_storage_path TEXT,
  p_original_filename TEXT,
  p_mime_type TEXT,
  p_south_west_lat DOUBLE PRECISION,
  p_south_west_lng DOUBLE PRECISION,
  p_north_east_lat DOUBLE PRECISION,
  p_north_east_lng DOUBLE PRECISION,
  p_locations JSONB DEFAULT '[]'::JSONB,
  p_pathways JSONB DEFAULT '[]'::JSONB,
  p_restricted_zones JSONB DEFAULT '[]'::JSONB,
  p_facility_buildings JSONB DEFAULT '[]'::JSONB,
  p_source_canvas_id UUID DEFAULT NULL,
  p_presentation JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  effective_presentation JSONB;
  operation JSONB;
  failure_state TEXT;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role')
     AND COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;

  SELECT COALESCE(p_presentation, source.presentation,
    '{"version":1,"public":{"style_token":"standard","layers":{"buildings":true,"facility_labels":true,"gates":true,"entrances":true,"pathways":true}}}'::JSONB)
  INTO effective_presentation
  FROM (SELECT 1) AS seed
  LEFT JOIN public.map_canvases AS source ON source.id = p_source_canvas_id;

  IF NOT public.is_valid_map_presentation_v1(effective_presentation) THEN
    RETURN jsonb_build_object(
      'contract_version', 1, 'kind', 'campnavi.map-publication-operation',
      'ok', false, 'action', 'create_draft',
      'error', jsonb_build_object('code', 'MAP_PRESENTATION_INVALID',
        'message', 'Use an approved map style and keep gates, entrances, and pathways visible.')
    );
  END IF;

  -- A caught update failure rolls back the nested V1 draft creation as well.
  BEGIN
    operation := public.create_map_draft_v1(
      p_name, p_storage_path, p_original_filename, p_mime_type,
      p_south_west_lat, p_south_west_lng, p_north_east_lat, p_north_east_lng,
      p_locations, p_pathways, p_restricted_zones, p_facility_buildings,
      p_source_canvas_id
    );
    IF COALESCE((operation ->> 'ok')::BOOLEAN, false) THEN
      UPDATE public.map_canvases
      SET presentation = effective_presentation
      WHERE id = (operation ->> 'canvas_id')::UUID AND status = 'draft';
      IF NOT FOUND THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'MAP_PRESENTATION_SAVE_FAILED';
      END IF;
    END IF;
    RETURN operation;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS failure_state = RETURNED_SQLSTATE;
    RETURN jsonb_build_object(
      'contract_version', 1, 'kind', 'campnavi.map-publication-operation',
      'ok', false, 'action', 'create_draft',
      'error', jsonb_build_object('code', 'DRAFT_CREATE_FAILED',
        'message', 'The draft and its presentation could not be stored.',
        'sqlstate', failure_state)
    );
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.get_active_map_layout_with_presentation_v1()
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_map_layout_with_presentation_v1()
  TO anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.get_admin_map_layout_with_presentation_v1(UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_map_layout_with_presentation_v1(UUID)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.create_map_draft_with_presentation_v1(
  TEXT, TEXT, TEXT, TEXT,
  DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  JSONB, JSONB, JSONB, JSONB, UUID, JSONB
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_map_draft_with_presentation_v1(
  TEXT, TEXT, TEXT, TEXT,
  DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION,
  JSONB, JSONB, JSONB, JSONB, UUID, JSONB
) TO authenticated, service_role;
