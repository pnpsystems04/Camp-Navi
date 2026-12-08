BEGIN;

-- Reuse the arrival inbox's existing staff and destination authorization.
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
  IF auth.uid() IS NULL OR COALESCE(staff_role, '') NOT IN ('admin', 'lobby_officer') THEN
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

COMMIT;
