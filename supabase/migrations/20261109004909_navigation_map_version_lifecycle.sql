-- Version removal is recoverable. Published releases remain immutable snapshots.
ALTER TABLE camp_navigation.map_versions ADD COLUMN archived_at TIMESTAMPTZ;
ALTER TABLE camp_navigation.releases
  ADD COLUMN map_version_id UUID REFERENCES camp_navigation.map_versions(id) ON DELETE SET NULL,
  ADD COLUMN map_version_revision INTEGER CHECK (map_version_revision > 0);
CREATE INDEX navigation_releases_map_version ON camp_navigation.releases(map_version_id, created_at DESC, id DESC)
  WHERE map_version_id IS NOT NULL;

-- The latest publication for this version may be an older revision of its draft.
-- Global release activity determines live status; saving a draft never changes it.
CREATE FUNCTION camp_navigation.map_version_metadata(p_version camp_navigation.map_versions) RETURNS JSONB
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object('id', (p_version).id, 'name', (p_version).name,
    'revision', (p_version).revision, 'savedAt', (p_version).updated_at, 'archivedAt', (p_version).archived_at,
    'publication', (SELECT jsonb_build_object('networkId', r.id::TEXT, 'revision', r.map_version_revision,
      'publishedAt', r.created_at, 'active', r.active)
      FROM camp_navigation.releases r
      WHERE r.map_version_id = (p_version).id AND r.owner_id = (p_version).owner_id
      ORDER BY r.active DESC, r.created_at DESC, r.id DESC LIMIT 1));
$$;
REVOKE ALL ON FUNCTION camp_navigation.map_version_metadata(camp_navigation.map_versions) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_navigation_map_versions_v1() RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM camp_navigation.assert_admin();
  RETURN COALESCE((SELECT jsonb_agg(camp_navigation.map_version_metadata(v) || jsonb_build_object(
    'summary', jsonb_build_object('buildings', jsonb_array_length(v.network->'places'), 'paths', jsonb_array_length(v.network->'edges'), 'entrances', jsonb_array_length(v.network->'entrances')),
    'preview', jsonb_build_object('paths', COALESCE((SELECT jsonb_agg(e->'coordinates') FROM (SELECT e FROM jsonb_array_elements(v.network->'edges') e LIMIT 120) edges), '[]'::JSONB),
      'buildings', COALESCE((SELECT jsonb_agg(p->'point') FROM (SELECT p FROM jsonb_array_elements(v.network->'places') p WHERE p->'point' <> 'null'::JSONB LIMIT 120) places), '[]'::JSONB)))
    ORDER BY v.updated_at DESC, v.id) FROM camp_navigation.map_versions v WHERE v.owner_id = auth.uid()), '[]'::JSONB);
END $$;

CREATE OR REPLACE FUNCTION public.get_navigation_map_version_v1(p_id UUID) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE selected camp_navigation.map_versions;
BEGIN
  PERFORM camp_navigation.assert_admin();
  SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id AND owner_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'VERSION_NOT_FOUND'; END IF;
  IF selected.archived_at IS NOT NULL THEN RAISE EXCEPTION 'VERSION_ARCHIVED'; END IF;
  RETURN camp_navigation.map_version_metadata(selected) || jsonb_build_object('network', selected.network);
END $$;

CREATE OR REPLACE FUNCTION public.save_navigation_map_version_v1(p_id UUID, p_name TEXT, p_network JSONB, p_expected_revision INTEGER) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE saved camp_navigation.map_versions;
BEGIN
  PERFORM camp_navigation.assert_admin();
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'INVALID_VERSION_NAME'; END IF;
  IF p_id IS NULL THEN
    IF p_expected_revision IS NOT NULL THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  ELSE
    SELECT * INTO saved FROM camp_navigation.map_versions WHERE id = p_id AND owner_id = auth.uid() FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'VERSION_NOT_FOUND'; END IF;
    IF p_expected_revision IS DISTINCT FROM saved.revision THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
    IF saved.archived_at IS NOT NULL THEN RAISE EXCEPTION 'VERSION_ARCHIVED'; END IF;
  END IF;
  PERFORM camp_navigation.assert_network(p_network);
  PERFORM camp_navigation.assert_review(p_network);
  IF p_id IS NULL THEN
    INSERT INTO camp_navigation.map_versions(owner_id, name, network)
      VALUES(auth.uid(), btrim(p_name), p_network) RETURNING * INTO saved;
  ELSE
    UPDATE camp_navigation.map_versions SET name = btrim(p_name), network = p_network,
      revision = revision + 1, updated_at = clock_timestamp()
      WHERE id = saved.id RETURNING * INTO saved;
  END IF;
  INSERT INTO camp_navigation.workspaces(owner_id, network, map_version_id) VALUES(auth.uid(), p_network, saved.id)
    ON CONFLICT(owner_id) DO UPDATE SET network = EXCLUDED.network, map_version_id = EXCLUDED.map_version_id, updated_at = now();
  RETURN camp_navigation.map_version_metadata(saved);
END $$;

CREATE FUNCTION public.archive_navigation_map_version_v1(p_id UUID, p_expected_revision INTEGER) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE selected camp_navigation.map_versions;
BEGIN
  PERFORM camp_navigation.assert_admin();
  -- Serialize against every existing publication path before locking a version.
  PERFORM pg_advisory_xact_lock(17092026);
  SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id AND owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VERSION_NOT_FOUND'; END IF;
  IF p_expected_revision IS DISTINCT FROM selected.revision THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF selected.archived_at IS NOT NULL THEN RAISE EXCEPTION 'VERSION_ARCHIVED'; END IF;
  IF EXISTS(SELECT 1 FROM camp_navigation.releases WHERE map_version_id = selected.id AND owner_id = auth.uid() AND active) THEN
    RAISE EXCEPTION 'ACTIVE_VERSION_CANNOT_ARCHIVE';
  END IF;
  UPDATE camp_navigation.map_versions SET archived_at = clock_timestamp(), revision = revision + 1, updated_at = clock_timestamp()
    WHERE id = selected.id RETURNING * INTO selected;
  RETURN camp_navigation.map_version_metadata(selected);
END $$;

CREATE FUNCTION public.restore_navigation_map_version_v1(p_id UUID, p_expected_revision INTEGER) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE selected camp_navigation.map_versions;
BEGIN
  PERFORM camp_navigation.assert_admin();
  SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id AND owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VERSION_NOT_FOUND'; END IF;
  IF p_expected_revision IS DISTINCT FROM selected.revision THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF selected.archived_at IS NULL THEN RAISE EXCEPTION 'VERSION_NOT_ARCHIVED'; END IF;
  UPDATE camp_navigation.map_versions SET archived_at = NULL, revision = revision + 1, updated_at = clock_timestamp()
    WHERE id = selected.id RETURNING * INTO selected;
  RETURN camp_navigation.map_version_metadata(selected);
END $$;

CREATE FUNCTION public.publish_navigation_map_version_v1(p_id UUID, p_expected_revision INTEGER) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE selected camp_navigation.map_versions; result JSONB; release_id BIGINT; published_at TIMESTAMPTZ;
BEGIN
  PERFORM camp_navigation.assert_admin();
  PERFORM pg_advisory_xact_lock(17092026);
  SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id AND owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VERSION_NOT_FOUND'; END IF;
  IF p_expected_revision IS DISTINCT FROM selected.revision THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  IF selected.archived_at IS NOT NULL THEN RAISE EXCEPTION 'VERSION_ARCHIVED'; END IF;
  SELECT id, created_at INTO release_id, published_at FROM camp_navigation.releases
    WHERE active AND owner_id = auth.uid() AND map_version_id = selected.id AND map_version_revision = selected.revision;
  IF NOT FOUND THEN
    -- Reuse the existing review, access, connectivity, and routing publication guards.
    result := public.activate_navigation_network_v1(selected.network - 'reference');
    IF jsonb_typeof(result->'networkId') IS DISTINCT FROM 'string' OR (result->>'networkId') !~ '^[1-9][0-9]*$' THEN
      RAISE EXCEPTION 'PUBLICATION_NOT_CONFIRMED';
    END IF;
    UPDATE camp_navigation.releases SET map_version_id = selected.id, map_version_revision = selected.revision
      WHERE id = (result->>'networkId')::BIGINT AND owner_id = auth.uid() AND active AND network = selected.network - 'reference'
      RETURNING id, created_at INTO release_id, published_at;
    IF NOT FOUND THEN RAISE EXCEPTION 'PUBLICATION_NOT_CONFIRMED'; END IF;
  END IF;
  RETURN jsonb_build_object('networkId', release_id::TEXT, 'versionId', selected.id,
    'revision', selected.revision, 'publishedAt', published_at);
END $$;

CREATE OR REPLACE FUNCTION public.get_navigation_network_v1(p_draft BOOLEAN DEFAULT false) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result JSONB;
BEGIN
  IF p_draft THEN
    PERFORM camp_navigation.assert_admin();
    SELECT jsonb_build_object('network', w.network, 'savedAt', w.updated_at, 'networkId', NULL,
      'mapVersion', CASE WHEN v.id IS NOT NULL AND v.network = w.network AND v.archived_at IS NULL
        THEN camp_navigation.map_version_metadata(v) ELSE NULL END)
    INTO result FROM camp_navigation.workspaces w LEFT JOIN camp_navigation.map_versions v ON v.id = w.map_version_id AND v.owner_id = w.owner_id
    WHERE w.owner_id = auth.uid() AND (v.archived_at IS NULL OR v.network IS DISTINCT FROM w.network);
  ELSE
    SELECT jsonb_build_object('network', camp_navigation.public_network(network), 'networkId', id::TEXT, 'savedAt', created_at)
      INTO result FROM camp_navigation.releases WHERE active;
  END IF;
  RETURN result;
END $$;

-- Administrators can identify the shared visitor map without reading another
-- administrator's draft, private reference, or account information.
CREATE FUNCTION public.get_navigation_publication_v1() RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result JSONB;
BEGIN
  PERFORM camp_navigation.assert_admin();
  SELECT jsonb_build_object('networkId', r.id::TEXT, 'publishedAt', r.created_at,
    'versionId', CASE WHEN v.id IS NOT NULL AND r.map_version_revision IS NOT NULL THEN v.id ELSE NULL END,
    'versionName', CASE WHEN v.id IS NOT NULL AND r.map_version_revision IS NOT NULL THEN v.name ELSE NULL END,
    'revision', CASE WHEN v.id IS NOT NULL THEN r.map_version_revision ELSE NULL END)
    INTO result FROM camp_navigation.releases r
    LEFT JOIN camp_navigation.map_versions v ON v.id = r.map_version_id AND v.owner_id = r.owner_id
    WHERE r.active;
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.get_navigation_publication_v1() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.archive_navigation_map_version_v1(UUID, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.restore_navigation_map_version_v1(UUID, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.publish_navigation_map_version_v1(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_navigation_publication_v1(), public.archive_navigation_map_version_v1(UUID, INTEGER), public.restore_navigation_map_version_v1(UUID, INTEGER),
  public.publish_navigation_map_version_v1(UUID, INTEGER) TO authenticated;
