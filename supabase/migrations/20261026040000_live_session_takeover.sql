-- Forward-only. Lets a civilian move their own live visit to the current screen.
-- start_live_session_v1 rejects a second active session with DUPLICATE_ACTIVE_SESSION;
-- this RPC checks out the caller's active sessions before a new start is attempted.
-- Ownership is enforced by the same actor check as check_out_live_session_v1, and each
-- session is closed through that function so coordinates are cleared and an exit alert
-- is recorded exactly as for a normal checkout.
BEGIN;

CREATE OR REPLACE FUNCTION public.take_over_live_session_v1(p_user_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  session_record RECORD;
  ended_ids JSONB := '[]'::JSONB;
BEGIN
  IF NOT private.campnavi_is_session_actor(p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SESSION_OWNER_REQUIRED';
  END IF;

  FOR session_record IN
    SELECT s.session_id
    FROM public.active_sessions AS s
    WHERE s.user_id = p_user_id AND s.status = 'active'
    ORDER BY s.session_id
    FOR UPDATE
  LOOP
    PERFORM public.check_out_live_session_v1(session_record.session_id, p_user_id, 'takeover');
    ended_ids := ended_ids || pg_catalog.to_jsonb(session_record.session_id);
  END LOOP;

  RETURN pg_catalog.jsonb_build_object(
    'contract_version', 1,
    'kind', 'campnavi.live-session-takeover',
    'ended_session_ids', ended_ids
  );
END;
$$;

REVOKE ALL ON FUNCTION public.take_over_live_session_v1(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.take_over_live_session_v1(TEXT) TO authenticated, service_role;

COMMENT ON FUNCTION public.take_over_live_session_v1(TEXT)
  IS 'Ends only actor-owned live sessions through normal checkout before an explicit retry on this screen. Does not reactivate a visit or reuse a QR pass.';

COMMIT;
