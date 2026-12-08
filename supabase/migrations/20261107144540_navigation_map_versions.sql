-- Independent administrator drafts. Saving a version never activates a release.
CREATE TABLE camp_navigation.map_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  network JSONB NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX map_versions_owner_updated ON camp_navigation.map_versions(owner_id, updated_at DESC);
ALTER TABLE camp_navigation.map_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON camp_navigation.map_versions FROM PUBLIC, anon, authenticated;

-- Retain every existing administrator workspace as an editable original.
INSERT INTO camp_navigation.map_versions(owner_id, name, network, created_at, updated_at)
SELECT owner_id, 'Original map', network, created_at, updated_at FROM camp_navigation.workspaces;

CREATE FUNCTION public.list_navigation_map_versions_v1() RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM camp_navigation.assert_admin();
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'revision', revision, 'savedAt', updated_at)
    ORDER BY updated_at DESC, id) FROM camp_navigation.map_versions WHERE owner_id = auth.uid()), '[]'::JSONB);
END $$;

CREATE FUNCTION public.get_navigation_map_version_v1(p_id UUID) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result JSONB;
BEGIN
  PERFORM camp_navigation.assert_admin();
  SELECT jsonb_build_object('id', id, 'name', name, 'revision', revision, 'savedAt', updated_at, 'network', network)
    INTO result FROM camp_navigation.map_versions WHERE id = p_id AND owner_id = auth.uid();
  IF result IS NULL THEN RAISE EXCEPTION 'VERSION_NOT_FOUND'; END IF;
  RETURN result;
END $$;

CREATE FUNCTION public.save_navigation_map_version_v1(p_id UUID, p_name TEXT, p_network JSONB, p_expected_revision INTEGER) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE saved camp_navigation.map_versions;
BEGIN
  PERFORM camp_navigation.assert_admin();
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'INVALID_VERSION_NAME'; END IF;
  PERFORM camp_navigation.assert_network(p_network);
  PERFORM camp_navigation.assert_review(p_network);
  IF p_id IS NULL THEN
    IF p_expected_revision IS NOT NULL THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
    INSERT INTO camp_navigation.map_versions(owner_id, name, network)
      VALUES(auth.uid(), btrim(p_name), p_network) RETURNING * INTO saved;
  ELSE
    UPDATE camp_navigation.map_versions SET name = btrim(p_name), network = p_network,
      revision = revision + 1, updated_at = clock_timestamp()
      WHERE id = p_id AND owner_id = auth.uid() AND revision = p_expected_revision RETURNING * INTO saved;
    IF NOT FOUND THEN
      IF NOT EXISTS(SELECT 1 FROM camp_navigation.map_versions WHERE id = p_id AND owner_id = auth.uid()) THEN
        RAISE EXCEPTION 'VERSION_NOT_FOUND';
      END IF;
      RAISE EXCEPTION 'VERSION_CONFLICT';
    END IF;
  END IF;
  -- Existing map readers resume the last saved version without changing live routes.
  INSERT INTO camp_navigation.workspaces(owner_id, network) VALUES(auth.uid(), p_network)
    ON CONFLICT(owner_id) DO UPDATE SET network = EXCLUDED.network, updated_at = now();
  RETURN jsonb_build_object('id', saved.id, 'name', saved.name, 'revision', saved.revision, 'savedAt', saved.updated_at);
END $$;

REVOKE ALL ON FUNCTION public.list_navigation_map_versions_v1() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_navigation_map_version_v1(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_navigation_map_version_v1(UUID, TEXT, JSONB, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_navigation_map_versions_v1(), public.get_navigation_map_version_v1(UUID),
  public.save_navigation_map_version_v1(UUID, TEXT, JSONB, INTEGER) TO authenticated;
