-- Allow active editor accounts to open, edit, save, and create map versions.
BEGIN;

CREATE OR REPLACE FUNCTION private.staff_metadata_v1() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((
    SELECT CASE
      WHEN u.deleted_at IS NOT NULL
        OR (u.banned_until IS NOT NULL AND u.banned_until > now())
        OR u.raw_app_meta_data->'archived' = 'true'::JSONB
      THEN '{}'::JSONB
      ELSE u.raw_app_meta_data
    END
    FROM auth.users u
    WHERE u.id = auth.uid()
  ), '{}'::JSONB);
$$;
REVOKE ALL ON FUNCTION private.staff_metadata_v1() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.staff_metadata_v1() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION camp_navigation.assert_admin() RETURNS VOID
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL
    OR COALESCE(private.staff_metadata_v1()->>'role', '') NOT IN ('admin', 'editor')
  THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
END $$;

DO $$ BEGIN
  IF to_regclass('camp_navigation.map_version_collaborators') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION camp_navigation.map_version_access(v camp_navigation.map_versions) RETURNS text
      LANGUAGE sql STABLE SET search_path = '' AS $inner$
        SELECT CASE
          WHEN (v).owner_id = auth.uid() THEN 'owner'
          WHEN private.staff_metadata_v1()->>'role' = 'editor' THEN 'editor'
          WHEN EXISTS(
            SELECT 1 FROM camp_navigation.map_version_collaborators c
            JOIN auth.users u ON u.id = c.user_id
            WHERE c.version_id = (v).id
              AND c.user_id = auth.uid()
              AND COALESCE(u.raw_app_meta_data->>'role', '') IN ('admin', 'editor')
          ) THEN 'editor'
          ELSE 'viewer'
        END;
      $inner$;
    $fn$;
  END IF;
END $$;

DO $$ BEGIN
  IF to_regclass('camp_navigation.map_version_collaborators') IS NOT NULL
    AND to_regclass('camp_navigation.map_version_access_requests') IS NOT NULL
  THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.request_navigation_map_access_v1(p_id uuid) RETURNS jsonb
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $inner$
      DECLARE selected camp_navigation.map_versions;
      BEGIN
        PERFORM camp_navigation.assert_admin();
        IF COALESCE(private.staff_metadata_v1()->>'role', '') NOT IN ('admin', 'editor') THEN
          RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
        END IF;
        SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'VERSION_NOT_FOUND'; END IF;
        IF selected.archived_at IS NOT NULL THEN RAISE EXCEPTION 'VERSION_ARCHIVED'; END IF;
        IF camp_navigation.map_version_access(selected) <> 'viewer' THEN RETURN jsonb_build_object('status', 'approved'); END IF;
        INSERT INTO camp_navigation.map_version_access_requests(version_id, requester_id) VALUES(p_id, auth.uid())
          ON CONFLICT(version_id, requester_id) DO UPDATE SET status = 'pending', requested_at = clock_timestamp(), decided_at = NULL, decided_by = NULL
            WHERE map_version_access_requests.status <> 'pending';
        RETURN jsonb_build_object('status', 'pending');
      END $inner$;

      CREATE OR REPLACE FUNCTION public.set_navigation_map_collaborator_v1(p_id uuid, p_email text, p_enabled boolean) RETURNS jsonb
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $inner$
      DECLARE selected camp_navigation.map_versions; target uuid;
      BEGIN
        PERFORM camp_navigation.assert_admin();
        SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id FOR UPDATE;
        IF NOT FOUND OR selected.owner_id <> auth.uid() THEN RAISE EXCEPTION 'VERSION_OWNER_REQUIRED'; END IF;
        IF p_enabled IS NULL THEN RAISE EXCEPTION 'INVALID_COLLABORATOR'; END IF;
        SELECT id INTO target FROM auth.users WHERE lower(email) = lower(btrim(p_email))
          AND (NOT p_enabled OR COALESCE(raw_app_meta_data->>'role', '') IN ('admin', 'editor'));
        IF target IS NULL OR target = selected.owner_id THEN RAISE EXCEPTION 'INVALID_COLLABORATOR'; END IF;
        IF p_enabled THEN
          INSERT INTO camp_navigation.map_version_collaborators(version_id, user_id, added_by) VALUES(p_id, target, auth.uid()) ON CONFLICT DO NOTHING;
        ELSE
          DELETE FROM camp_navigation.map_version_collaborators WHERE version_id = p_id AND user_id = target;
        END IF;
        UPDATE camp_navigation.map_version_access_requests SET status = CASE WHEN p_enabled THEN 'approved' ELSE 'declined' END,
          decided_at = clock_timestamp(), decided_by = auth.uid() WHERE version_id = p_id AND requester_id = target;
        RETURN public.list_navigation_map_collaborators_v1(p_id);
      END $inner$;
    $fn$;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
