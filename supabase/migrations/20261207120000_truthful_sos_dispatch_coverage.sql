-- Record per-group SOS dispatch outcomes, preserve group attribution on deduplicated
-- receipts, exclude archived officers, and return truthful coverage on new and repeat calls.
BEGIN;

ALTER TABLE public.visitor_sos_receipts
  ADD COLUMN IF NOT EXISTS matched_groups text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS private.visitor_sos_groups (
  sos_id uuid NOT NULL REFERENCES private.visitor_sos(id) ON DELETE CASCADE,
  unit_kind text NOT NULL CHECK (unit_kind IN ('health_service', 'destination', 'nearest', 'gate')),
  status text NOT NULL CHECK (status IN ('queued', 'skipped', 'unavailable')),
  recipient_count integer NOT NULL DEFAULT 0 CHECK (recipient_count >= 0),
  skip_reason text CHECK (
    skip_reason IS NULL OR skip_reason IN (
      'stale_gps',
      'missing_gps',
      'no_destination',
      'no_active_map',
      'no_eligible_responders'
    )
  ),
  PRIMARY KEY (sos_id, unit_kind)
);

CREATE OR REPLACE FUNCTION private.build_visitor_sos_dispatch_v1(
  p_sos_id uuid,
  p_gate_code text,
  p_deduplicated boolean
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_dest_name text;
  v_nearest_name text;
  v_total_recipients integer;
  v_groups jsonb;
  v_routed_units jsonb;
BEGIN
  SELECT s.destination_name, s.nearest_place_name
  INTO v_dest_name, v_nearest_name
  FROM private.visitor_sos s
  WHERE s.id = p_sos_id;

  SELECT count(*)::integer
  INTO v_total_recipients
  FROM public.visitor_sos_receipts r
  WHERE r.sos_id = p_sos_id;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'kind', k.unit_kind,
      'status', CASE
        WHEN COALESCE(g.recipient_count, 0) > 0 AND EXISTS (
          SELECT 1
          FROM public.visitor_sos_receipts r
          WHERE r.sos_id = p_sos_id
            AND k.unit_kind = ANY(r.matched_groups)
            AND r.acknowledged_at IS NOT NULL
        ) THEN 'acknowledged'
        WHEN g.unit_kind IS NOT NULL THEN g.status
        ELSE 'unavailable'
      END,
      'recipientCount', COALESCE(g.recipient_count, 0),
      'reason', CASE
        WHEN g.unit_kind IS NOT NULL THEN g.skip_reason
        ELSE 'no_eligible_responders'
      END
    )
    ORDER BY k.ord
  ), '[]'::jsonb)
  INTO v_groups
  FROM unnest(ARRAY['health_service', 'destination', 'nearest', 'gate']) WITH ORDINALITY AS k(unit_kind, ord)
  LEFT JOIN private.visitor_sos_groups g
    ON g.sos_id = p_sos_id AND g.unit_kind = k.unit_kind;

  SELECT COALESCE(jsonb_agg(elem->>'kind'), '[]'::jsonb)
  INTO v_routed_units
  FROM jsonb_array_elements(v_groups) AS elem
  WHERE (elem->>'recipientCount')::integer > 0;

  RETURN jsonb_build_object(
    'id', p_sos_id,
    'destinationName', v_dest_name,
    'nearestFacilityName', v_nearest_name,
    'gate', p_gate_code,
    'deduplicated', p_deduplicated,
    'totalRecipients', v_total_recipients,
    'routedUnits', v_routed_units,
    'groups', v_groups
  );
END $$;

REVOKE ALL ON FUNCTION private.build_visitor_sos_dispatch_v1(uuid, text, boolean)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.send_visitor_sos_v1(p_visit_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  visit public.visitor_visits%ROWTYPE;
  fix public.active_sessions%ROWTYPE;
  existing_sos private.visitor_sos%ROWTYPE;
  alert_id uuid;
  v_nearest_id text;
  v_nearest_name text;
  v_destination_id text;
  gps_skip_reason text;
  has_active_release boolean;
  gate_count integer := 0;
  health_count integer := 0;
  destination_count integer := 0;
  nearest_count integer := 0;
  total_recipients integer := 0;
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
    RETURN private.build_visitor_sos_dispatch_v1(existing_sos.id, visit.gate_code, true);
  END IF;

  IF fix.current_latitude IS NULL OR fix.current_longitude IS NULL OR fix.last_location_at IS NULL THEN
    gps_skip_reason := 'missing_gps';
    fix.current_latitude := NULL;
    fix.current_longitude := NULL;
    fix.last_location_at := NULL;
  ELSIF fix.last_location_at < now() - interval '2 minutes' THEN
    gps_skip_reason := 'stale_gps';
    fix.current_latitude := NULL;
    fix.current_longitude := NULL;
    fix.last_location_at := NULL;
  ELSE
    gps_skip_reason := NULL;
  END IF;

  SELECT EXISTS (SELECT 1 FROM camp_navigation.releases WHERE active) INTO has_active_release;

  IF fix.current_latitude IS NOT NULL AND has_active_release THEN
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
  INSERT INTO public.visitor_sos_receipts(sos_id, recipient_id, matched_groups)
  SELECT alert_id, u.id, ARRAY['gate']::text[]
  FROM auth.users u
  WHERE u.raw_app_meta_data->>'role' = 'gate_officer'
    AND COALESCE(u.raw_app_meta_data->'archived', 'false'::jsonb) <> 'true'::jsonb
    AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now())
  ON CONFLICT (sos_id, recipient_id) DO UPDATE
  SET matched_groups = ARRAY(
    SELECT DISTINCT grp
    FROM unnest(public.visitor_sos_receipts.matched_groups || EXCLUDED.matched_groups) AS grp
    ORDER BY grp
  );
  GET DIAGNOSTICS gate_count = ROW_COUNT;

  -- Target 2: PNP Health Service / General Hospital lobby officers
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
  INSERT INTO public.visitor_sos_receipts(sos_id, recipient_id, matched_groups)
  SELECT alert_id, u.id, ARRAY['health_service']::text[]
  FROM auth.users u
  WHERE u.raw_app_meta_data->>'role' = 'lobby_officer'
    AND COALESCE(u.raw_app_meta_data->'archived', 'false'::jsonb) <> 'true'::jsonb
    AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now())
    AND (
      (u.raw_app_meta_data->'facility_ids') ? 'hospital'
      OR EXISTS (
        SELECT 1 FROM health_places hp
        WHERE (u.raw_app_meta_data->'facility_ids') ? hp.place_id
      )
    )
  ON CONFLICT (sos_id, recipient_id) DO UPDATE
  SET matched_groups = ARRAY(
    SELECT DISTINCT grp
    FROM unnest(public.visitor_sos_receipts.matched_groups || EXCLUDED.matched_groups) AS grp
    ORDER BY grp
  );
  GET DIAGNOSTICS health_count = ROW_COUNT;

  -- Target 3: Facility going to (registered destination lobby officer)
  v_destination_id := NULLIF(pg_catalog.btrim(COALESCE(visit.destination_place_id, '')), '');
  IF v_destination_id IS NOT NULL THEN
    INSERT INTO public.visitor_sos_receipts(sos_id, recipient_id, matched_groups)
    SELECT alert_id, u.id, ARRAY['destination']::text[]
    FROM auth.users u
    WHERE u.raw_app_meta_data->>'role' = 'lobby_officer'
      AND COALESCE(u.raw_app_meta_data->'archived', 'false'::jsonb) <> 'true'::jsonb
      AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now())
      AND (u.raw_app_meta_data->'facility_ids') ? v_destination_id
    ON CONFLICT (sos_id, recipient_id) DO UPDATE
    SET matched_groups = ARRAY(
      SELECT DISTINCT grp
      FROM unnest(public.visitor_sos_receipts.matched_groups || EXCLUDED.matched_groups) AS grp
      ORDER BY grp
    );
    GET DIAGNOSTICS destination_count = ROW_COUNT;
  END IF;

  -- Target 4: Facility near / from (nearest campus building lobby officers when fresh GPS exists)
  IF fix.current_latitude IS NOT NULL AND has_active_release THEN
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
        AND COALESCE(u.raw_app_meta_data->'archived', 'false'::jsonb) <> 'true'::jsonb
        AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now())
      GROUP BY u.id ORDER BY distance, u.id LIMIT 3
    )
    INSERT INTO public.visitor_sos_receipts(sos_id, recipient_id, matched_groups)
    SELECT alert_id, id, ARRAY['nearest']::text[] FROM nearby
    ON CONFLICT (sos_id, recipient_id) DO UPDATE
    SET matched_groups = ARRAY(
      SELECT DISTINCT grp
      FROM unnest(public.visitor_sos_receipts.matched_groups || EXCLUDED.matched_groups) AS grp
      ORDER BY grp
    );
    GET DIAGNOSTICS nearest_count = ROW_COUNT;
  END IF;

  INSERT INTO private.visitor_sos_groups(sos_id, unit_kind, status, recipient_count, skip_reason)
  VALUES
    (
      alert_id,
      'health_service',
      CASE WHEN health_count > 0 THEN 'queued' ELSE 'unavailable' END,
      health_count,
      CASE WHEN health_count > 0 THEN NULL ELSE 'no_eligible_responders' END
    ),
    (
      alert_id,
      'destination',
      CASE
        WHEN v_destination_id IS NULL THEN 'skipped'
        WHEN destination_count > 0 THEN 'queued'
        ELSE 'unavailable'
      END,
      destination_count,
      CASE
        WHEN v_destination_id IS NULL THEN 'no_destination'
        WHEN destination_count > 0 THEN NULL
        ELSE 'no_eligible_responders'
      END
    ),
    (
      alert_id,
      'nearest',
      CASE
        WHEN gps_skip_reason IS NOT NULL OR NOT has_active_release THEN 'skipped'
        WHEN nearest_count > 0 THEN 'queued'
        ELSE 'unavailable'
      END,
      nearest_count,
      CASE
        WHEN gps_skip_reason IS NOT NULL THEN gps_skip_reason
        WHEN NOT has_active_release THEN 'no_active_map'
        WHEN nearest_count > 0 THEN NULL
        ELSE 'no_eligible_responders'
      END
    ),
    (
      alert_id,
      'gate',
      CASE WHEN gate_count > 0 THEN 'queued' ELSE 'unavailable' END,
      gate_count,
      CASE WHEN gate_count > 0 THEN NULL ELSE 'no_eligible_responders' END
    );

  SELECT count(*)::integer INTO total_recipients
  FROM public.visitor_sos_receipts
  WHERE sos_id = alert_id;

  IF total_recipients = 0 THEN RAISE EXCEPTION 'NO_SOS_RECIPIENTS'; END IF;

  RETURN private.build_visitor_sos_dispatch_v1(alert_id, visit.gate_code, false);
END $$;

REVOKE ALL ON FUNCTION public.send_visitor_sos_v1(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_visitor_sos_v1(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
