BEGIN;

ALTER TABLE private.visitor_sos
  ADD COLUMN IF NOT EXISTS destination_place_id text,
  ADD COLUMN IF NOT EXISTS destination_name text,
  ADD COLUMN IF NOT EXISTS nearest_place_id text,
  ADD COLUMN IF NOT EXISTS nearest_place_name text;

CREATE OR REPLACE FUNCTION public.send_visitor_sos_v1(p_visit_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  visit public.visitor_visits%ROWTYPE;
  fix public.active_sessions%ROWTYPE;
  existing_sos private.visitor_sos%ROWTYPE;
  alert_id uuid;
  v_nearest_id text;
  v_nearest_name text;
  total_recipients integer;
BEGIN
  SELECT * INTO visit FROM public.visitor_visits
  WHERE id = p_visit_id AND anonymous_user_id = auth.uid() AND status = 'active'
    AND retention_until > now()
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ACTIVE_VISIT_REQUIRED'; END IF;

  SELECT * INTO fix FROM public.active_sessions
  WHERE session_id = visit.session_id AND user_id = auth.uid()::text AND user_type = 'civilian' AND status = 'active'
    AND expires_at > now();
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ACTIVE_VISIT_REQUIRED'; END IF;

  -- Serialize repeat taps and retries against the owning visit row.
  SELECT s.* INTO existing_sos FROM private.visitor_sos s
  WHERE s.visit_id = visit.id AND s.created_at >= now() - interval '30 seconds'
  ORDER BY s.created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'id', existing_sos.id,
      'destinationName', existing_sos.destination_name,
      'nearestFacilityName', existing_sos.nearest_place_name,
      'gate', visit.gate_code,
      'routedUnits', jsonb_build_array('health_service', 'destination', 'nearest', 'gate')
    );
  END IF;

  IF fix.last_location_at IS NULL OR fix.last_location_at < now() - interval '2 minutes'
    OR fix.current_latitude IS NULL OR fix.current_longitude IS NULL THEN
    fix.current_latitude := NULL;
    fix.current_longitude := NULL;
    fix.last_location_at := NULL;
  END IF;

  IF fix.current_latitude IS NOT NULL THEN
    SELECT p->>'id', NULLIF(pg_catalog.btrim(COALESCE(p->>'name', '')), '')
    INTO v_nearest_id, v_nearest_name
    FROM camp_navigation.releases r
    CROSS JOIN LATERAL jsonb_array_elements(r.network->'places') p
    WHERE r.active AND p->>'access' = 'public' AND jsonb_typeof(p->'point') = 'array'
    ORDER BY (
      power((p->'point'->>1)::double precision - fix.current_latitude, 2)
      + power(((p->'point'->>0)::double precision - fix.current_longitude)
        * cos(radians(fix.current_latitude)), 2)
    ), p->>'id'
    LIMIT 1;
  END IF;

  INSERT INTO private.visitor_sos(
    visit_id, latitude, longitude, located_at,
    destination_place_id, destination_name, nearest_place_id, nearest_place_name
  )
  VALUES(
    visit.id, fix.current_latitude, fix.current_longitude, fix.last_location_at,
    visit.destination_place_id, visit.destination_name, v_nearest_id, v_nearest_name
  )
  RETURNING id INTO alert_id;

  -- Target 1: Gate officers (perimeter & roving escort)
  INSERT INTO public.visitor_sos_receipts(sos_id, recipient_id)
  SELECT alert_id, u.id FROM auth.users u
  WHERE u.raw_app_meta_data->>'role' = 'gate_officer'
    AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now())
  ON CONFLICT (sos_id, recipient_id) DO NOTHING;

  -- Target 2: PNP Health Service / General Hospital lobby officers (always notified)
  WITH health_places AS (
    SELECT p->>'id' AS place_id
    FROM camp_navigation.releases r
    CROSS JOIN LATERAL jsonb_array_elements(r.network->'places') p
    WHERE r.active
      AND (
        p->>'id' = 'hospital'
        OR COALESCE(p->>'name', '') ~* '(hospital|health\s*service)'
      )
  )
  INSERT INTO public.visitor_sos_receipts(sos_id, recipient_id)
  SELECT alert_id, u.id FROM auth.users u
  WHERE u.raw_app_meta_data->>'role' = 'lobby_officer'
    AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now())
    AND (
      (u.raw_app_meta_data->'facility_ids') ? 'hospital'
      OR EXISTS (
        SELECT 1 FROM health_places hp
        WHERE (u.raw_app_meta_data->'facility_ids') ? hp.place_id
      )
    )
  ON CONFLICT (sos_id, recipient_id) DO NOTHING;

  -- Target 3: Facility going to (registered destination lobby officer, always notified)
  IF NULLIF(pg_catalog.btrim(COALESCE(visit.destination_place_id, '')), '') IS NOT NULL THEN
    INSERT INTO public.visitor_sos_receipts(sos_id, recipient_id)
    SELECT alert_id, u.id FROM auth.users u
    WHERE u.raw_app_meta_data->>'role' = 'lobby_officer'
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now())
      AND (u.raw_app_meta_data->'facility_ids') ? visit.destination_place_id
    ON CONFLICT (sos_id, recipient_id) DO NOTHING;
  END IF;

  -- Target 4: Facility near / from (nearest campus building lobby officers when fresh GPS exists)
  IF fix.current_latitude IS NOT NULL THEN
    WITH places AS (
      SELECT p FROM camp_navigation.releases r
      CROSS JOIN LATERAL jsonb_array_elements(r.network->'places') p
      WHERE r.active AND p->>'access' = 'public' AND jsonb_typeof(p->'point') = 'array'
    ), nearby AS (
      SELECT u.id, min(
        power((p->'point'->>1)::double precision - fix.current_latitude, 2)
        + power(((p->'point'->>0)::double precision - fix.current_longitude)
          * cos(radians(fix.current_latitude)), 2)
      ) AS distance
      FROM auth.users u JOIN places
        ON (u.raw_app_meta_data->'facility_ids') ? (p->>'id')
      WHERE u.raw_app_meta_data->>'role' = 'lobby_officer'
        AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now())
      GROUP BY u.id ORDER BY distance, u.id LIMIT 3
    )
    INSERT INTO public.visitor_sos_receipts(sos_id, recipient_id)
    SELECT alert_id, id FROM nearby
    ON CONFLICT (sos_id, recipient_id) DO NOTHING;
  END IF;

  SELECT count(*) INTO total_recipients
  FROM public.visitor_sos_receipts
  WHERE sos_id = alert_id;

  IF total_recipients = 0 THEN RAISE EXCEPTION 'NO_SOS_RECIPIENTS'; END IF;

  RETURN jsonb_build_object(
    'id', alert_id,
    'destinationName', visit.destination_name,
    'nearestFacilityName', v_nearest_name,
    'gate', visit.gate_code,
    'routedUnits', jsonb_build_array('health_service', 'destination', 'nearest', 'gate')
  );
END $$;

CREATE OR REPLACE FUNCTION public.list_visitor_sos_v1(p_history boolean, p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE staff_role text := private.staff_metadata_v1()->>'role';
BEGIN
  IF auth.uid() IS NULL OR COALESCE(staff_role, '') NOT IN ('admin', 'gate_officer', 'lobby_officer') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'STAFF_REQUIRED';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', item.id,
      'visitId', item.visit_id,
      'sessionId', item.session_id,
      'visitor', item.full_name,
      'purpose', item.purpose,
      'gate', item.gate_code,
      'createdAt', item.created_at,
      'latitude', item.latitude,
      'longitude', item.longitude,
      'locatedAt', item.located_at,
      'acknowledgedAt', item.acknowledged_at,
      'destinationPlaceId', item.destination_place_id,
      'destinationName', item.destination_name,
      'nearestPlaceId', item.nearest_place_id,
      'nearestFacilityName', item.nearest_place_name
    ) ORDER BY item.created_at DESC, item.id DESC)
    FROM (
      SELECT s.id, s.visit_id, v.session_id, v.full_name, v.purpose, v.gate_code,
        s.created_at, s.latitude, s.longitude, s.located_at,
        s.destination_place_id, s.destination_name, s.nearest_place_id, s.nearest_place_name,
        min(receipt.acknowledged_at) AS acknowledged_at
      FROM private.visitor_sos s
      JOIN public.visitor_sos_receipts receipt ON receipt.sos_id = s.id
      JOIN public.visitor_visits v ON v.id = s.visit_id
      WHERE v.retention_until > now()
        AND (receipt.recipient_id = auth.uid() OR (staff_role = 'admin' AND p_history))
        AND (receipt.acknowledged_at IS NOT NULL) = p_history
        AND (p_before IS NULL OR (s.created_at, s.id) < (p_before, p_before_id))
      GROUP BY s.id, s.visit_id, v.session_id, v.full_name, v.purpose, v.gate_code,
        s.created_at, s.latitude, s.longitude, s.located_at,
        s.destination_place_id, s.destination_name, s.nearest_place_id, s.nearest_place_name
      ORDER BY CASE WHEN NOT p_history THEN s.created_at END, s.created_at DESC, s.id DESC
      LIMIT CASE WHEN p_history THEN 31 ELSE 1 END
    ) item
  ), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.send_visitor_sos_v1(uuid),
  public.list_visitor_sos_v1(boolean, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_visitor_sos_v1(uuid),
  public.list_visitor_sos_v1(boolean, timestamptz, uuid) TO authenticated;

COMMIT;
