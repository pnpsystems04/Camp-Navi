BEGIN;

CREATE TABLE private.visitor_sos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id uuid NOT NULL REFERENCES public.visitor_visits(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  latitude double precision,
  longitude double precision,
  located_at timestamptz
);
CREATE INDEX visitor_sos_visit_time_idx ON private.visitor_sos(visit_id, created_at DESC);

CREATE TABLE public.visitor_sos_receipts (
  sos_id uuid NOT NULL REFERENCES private.visitor_sos(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  acknowledged_at timestamptz,
  PRIMARY KEY (sos_id, recipient_id)
);
CREATE INDEX visitor_sos_receipts_recipient_idx ON public.visitor_sos_receipts(recipient_id);
ALTER TABLE public.visitor_sos_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.visitor_sos_receipts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.visitor_sos_receipts TO authenticated;
CREATE POLICY visitor_sos_receipts_owner ON public.visitor_sos_receipts FOR SELECT TO authenticated
  USING (recipient_id = (SELECT auth.uid())
    AND (SELECT private.staff_metadata_v1()->>'role') IN ('gate_officer', 'lobby_officer'));

CREATE FUNCTION public.send_visitor_sos_v1(p_visit_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  visit public.visitor_visits%ROWTYPE;
  fix public.active_sessions%ROWTYPE;
  alert_id uuid;
  gate_count integer;
  lobby_count integer;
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
  SELECT s.id INTO alert_id FROM private.visitor_sos s
  WHERE s.visit_id = visit.id AND s.created_at >= now() - interval '30 seconds'
  ORDER BY s.created_at DESC LIMIT 1;
  IF FOUND THEN RETURN jsonb_build_object('id', alert_id); END IF;

  IF fix.last_location_at IS NULL OR fix.last_location_at < now() - interval '2 minutes'
    OR fix.current_latitude IS NULL OR fix.current_longitude IS NULL THEN
    fix.current_latitude := NULL;
    fix.current_longitude := NULL;
    fix.last_location_at := NULL;
  END IF;

  INSERT INTO private.visitor_sos(visit_id, latitude, longitude, located_at)
  VALUES(visit.id, fix.current_latitude, fix.current_longitude, fix.last_location_at)
  RETURNING id INTO alert_id;

  INSERT INTO public.visitor_sos_receipts(sos_id, recipient_id)
  SELECT alert_id, u.id FROM auth.users u
  WHERE u.raw_app_meta_data->>'role' = 'gate_officer'
    AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until <= now());
  GET DIAGNOSTICS gate_count = ROW_COUNT;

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
    INSERT INTO public.visitor_sos_receipts(sos_id, recipient_id) SELECT alert_id, id FROM nearby;
    GET DIAGNOSTICS lobby_count = ROW_COUNT;
  END IF;

  IF gate_count + COALESCE(lobby_count, 0) = 0 THEN RAISE EXCEPTION 'NO_SOS_RECIPIENTS'; END IF;
  RETURN jsonb_build_object('id', alert_id);
END $$;

CREATE FUNCTION public.list_visitor_sos_v1(p_history boolean, p_before timestamptz DEFAULT NULL, p_before_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE staff_role text := private.staff_metadata_v1()->>'role';
BEGIN
  IF auth.uid() IS NULL OR COALESCE(staff_role, '') NOT IN ('admin', 'gate_officer', 'lobby_officer') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'STAFF_REQUIRED';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', item.id, 'visitor', item.full_name, 'gate', item.gate_code, 'createdAt', item.created_at,
      'latitude', item.latitude, 'longitude', item.longitude, 'locatedAt', item.located_at,
      'acknowledgedAt', item.acknowledged_at
    ) ORDER BY item.created_at DESC, item.id DESC)
    FROM (
      SELECT s.id, v.full_name, v.gate_code, s.created_at, s.latitude, s.longitude, s.located_at,
        min(receipt.acknowledged_at) AS acknowledged_at
      FROM private.visitor_sos s
      JOIN public.visitor_sos_receipts receipt ON receipt.sos_id = s.id
      JOIN public.visitor_visits v ON v.id = s.visit_id
      WHERE v.retention_until > now()
        AND (receipt.recipient_id = auth.uid() OR (staff_role = 'admin' AND p_history))
        AND (receipt.acknowledged_at IS NOT NULL) = p_history
        AND (p_before IS NULL OR (s.created_at, s.id) < (p_before, p_before_id))
      GROUP BY s.id, v.full_name, v.gate_code
      ORDER BY CASE WHEN NOT p_history THEN s.created_at END, s.created_at DESC, s.id DESC
      LIMIT CASE WHEN p_history THEN 31 ELSE 1 END
    ) item
  ), '[]'::jsonb);
END $$;

CREATE FUNCTION public.acknowledge_visitor_sos_v1(p_sos_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF COALESCE(private.staff_metadata_v1()->>'role', '') NOT IN ('gate_officer', 'lobby_officer') THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SOS_ACCESS_DENIED';
  END IF;
  UPDATE public.visitor_sos_receipts
  SET acknowledged_at = COALESCE(acknowledged_at, now())
  WHERE sos_id = p_sos_id AND recipient_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SOS_ACCESS_DENIED'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.send_visitor_sos_v1(uuid),
  public.list_visitor_sos_v1(boolean, timestamptz, uuid), public.acknowledge_visitor_sos_v1(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_visitor_sos_v1(uuid),
  public.list_visitor_sos_v1(boolean, timestamptz, uuid), public.acknowledge_visitor_sos_v1(uuid) TO authenticated;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.visitor_sos_receipts;
  END IF;
END $$;
COMMIT;
