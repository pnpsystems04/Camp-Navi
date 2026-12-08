-- Development-only, rollback-only integration verification. No pgTAP install.
-- The caller must first verify the connected project is gzfugtvtxoqerfauurod.
-- In this same transaction, supply the current reference layout JSON using:
--   set_config('campnavi.verify_project', 'gzfugtvtxoqerfauurod', true)
--   set_config('campnavi.verify_reference_layout', <JSON>, true)
-- The runner prepends BEGIN and these settings; this script always rolls back.
-- The existing source artwork is referenced, not uploaded or modified.
-- Sequences can advance despite rollback; no test rows or activation commit.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $verification$
DECLARE
  layout JSONB := current_setting('campnavi.verify_reference_layout')::JSONB;
  presentation JSONB;
  original public.map_canvases%ROWTYPE;
  original_payload JSONB;
  operation JSONB;
  readback JSONB;
  draft_id UUID;
  clone_id UUID;
  initial_count BIGINT;
  checks TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF current_setting('campnavi.verify_project', true) IS DISTINCT FROM 'gzfugtvtxoqerfauurod' THEN
    RAISE EXCEPTION 'Confirmed development project is required';
  END IF;
  SELECT * INTO STRICT original FROM public.map_canvases WHERE is_active;
  original_payload := public.get_active_map_layout_with_presentation_v1();
  IF (public.validate_map_version(original.id) ->> 'valid')::BOOLEAN IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Original active map must be a valid recovery target';
  END IF;
  SELECT count(*) INTO initial_count FROM public.map_canvases;
  presentation := jsonb_set(layout -> 'presentation', '{public,style_token}', '"high-contrast"');
  presentation := jsonb_set(presentation, '{public,layer_order}',
    '["buildings","pathways","facility_labels","entrances","gates"]');

  IF public.is_valid_map_presentation_v1(presentation) IS DISTINCT FROM true
    OR public.is_valid_map_presentation_v1(jsonb_set(presentation, '{public,layers,gates}', 'false')) IS DISTINCT FROM false
    OR public.campus_alignment_matches_bounds_v1(layout -> 'alignment',
      (layout #>> '{bounds,south_west,0}')::DOUBLE PRECISION,
      (layout #>> '{bounds,south_west,1}')::DOUBLE PRECISION,
      (layout #>> '{bounds,north_east,0}')::DOUBLE PRECISION,
      (layout #>> '{bounds,north_east,1}')::DOUBLE PRECISION) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Metadata validation failed';
  END IF;
  checks := array_append(checks, 'metadata validation and required gate visibility');

  PERFORM set_config('request.jwt.claims', '{"app_metadata":{"role":"civilian"},"user_metadata":{"role":"admin"}}', true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.get_admin_map_layout_with_presentation_v1(original.id);
    RAISE EXCEPTION 'Civilian with user_metadata admin claim received administrator access';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  checks := array_append(checks, 'user-editable claims cannot grant administrator reads');

  IF has_function_privilege('anon', 'public.get_admin_map_layout_with_presentation_v1(uuid)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.create_map_draft_with_presentation_v1(text,text,text,text,double precision,double precision,double precision,double precision,jsonb,jsonb,jsonb,jsonb,uuid,jsonb)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.create_map_draft_with_alignment_v1(text,text,text,text,double precision,double precision,double precision,double precision,jsonb,jsonb,jsonb,jsonb,uuid,jsonb,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous administrator RPC privilege exists';
  END IF;
  checks := array_append(checks, 'anonymous administrator RPC grants denied');

  -- SQL role/claim simulation tests deployed RLS. It is not a browser login.
  PERFORM set_config('request.jwt.claims', '{"app_metadata":{"role":"admin"}}', true);
  SET LOCAL ROLE authenticated;
  operation := public.create_map_draft_with_alignment_v1(
    'Rollback-only PLV reference acceptance', original.storage_path,
    original.original_filename, original.mime_type,
    (layout #>> '{bounds,south_west,0}')::DOUBLE PRECISION,
    (layout #>> '{bounds,south_west,1}')::DOUBLE PRECISION,
    (layout #>> '{bounds,north_east,0}')::DOUBLE PRECISION,
    (layout #>> '{bounds,north_east,1}')::DOUBLE PRECISION,
    layout -> 'locations', layout -> 'pathways', layout -> 'restricted_zones',
    layout -> 'facility_buildings', original.id, layout -> 'alignment', presentation
  );
  IF (operation ->> 'ok')::BOOLEAN IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Calibrated draft save failed: %', operation -> 'error';
  END IF;
  draft_id := (operation ->> 'canvas_id')::UUID;
  readback := public.get_admin_map_layout_with_presentation_v1(draft_id);
  IF readback -> 'alignment' IS DISTINCT FROM layout -> 'alignment'
    OR readback -> 'presentation' IS DISTINCT FROM presentation
    OR jsonb_array_length(readback -> 'facility_buildings') <> 6
    OR jsonb_array_length(readback -> 'locations') <> 13
    OR jsonb_array_length(readback -> 'pathways') <> 11
    OR (SELECT source_canvas_id FROM public.map_canvases WHERE id = draft_id) IS DISTINCT FROM original.id THEN
    RAISE EXCEPTION 'Saved draft metadata or geometry differs';
  END IF;
  checks := array_append(checks, 'authenticated admin calibrated save and exact readback');

  operation := public.create_map_draft_with_presentation_v1(
    'Rollback-only inherited reference', original.storage_path,
    original.original_filename, original.mime_type,
    (layout #>> '{bounds,south_west,0}')::DOUBLE PRECISION,
    (layout #>> '{bounds,south_west,1}')::DOUBLE PRECISION,
    (layout #>> '{bounds,north_east,0}')::DOUBLE PRECISION,
    (layout #>> '{bounds,north_east,1}')::DOUBLE PRECISION,
    layout -> 'locations', layout -> 'pathways', layout -> 'restricted_zones',
    layout -> 'facility_buildings', draft_id, NULL
  );
  IF (operation ->> 'ok')::BOOLEAN IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Legacy clone failed: %', operation -> 'error';
  END IF;
  clone_id := (operation ->> 'canvas_id')::UUID;
  readback := public.get_admin_map_layout_with_presentation_v1(clone_id);
  IF readback -> 'alignment' IS DISTINCT FROM layout -> 'alignment'
    OR readback -> 'presentation' IS DISTINCT FROM presentation THEN
    RAISE EXCEPTION 'Legacy clone lost versioned metadata';
  END IF;
  checks := array_append(checks, 'legacy presentation clone inherits calibration and style');

  operation := public.publish_map_draft_v1(draft_id, false);
  IF (operation ->> 'ok')::BOOLEAN IS DISTINCT FROM true
    OR (SELECT id FROM public.map_canvases WHERE is_active) IS DISTINCT FROM original.id THEN
    RAISE EXCEPTION 'Inactive publication failed: %', operation -> 'error';
  END IF;
  checks := array_append(checks, 'real topology and inactive publication preserve original activation');
  BEGIN
    UPDATE public.map_canvases SET presentation = layout -> 'presentation' WHERE id = draft_id;
    RAISE EXCEPTION 'Published presentation was mutable';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;
  BEGIN
    UPDATE public.map_canvases SET alignment = NULL WHERE id = draft_id;
    RAISE EXCEPTION 'Published alignment was mutable';
  EXCEPTION WHEN SQLSTATE '55000' THEN NULL;
  END;
  checks := array_append(checks, 'published presentation and alignment are immutable');

  operation := public.activate_map_canvas_v1(draft_id);
  IF (operation ->> 'ok')::BOOLEAN IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Transaction-local activation failed: %', operation -> 'error';
  END IF;
  PERFORM set_config('request.jwt.claims', '{}', true);
  SET LOCAL ROLE anon;
  readback := public.get_active_map_layout_with_presentation_v1();
  IF (readback ->> 'id')::UUID IS DISTINCT FROM draft_id
    OR readback -> 'presentation' IS DISTINCT FROM presentation
    OR readback -> 'alignment' IS DISTINCT FROM layout -> 'alignment'
    OR jsonb_array_length(readback -> 'destinations') <> 6
    OR readback ? 'restricted_zones' THEN
    RAISE EXCEPTION 'Anonymous active version readback is inconsistent or unsafe';
  END IF;
  RESET ROLE;
  checks := array_append(checks, 'anonymous active read pins public metadata and six destinations');

  PERFORM set_config('request.jwt.claims', '{"app_metadata":{"role":"admin"}}', true);
  SET LOCAL ROLE authenticated;
  operation := public.rollback_map_canvas_v1(original.id);
  IF (operation ->> 'ok')::BOOLEAN IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Transaction-local rollback failed: %', operation -> 'error';
  END IF;
  RESET ROLE;
  IF public.get_active_map_layout_with_presentation_v1() IS DISTINCT FROM original_payload THEN
    RAISE EXCEPTION 'Rollback did not restore exact original public payload';
  END IF;
  checks := array_append(checks, 'real rollback RPC restores exact original active payload');
  IF (SELECT count(*) FROM public.map_canvases) <> initial_count + 2 THEN
    RAISE EXCEPTION 'Unexpected canvas count during isolated transaction';
  END IF;
  PERFORM set_config('campnavi.verify_result', jsonb_build_object(
    'passed', cardinality(checks), 'checks', checks,
    'original_active_version', original.version,
    'storage_upload_tested', false, 'browser_tested', false,
    'transaction_will_rollback', true
  )::TEXT, true);
END;
$verification$;

SELECT current_setting('campnavi.verify_result')::JSONB AS development_acceptance;
ROLLBACK;
