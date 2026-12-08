BEGIN;
-- Retain admin-only mutations while evaluating current trusted role metadata.
CREATE OR REPLACE FUNCTION private.campnavi_is_admin_actor() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT private.staff_metadata_v1()->>'role'='admin'
    OR COALESCE(auth.jwt()->>'role','')='service_role'
    OR session_user IN ('postgres','supabase_admin');
$$;
CREATE POLICY lobby_contacts_staff_select ON public.lobby_contacts FOR SELECT TO authenticated
  USING (is_active AND private.staff_metadata_v1()->>'role' IN ('gate_officer','lobby_officer'));
DROP POLICY visitor_visits_admin_update ON public.visitor_visits;
CREATE POLICY visitor_visits_admin_update ON public.visitor_visits FOR UPDATE TO authenticated
  USING (private.staff_metadata_v1()->>'role'='admin') WITH CHECK (private.staff_metadata_v1()->>'role'='admin');
DROP POLICY visitor_profile_access_admin_select ON public.visitor_profile_access_events;
CREATE POLICY visitor_profile_access_admin_select ON public.visitor_profile_access_events FOR SELECT TO authenticated
  USING (private.staff_metadata_v1()->>'role'='admin');
DROP POLICY visitor_verification_admin_delete ON storage.objects;
CREATE POLICY visitor_verification_admin_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id='visitor-verification' AND private.staff_metadata_v1()->>'role'='admin');
COMMIT;
