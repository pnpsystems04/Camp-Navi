-- Explicitly approved by the user and executed on 2026-10-15.
-- Fresh verification: active map 70; one checked-out QA visit; zero active visits/positions.
-- Target: confirmed development project gzfugtvtxoqerfauurod only.
-- Ends exactly the synthetic v80 browser-acceptance visit created at
-- 2026-10-15 13:48:36.426221 Asia/Manila. No auth-table reads or deletions.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '15s';
DO $cleanup$
DECLARE
  candidate public.active_sessions%ROWTYPE;
  matches integer;
BEGIN
  SELECT count(*) INTO matches FROM public.active_sessions
  WHERE map_version = 80 AND user_name = 'Juan Dela Cruz'
    AND created_at = '2026-10-15 05:48:36.426221+00'::timestamptz;
  IF matches <> 1 THEN RAISE EXCEPTION 'Expected exactly one known QA visit; found %', matches; END IF;
  SELECT * INTO candidate FROM public.active_sessions
  WHERE map_version = 80 AND user_name = 'Juan Dela Cruz'
    AND created_at = '2026-10-15 05:48:36.426221+00'::timestamptz
  FOR UPDATE;
  IF candidate.status = 'active' THEN
    PERFORM public.check_out_live_session_v1(candidate.session_id, candidate.user_id::text, 'qa_acceptance_complete');
  END IF;
END $cleanup$;
SELECT (SELECT version FROM public.map_canvases WHERE is_active) AS active_map_version,
  count(*) FILTER (WHERE status = 'active') AS qa_active_sessions,
  count(*) FILTER (WHERE current_latitude IS NOT NULL OR current_longitude IS NOT NULL) AS qa_current_positions
FROM public.active_sessions
WHERE map_version = 80 AND user_name = 'Juan Dela Cruz'
  AND created_at = '2026-10-15 05:48:36.426221+00'::timestamptz;
COMMIT;
