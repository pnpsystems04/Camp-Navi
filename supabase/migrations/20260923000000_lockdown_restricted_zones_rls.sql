-- ============================================================================
-- Lockdown Restricted Zones RLS
-- Revokes civilian/anonymous access to sensitive police restricted zone geometry.
-- Restricted zones are only evaluated server-side in calculate_safe_route and
-- must not be readable directly over PostgREST by non-admin callers.
-- ============================================================================

DROP POLICY IF EXISTS "public_read_restricted_areas" ON public.restricted_areas;
DROP POLICY IF EXISTS restricted_zones_public_read ON public.restricted_zones;
DROP POLICY IF EXISTS restricted_zones_admin_read ON public.restricted_zones;

-- Only authenticated administrators may inspect restricted zone records directly
CREATE POLICY restricted_zones_admin_read ON public.restricted_zones
FOR SELECT TO authenticated
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

-- Revoke direct table SELECT from anon on restricted_zones
REVOKE SELECT ON public.restricted_zones FROM anon;

-- Ensure service_role and admin authenticated users retain access
GRANT SELECT, INSERT, UPDATE, DELETE ON public.restricted_zones TO authenticated;
GRANT ALL ON public.restricted_zones TO service_role;
