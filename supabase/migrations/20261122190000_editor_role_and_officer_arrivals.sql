-- Add editor map permissions, archived metadata guard, and gate/editor visitor arrivals access.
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

CREATE OR REPLACE FUNCTION camp_navigation.assert_admin() RETURNS VOID
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL
    OR COALESCE(private.staff_metadata_v1()->>'role', '') NOT IN ('admin', 'editor')
  THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'ADMIN_REQUIRED';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION private.can_read_visitor_v1(p_visit UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.visitor_visits v
    WHERE v.id = p_visit AND v.retention_until > now() AND (
      private.staff_metadata_v1()->>'role' IN ('admin', 'editor')
      OR (v.activated_at IS NOT NULL AND private.staff_metadata_v1()->>'role' = 'gate_officer')
      OR (v.activated_at IS NOT NULL AND private.staff_metadata_v1()->>'role' = 'lobby_officer'
        AND COALESCE(private.staff_metadata_v1()->'facility_ids', '[]'::JSONB) ? COALESCE(v.destination_place_id, 'legacy:' || v.destination_facility_id::TEXT))
    )
  );
$$;

DROP POLICY IF EXISTS visitor_arrivals_staff_read ON public.visitor_arrivals;
CREATE POLICY visitor_arrivals_staff_read ON public.visitor_arrivals FOR SELECT TO authenticated USING (
  private.staff_metadata_v1()->>'role' IN ('admin', 'editor', 'gate_officer', 'lobby_officer')
  AND private.can_read_visitor_v1(visit_id)
);

CREATE OR REPLACE FUNCTION public.staff_visitor_inbox_v1(
  p_before TIMESTAMPTZ DEFAULT NULL,
  p_before_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  staff_role TEXT := private.staff_metadata_v1()->>'role';
  items JSONB;
  unread BIGINT;
  expected BIGINT;
  result JSONB;
BEGIN
  IF auth.uid() IS NULL
    OR COALESCE(staff_role, '') NOT IN ('admin', 'editor', 'gate_officer', 'lobby_officer')
  THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITORS_ACCESS_DENIED';
  END IF;

  SELECT count(*) INTO unread
  FROM public.visitor_arrivals a
  WHERE private.can_read_visitor_v1(a.visit_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.visitor_arrival_reads r
      WHERE r.visit_id = a.visit_id AND r.user_id = auth.uid()
    );

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', v.id,
    'name', v.full_name,
    'purpose', v.purpose,
    'destinationName', v.destination_name,
    'destinationId', COALESCE(v.destination_place_id, 'legacy:' || v.destination_facility_id::TEXT),
    'createdAt', a.created_at,
    'unread', NOT EXISTS (
      SELECT 1 FROM public.visitor_arrival_reads r
      WHERE r.visit_id = v.id AND r.user_id = auth.uid()
    )
  ) ORDER BY a.created_at DESC, a.visit_id DESC), '[]'::JSONB)
  INTO items
  FROM (
    SELECT a.visit_id, a.created_at
    FROM public.visitor_arrivals a
    WHERE private.can_read_visitor_v1(a.visit_id)
      AND (p_before IS NULL OR (a.created_at, a.visit_id) <
        (p_before, COALESCE(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::UUID)))
    ORDER BY a.created_at DESC, a.visit_id DESC
    LIMIT 51
  ) a JOIN public.visitor_visits v ON v.id = a.visit_id;

  result := jsonb_build_object('items', items, 'unreadCount', unread);
  IF staff_role = 'lobby_officer' AND p_before IS NULL THEN
    SELECT count(*) INTO expected
    FROM public.active_sessions s
    JOIN public.visitor_visits v ON v.id = s.visitor_visit_id AND v.session_id = s.session_id
    WHERE s.status = 'active' AND s.expires_at > now()
      AND v.status = 'active' AND private.can_read_visitor_v1(v.id);

    result := result || jsonb_build_object('expectedCount', expected);
  END IF;

  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.mark_visitor_arrival_read_v1(p_visit_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF COALESCE(private.staff_metadata_v1()->>'role', '') NOT IN ('admin', 'editor', 'gate_officer', 'lobby_officer')
    OR auth.uid() IS NULL
    OR NOT private.can_read_visitor_v1(p_visit_id)
  THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'VISITORS_ACCESS_DENIED';
  END IF;
  INSERT INTO public.visitor_arrival_reads(user_id, visit_id)
  VALUES(auth.uid(), p_visit_id)
  ON CONFLICT DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION public.list_visitor_sos_v1(
  p_history BOOLEAN,
  p_before TIMESTAMPTZ DEFAULT NULL,
  p_before_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  staff_role TEXT := private.staff_metadata_v1()->>'role';
BEGIN
  IF auth.uid() IS NULL
    OR COALESCE(staff_role, '') NOT IN ('admin', 'editor', 'gate_officer', 'lobby_officer')
  THEN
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
  ), '[]'::JSONB);
END $$;

DO $$ BEGIN
  IF to_regclass('public.lobby_contacts') IS NOT NULL THEN
    DROP POLICY IF EXISTS lobby_contacts_staff_select ON public.lobby_contacts;
    CREATE POLICY lobby_contacts_staff_select ON public.lobby_contacts FOR SELECT TO authenticated
      USING (is_active AND private.staff_metadata_v1()->>'role' IN ('editor', 'gate_officer', 'lobby_officer'));
  END IF;
END $$;

DO $$ BEGIN
  IF to_regclass('camp_navigation.map_version_collaborators') IS NOT NULL
    AND to_regclass('camp_navigation.map_version_access_requests') IS NOT NULL
  THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION camp_navigation.map_version_access(v camp_navigation.map_versions) RETURNS text
      LANGUAGE sql STABLE SET search_path = '' AS $inner$
        SELECT CASE WHEN (v).owner_id = auth.uid() THEN 'owner'
          WHEN EXISTS(SELECT 1 FROM camp_navigation.map_version_collaborators c JOIN auth.users u ON u.id = c.user_id
            WHERE c.version_id = (v).id AND c.user_id = auth.uid() AND COALESCE(u.raw_app_meta_data->>'role', '') IN ('admin', 'editor')) THEN 'editor'
          ELSE 'viewer' END;
      $inner$;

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

COMMIT;
