-- Cycle 6 read-only query-plan verification.
--
-- Run this as an authorized database operator after applying the Cycle 6
-- migration. The plans cover the keyset-paginated admin reads, bounded
-- retention scan, and the active-map spatial lookup used by live safety.
-- Keep the existing geometry indexes even when the current fixture is small:
-- production visitor volume and published-map polygons are the measured use
-- case, not the empty advisor database.

EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT
  session_id,
  user_name,
  user_type,
  status,
  last_active,
  expires_at,
  current_latitude,
  current_longitude
FROM public.active_sessions
WHERE status = 'active'
ORDER BY last_active DESC, session_id DESC
LIMIT 50;

EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT
  id,
  session_id,
  kind,
  severity,
  status,
  created_at,
  acknowledged_at,
  assigned_admin_id
FROM public.alerts
WHERE status <> 'resolved'
ORDER BY created_at DESC, id DESC
LIMIT 50;

EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT
  id,
  session_id,
  latitude,
  longitude,
  timestamp,
  is_within_geofence,
  is_in_restricted_zone,
  map_canvas_id,
  map_version
FROM public.location_logs
WHERE session_id = 'replace-with-session-id'
  AND retention_until > now()
ORDER BY timestamp DESC, id DESC
LIMIT 100;

EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT
  zone.id,
  zone.name
FROM public.restricted_zones AS zone
WHERE zone.canvas_id = (
    SELECT canvas.id
    FROM public.map_canvases AS canvas
    WHERE canvas.is_active
      AND canvas.status = 'published'
    ORDER BY canvas.version DESC
    LIMIT 1
  )
  AND zone.is_active
  AND extensions.ST_Covers(
    zone.geom,
    extensions.ST_SetSRID(
      extensions.ST_MakePoint(121.040, 14.6001),
      4326
    )
  );

EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
SELECT candidate.id
FROM public.location_logs AS candidate
WHERE candidate.retention_until <= now()
ORDER BY candidate.retention_until, candidate.id
LIMIT 1000;
