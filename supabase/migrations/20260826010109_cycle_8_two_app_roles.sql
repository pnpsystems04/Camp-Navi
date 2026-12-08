-- Cycle 8: reduce the application to civilian and admin roles.
-- Live navigation sessions are civilian visits; admin accounts operate the
-- console and never register as visitor sessions.

BEGIN;

-- Normalize legacy runtime rows before adding the civilian-only constraints.
UPDATE public.active_sessions
SET user_type = 'civilian'
WHERE user_type IS DISTINCT FROM 'civilian';

UPDATE public.alerts
SET user_type = 'civilian'
WHERE user_type IS DISTINCT FROM 'civilian';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.active_sessions'::pg_catalog.regclass
      AND conname = 'active_sessions_civilian_user_type_check'
  ) THEN
    ALTER TABLE public.active_sessions
      ADD CONSTRAINT active_sessions_civilian_user_type_check
      CHECK (user_type = 'civilian');
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint
    WHERE conrelid = 'public.alerts'::pg_catalog.regclass
      AND conname = 'alerts_civilian_user_type_check'
  ) THEN
    ALTER TABLE public.alerts
      ADD CONSTRAINT alerts_civilian_user_type_check
      CHECK (user_type = 'civilian');
  END IF;
END;
$$;

-- Keep direct Supabase RPC calls aligned with the Node gateway: accounts with
-- an unsupported explicit app_metadata role cannot create live sessions.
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
      AND COALESCE(NULLIF((SELECT auth.jwt()) -> 'app_metadata' ->> 'role', ''), 'civilian') = 'civilian'
    )
    OR COALESCE((SELECT auth.jwt()) ->> 'role', '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin');
$$;

COMMENT ON CONSTRAINT active_sessions_civilian_user_type_check ON public.active_sessions
  IS 'Live navigation sessions are civilian visits; admins use the console.';
COMMENT ON CONSTRAINT alerts_civilian_user_type_check ON public.alerts
  IS 'Runtime alerts belong to civilian navigation visits.';

COMMIT;
