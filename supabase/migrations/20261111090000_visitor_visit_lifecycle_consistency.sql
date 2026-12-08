BEGIN;

-- Synchronize visitor_visits when an active_sessions row transitions to checked_out or expired,
-- matching either the explicit visitor_visit_id foreign key or the linked session_id.
CREATE OR REPLACE FUNCTION public.sync_visitor_visit_session_status_v1()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IN ('checked_out', 'expired')
     AND NEW.status IS DISTINCT FROM OLD.status THEN
    UPDATE public.visitor_visits
    SET status = CASE WHEN NEW.status = 'expired' THEN 'expired' ELSE 'checked_out' END,
        checked_out_at = COALESCE(checked_out_at, NEW.checked_out_at, pg_catalog.now()),
        updated_at = pg_catalog.now()
    WHERE (
      (NEW.visitor_visit_id IS NOT NULL AND id = NEW.visitor_visit_id)
      OR session_id = NEW.session_id
    )
      AND status = 'active';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_visitor_visit_session_status ON public.active_sessions;
CREATE TRIGGER sync_visitor_visit_session_status
AFTER UPDATE OF status ON public.active_sessions
FOR EACH ROW
EXECUTE FUNCTION public.sync_visitor_visit_session_status_v1();

-- Ensure closing a visitor visit directly also runs normal live-session checkout
-- so coordinates are cleared and the exit alert is recorded once.
CREATE OR REPLACE FUNCTION public.close_visitor_visit_v1(
  p_visit_id UUID,
  p_session_id TEXT,
  p_reason TEXT DEFAULT 'client_exit'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID := (SELECT auth.uid());
  v_session_id TEXT;
  v_reason TEXT := COALESCE(NULLIF(pg_catalog.btrim(p_reason), ''), 'client_exit');
BEGIN
  SELECT COALESCE(NULLIF(pg_catalog.btrim(p_session_id), ''), v.session_id)
  INTO v_session_id
  FROM public.visitor_visits AS v
  WHERE v.id = p_visit_id
    AND v.anonymous_user_id = actor_id
    AND (v.session_id = p_session_id OR v.session_id IS NULL OR NULLIF(pg_catalog.btrim(p_session_id), '') IS NULL);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITOR_VISIT_OWNER_REQUIRED';
  END IF;

  IF v_session_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.active_sessions
    WHERE session_id = v_session_id
      AND user_id = actor_id::TEXT
      AND status = 'active'
  ) THEN
    PERFORM public.check_out_live_session_v1(v_session_id, actor_id::TEXT, v_reason);
  END IF;

  UPDATE public.visitor_visits
  SET status = CASE WHEN status = 'active' THEN 'checked_out' ELSE status END,
      session_id = COALESCE(v_session_id, session_id),
      checked_out_at = CASE WHEN status = 'active' THEN COALESCE(checked_out_at, pg_catalog.now()) ELSE checked_out_at END,
      updated_at = pg_catalog.now()
  WHERE id = p_visit_id;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-visit-closed',
    'visit_id', p_visit_id,
    'status', 'checked_out',
    'reason', v_reason
  );
END;
$$;

-- Record the check-in alert during atomic visitor navigation activation so Activity Stream,
-- Visitor Ledger, and Analytics reflect the active civilian visit immediately.
CREATE OR REPLACE FUNCTION public.activate_visitor_navigation_v1(
  p_visit_id UUID,
  p_place_id TEXT,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_full_name TEXT,
  p_purpose TEXT
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v public.visitor_visits;
  r camp_navigation.releases;
  q public.live_qr_challenges;
  g public.gates;
  place JSONB;
  safety RECORD;
  sid TEXT;
  actor UUID := auth.uid();
BEGIN
  IF actor IS NULL OR COALESCE(auth.jwt()->>'is_anonymous', 'false') <> 'true'
    OR COALESCE(private.staff_metadata_v1()->>'role', 'civilian') <> 'civilian' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ANONYMOUS_VISITOR_REQUIRED';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::TEXT, 0));
  SELECT * INTO v FROM public.visitor_visits WHERE id = p_visit_id AND anonymous_user_id = actor FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITOR_VISIT_OWNER_REQUIRED';
  END IF;
  IF v.status = 'active' THEN
    IF NOT EXISTS (SELECT 1 FROM public.active_sessions WHERE session_id = v.session_id AND status = 'active' AND expires_at > now()) THEN
      RAISE EXCEPTION 'VISIT_ENDED';
    END IF;
    SELECT * INTO safety FROM public.active_sessions WHERE session_id = v.session_id;
    RETURN jsonb_build_object(
      'visitorVisitId', v.id,
      'sessionId', v.session_id,
      'userId', actor,
      'userName', v.full_name,
      'destinationKey', v.destination_place_id,
      'destinationName', v.destination_name,
      'gateCode', v.gate_code,
      'safety', jsonb_build_object(
        'is_within_geofence', safety.is_geofenced,
        'is_in_restricted_zone', safety.is_in_restricted_zone,
        'zone_id', safety.current_zone_id,
        'map_canvas_id', 'navigation:' || v.navigation_release_id::TEXT,
        'map_version', v.navigation_release_id
      )
    );
  END IF;
  v.full_name := btrim(p_full_name);
  v.purpose := btrim(p_purpose);
  IF v.status NOT IN ('capturing_media', 'ready_for_review', 'submitted')
    OR v.draft_expires_at <= now()
    OR length(btrim(COALESCE(v.full_name, ''))) NOT BETWEEN 2 AND 80
    OR length(btrim(COALESCE(v.purpose, ''))) NOT BETWEEN 5 AND 500
    OR v.terms_accepted_at IS NULL
    OR v.privacy_notice_acknowledged_at IS NULL
    OR NOT private.campnavi_visitor_media_complete(v.id) THEN
    RAISE EXCEPTION 'VISITOR_VISIT_INCOMPLETE';
  END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR NOT (p_lat BETWEEN -90 AND 90) OR NOT (p_lng BETWEEN -180 AND 180) THEN
    RAISE EXCEPTION 'INVALID_LOCATION';
  END IF;
  SELECT * INTO r FROM camp_navigation.releases WHERE active FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NO_PUBLISHED_VISITOR_MAP';
  END IF;
  SELECT p INTO place FROM jsonb_array_elements(camp_navigation.public_network(r.network)->'places') p
    WHERE p->>'id' = p_place_id
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(camp_navigation.public_network(r.network)->'entrances') e
        WHERE e->>'placeId' = p->>'id' AND (e->>'approved')::BOOLEAN
      );
  IF place IS NULL THEN
    RAISE EXCEPTION 'INVALID_VISITOR_DESTINATION';
  END IF;
  SELECT * INTO q FROM public.live_qr_challenges WHERE token_id = v.qr_token_id FOR UPDATE;
  IF NOT FOUND OR q.consumed_at IS NOT NULL OR q.expires_at <= now() OR q.gate_code <> v.gate_code THEN
    RAISE EXCEPTION 'QR_TOKEN_EXPIRED_OR_USED';
  END IF;
  SELECT * INTO g FROM public.gates WHERE code = v.gate_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'INVALID_GATE_CODE';
  END IF;
  IF EXISTS (SELECT 1 FROM public.active_sessions WHERE user_id = actor::TEXT AND status = 'active') THEN
    RAISE EXCEPTION 'DUPLICATE_ACTIVE_SESSION';
  END IF;
  SELECT * INTO safety FROM private.campnavi_active_safety(p_lat, p_lng);
  sid := 'live_' || gen_random_uuid()::TEXT;
  INSERT INTO public.active_sessions(
    session_id, user_id, user_name, user_type, gate_id, gate_code, current_latitude, current_longitude,
    is_geofenced, is_in_restricted_zone, current_zone_id, status, last_location_at, expires_at, visitor_visit_id, map_version
  ) VALUES (
    sid, actor::TEXT, v.full_name, 'civilian', g.id, g.code, p_lat, p_lng,
    safety.is_within_geofence, safety.is_in_restricted_zone, safety.zone_id, 'active', now(), now() + INTERVAL '8 hours', v.id, r.id
  );
  UPDATE public.live_qr_challenges SET consumed_at = now(), consumed_by = actor::TEXT WHERE token_id = q.token_id;
  UPDATE public.visitor_visits SET
    full_name = v.full_name,
    purpose = v.purpose,
    status = 'active',
    session_id = sid,
    destination_place_id = p_place_id,
    destination_name = place->>'name',
    navigation_release_id = r.id,
    submitted_at = COALESCE(submitted_at, now()),
    activated_at = now(),
    updated_at = now(),
    media_retention_until = now() + INTERVAL '24 hours'
  WHERE id = v.id;
  INSERT INTO public.location_logs(id, session_id, latitude, longitude, is_within_geofence, is_in_restricted_zone, zone_id, map_version)
    VALUES ('loc_' || gen_random_uuid()::TEXT, sid, p_lat, p_lng, safety.is_within_geofence, safety.is_in_restricted_zone, safety.zone_id, r.id);
  INSERT INTO public.alerts(
    id, session_id, user_name, user_type, message, severity, kind,
    created_at, status, map_canvas_id, map_version, zone_id, retention_until, updated_at
  ) VALUES (
    'alert_' || gen_random_uuid()::TEXT,
    sid,
    v.full_name,
    'civilian',
    'A live navigation session checked in at ' || g.name || '.',
    'info',
    'checkin',
    now(),
    'open',
    NULL,
    r.id,
    safety.zone_id,
    now() + INTERVAL '30 days',
    now()
  );
  RETURN jsonb_build_object(
    'visitorVisitId', v.id,
    'sessionId', sid,
    'userId', actor,
    'userName', v.full_name,
    'destinationKey', p_place_id,
    'destinationName', place->>'name',
    'gateCode', g.code,
    'networkId', r.id,
    'safety', jsonb_build_object(
      'is_within_geofence', safety.is_within_geofence,
      'is_in_restricted_zone', safety.is_in_restricted_zone,
      'zone_id', safety.zone_id,
      'map_canvas_id', 'navigation:' || r.id::TEXT,
      'map_version', r.id
    )
  );
END $$;

REVOKE ALL ON FUNCTION public.sync_visitor_visit_session_status_v1() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.close_visitor_visit_v1(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_visitor_visit_v1(UUID, TEXT, TEXT) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.activate_visitor_navigation_v1(UUID, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_visitor_navigation_v1(UUID, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT) TO authenticated;

COMMIT;
