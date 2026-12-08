-- Expand only: V1 geographic geometry stays canonical. Calibration travels with
-- its immutable map version; no new routing engine or civilian geometry is added.
CREATE OR REPLACE FUNCTION public.is_valid_campus_alignment_v1(p_alignment JSONB)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  g JSONB;
  anchor JSONB;
  w DOUBLE PRECISION;
  h DOUBLE PRECISION;
  scale DOUBLE PRECISION;
  lat DOUBLE PRECISION;
  lng DOUBLE PRECISION;
  r DOUBLE PRECISION;
  lat_extent DOUBLE PRECISION;
  lng_extent DOUBLE PRECISION;
BEGIN
  IF jsonb_typeof(p_alignment) IS DISTINCT FROM 'object'
     OR NOT (p_alignment ?& ARRAY['version', 'canvasW', 'canvasH', 'georef'])
     OR p_alignment - 'version' - 'canvasW' - 'canvasH' - 'georef' <> '{}'::JSONB
     OR p_alignment -> 'version' IS DISTINCT FROM '1'::JSONB
     OR jsonb_typeof(p_alignment -> 'canvasW') IS DISTINCT FROM 'number'
     OR jsonb_typeof(p_alignment -> 'canvasH') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  g := p_alignment -> 'georef';
  anchor := g -> 'anchor';
  IF jsonb_typeof(g) IS DISTINCT FROM 'object'
     OR NOT (g ?& ARRAY['anchor', 'metersPerUnit', 'bearingDeg'])
     OR g - 'anchor' - 'metersPerUnit' - 'bearingDeg' <> '{}'::JSONB
     OR jsonb_typeof(anchor) IS DISTINCT FROM 'object'
     OR NOT (anchor ?& ARRAY['lat', 'lng'])
     OR anchor - 'lat' - 'lng' <> '{}'::JSONB
     OR jsonb_typeof(anchor -> 'lat') IS DISTINCT FROM 'number'
     OR jsonb_typeof(anchor -> 'lng') IS DISTINCT FROM 'number'
     OR jsonb_typeof(g -> 'metersPerUnit') IS DISTINCT FROM 'number'
     OR jsonb_typeof(g -> 'bearingDeg') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  w := (p_alignment ->> 'canvasW')::DOUBLE PRECISION;
  h := (p_alignment ->> 'canvasH')::DOUBLE PRECISION;
  scale := (g ->> 'metersPerUnit')::DOUBLE PRECISION;
  IF NOT (w BETWEEN 100 AND 5000 AND h BETWEEN 100 AND 5000
    AND scale > 0 AND greatest(w, h) * scale <= 20000
    AND (g ->> 'bearingDeg')::DOUBLE PRECISION >= 0
    AND (g ->> 'bearingDeg')::DOUBLE PRECISION < 360
    AND abs((anchor ->> 'lat')::DOUBLE PRECISION) <= 85
    AND abs((anchor ->> 'lng')::DOUBLE PRECISION) <= 180) THEN RETURN false; END IF;
  lat := (anchor ->> 'lat')::DOUBLE PRECISION;
  lng := (anchor ->> 'lng')::DOUBLE PRECISION;
  r := radians((g ->> 'bearingDeg')::DOUBLE PRECISION);
  lat_extent := (w * scale / 2 * abs(sin(r)) + h * scale / 2 * abs(cos(r))) / 111320;
  lng_extent := (w * scale / 2 * abs(cos(r)) + h * scale / 2 * abs(sin(r))) / (111320 * cos(radians(lat)));
  RETURN abs(lat) + lat_extent <= 85 AND abs(lng) + lng_extent <= 180;
EXCEPTION WHEN numeric_value_out_of_range OR invalid_text_representation THEN RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.campus_alignment_matches_bounds_v1(
  p_alignment JSONB, p_south DOUBLE PRECISION, p_west DOUBLE PRECISION,
  p_north DOUBLE PRECISION, p_east DOUBLE PRECISION
)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  g JSONB;
  lat DOUBLE PRECISION;
  lng DOUBLE PRECISION;
  r DOUBLE PRECISION;
  half_e DOUBLE PRECISION;
  half_n DOUBLE PRECISION;
  lat_extent DOUBLE PRECISION;
  lng_extent DOUBLE PRECISION;
BEGIN
  IF public.is_valid_campus_alignment_v1(p_alignment) IS DISTINCT FROM true THEN RETURN false; END IF;
  g := p_alignment -> 'georef';
  lat := (g #>> '{anchor,lat}')::DOUBLE PRECISION;
  lng := (g #>> '{anchor,lng}')::DOUBLE PRECISION;
  r := radians((g ->> 'bearingDeg')::DOUBLE PRECISION);
  half_e := (p_alignment ->> 'canvasW')::DOUBLE PRECISION * (g ->> 'metersPerUnit')::DOUBLE PRECISION / 2;
  half_n := (p_alignment ->> 'canvasH')::DOUBLE PRECISION * (g ->> 'metersPerUnit')::DOUBLE PRECISION / 2;
  lat_extent := (half_e * abs(sin(r)) + half_n * abs(cos(r))) / 111320;
  lng_extent := (half_e * abs(cos(r)) + half_n * abs(sin(r))) / (111320 * cos(radians(lat)));
  RETURN abs(lat) + lat_extent <= 85 AND abs(lng) + lng_extent <= 180
    AND abs(p_south - (lat - lat_extent)) <= 1e-8
    AND abs(p_north - (lat + lat_extent)) <= 1e-8
    AND abs(p_west - (lng - lng_extent)) <= 1e-8
    AND abs(p_east - (lng + lng_extent)) <= 1e-8;
END;
$$;

ALTER TABLE public.map_canvases ADD COLUMN IF NOT EXISTS alignment JSONB;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.map_canvases'::regclass AND conname = 'map_canvases_alignment_valid') THEN
    ALTER TABLE public.map_canvases ADD CONSTRAINT map_canvases_alignment_valid CHECK (
      alignment IS NULL OR (
        public.is_valid_campus_alignment_v1(alignment) IS TRUE AND
        public.campus_alignment_matches_bounds_v1(alignment, south_west_lat, south_west_lng, north_east_lat, north_east_lng) IS TRUE
      )
    );
  END IF;
END $$;
COMMENT ON COLUMN public.map_canvases.alignment IS
  'Optional public-safe canvas georeference. V1 geometry stays geographic. Immutable after publication and constrained to the map envelope.';
GRANT SELECT (alignment) ON public.map_canvases TO anon, authenticated, service_role;
GRANT UPDATE (alignment) ON public.map_canvases TO authenticated, service_role;

-- Preserve alignment for legacy draft RPCs that clone an aligned source.
-- Changing its geographic envelope without calibration fails the table constraint.
CREATE OR REPLACE FUNCTION private.inherit_campus_alignment_v1()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF NEW.alignment IS NULL AND NEW.source_canvas_id IS NOT NULL THEN
    SELECT alignment INTO NEW.alignment FROM public.map_canvases WHERE id = NEW.source_canvas_id;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS map_canvases_inherit_alignment ON public.map_canvases;
CREATE TRIGGER map_canvases_inherit_alignment BEFORE INSERT ON public.map_canvases
FOR EACH ROW EXECUTE FUNCTION private.inherit_campus_alignment_v1();

CREATE OR REPLACE FUNCTION public.get_active_map_layout_with_presentation_v1()
RETURNS JSONB LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH base AS (SELECT public.get_active_map_layout_v1() AS layout)
  SELECT CASE WHEN base.layout IS NULL THEN NULL ELSE
    base.layout || jsonb_build_object('presentation', canvas.presentation)
      || CASE WHEN canvas.alignment IS NULL THEN '{}'::JSONB ELSE jsonb_build_object('alignment', canvas.alignment) END
  END FROM base LEFT JOIN public.map_canvases AS canvas
    ON canvas.id = (base.layout ->> 'id')::UUID AND canvas.is_active AND canvas.status = 'published';
$$;
CREATE OR REPLACE FUNCTION public.get_admin_map_layout_with_presentation_v1(p_canvas_id UUID)
RETURNS JSONB LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH base AS (SELECT public.get_admin_map_layout_version_v1(p_canvas_id) AS layout)
  SELECT CASE WHEN base.layout IS NULL THEN NULL ELSE
    base.layout || jsonb_build_object('presentation', canvas.presentation)
      || CASE WHEN canvas.alignment IS NULL THEN '{}'::JSONB ELSE jsonb_build_object('alignment', canvas.alignment) END
  END FROM base LEFT JOIN public.map_canvases AS canvas
    ON canvas.id = p_canvas_id AND canvas.id = (base.layout ->> 'id')::UUID;
$$;

CREATE OR REPLACE FUNCTION public.create_map_draft_with_alignment_v1(
  p_name TEXT, p_storage_path TEXT, p_original_filename TEXT, p_mime_type TEXT,
  p_south_west_lat DOUBLE PRECISION, p_south_west_lng DOUBLE PRECISION,
  p_north_east_lat DOUBLE PRECISION, p_north_east_lng DOUBLE PRECISION,
  p_locations JSONB DEFAULT '[]'::JSONB, p_pathways JSONB DEFAULT '[]'::JSONB,
  p_restricted_zones JSONB DEFAULT '[]'::JSONB, p_facility_buildings JSONB DEFAULT '[]'::JSONB,
  p_source_canvas_id UUID DEFAULT NULL, p_alignment JSONB DEFAULT NULL, p_presentation JSONB DEFAULT NULL
)
RETURNS JSONB LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  operation JSONB;
  effective_presentation JSONB;
  source_version BIGINT;
  failure_state TEXT;
BEGIN
  IF current_user NOT IN ('postgres', 'service_role')
     AND COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '') <> 'admin' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
  IF public.campus_alignment_matches_bounds_v1(p_alignment, p_south_west_lat, p_south_west_lng,
    p_north_east_lat, p_north_east_lng) IS DISTINCT FROM true THEN
    RETURN jsonb_build_object('contract_version', 1, 'kind', 'campnavi.map-publication-operation',
      'ok', false, 'action', 'create_draft', 'error', jsonb_build_object('code', 'MAP_ALIGNMENT_INVALID',
      'message', 'Canvas calibration is invalid or does not match the geographic map envelope.'));
  END IF;
  IF p_source_canvas_id IS NOT NULL THEN
    SELECT version, COALESCE(p_presentation, presentation) INTO source_version, effective_presentation
      FROM public.map_canvases WHERE id = p_source_canvas_id;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('contract_version', 1, 'kind', 'campnavi.map-publication-operation',
        'ok', false, 'action', 'create_draft', 'error', jsonb_build_object('code', 'SOURCE_MAP_VERSION_NOT_FOUND',
        'message', 'The source map version does not exist.'));
    END IF;
  ELSE effective_presentation := p_presentation;
  END IF;
  BEGIN
    -- Insert without the source so a newly calibrated envelope does not inherit
    -- the source's old transform. Source identity is restored in this transaction.
    operation := public.create_map_draft_with_presentation_v1(
      p_name, p_storage_path, p_original_filename, p_mime_type,
      p_south_west_lat, p_south_west_lng, p_north_east_lat, p_north_east_lng,
      p_locations, p_pathways, p_restricted_zones, p_facility_buildings, NULL, effective_presentation
    );
    IF COALESCE((operation ->> 'ok')::BOOLEAN, false) THEN
      UPDATE public.map_canvases SET alignment = p_alignment, source_canvas_id = p_source_canvas_id
        WHERE id = (operation ->> 'canvas_id')::UUID AND status = 'draft';
      IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.map_canvases
        WHERE id = (operation ->> 'canvas_id')::UUID AND alignment = p_alignment) THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'MAP_ALIGNMENT_SAVE_FAILED';
      END IF;
      IF p_source_canvas_id IS NOT NULL THEN
        operation := operation || jsonb_build_object('source_canvas_id', p_source_canvas_id, 'source_version', source_version);
      END IF;
    END IF;
    RETURN operation;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS failure_state = RETURNED_SQLSTATE;
    RETURN jsonb_build_object('contract_version', 1, 'kind', 'campnavi.map-publication-operation',
      'ok', false, 'action', 'create_draft', 'error', jsonb_build_object('code', 'DRAFT_CREATE_FAILED',
      'message', 'Draft geometry, calibration, and presentation could not be stored atomically.', 'sqlstate', failure_state));
  END;
END;
$$;
REVOKE ALL ON FUNCTION public.create_map_draft_with_alignment_v1(TEXT,TEXT,TEXT,TEXT,
  DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,JSONB,JSONB,JSONB,JSONB,UUID,JSONB,JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_map_draft_with_alignment_v1(TEXT,TEXT,TEXT,TEXT,
  DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,DOUBLE PRECISION,JSONB,JSONB,JSONB,JSONB,UUID,JSONB,JSONB) TO authenticated, service_role;
