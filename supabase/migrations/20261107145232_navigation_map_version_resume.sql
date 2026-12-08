-- Remember the last saved version across reloads; old workspace saves remain compatible.
ALTER TABLE camp_navigation.workspaces ADD COLUMN map_version_id UUID REFERENCES camp_navigation.map_versions(id) ON DELETE SET NULL;
UPDATE camp_navigation.workspaces w SET map_version_id = v.id FROM camp_navigation.map_versions v
  WHERE v.owner_id = w.owner_id AND v.network = w.network;

CREATE OR REPLACE FUNCTION public.get_navigation_network_v1(p_draft BOOLEAN DEFAULT false) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result JSONB;
BEGIN
  IF p_draft THEN
    PERFORM camp_navigation.assert_admin();
    SELECT jsonb_build_object('network', w.network, 'savedAt', w.updated_at, 'networkId', NULL,
      'mapVersion', CASE WHEN v.id IS NOT NULL AND v.network = w.network THEN
        jsonb_build_object('id', v.id, 'name', v.name, 'revision', v.revision, 'savedAt', v.updated_at) ELSE NULL END)
    INTO result FROM camp_navigation.workspaces w LEFT JOIN camp_navigation.map_versions v ON v.id = w.map_version_id AND v.owner_id = w.owner_id
    WHERE w.owner_id = auth.uid();
  ELSE
    SELECT jsonb_build_object('network', camp_navigation.public_network(network), 'networkId', id::TEXT, 'savedAt', created_at)
      INTO result FROM camp_navigation.releases WHERE active;
  END IF;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.list_navigation_map_versions_v1() RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM camp_navigation.assert_admin();
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name, 'revision', revision, 'savedAt', updated_at,
    'summary', jsonb_build_object('buildings', jsonb_array_length(network->'places'), 'paths', jsonb_array_length(network->'edges'), 'entrances', jsonb_array_length(network->'entrances')),
    'preview', jsonb_build_object('paths', COALESCE((SELECT jsonb_agg(e->'coordinates') FROM (SELECT e FROM jsonb_array_elements(network->'edges') e LIMIT 120) edges), '[]'::jsonb),
      'buildings', COALESCE((SELECT jsonb_agg(p->'point') FROM (SELECT p FROM jsonb_array_elements(network->'places') p WHERE p->'point' <> 'null'::jsonb LIMIT 120) places), '[]'::jsonb)))
    ORDER BY updated_at DESC, id) FROM camp_navigation.map_versions WHERE owner_id = auth.uid()), '[]'::JSONB);
END $$;
 
CREATE OR REPLACE FUNCTION public.save_navigation_map_version_v1(p_id UUID, p_name TEXT, p_network JSONB, p_expected_revision INTEGER) RETURNS JSONB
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
  INSERT INTO camp_navigation.workspaces(owner_id, network, map_version_id) VALUES(auth.uid(), p_network, saved.id)
    ON CONFLICT(owner_id) DO UPDATE SET network = EXCLUDED.network, map_version_id = EXCLUDED.map_version_id, updated_at = now();
  RETURN jsonb_build_object('id', saved.id, 'name', saved.name, 'revision', saved.revision, 'savedAt', saved.updated_at);
END $$;


