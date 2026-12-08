-- pgRouting 3.4 SQL wrappers resolve their own extension helpers without a
-- schema prefix. Include only the trusted extension schema for this helper;
-- public entry points retain their empty search_path and explicit checks.
ALTER FUNCTION camp_navigation.route_leg(JSONB,TEXT,TEXT) SET search_path = pg_catalog, extensions;
