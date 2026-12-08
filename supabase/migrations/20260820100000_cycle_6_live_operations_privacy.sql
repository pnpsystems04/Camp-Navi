-- Cycle 6: live session lifecycle, active-map safety, alert actions, and privacy.
BEGIN;

SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '90s';

-- Live sessions are short-lived operational records. Existing `closed` rows
-- are retained as checked-out history before the stricter lifecycle check is
-- installed.
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '2 hours');
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ;
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS ended_reason TEXT;
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS map_canvas_id UUID REFERENCES public.map_canvases(id) ON DELETE SET NULL;
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS map_version BIGINT;
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS last_location_at TIMESTAMPTZ;
ALTER TABLE public.active_sessions
  ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 days');

UPDATE public.active_sessions
SET
  checked_in_at = COALESCE(checked_in_at, created_at),
  expires_at = COALESCE(expires_at, created_at + INTERVAL '2 hours'),
  status = CASE WHEN status = 'closed' THEN 'checked_out' ELSE status END,
  ended_reason = CASE WHEN status = 'closed' THEN COALESCE(ended_reason, 'legacy_closed') ELSE ended_reason END,
  retention_until = COALESCE(retention_until, created_at + INTERVAL '30 days');

ALTER TABLE public.active_sessions
  DROP CONSTRAINT IF EXISTS active_sessions_status_check;
ALTER TABLE public.active_sessions
  ADD CONSTRAINT active_sessions_status_check
  CHECK (status IN ('active', 'checked_out', 'expired'));
ALTER TABLE public.active_sessions
  DROP CONSTRAINT IF EXISTS active_sessions_coordinates_check;
ALTER TABLE public.active_sessions
  ADD CONSTRAINT active_sessions_coordinates_check
  CHECK (
    (current_latitude IS NULL AND current_longitude IS NULL)
    OR (
      current_latitude BETWEEN -90 AND 90
      AND current_longitude BETWEEN -180 AND 180
    )
  );
ALTER TABLE public.active_sessions
  DROP CONSTRAINT IF EXISTS active_sessions_expiry_check;
ALTER TABLE public.active_sessions
  ADD CONSTRAINT active_sessions_expiry_check
  CHECK (expires_at > checked_in_at);

COMMENT ON COLUMN public.active_sessions.expires_at IS
  'Hard session TTL. Expired sessions cannot receive location updates.';
COMMENT ON COLUMN public.active_sessions.map_canvas_id IS
  'Published map used for the latest live safety evaluation.';
COMMENT ON COLUMN public.active_sessions.retention_until IS
  'Operational session metadata is deleted after this timestamp by cleanup.';

CREATE INDEX IF NOT EXISTS active_sessions_live_cursor_idx
  ON public.active_sessions (last_active DESC, session_id DESC)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS active_sessions_expiry_idx
  ON public.active_sessions (expires_at, session_id)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS active_sessions_owner_status_idx
  ON public.active_sessions (user_id, status, last_active DESC);
CREATE INDEX IF NOT EXISTS active_sessions_map_version_idx
  ON public.active_sessions (map_canvas_id, map_version)
  WHERE map_canvas_id IS NOT NULL;

-- Resolve legacy multi-tab rows deterministically before installing the
-- one-live-session invariant. The most recently active row remains live;
-- older rows become retained checkout history.
WITH ranked_sessions AS (
  SELECT
    session_id,
    row_number() OVER (
      PARTITION BY user_id
      ORDER BY last_active DESC, session_id DESC
    ) AS position
  FROM public.active_sessions
  WHERE status = 'active'
)
UPDATE public.active_sessions AS sessions
SET status = 'checked_out',
    checked_out_at = COALESCE(sessions.checked_out_at, pg_catalog.now()),
    ended_reason = COALESCE(sessions.ended_reason, 'legacy_duplicate'),
    current_latitude = NULL,
    current_longitude = NULL,
    current_zone_id = NULL,
    retention_until = COALESCE(sessions.retention_until, pg_catalog.now() + INTERVAL '30 days')
FROM ranked_sessions AS ranked
WHERE ranked.session_id = sessions.session_id
  AND ranked.position > 1;

CREATE UNIQUE INDEX IF NOT EXISTS active_sessions_one_live_per_user_idx
  ON public.active_sessions (user_id)
  WHERE status = 'active';

-- Location history is deliberately short-lived, rounded by the lifecycle RPC,
-- and linked to the published map used for the calculation.
ALTER TABLE public.location_logs
  ADD COLUMN IF NOT EXISTS map_canvas_id UUID REFERENCES public.map_canvases(id) ON DELETE SET NULL;
ALTER TABLE public.location_logs
  ADD COLUMN IF NOT EXISTS map_version BIGINT;
ALTER TABLE public.location_logs
  ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '7 days');

UPDATE public.location_logs AS logs
SET
  map_canvas_id = sessions.map_canvas_id,
  map_version = sessions.map_version,
  retention_until = COALESCE(logs.retention_until, logs.timestamp + INTERVAL '7 days')
FROM public.active_sessions AS sessions
WHERE sessions.session_id = logs.session_id;

ALTER TABLE public.location_logs
  DROP CONSTRAINT IF EXISTS location_logs_coordinates_check;
ALTER TABLE public.location_logs
  ADD CONSTRAINT location_logs_coordinates_check
  CHECK (
    latitude BETWEEN -90 AND 90
    AND longitude BETWEEN -180 AND 180
  );

CREATE INDEX IF NOT EXISTS location_logs_session_cursor_idx
  ON public.location_logs (session_id, timestamp DESC, id DESC);
CREATE INDEX IF NOT EXISTS location_logs_retention_idx
  ON public.location_logs (retention_until, id);
CREATE INDEX IF NOT EXISTS location_logs_map_version_idx
  ON public.location_logs (map_canvas_id, map_version, timestamp DESC)
  WHERE map_canvas_id IS NOT NULL;

COMMENT ON TABLE public.location_logs IS
  'Rounded live positions retained for seven days; no device, IP, or accuracy metadata is stored.';
COMMENT ON COLUMN public.location_logs.retention_until IS
  'Location history deletion deadline. Cleanup is bounded and repeatable.';

-- Alert state is mutable only through the action RPCs below. The event table
-- preserves the minimum audit trail needed to explain an operator decision.
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS acknowledged_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS assigned_admin_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS assistance_action TEXT;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS assistance_at TIMESTAMPTZ;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS assistance_notes TEXT;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS operator_notes TEXT;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS map_canvas_id UUID REFERENCES public.map_canvases(id) ON DELETE SET NULL;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS map_version BIGINT;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS zone_id TEXT;
ALTER TABLE public.alerts
  ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 days');

ALTER TABLE public.alerts
  DROP CONSTRAINT IF EXISTS alerts_status_check;
ALTER TABLE public.alerts
  ADD CONSTRAINT alerts_status_check
  CHECK (status IN ('open', 'acknowledged', 'assistance_requested', 'resolved'));
ALTER TABLE public.alerts
  DROP CONSTRAINT IF EXISTS alerts_assistance_action_length_check;
ALTER TABLE public.alerts
  ADD CONSTRAINT alerts_assistance_action_length_check
  CHECK (assistance_action IS NULL OR length(btrim(assistance_action)) BETWEEN 1 AND 120);
ALTER TABLE public.alerts
  DROP CONSTRAINT IF EXISTS alerts_operator_notes_length_check;
ALTER TABLE public.alerts
  ADD CONSTRAINT alerts_operator_notes_length_check
  CHECK (operator_notes IS NULL OR length(operator_notes) <= 2000);

UPDATE public.alerts
SET
  status = COALESCE(status, 'open'),
  updated_at = COALESCE(updated_at, created_at),
  retention_until = COALESCE(retention_until, created_at + INTERVAL '30 days');

CREATE INDEX IF NOT EXISTS alerts_admin_cursor_idx
  ON public.alerts (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS alerts_status_cursor_idx
  ON public.alerts (status, created_at DESC, id DESC)
  WHERE status <> 'resolved';
CREATE INDEX IF NOT EXISTS alerts_session_cursor_idx
  ON public.alerts (session_id, created_at DESC, id DESC)
  WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS alerts_retention_idx
  ON public.alerts (retention_until, id);
CREATE INDEX IF NOT EXISTS alerts_map_version_idx
  ON public.alerts (map_canvas_id, map_version, created_at DESC)
  WHERE map_canvas_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.alert_action_events (
  id                  BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  alert_id            TEXT NOT NULL REFERENCES public.alerts(id) ON DELETE CASCADE,
  action              TEXT NOT NULL CHECK (
    action IN ('acknowledged', 'assigned', 'assistance_requested', 'resolved')
  ),
  actor_id            UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_admin_id   UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  assistance_action   TEXT,
  notes               TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS alert_action_events_alert_idx
  ON public.alert_action_events (alert_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS alert_action_events_retention_idx
  ON public.alert_action_events (created_at, id);

COMMENT ON TABLE public.alert_action_events IS
  'Append-only operational alert action history; rows are removed with their alert.';

-- QR payloads are signed by the server and single-use records are stored as a
-- SHA-256 digest. The raw signed token never enters the database.
CREATE TABLE IF NOT EXISTS public.live_qr_challenges (
  token_id        UUID PRIMARY KEY,
  gate_code       TEXT NOT NULL REFERENCES public.gates(code) ON UPDATE CASCADE,
  token_hash      TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  issued_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ NOT NULL,
  consumed_at     TIMESTAMPTZ,
  consumed_by     TEXT,
  retention_until TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 days'),
  CONSTRAINT live_qr_challenges_expiry_check CHECK (
    expires_at > issued_at
    AND expires_at <= issued_at + INTERVAL '15 minutes'
  )
);

CREATE INDEX IF NOT EXISTS live_qr_challenges_expiry_idx
  ON public.live_qr_challenges (expires_at, token_id);
CREATE INDEX IF NOT EXISTS live_qr_challenges_consumed_idx
  ON public.live_qr_challenges (consumed_at, expires_at, token_id);

COMMENT ON TABLE public.live_qr_challenges IS
  'Single-use signed gate challenges. Only the token digest and lifecycle timestamps are stored.';

-- Keep authorization logic in one non-exposed helper. app_metadata is used;
-- user_metadata is intentionally never consulted for privilege decisions.
CREATE OR REPLACE FUNCTION private.campnavi_is_admin_actor()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    COALESCE((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', '') = 'admin'
    OR COALESCE((SELECT auth.jwt()) ->> 'role', '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin');
$$;

CREATE OR REPLACE FUNCTION private.campnavi_is_session_actor(p_user_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    (
      (SELECT auth.uid()) IS NOT NULL
      AND (SELECT auth.uid())::TEXT = p_user_id
    )
    OR COALESCE((SELECT auth.jwt()) ->> 'role', '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin');
$$;

-- The active map bounds are the authoritative operational geofence. Restricted
-- polygons are read from that same published canvas used by safe routing.
CREATE OR REPLACE FUNCTION private.campnavi_active_safety(
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION
)
RETURNS TABLE (
  map_canvas_id UUID,
  map_version BIGINT,
  is_within_geofence BOOLEAN,
  is_in_restricted_zone BOOLEAN,
  zone_id TEXT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH active_canvas AS (
    SELECT
      c.id,
      c.version,
      c.south_west_lat,
      c.south_west_lng,
      c.north_east_lat,
      c.north_east_lng
    FROM public.map_canvases AS c
    WHERE c.is_active
      AND c.status = 'published'
    ORDER BY c.version DESC
    LIMIT 1
  ), point AS (
    SELECT extensions.ST_SetSRID(
      extensions.ST_MakePoint(p_lng, p_lat),
      4326
    ) AS geom
  )
  SELECT
    active_canvas.id,
    active_canvas.version,
    extensions.ST_Covers(
      extensions.ST_MakeEnvelope(
        active_canvas.south_west_lng,
        active_canvas.south_west_lat,
        active_canvas.north_east_lng,
        active_canvas.north_east_lat,
        4326
      ),
      point.geom
    ),
    EXISTS (
      SELECT 1
      FROM public.restricted_zones AS zone
      WHERE zone.canvas_id = active_canvas.id
        AND zone.is_active
        AND extensions.ST_Covers(zone.geom, point.geom)
    ),
    (
      SELECT zone.id::TEXT
      FROM public.restricted_zones AS zone
      WHERE zone.canvas_id = active_canvas.id
        AND zone.is_active
        AND extensions.ST_Covers(zone.geom, point.geom)
      ORDER BY zone.id
      LIMIT 1
    )
  FROM active_canvas
  CROSS JOIN point;
$$;

REVOKE ALL ON FUNCTION private.campnavi_is_admin_actor() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.campnavi_is_session_actor(TEXT) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION private.campnavi_active_safety(DOUBLE PRECISION, DOUBLE PRECISION)
  FROM PUBLIC, anon, authenticated, service_role;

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

  normalized_lat := pg_catalog.round(p_lat::NUMERIC, 5)::DOUBLE PRECISION;
  normalized_lng := pg_catalog.round(p_lng::NUMERIC, 5)::DOUBLE PRECISION;
  SELECT *
  INTO safety_record
  FROM private.campnavi_active_safety(normalized_lat, normalized_lng);
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'NO_ACTIVE_MAP';
  END IF;

  should_store := session_record.last_location_at IS NULL
    OR captured_at_value >= session_record.last_location_at + INTERVAL '5 seconds'
    OR session_record.is_geofenced IS DISTINCT FROM safety_record.is_within_geofence
    OR session_record.is_in_restricted_zone IS DISTINCT FROM safety_record.is_in_restricted_zone;

  UPDATE public.active_sessions
  SET current_latitude = normalized_lat,
      current_longitude = normalized_lng,
      is_geofenced = safety_record.is_within_geofence,
      is_in_restricted_zone = safety_record.is_in_restricted_zone,
      current_zone_id = safety_record.zone_id,
      last_active = pg_catalog.now(),
      last_location_at = CASE WHEN should_store THEN captured_at_value ELSE last_location_at END,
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
      pg_catalog.now() + INTERVAL '7 days'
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

CREATE OR REPLACE FUNCTION public.check_out_live_session_v1(
  p_session_id TEXT,
  p_user_id TEXT,
  p_reason TEXT DEFAULT 'client'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  session_record RECORD;
  exit_alert_id TEXT;
BEGIN
  IF NOT private.campnavi_is_session_actor(p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;
  IF p_reason IS NULL OR p_reason !~ '^[A-Za-z0-9_.:-]{1,40}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_END_REASON';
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
      'kind', 'campnavi.live-session-checkout',
      'session_id', p_session_id,
      'status', session_record.status,
      'idempotent', true
    );
  END IF;

  UPDATE public.active_sessions
  SET status = 'checked_out',
      checked_out_at = pg_catalog.now(),
      ended_reason = p_reason,
      current_latitude = NULL,
      current_longitude = NULL,
      current_zone_id = NULL,
      last_active = pg_catalog.now(),
      retention_until = pg_catalog.now() + INTERVAL '30 days'
  WHERE session_id = p_session_id;

  exit_alert_id := 'alert_' || pg_catalog.md5(
    p_session_id || ':exit:' || pg_catalog.clock_timestamp()::TEXT || pg_catalog.random()::TEXT
  );
  INSERT INTO public.alerts (
    id, session_id, user_name, user_type, message, severity, kind,
    created_at, status, map_canvas_id, map_version, retention_until, updated_at
  ) VALUES (
    exit_alert_id, p_session_id, session_record.user_name, session_record.user_type,
    'A live navigation session checked out.', 'info', 'exit', pg_catalog.now(),
    'open', session_record.map_canvas_id, session_record.map_version,
    pg_catalog.now() + INTERVAL '30 days', pg_catalog.now()
  );

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-session-checkout',
    'session_id', p_session_id,
    'status', 'checked_out',
    'checked_out_at', pg_catalog.now(),
    'alert_id', exit_alert_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.expire_live_sessions_v1(
  p_now TIMESTAMPTZ DEFAULT NULL,
  p_limit INTEGER DEFAULT 500
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  now_value TIMESTAMPTZ := COALESCE(p_now, pg_catalog.now());
  limit_value INTEGER := LEAST(GREATEST(COALESCE(p_limit, 500), 1), 1000);
  expired_ids JSONB;
BEGIN
  IF NOT private.campnavi_is_admin_actor() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;

  WITH candidates AS (
    SELECT s.session_id
    FROM public.active_sessions AS s
    WHERE s.status = 'active' AND s.expires_at <= now_value
    ORDER BY s.expires_at, s.session_id
    LIMIT limit_value
    FOR UPDATE SKIP LOCKED
  ), updated AS (
    UPDATE public.active_sessions AS s
    SET status = 'expired',
        expired_at = now_value,
        ended_reason = 'ttl_expired',
        current_latitude = NULL,
        current_longitude = NULL,
        current_zone_id = NULL,
        last_active = now_value
    FROM candidates
    WHERE s.session_id = candidates.session_id
    RETURNING s.session_id
  )
  SELECT COALESCE(pg_catalog.jsonb_agg(updated.session_id ORDER BY updated.session_id), '[]'::JSONB)
  INTO expired_ids
  FROM updated;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-session-expiry',
    'expired_count', jsonb_array_length(expired_ids),
    'session_ids', expired_ids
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
    WHERE candidate.retention_until <= now_value
       OR (candidate.expires_at <= now_value AND candidate.consumed_at IS NULL)
    ORDER BY candidate.retention_until, candidate.token_id
    LIMIT batch_value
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

CREATE OR REPLACE FUNCTION private.campnavi_apply_alert_action(
  p_alert_id TEXT,
  p_action TEXT,
  p_assigned_admin_id UUID DEFAULT NULL,
  p_assistance_action TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  alert_record RECORD;
  actor_id_value UUID := COALESCE((SELECT auth.uid()), p_admin_id);
  next_status TEXT;
  now_value TIMESTAMPTZ := pg_catalog.now();
BEGIN
  IF NOT private.campnavi_is_admin_actor() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
  IF p_action NOT IN ('acknowledged', 'assigned', 'assistance_requested', 'resolved') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_ALERT_ACTION';
  END IF;
  IF p_notes IS NOT NULL AND length(p_notes) > 2000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_ALERT_NOTES';
  END IF;
  IF p_assistance_action IS NOT NULL
     AND (NULLIF(pg_catalog.btrim(p_assistance_action), '') IS NULL
          OR length(p_assistance_action) > 120) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'INVALID_ASSISTANCE_ACTION';
  END IF;

  SELECT *
  INTO alert_record
  FROM public.alerts AS alert
  WHERE alert.id = p_alert_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'ALERT_NOT_FOUND';
  END IF;
  IF alert_record.status = 'resolved' AND p_action <> 'resolved' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'ALERT_ALREADY_RESOLVED';
  END IF;

  next_status := CASE
    WHEN p_action = 'resolved' THEN 'resolved'
    WHEN p_action = 'assistance_requested' THEN 'assistance_requested'
    ELSE 'acknowledged'
  END;

  UPDATE public.alerts
  SET status = next_status,
      acknowledged_by = CASE
        WHEN p_action IN ('acknowledged', 'assigned', 'assistance_requested')
          THEN COALESCE(acknowledged_by, actor_id_value)
        ELSE acknowledged_by
      END,
      acknowledged_at = CASE
        WHEN p_action IN ('acknowledged', 'assigned', 'assistance_requested')
          THEN COALESCE(acknowledged_at, now_value)
        ELSE acknowledged_at
      END,
      assigned_admin_id = COALESCE(p_assigned_admin_id, assigned_admin_id),
      assistance_action = COALESCE(p_assistance_action, assistance_action),
      assistance_at = CASE
        WHEN p_action = 'assistance_requested' THEN now_value ELSE assistance_at END,
      assistance_notes = CASE
        WHEN p_action = 'assistance_requested' AND p_notes IS NOT NULL THEN p_notes
        ELSE assistance_notes END,
      resolved_by = CASE WHEN p_action = 'resolved' THEN actor_id_value ELSE resolved_by END,
      resolved_at = CASE WHEN p_action = 'resolved' THEN now_value ELSE resolved_at END,
      operator_notes = COALESCE(p_notes, operator_notes),
      updated_at = now_value
  WHERE id = p_alert_id;

  INSERT INTO public.alert_action_events (
    alert_id, action, actor_id, assigned_admin_id, assistance_action, notes, created_at
  ) VALUES (
    p_alert_id, p_action, actor_id_value, p_assigned_admin_id,
    p_assistance_action, p_notes, now_value
  );

  SELECT *
  INTO alert_record
  FROM public.alerts AS alert
  WHERE alert.id = p_alert_id;

  RETURN jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.alert-action',
    'action', p_action,
    'alert', jsonb_build_object(
      'id', alert_record.id,
      'status', alert_record.status,
      'acknowledged_by', alert_record.acknowledged_by,
      'acknowledged_at', alert_record.acknowledged_at,
      'assigned_admin_id', alert_record.assigned_admin_id,
      'assistance_action', alert_record.assistance_action,
      'assistance_at', alert_record.assistance_at,
      'assistance_notes', alert_record.assistance_notes,
      'resolved_by', alert_record.resolved_by,
      'resolved_at', alert_record.resolved_at,
      'operator_notes', alert_record.operator_notes,
      'updated_at', alert_record.updated_at
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.acknowledge_alert_v1(
  p_alert_id TEXT,
  p_note TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.campnavi_apply_alert_action(
    p_alert_id, 'acknowledged', NULL, NULL, p_note, p_admin_id
  );
$$;

CREATE OR REPLACE FUNCTION public.assign_alert_v1(
  p_alert_id TEXT,
  p_assigned_admin_id UUID,
  p_note TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.campnavi_apply_alert_action(
    p_alert_id, 'assigned', p_assigned_admin_id, NULL, p_note, p_admin_id
  );
$$;

CREATE OR REPLACE FUNCTION public.record_alert_assistance_v1(
  p_alert_id TEXT,
  p_assistance_action TEXT,
  p_notes TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.campnavi_apply_alert_action(
    p_alert_id, 'assistance_requested', NULL, p_assistance_action, p_notes, p_admin_id
  );
$$;

CREATE OR REPLACE FUNCTION public.resolve_alert_v1(
  p_alert_id TEXT,
  p_note TEXT DEFAULT NULL,
  p_admin_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.campnavi_apply_alert_action(
    p_alert_id, 'resolved', NULL, NULL, p_note, p_admin_id
  );
$$;

REVOKE ALL ON FUNCTION private.campnavi_apply_alert_action(TEXT, TEXT, UUID, TEXT, TEXT, UUID)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.start_live_session_v1(
  TEXT, TEXT, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, INTEGER, UUID, TEXT
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_live_session_v1(
  TEXT, TEXT, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, INTEGER, UUID, TEXT
) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_live_location_v1(
  TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_live_location_v1(
  TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, TIMESTAMPTZ
) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.check_out_live_session_v1(TEXT, TEXT, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_out_live_session_v1(TEXT, TEXT, TEXT)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.expire_live_sessions_v1(TIMESTAMPTZ, INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.expire_live_sessions_v1(TIMESTAMPTZ, INTEGER)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.cleanup_live_data_v1(TIMESTAMPTZ, INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cleanup_live_data_v1(TIMESTAMPTZ, INTEGER)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.acknowledge_alert_v1(TEXT, TEXT, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acknowledge_alert_v1(TEXT, TEXT, UUID)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.assign_alert_v1(TEXT, UUID, TEXT, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_alert_v1(TEXT, UUID, TEXT, UUID)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.record_alert_assistance_v1(TEXT, TEXT, TEXT, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_alert_assistance_v1(TEXT, TEXT, TEXT, UUID)
  TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.resolve_alert_v1(TEXT, TEXT, UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_alert_v1(TEXT, TEXT, UUID)
  TO authenticated, service_role;

-- Runtime tables are invisible to anon/non-admin authenticated callers. The
-- Node service uses service_role after verifying the request's access token.
ALTER TABLE public.active_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alert_action_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_qr_challenges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS active_sessions_admin_select ON public.active_sessions;
CREATE POLICY active_sessions_admin_select ON public.active_sessions
FOR SELECT TO authenticated
USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);
DROP POLICY IF EXISTS location_logs_admin_select ON public.location_logs;
CREATE POLICY location_logs_admin_select ON public.location_logs
FOR SELECT TO authenticated
USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);
DROP POLICY IF EXISTS alerts_admin_select ON public.alerts;
CREATE POLICY alerts_admin_select ON public.alerts
FOR SELECT TO authenticated
USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);
DROP POLICY IF EXISTS alert_action_events_admin_select ON public.alert_action_events;
CREATE POLICY alert_action_events_admin_select ON public.alert_action_events
FOR SELECT TO authenticated
USING (
  ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
);

REVOKE ALL ON TABLE public.active_sessions, public.location_logs, public.alerts,
  public.alert_action_events, public.live_qr_challenges
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.active_sessions, public.location_logs, public.alerts,
  public.alert_action_events TO authenticated;
GRANT ALL ON TABLE public.active_sessions, public.location_logs, public.alerts,
  public.alert_action_events, public.live_qr_challenges TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.alert_action_events_id_seq TO service_role;

COMMENT ON TABLE public.active_sessions IS
  'Authorized live visitor sessions. One active session per user and a bounded expiry are enforced.';
COMMENT ON TABLE public.alerts IS
  'Operational alerts with persisted acknowledgement, assignment, assistance, and resolution state.';
COMMENT ON COLUMN public.alerts.status IS
  'open, acknowledged, assistance_requested, or resolved; transitions are written to alert_action_events.';

COMMIT;
