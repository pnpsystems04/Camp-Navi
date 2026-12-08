-- The inbox and profile use the same staff access check. Keep the Realtime
-- arrival row free of registration details.
CREATE OR REPLACE FUNCTION public.staff_visitor_inbox_v1(
  p_before TIMESTAMPTZ DEFAULT NULL,
  p_before_id UUID DEFAULT NULL
) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  items JSONB;
  unread BIGINT;
BEGIN
  IF COALESCE(private.staff_metadata_v1()->>'role', '') NOT IN ('admin', 'lobby_officer')
    OR auth.uid() IS NULL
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

  RETURN jsonb_build_object('items', items, 'unreadCount', unread);
END $$;
