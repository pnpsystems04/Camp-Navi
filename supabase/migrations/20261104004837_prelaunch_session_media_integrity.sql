-- Forward-only fixes for pre-launch lifecycle and visitor evidence integrity.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

-- NULL owner arguments must never turn IF NOT authorization checks into NULL.
-- This shared boundary also protects checkout and heartbeat RPCs.
CREATE OR REPLACE FUNCTION private.campnavi_is_session_actor(p_user_id TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT p_user_id IS NOT NULL AND (
    ((SELECT auth.uid()) IS NOT NULL AND (SELECT auth.uid())::TEXT = p_user_id
      AND COALESCE(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', ''), 'civilian') = 'civilian')
    OR COALESCE((SELECT auth.jwt()) ->> 'role', '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin')
  );
$$;

-- last_location_at is the latest accepted position watermark. Sampled history
-- retains its own acquisition timestamps in location_logs.
CREATE OR REPLACE FUNCTION private.campnavi_media_object_matches(
  p_path TEXT, p_mime TEXT, p_size INTEGER
) RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM storage.objects AS o
    WHERE o.bucket_id = 'visitor-verification' AND o.name = p_path
      AND o.metadata ->> 'mimetype' = p_mime
      AND o.metadata ->> 'size' = p_size::TEXT
      AND p_mime IN ('image/jpeg', 'image/png', 'image/webp')
      AND p_size BETWEEN 1 AND 5242880
  );
$$;
CREATE OR REPLACE FUNCTION private.campnavi_visitor_media_complete(p_visit_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT count(DISTINCT m.kind) = 3
  FROM public.visitor_media AS m JOIN public.visitor_visits AS v ON v.id = m.visitor_visit_id
  WHERE m.visitor_visit_id = p_visit_id AND m.deleted_at IS NULL
    AND m.kind IN ('id_front', 'id_back', 'current_photo')
    AND m.storage_path = v.anonymous_user_id::TEXT || '/' || v.id::TEXT || '/' || m.kind || '.jpg'
    AND private.campnavi_media_object_matches(m.storage_path, m.mime_type, m.byte_size);
$$;

-- Storage mutations and submission take the same visit lock, so a retake
-- cannot delete/replace evidence concurrently with submitting that visit.
CREATE OR REPLACE FUNCTION private.campnavi_can_write_visitor_object(p_bucket TEXT, p_name TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE visit_record RECORD; actor_id UUID := (SELECT auth.uid());
BEGIN
  IF actor_id IS NULL OR p_bucket IS DISTINCT FROM 'visitor-verification'
     OR COALESCE((SELECT auth.jwt()) ->> 'is_anonymous', 'false') <> 'true'
     OR COALESCE(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', ''), 'civilian') <> 'civilian'
     OR p_name IS NULL THEN RETURN FALSE; END IF;
  SELECT v.* INTO visit_record FROM public.visitor_visits AS v
  WHERE v.id::TEXT = split_part(p_name, '/', 2) AND v.anonymous_user_id = actor_id
  FOR UPDATE;
  IF NOT FOUND OR visit_record.status NOT IN ('capturing_media', 'ready_for_review')
     OR visit_record.draft_expires_at <= pg_catalog.now() THEN RETURN FALSE; END IF;
  RETURN p_name IN (
    actor_id::TEXT || '/' || visit_record.id::TEXT || '/id_front.jpg',
    actor_id::TEXT || '/' || visit_record.id::TEXT || '/id_back.jpg',
    actor_id::TEXT || '/' || visit_record.id::TEXT || '/current_photo.jpg'
  );
END;
$$;
REVOKE ALL ON FUNCTION private.campnavi_media_object_matches(TEXT,TEXT,INTEGER),
 private.campnavi_visitor_media_complete(UUID), private.campnavi_can_write_visitor_object(TEXT,TEXT)
 FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.campnavi_can_write_visitor_object(TEXT,TEXT) TO authenticated;
DROP POLICY IF EXISTS visitor_verification_owner_insert ON storage.objects;
CREATE POLICY visitor_verification_owner_insert ON storage.objects FOR INSERT TO authenticated
 WITH CHECK (private.campnavi_can_write_visitor_object(bucket_id, name));
DROP POLICY IF EXISTS visitor_verification_owner_delete ON storage.objects;
CREATE POLICY visitor_verification_owner_delete ON storage.objects FOR DELETE TO authenticated
 USING (private.campnavi_can_write_visitor_object(bucket_id, name));

CREATE OR REPLACE FUNCTION public.record_visitor_media_v1(
  p_visit_id UUID,
  p_kind TEXT,
  p_storage_path TEXT,
  p_mime_type TEXT,
  p_byte_size INTEGER,
  p_captured_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID := (SELECT auth.uid());
  expected_path TEXT;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('id_front', 'id_back', 'current_photo') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_VISITOR_MEDIA_KIND';
  END IF;
  expected_path := actor_id::TEXT || '/' || p_visit_id::TEXT || '/' || p_kind || '.jpg';
  IF p_storage_path IS DISTINCT FROM expected_path THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_VISITOR_MEDIA_PATH';
  END IF;
  IF p_mime_type IS NULL OR p_mime_type NOT IN ('image/jpeg', 'image/png', 'image/webp')
     OR p_byte_size IS NULL OR p_byte_size NOT BETWEEN 1 AND 5242880 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_VISITOR_MEDIA';
  END IF;
  PERFORM 1 FROM public.visitor_visits AS v
  WHERE v.id = p_visit_id AND v.anonymous_user_id = actor_id
    AND v.status IN ('capturing_media', 'ready_for_review')
    AND v.draft_expires_at > pg_catalog.now() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITOR_VISIT_OWNER_REQUIRED';
  END IF;
  IF NOT private.campnavi_media_object_matches(p_storage_path, p_mime_type, p_byte_size) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'VISITOR_MEDIA_OBJECT_REQUIRED';
  END IF;

  INSERT INTO public.visitor_media (
    visitor_visit_id, kind, storage_path, mime_type, byte_size,
    captured_at, retention_until
  ) VALUES (
    p_visit_id, p_kind, p_storage_path, p_mime_type, p_byte_size,
    COALESCE(p_captured_at, pg_catalog.now()),
    pg_catalog.now() + INTERVAL '24 hours'
  )
  ON CONFLICT (visitor_visit_id, kind) DO UPDATE
  SET storage_path = EXCLUDED.storage_path,
      mime_type = EXCLUDED.mime_type,
      byte_size = EXCLUDED.byte_size,
      captured_at = EXCLUDED.captured_at,
      retention_until = EXCLUDED.retention_until,
      deleted_at = NULL,
      created_at = pg_catalog.now();

  UPDATE public.visitor_visits
  SET status = 'ready_for_review', updated_at = pg_catalog.now()
  WHERE id = p_visit_id;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-media-recorded',
    'visit_id', p_visit_id,
    'media_kind', p_kind,
    'storage_path', p_storage_path
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_visitor_visit_v1(p_visit_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID := (SELECT auth.uid());
  visit_record RECORD;
  media_count INTEGER;
BEGIN
  SELECT v.* INTO visit_record
  FROM public.visitor_visits AS v
  WHERE v.id = p_visit_id
  FOR UPDATE;
  IF NOT FOUND OR actor_id IS NULL OR visit_record.anonymous_user_id IS DISTINCT FROM actor_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITOR_VISIT_OWNER_REQUIRED';
  END IF;
  SELECT count(*)::INTEGER INTO media_count
  FROM public.visitor_media AS media
  WHERE media.visitor_visit_id = p_visit_id
    AND media.deleted_at IS NULL;
  IF visit_record.status <> 'ready_for_review' OR media_count < 3
     OR visit_record.draft_expires_at <= pg_catalog.now()
     OR NOT private.campnavi_visitor_media_complete(p_visit_id)
     OR visit_record.full_name IS NULL OR visit_record.purpose IS NULL
     OR visit_record.terms_accepted_at IS NULL
     OR visit_record.privacy_notice_acknowledged_at IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'VISITOR_VISIT_INCOMPLETE';
  END IF;

  UPDATE public.visitor_visits
  SET status = 'submitted', submitted_at = pg_catalog.now(), updated_at = pg_catalog.now()
  WHERE id = p_visit_id;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-visit-submitted',
    'visit_id', p_visit_id,
    'status', 'submitted'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.start_live_session_v1(
  p_session_id TEXT,
  p_user_id TEXT,
  p_user_name TEXT,
  p_user_type TEXT,
  p_gate_code TEXT,
  p_lat DOUBLE PRECISION DEFAULT NULL,
  p_lng DOUBLE PRECISION DEFAULT NULL,
  p_expires_in_seconds INTEGER DEFAULT 7200,
  p_qr_token_id UUID DEFAULT NULL,
  p_qr_token_hash TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  gate_record RECORD;
  canvas_record RECORD;
  safety_record RECORD;
  existing_session RECORD;
  qr_record RECORD;
  visit_record RECORD;
  normalized_lat DOUBLE PRECISION;
  normalized_lng DOUBLE PRECISION;
  checkin_alert_id TEXT;
  initial_log_id TEXT;
BEGIN
  IF NOT private.campnavi_is_session_actor(p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;

  IF NULLIF(pg_catalog.btrim(p_session_id), '') IS NULL
     OR length(p_session_id) > 120
     OR p_session_id !~ '^[A-Za-z0-9_.:-]+$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_SESSION_ID';
  END IF;
  IF NULLIF(pg_catalog.btrim(p_user_id), '') IS NULL OR length(p_user_id) > 160 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_USER_ID';
  END IF;
  IF NULLIF(pg_catalog.btrim(p_user_name), '') IS NULL OR length(p_user_name) > 80 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_USER_NAME';
  END IF;
  IF p_user_type NOT IN ('civilian', 'security_personnel') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_USER_TYPE';
  END IF;
  IF p_expires_in_seconds NOT BETWEEN 300 AND 86400 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_SESSION_EXPIRY';
  END IF;
  IF p_lat IS NOT NULL AND p_lat NOT BETWEEN -90 AND 90 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_LATITUDE';
  END IF;
  IF p_lng IS NOT NULL AND p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_LONGITUDE';
  END IF;

  IF p_qr_token_id IS NULL OR length(COALESCE(p_qr_token_hash, '')) <> 64 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'QR_TOKEN_REQUIRED';
  END IF;
  IF p_user_type IS DISTINCT FROM 'civilian' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_USER_TYPE';
  END IF;
  SELECT v.* INTO visit_record FROM public.visitor_visits AS v
  WHERE v.qr_token_id = p_qr_token_id AND v.anonymous_user_id::TEXT = p_user_id
    AND v.gate_code = p_gate_code AND v.status = 'submitted'
    AND v.draft_expires_at > pg_catalog.now() FOR UPDATE;
  IF NOT FOUND OR NOT private.campnavi_visitor_media_complete(visit_record.id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITOR_VISIT_INCOMPLETE';
  END IF;

  SELECT c.id, c.version, c.south_west_lat, c.south_west_lng,
         c.north_east_lat, c.north_east_lng
  INTO canvas_record
  FROM public.map_canvases AS c
  WHERE c.is_active AND c.status = 'published'
  ORDER BY c.version DESC
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NO_ACTIVE_MAP';
  END IF;

  SELECT g.id, g.code, g.name, g.latitude, g.longitude
  INTO gate_record
  FROM public.gates AS g
  WHERE g.code = p_gate_code;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_GATE_CODE';
  END IF;

  SELECT s.session_id
  INTO existing_session
  FROM public.active_sessions AS s
  WHERE s.user_id = p_user_id AND s.status = 'active'
  FOR UPDATE;
  IF FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'DUPLICATE_ACTIVE_SESSION';
  END IF;

  IF p_qr_token_id IS NOT NULL THEN
    IF NULLIF(p_qr_token_hash, '') IS NULL THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'QR_TOKEN_REQUIRED';
    END IF;

    SELECT q.token_id, q.gate_code, q.token_hash, q.expires_at, q.consumed_at
    INTO qr_record
    FROM public.live_qr_challenges AS q
    WHERE q.token_id = p_qr_token_id
    FOR UPDATE;
    IF NOT FOUND OR qr_record.token_hash <> p_qr_token_hash THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'QR_TOKEN_INVALID';
    END IF;
    IF qr_record.consumed_at IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'QR_TOKEN_USED';
    END IF;
    IF qr_record.expires_at <= pg_catalog.now() THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'QR_TOKEN_EXPIRED';
    END IF;
    IF qr_record.gate_code <> p_gate_code THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'QR_GATE_MISMATCH';
    END IF;

    UPDATE public.live_qr_challenges
    SET consumed_at = pg_catalog.now(), consumed_by = p_user_id
    WHERE token_id = p_qr_token_id;
  END IF;

  normalized_lat := COALESCE(pg_catalog.round(p_lat::NUMERIC, 5)::DOUBLE PRECISION, gate_record.latitude);
  normalized_lng := COALESCE(pg_catalog.round(p_lng::NUMERIC, 5)::DOUBLE PRECISION, gate_record.longitude);

  SELECT *
  INTO safety_record
  FROM private.campnavi_active_safety(normalized_lat, normalized_lng);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NO_ACTIVE_MAP';
  END IF;

  INSERT INTO public.active_sessions (
    session_id, user_id, user_name, user_type, gate_id, gate_code,
    checked_in_at, created_at, last_active, current_latitude, current_longitude,
    is_geofenced, is_in_restricted_zone, current_zone_id, status,
    map_canvas_id, map_version, last_location_at, expires_at, retention_until
  ) VALUES (
    p_session_id, p_user_id, pg_catalog.btrim(p_user_name), p_user_type,
    gate_record.id, gate_record.code, pg_catalog.now(), pg_catalog.now(), pg_catalog.now(),
    normalized_lat, normalized_lng, safety_record.is_within_geofence,
    safety_record.is_in_restricted_zone, safety_record.zone_id, 'active',
    safety_record.map_canvas_id, safety_record.map_version, pg_catalog.now(),
    pg_catalog.now() + make_interval(secs => p_expires_in_seconds),
    pg_catalog.now() + INTERVAL '30 days'
  );

  initial_log_id := 'loc_' || pg_catalog.md5(
    p_session_id || ':initial:' || pg_catalog.clock_timestamp()::TEXT || pg_catalog.random()::TEXT
  );
  INSERT INTO public.location_logs (
    id, session_id, latitude, longitude, timestamp,
    is_within_geofence, is_in_restricted_zone, zone_id,
    map_canvas_id, map_version, retention_until
  ) VALUES (
    initial_log_id, p_session_id, normalized_lat, normalized_lng, pg_catalog.now(),
    safety_record.is_within_geofence, safety_record.is_in_restricted_zone,
    safety_record.zone_id, safety_record.map_canvas_id, safety_record.map_version,
    pg_catalog.now() + INTERVAL '7 days'
  );

  UPDATE public.active_sessions SET visitor_visit_id = visit_record.id WHERE session_id = p_session_id;

  checkin_alert_id := 'alert_' || pg_catalog.md5(
    p_session_id || ':checkin:' || pg_catalog.clock_timestamp()::TEXT || pg_catalog.random()::TEXT
  );
  INSERT INTO public.alerts (
    id, session_id, user_name, user_type, message, severity, kind,
    created_at, status, map_canvas_id, map_version, zone_id, retention_until, updated_at
  ) VALUES (
    checkin_alert_id, p_session_id, pg_catalog.btrim(p_user_name), p_user_type,
    'A live navigation session checked in at ' || gate_record.name || '.',
    'info', 'checkin', pg_catalog.now(), 'open', safety_record.map_canvas_id,
    safety_record.map_version, safety_record.zone_id, pg_catalog.now() + INTERVAL '30 days',
    pg_catalog.now()
  );

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-session',
    'session', jsonb_build_object(
      'session_id', p_session_id,
      'user_id', p_user_id,
      'user_name', pg_catalog.btrim(p_user_name),
      'user_type', p_user_type,
      'gate_id', gate_record.id,
      'gate_code', gate_record.code,
      'checked_in_at', pg_catalog.now(),
      'expires_at', pg_catalog.now() + make_interval(secs => p_expires_in_seconds),
      'status', 'active',
      'map_canvas_id', safety_record.map_canvas_id,
      'map_version', safety_record.map_version
    ),
    'safety', jsonb_build_object(
      'is_within_geofence', safety_record.is_within_geofence,
      'is_in_restricted_zone', safety_record.is_in_restricted_zone,
      'zone_id', safety_record.zone_id,
      'map_canvas_id', safety_record.map_canvas_id,
      'map_version', safety_record.map_version
    ),
    'alert_id', checkin_alert_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.activate_visitor_visit_v1(
  p_visit_id UUID,
  p_session_id TEXT,
  p_destination_facility_id BIGINT,
  p_destination_name TEXT,
  p_destination_entrance_location_id BIGINT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID := (SELECT auth.uid());
  visit_record RECORD;
  session_record RECORD;
  building_record RECORD;
BEGIN
  SELECT v.* INTO visit_record
  FROM public.visitor_visits AS v
  WHERE v.id = p_visit_id
  FOR UPDATE;
  IF NOT FOUND OR actor_id IS NULL OR visit_record.anonymous_user_id IS DISTINCT FROM actor_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITOR_VISIT_OWNER_REQUIRED';
  END IF;
  IF visit_record.status NOT IN ('submitted', 'active') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'VISITOR_VISIT_NOT_SUBMITTED';
  END IF;

  SELECT s.* INTO session_record
  FROM public.active_sessions AS s
  WHERE s.session_id = p_session_id
    AND s.user_id = actor_id::TEXT
    AND s.status = 'active' AND s.visitor_visit_id = p_visit_id
    AND s.expires_at > pg_catalog.now()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'LIVE_SESSION_REQUIRED';
  END IF;

  IF NOT private.campnavi_visitor_media_complete(p_visit_id) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'VISITOR_VISIT_INCOMPLETE';
  END IF;

  SELECT b.id, b.name, b.is_public, b.access_level
  INTO building_record
  FROM public.facility_buildings AS b
  WHERE b.id = p_destination_facility_id
    AND b.is_public
    AND b.access_level = 'civilian';
  IF NOT FOUND OR NULLIF(btrim(COALESCE(p_destination_name, '')), '') IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_VISITOR_DESTINATION';
  END IF;

  UPDATE public.visitor_visits
  SET status = 'active',
      session_id = p_session_id,
      destination_facility_id = building_record.id,
      destination_name = btrim(p_destination_name),
      destination_entrance_location_id = p_destination_entrance_location_id,
      activated_at = COALESCE(activated_at, pg_catalog.now()),
      media_retention_until = pg_catalog.now() + INTERVAL '24 hours',
      updated_at = pg_catalog.now()
  WHERE id = p_visit_id;

  UPDATE public.active_sessions
  SET visitor_visit_id = p_visit_id
  WHERE session_id = p_session_id;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-visit-activated',
    'visit_id', p_visit_id,
    'session_id', p_session_id,
    'status', 'active',
    'destination_name', btrim(p_destination_name)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_live_location_v1(
  p_session_id TEXT,
  p_user_id TEXT,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_captured_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  session_record RECORD;
  safety_record RECORD;
  captured_at_value TIMESTAMPTZ := COALESCE(p_captured_at, pg_catalog.now());
  normalized_lat DOUBLE PRECISION;
  normalized_lng DOUBLE PRECISION;
  should_store BOOLEAN;
  alert_id_value TEXT;
  alert_severity TEXT;
  alert_message TEXT;
  alert_kind TEXT;
  alert_payload JSONB := '[]'::JSONB;
BEGIN
  IF NOT private.campnavi_is_session_actor(p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;
  IF p_lat IS NULL OR p_lat NOT BETWEEN -90 AND 90 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_LATITUDE';
  END IF;
  IF p_lng IS NULL OR p_lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_LONGITUDE';
  END IF;
  IF captured_at_value < pg_catalog.now() - INTERVAL '5 minutes'
     OR captured_at_value > pg_catalog.now() + INTERVAL '1 minute' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_CAPTURE_TIME';
  END IF;

  SELECT *
  INTO session_record
  FROM public.active_sessions AS s
  WHERE s.session_id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'SESSION_NOT_FOUND';
  END IF;
  IF session_record.user_id <> p_user_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;
  IF session_record.status <> 'active' THEN
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.live-location',
      'session_id', p_session_id,
      'status', session_record.status,
      'error_code', 'SESSION_NOT_ACTIVE'
    );
  END IF;
  IF session_record.expires_at <= pg_catalog.now() THEN
    UPDATE public.active_sessions
    SET status = 'expired',
        expired_at = pg_catalog.now(),
        ended_reason = 'ttl_expired',
        current_latitude = NULL,
        current_longitude = NULL,
        current_zone_id = NULL,
        last_active = pg_catalog.now()
    WHERE session_id = p_session_id;
    RETURN jsonb_build_object(
      'contract_version', 1,
      'kind', 'campnavi.live-location',
      'session_id', p_session_id,
      'status', 'expired',
      'error_code', 'SESSION_EXPIRED'
    );
  END IF;

  IF session_record.last_location_at IS NOT NULL AND captured_at_value <= session_record.last_location_at THEN
    RETURN jsonb_build_object(
      'contract_version', 1, 'kind', 'campnavi.live-location', 'session_id', p_session_id, 'status', 'active',
      'latitude', session_record.current_latitude, 'longitude', session_record.current_longitude,
      'is_within_geofence', session_record.is_geofenced, 'is_in_restricted_zone', session_record.is_in_restricted_zone,
      'zone_id', session_record.current_zone_id, 'map_canvas_id', session_record.map_canvas_id,
      'map_version', session_record.map_version, 'captured_at', session_record.last_location_at,
      'stored_location', false, 'alerts', '[]'::JSONB
    );
  END IF;

  normalized_lat := pg_catalog.round(p_lat::NUMERIC, 5)::DOUBLE PRECISION;
  normalized_lng := pg_catalog.round(p_lng::NUMERIC, 5)::DOUBLE PRECISION;
  SELECT *
  INTO safety_record
  FROM private.campnavi_active_safety(normalized_lat, normalized_lng);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NO_ACTIVE_MAP';
  END IF;

  should_store := session_record.last_location_at IS NULL
    OR session_record.current_latitude IS NULL
    OR session_record.current_longitude IS NULL
    OR extensions.ST_Distance(
      extensions.ST_SetSRID(
        extensions.ST_MakePoint(session_record.current_longitude, session_record.current_latitude),
        4326
      )::extensions.geography,
      extensions.ST_SetSRID(
        extensions.ST_MakePoint(normalized_lng, normalized_lat),
        4326
      )::extensions.geography
    ) > 10
    OR session_record.is_geofenced IS DISTINCT FROM safety_record.is_within_geofence
    OR session_record.is_in_restricted_zone IS DISTINCT FROM safety_record.is_in_restricted_zone
    OR session_record.current_zone_id IS DISTINCT FROM safety_record.zone_id;

  UPDATE public.active_sessions
  SET current_latitude = normalized_lat,
      current_longitude = normalized_lng,
      is_geofenced = safety_record.is_within_geofence,
      is_in_restricted_zone = safety_record.is_in_restricted_zone,
      current_zone_id = safety_record.zone_id,
      last_active = pg_catalog.now(),
      last_location_at = captured_at_value,
      map_canvas_id = safety_record.map_canvas_id,
      map_version = safety_record.map_version
  WHERE session_id = p_session_id;

  IF should_store THEN
    INSERT INTO public.location_logs (
      id, session_id, latitude, longitude, timestamp,
      is_within_geofence, is_in_restricted_zone, zone_id,
      map_canvas_id, map_version, retention_until
    ) VALUES (
      'loc_' || pg_catalog.md5(
        p_session_id || ':' || captured_at_value::TEXT || ':' || pg_catalog.random()::TEXT
      ),
      p_session_id, normalized_lat, normalized_lng, captured_at_value,
      safety_record.is_within_geofence, safety_record.is_in_restricted_zone,
      safety_record.zone_id, safety_record.map_canvas_id, safety_record.map_version,
      pg_catalog.now() + INTERVAL '72 hours'
    );
  END IF;

  IF session_record.is_geofenced AND NOT safety_record.is_within_geofence THEN
    alert_kind := 'geofence';
    alert_severity := 'warning';
    alert_message := 'A live session left the active published map boundary.';
    alert_id_value := 'alert_' || pg_catalog.md5(
      p_session_id || ':geofence:' || captured_at_value::TEXT || pg_catalog.random()::TEXT
    );
    INSERT INTO public.alerts (
      id, session_id, user_name, user_type, message, severity, kind,
      created_at, status, map_canvas_id, map_version, zone_id, retention_until, updated_at
    ) VALUES (
      alert_id_value, p_session_id, session_record.user_name, session_record.user_type,
      alert_message, alert_severity, alert_kind, captured_at_value, 'open',
      safety_record.map_canvas_id, safety_record.map_version, safety_record.zone_id,
      pg_catalog.now() + INTERVAL '30 days', pg_catalog.now()
    );
    alert_payload := alert_payload || jsonb_build_array(jsonb_build_object(
      'id', alert_id_value, 'kind', alert_kind, 'severity', alert_severity,
      'message', alert_message, 'created_at', captured_at_value
    ));
  END IF;

  IF NOT session_record.is_in_restricted_zone AND safety_record.is_in_restricted_zone THEN
    alert_kind := 'restricted';
    alert_severity := CASE WHEN session_record.user_type = 'civilian' THEN 'critical' ELSE 'info' END;
    alert_message := 'A live session entered an active restricted area.';
    alert_id_value := 'alert_' || pg_catalog.md5(
      p_session_id || ':restricted:' || captured_at_value::TEXT || pg_catalog.random()::TEXT
    );
    INSERT INTO public.alerts (
      id, session_id, user_name, user_type, message, severity, kind,
      created_at, status, map_canvas_id, map_version, zone_id, retention_until, updated_at
    ) VALUES (
      alert_id_value, p_session_id, session_record.user_name, session_record.user_type,
      alert_message, alert_severity, alert_kind, captured_at_value, 'open',
      safety_record.map_canvas_id, safety_record.map_version, safety_record.zone_id,
      pg_catalog.now() + INTERVAL '30 days', pg_catalog.now()
    );
    alert_payload := alert_payload || jsonb_build_array(jsonb_build_object(
      'id', alert_id_value, 'kind', alert_kind, 'severity', alert_severity,
      'message', alert_message, 'created_at', captured_at_value,
      'zone_id', safety_record.zone_id
    ));
  END IF;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-location',
    'session_id', p_session_id,
    'status', 'active',
    'latitude', normalized_lat,
    'longitude', normalized_lng,
    'is_within_geofence', safety_record.is_within_geofence,
    'is_in_restricted_zone', safety_record.is_in_restricted_zone,
    'zone_id', safety_record.zone_id,
    'map_canvas_id', safety_record.map_canvas_id,
    'map_version', safety_record.map_version,
    'captured_at', captured_at_value,
    'stored_location', should_store,
    'alerts', alert_payload
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_live_data_v1(
  p_now TIMESTAMPTZ DEFAULT NULL,
  p_batch_size INTEGER DEFAULT 1000
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  now_value TIMESTAMPTZ := COALESCE(p_now, pg_catalog.now());
  batch_value INTEGER := LEAST(GREATEST(COALESCE(p_batch_size, 1000), 1), 10000);
  expiry_result JSONB;
  deleted_logs INTEGER := 0;
  deleted_alerts INTEGER := 0;
  deleted_sessions INTEGER := 0;
  deleted_qr INTEGER := 0;
BEGIN
  IF NOT private.campnavi_is_admin_actor() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;

  expiry_result := public.expire_live_sessions_v1(now_value, batch_value);

  DELETE FROM public.location_logs AS logs
  WHERE logs.id IN (
    SELECT candidate.id
    FROM public.location_logs AS candidate
    WHERE candidate.retention_until <= now_value
    ORDER BY candidate.retention_until, candidate.id
    LIMIT batch_value
  );
  GET DIAGNOSTICS deleted_logs = ROW_COUNT;

  DELETE FROM public.alerts AS alerts
  WHERE alerts.id IN (
    SELECT candidate.id
    FROM public.alerts AS candidate
    WHERE candidate.retention_until <= now_value
    ORDER BY candidate.retention_until, candidate.id
    LIMIT batch_value
  );
  GET DIAGNOSTICS deleted_alerts = ROW_COUNT;

  DELETE FROM public.active_sessions AS sessions
  WHERE sessions.session_id IN (
    SELECT candidate.session_id
    FROM public.active_sessions AS candidate
    WHERE candidate.status <> 'active'
      AND candidate.retention_until <= now_value
    ORDER BY candidate.retention_until, candidate.session_id
    LIMIT batch_value
  );
  GET DIAGNOSTICS deleted_sessions = ROW_COUNT;

  DELETE FROM public.live_qr_challenges AS challenges
  WHERE challenges.token_id IN (
    SELECT candidate.token_id
    FROM public.live_qr_challenges AS candidate
    WHERE (candidate.retention_until <= now_value
       OR (candidate.expires_at <= now_value AND candidate.consumed_at IS NULL))
      AND NOT EXISTS (SELECT 1 FROM public.visitor_visits AS v WHERE v.qr_token_id = candidate.token_id)
    ORDER BY candidate.retention_until, candidate.token_id
    LIMIT batch_value
    FOR UPDATE OF candidate SKIP LOCKED
  );
  GET DIAGNOSTICS deleted_qr = ROW_COUNT;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-data-cleanup',
    'expired', expiry_result,
    'deleted_location_logs', deleted_logs,
    'deleted_alerts', deleted_alerts,
    'deleted_sessions', deleted_sessions,
    'deleted_qr_challenges', deleted_qr
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_visitor_access_v1(
  p_now TIMESTAMPTZ DEFAULT NULL,
  p_batch_size INTEGER DEFAULT 1000
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  now_value TIMESTAMPTZ := COALESCE(p_now, pg_catalog.now());
  batch_value INTEGER := LEAST(GREATEST(COALESCE(p_batch_size, 1000), 1), 10000);
  expired_drafts INTEGER := 0;
  deleted_access_events INTEGER := 0;
  deleted_visits INTEGER := 0;
  queued_anonymous_users INTEGER := 0;
BEGIN
  IF NOT private.campnavi_is_admin_actor() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;

  UPDATE public.visitor_visits
  SET status = 'expired', updated_at = now_value
  WHERE id IN (
    SELECT id FROM public.visitor_visits
    WHERE status IN ('draft', 'capturing_media', 'ready_for_review', 'submitted') AND draft_expires_at <= now_value
    ORDER BY draft_expires_at, id
    LIMIT batch_value
  );
  GET DIAGNOSTICS expired_drafts = ROW_COUNT;

  DELETE FROM public.visitor_profile_access_events
  WHERE id IN (
    SELECT id FROM public.visitor_profile_access_events
    WHERE created_at <= now_value - INTERVAL '90 days'
    ORDER BY created_at, id
    LIMIT batch_value
  );
  GET DIAGNOSTICS deleted_access_events = ROW_COUNT;

  INSERT INTO public.visitor_anonymous_auth_cleanup (anonymous_user_id, eligible_at)
  SELECT DISTINCT anonymous_user_id, now_value
  FROM public.visitor_visits AS visits
  WHERE visits.retention_until <= now_value
    AND visits.status <> 'active'
    AND NOT EXISTS (
      SELECT 1
      FROM public.visitor_media AS media
      WHERE media.visitor_visit_id = visits.id
    )
  ON CONFLICT (anonymous_user_id) DO UPDATE
  SET eligible_at = LEAST(visitor_anonymous_auth_cleanup.eligible_at, EXCLUDED.eligible_at);
  GET DIAGNOSTICS queued_anonymous_users = ROW_COUNT;

  DELETE FROM public.visitor_visits
  WHERE id IN (
    SELECT candidates.id FROM public.visitor_visits AS candidates
    WHERE candidates.retention_until <= now_value
      AND candidates.status <> 'active'
      AND NOT EXISTS (
        SELECT 1
        FROM public.visitor_media AS media
        WHERE media.visitor_visit_id = candidates.id
      )
    ORDER BY candidates.retention_until, candidates.id
    LIMIT batch_value
  );
  GET DIAGNOSTICS deleted_visits = ROW_COUNT;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.visitor-access-cleanup',
    'expired_drafts', expired_drafts,
    'deleted_media_metadata', 0,
    'deleted_profile_access_events', deleted_access_events,
    'deleted_visitor_visits', deleted_visits,
    'queued_anonymous_users', queued_anonymous_users
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_live_session_v1(TEXT,TEXT,TEXT,TEXT,TEXT,DOUBLE PRECISION,DOUBLE PRECISION,INTEGER,UUID,TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_live_session_v1(TEXT,TEXT,TEXT,TEXT,TEXT,DOUBLE PRECISION,DOUBLE PRECISION,INTEGER,UUID,TEXT) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_live_location_v1(TEXT,TEXT,DOUBLE PRECISION,DOUBLE PRECISION,TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_live_location_v1(TEXT,TEXT,DOUBLE PRECISION,DOUBLE PRECISION,TIMESTAMPTZ) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_visitor_media_v1(UUID,TEXT,TEXT,TEXT,INTEGER,TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_visitor_media_v1(UUID,TEXT,TEXT,TEXT,INTEGER,TIMESTAMPTZ) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.submit_visitor_visit_v1(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_visitor_visit_v1(UUID) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.activate_visitor_visit_v1(UUID,TEXT,BIGINT,TEXT,BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_visitor_visit_v1(UUID,TEXT,BIGINT,TEXT,BIGINT) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.cleanup_live_data_v1(TIMESTAMPTZ,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cleanup_live_data_v1(TIMESTAMPTZ,INTEGER) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.cleanup_visitor_access_v1(TIMESTAMPTZ,INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cleanup_visitor_access_v1(TIMESTAMPTZ,INTEGER) TO authenticated, service_role;

COMMIT;
