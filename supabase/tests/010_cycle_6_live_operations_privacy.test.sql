BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions, pg_catalog;

SELECT plan(39);

TRUNCATE TABLE
  public.alert_action_events,
  public.live_qr_challenges,
  public.location_logs,
  public.active_sessions,
  public.alerts,
  public.map_canvases
RESTART IDENTITY CASCADE;
SELECT set_config('campnavi.audit_context', 'publication_rpc', true);

SELECT ok(
  (
    SELECT bool_and(relrowsecurity)
    FROM pg_catalog.pg_class
    WHERE oid IN (
      'public.active_sessions'::REGCLASS,
      'public.location_logs'::REGCLASS,
      'public.alerts'::REGCLASS,
      'public.alert_action_events'::REGCLASS,
      'public.live_qr_challenges'::REGCLASS
    )
  ),
  'live runtime tables have RLS enabled'
);

SELECT ok(
  NOT has_table_privilege('anon', 'public.active_sessions', 'SELECT'),
  'anonymous clients cannot read active live sessions'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.live_qr_challenges', 'SELECT'),
  'authenticated clients cannot read stored QR challenge digests'
);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'active_sessions'
      AND policyname = 'active_sessions_admin_select'
      AND qual LIKE '%app_metadata%'
      AND qual LIKE '%admin%'
  ),
  'active session reads are restricted to the app_metadata admin role'
);

SELECT ok(
  NOT has_function_privilege(
    'anon',
    'public.start_live_session_v1(text,text,text,text,text,double precision,double precision,integer,uuid,text)',
    'EXECUTE'
  ),
  'anonymous clients cannot start live sessions through the RPC'
);

SELECT ok(
  has_function_privilege(
    'authenticated',
    'public.start_live_session_v1(text,text,text,text,text,double precision,double precision,integer,uuid,text)',
    'EXECUTE'
  ),
  'authenticated clients can call the owner-checked start RPC'
);

CREATE TEMP TABLE cycle6_canvas(id UUID PRIMARY KEY) ON COMMIT DROP;
CREATE TEMP TABLE cycle6_state(key TEXT PRIMARY KEY, value JSONB NOT NULL) ON COMMIT DROP;

WITH inserted AS (
  INSERT INTO public.map_canvases (
    name, storage_path, original_filename, mime_type,
    south_west_lat, south_west_lng, north_east_lat, north_east_lng,
    status, is_active, published_at, created_by
  ) VALUES (
    'Cycle 6 live fixture', 'cycle-6/live-fixture.png', 'live-fixture.png', 'image/png',
    14.590, 121.020, 14.610, 121.060, 'draft', false, NULL, NULL
  )
  RETURNING id
)
INSERT INTO cycle6_canvas SELECT id FROM inserted;

INSERT INTO public.pathways (canvas_id, name, geom)
SELECT canvas.id, 'live path',
  extensions.ST_GeomFromText('LINESTRING(121.030 14.600,121.050 14.600)', 4326)
    ::extensions.geometry(LineString, 4326)
FROM cycle6_canvas AS canvas;

INSERT INTO public.restricted_zones (canvas_id, name, geom)
SELECT canvas.id, 'live restricted zone',
  extensions.ST_GeomFromText(
    'POLYGON((121.039 14.5998,121.041 14.5998,121.041 14.6002,121.039 14.6002,121.039 14.5998))',
    4326
  )::extensions.geometry(Polygon, 4326)
FROM cycle6_canvas AS canvas;

INSERT INTO public.facility_buildings (
  canvas_id, name, code, description, is_public, access_level, geom
)
SELECT canvas.id, 'Live office', 'LIVE_OFFICE', 'Cycle 6 live fixture', true, 'civilian',
  extensions.ST_GeomFromText(
    'POLYGON((121.050 14.5995,121.051 14.5995,121.051 14.6005,121.050 14.6005,121.050 14.5995))',
    4326
  )::extensions.geometry(Polygon, 4326)
FROM cycle6_canvas AS canvas;

INSERT INTO public.locations (
  canvas_id, name, code, location_type, access_level, is_public,
  is_approved_civilian_gate, geom
)
SELECT canvas.id, 'Gate 2', 'GATE_BONI_2', 'civilian_gate', 'civilian', true, true,
  extensions.ST_SetSRID(extensions.ST_MakePoint(121.030, 14.600), 4326)
    ::extensions.geometry(Point, 4326)
FROM cycle6_canvas AS canvas;

INSERT INTO public.locations (
  canvas_id, name, code, location_type, access_level, is_public,
  facility_building_id, is_primary_entrance, geom
)
SELECT canvas.id, 'Live office entrance', 'LIVE_OFFICE_ENTRANCE', 'facility_entrance',
  'civilian', true, building.id, true,
  extensions.ST_SetSRID(extensions.ST_MakePoint(121.050, 14.600), 4326)
    ::extensions.geometry(Point, 4326)
FROM cycle6_canvas AS canvas
JOIN public.facility_buildings AS building
  ON building.canvas_id = canvas.id AND building.code = 'LIVE_OFFICE';

UPDATE public.map_canvases
SET status = 'published', published_at = now(), is_active = true
WHERE id = (SELECT id FROM cycle6_canvas);

INSERT INTO public.live_qr_challenges (
  token_id, gate_code, token_hash, issued_at, expires_at, retention_until
) VALUES (
  '00000000-0000-4000-8000-000000000004', 'GATE_BONI_2', repeat('d', 64),
  now(), now() + interval '5 minutes', now() + interval '30 days'
);

INSERT INTO cycle6_state
SELECT 'start', public.start_live_session_v1(
  'sess_cycle6_owner_4', 'user-cycle6-owner-4', 'Cycle 6 Owner', 'civilian',
  'GATE_BONI_2', 14.605, 121.040, 3600,
  '00000000-0000-4000-8000-000000000004', repeat('d', 64)
);

SELECT is(
  (value #>> '{session,status}')::TEXT,
  'active',
  'start RPC creates an active session operation'
)
FROM cycle6_state
WHERE key = 'start';

SELECT is(
  (value #>> '{safety,is_within_geofence}')::BOOLEAN,
  true,
  'initial safety uses the active published map bounds'
)
FROM cycle6_state
WHERE key = 'start';

SELECT is(
  (value #>> '{safety,is_in_restricted_zone}')::BOOLEAN,
  false,
  'initial safety reads restricted polygons from the active map'
)
FROM cycle6_state
WHERE key = 'start';

SELECT ok(
  (SELECT consumed_at IS NOT NULL
   FROM public.live_qr_challenges
   WHERE token_id = '00000000-0000-4000-8000-000000000004'),
  'QR challenge is consumed at check-in'
);

SELECT throws_ok(
  $$SELECT public.start_live_session_v1(
    'sess_cycle6_duplicate', 'user-cycle6-owner-4', 'Duplicate', 'civilian',
    'GATE_BONI_2', 14.605, 121.040, 3600
  )$$,
  '23505',
  'DUPLICATE_ACTIVE_SESSION',
  'one active session per user is enforced'
);

INSERT INTO cycle6_state
SELECT 'outside', public.record_live_location_v1(
  'sess_cycle6_owner_4', 'user-cycle6-owner-4',
  14.620, 121.060, now() + interval '6 seconds'
);

SELECT is(
  (value ->> 'is_within_geofence')::BOOLEAN,
  false,
  'outside coordinates are marked outside the active map'
)
FROM cycle6_state
WHERE key = 'outside';

SELECT is(
  (value ->> 'stored_location')::BOOLEAN,
  true,
  'state-changing coordinates are retained'
)
FROM cycle6_state
WHERE key = 'outside';

SELECT is(
  jsonb_array_length(value -> 'alerts'),
  1,
  'leaving the geofence creates one transition alert'
)
FROM cycle6_state
WHERE key = 'outside';

INSERT INTO cycle6_state
SELECT 'restricted', public.record_live_location_v1(
  'sess_cycle6_owner_4', 'user-cycle6-owner-4',
  14.6001, 121.040, now() + interval '12 seconds'
);

SELECT is(
  (value ->> 'is_in_restricted_zone')::BOOLEAN,
  true,
  'restricted status comes from the active published polygon'
)
FROM cycle6_state
WHERE key = 'restricted';

SELECT ok(
  NULLIF((value ->> 'zone_id'), '') IS NOT NULL,
  'restricted transition includes the active zone identifier'
)
FROM cycle6_state
WHERE key = 'restricted';

SELECT is(
  jsonb_array_length(value -> 'alerts'),
  1,
  'entering a restricted zone creates one transition alert'
)
FROM cycle6_state
WHERE key = 'restricted';

SELECT is(
  (SELECT count(*)::INTEGER FROM public.location_logs
   WHERE session_id = 'sess_cycle6_owner_4'),
  3,
  'initial and state-changing locations are retained without excess sampling'
);

SELECT throws_ok(
  $$SELECT public.record_live_location_v1(
    'sess_cycle6_owner_4', 'another-user', 14.6001, 121.040, now() + interval '18 seconds'
  )$$,
  '42501',
  'SESSION_OWNER_REQUIRED',
  'a client cannot update another user session'
);

INSERT INTO cycle6_state
SELECT 'checkout', public.check_out_live_session_v1(
  'sess_cycle6_owner_4', 'user-cycle6-owner-4', 'client'
);

SELECT is(
  value ->> 'status',
  'checked_out',
  'checkout persists the terminal session state'
)
FROM cycle6_state
WHERE key = 'checkout';

SELECT ok(
  (SELECT current_latitude IS NULL AND current_longitude IS NULL
   FROM public.active_sessions WHERE session_id = 'sess_cycle6_owner_4'),
  'checkout clears current coordinates'
);

INSERT INTO cycle6_state
SELECT 'after_checkout', public.record_live_location_v1(
  'sess_cycle6_owner_4', 'user-cycle6-owner-4', 14.6001, 121.040, now() + interval '24 seconds'
);

SELECT is(
  value ->> 'error_code',
  'SESSION_NOT_ACTIVE',
  'terminal sessions return a stable inactive-session operation'
)
FROM cycle6_state
WHERE key = 'after_checkout';

CREATE TEMP TABLE cycle6_alert_state(key TEXT PRIMARY KEY, value JSONB NOT NULL) ON COMMIT DROP;

INSERT INTO cycle6_alert_state
SELECT 'acknowledged', public.acknowledge_alert_v1(
  (SELECT id FROM public.alerts WHERE session_id = 'sess_cycle6_owner_4' AND kind = 'geofence'),
  'Operator saw the geofence alert'
);

SELECT is(
  value #>> '{alert,status}',
  'acknowledged',
  'acknowledgement persists alert status'
)
FROM cycle6_alert_state
WHERE key = 'acknowledged';

SELECT ok(
  (value #>> '{alert,acknowledged_at}') IS NOT NULL,
  'acknowledgement persists its timestamp'
)
FROM cycle6_alert_state
WHERE key = 'acknowledged';

INSERT INTO cycle6_alert_state
SELECT 'assigned', public.assign_alert_v1(
  (SELECT id FROM public.alerts WHERE session_id = 'sess_cycle6_owner_4' AND kind = 'geofence'),
  (SELECT id FROM auth.users ORDER BY created_at LIMIT 1),
  'Route to the gate team'
);

SELECT ok(
  (value #>> '{alert,assigned_admin_id}') IS NOT NULL,
  'assignment persists the responsible admin'
)
FROM cycle6_alert_state
WHERE key = 'assigned';

INSERT INTO cycle6_alert_state
SELECT 'assistance', public.record_alert_assistance_v1(
  (SELECT id FROM public.alerts WHERE session_id = 'sess_cycle6_owner_4' AND kind = 'geofence'),
  'escort_to_gate',
  'Security escort requested'
);

SELECT is(
  value #>> '{alert,status}',
  'assistance_requested',
  'assistance action persists its operational state'
)
FROM cycle6_alert_state
WHERE key = 'assistance';

SELECT is(
  value #>> '{alert,assistance_action}',
  'escort_to_gate',
  'assistance action is retained'
)
FROM cycle6_alert_state
WHERE key = 'assistance';

SELECT is(
  value #>> '{alert,assistance_notes}',
  'Security escort requested',
  'assistance notes are retained'
)
FROM cycle6_alert_state
WHERE key = 'assistance';

INSERT INTO cycle6_alert_state
SELECT 'resolved', public.resolve_alert_v1(
  (SELECT id FROM public.alerts WHERE session_id = 'sess_cycle6_owner_4' AND kind = 'geofence'),
  'Visitor escorted safely'
);

SELECT is(
  value #>> '{alert,status}',
  'resolved',
  'resolution persists the terminal alert state'
)
FROM cycle6_alert_state
WHERE key = 'resolved';

SELECT ok(
  (value #>> '{alert,resolved_at}') IS NOT NULL,
  'resolution persists its timestamp'
)
FROM cycle6_alert_state
WHERE key = 'resolved';

SELECT is(
  (SELECT count(*)::INTEGER
   FROM public.alert_action_events
   WHERE alert_id = (SELECT id FROM public.alerts WHERE session_id = 'sess_cycle6_owner_4' AND kind = 'geofence')),
  4,
  'alert state changes append an audit event for each operator action'
);

UPDATE public.location_logs SET retention_until = now() - interval '1 hour'
WHERE session_id = 'sess_cycle6_owner_4';
UPDATE public.alerts SET retention_until = now() - interval '1 hour'
WHERE session_id = 'sess_cycle6_owner_4';
UPDATE public.active_sessions SET retention_until = now() - interval '1 hour'
WHERE session_id = 'sess_cycle6_owner_4';
UPDATE public.live_qr_challenges SET retention_until = now() - interval '1 hour'
WHERE token_id = '00000000-0000-4000-8000-000000000004';

INSERT INTO cycle6_state
SELECT 'cleanup', public.cleanup_live_data_v1(now(), 1000);

SELECT is(
  (value ->> 'deleted_location_logs')::INTEGER,
  3,
  'cleanup removes retained location history in bounded batches'
)
FROM cycle6_state
WHERE key = 'cleanup';

SELECT is(
  (value ->> 'deleted_alerts')::INTEGER,
  4,
  'cleanup removes retained alerts and their action history'
)
FROM cycle6_state
WHERE key = 'cleanup';

SELECT is(
  (value ->> 'deleted_sessions')::INTEGER,
  1,
  'cleanup removes ended sessions after their retention deadline'
)
FROM cycle6_state
WHERE key = 'cleanup';

SELECT is(
  (value ->> 'deleted_qr_challenges')::INTEGER,
  1,
  'cleanup removes expired QR challenge digests'
)
FROM cycle6_state
WHERE key = 'cleanup';

SELECT is(
  (SELECT count(*)::INTEGER FROM public.active_sessions
   WHERE session_id = 'sess_cycle6_owner_4'),
  0,
  'ended live sessions are absent after retention cleanup'
);

SELECT is(
  (SELECT count(*)::INTEGER FROM public.location_logs
   WHERE session_id = 'sess_cycle6_owner_4'),
  0,
  'location history is absent after retention cleanup'
);

SELECT is(
  (SELECT count(*)::INTEGER FROM public.alerts
   WHERE session_id = 'sess_cycle6_owner_4'),
  0,
  'alerts are absent after retention cleanup'
);

SELECT is(
  (SELECT count(*)::INTEGER FROM public.live_qr_challenges
   WHERE token_id = '00000000-0000-4000-8000-000000000004'),
  0,
  'QR challenge digests are absent after retention cleanup'
);

SELECT * FROM finish();
ROLLBACK;
