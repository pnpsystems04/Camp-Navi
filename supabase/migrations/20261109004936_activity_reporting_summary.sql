-- Count the same retained event rows and Philippine-day bounds used by Activity Stream.
CREATE FUNCTION public.get_admin_activity_summary_v1(p_day date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT jsonb_build_object('day', p_day::text, 'total', count(*),
    'checkins', count(*) FILTER (WHERE kind = 'checkin'),
    'checkouts', count(*) FILTER (WHERE kind IN ('exit','checkout')),
    'safety', count(*) FILTER (WHERE kind IN ('geofence','restricted') OR
      (COALESCE(kind,'') NOT IN ('checkin','exit','checkout','session_expired') AND severity <> 'info')))
  FROM public.alerts WHERE created_at >= p_day::timestamp AT TIME ZONE 'Asia/Manila'
    AND created_at < (p_day + 1)::timestamp AT TIME ZONE 'Asia/Manila' AND retention_until > now();
$$;
REVOKE ALL ON FUNCTION public.get_admin_activity_summary_v1(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_activity_summary_v1(date) TO service_role;
NOTIFY pgrst, 'reload schema';
