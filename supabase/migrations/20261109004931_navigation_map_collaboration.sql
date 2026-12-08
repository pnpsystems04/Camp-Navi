-- Shared administrator visibility; only owners and explicitly invited editors may save.
ALTER TABLE camp_navigation.map_versions ADD COLUMN last_edited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;
UPDATE camp_navigation.map_versions SET last_edited_by = owner_id;
CREATE TABLE camp_navigation.map_version_collaborators (
  version_id uuid NOT NULL REFERENCES camp_navigation.map_versions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(version_id, user_id)
);
ALTER TABLE camp_navigation.map_version_collaborators ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON camp_navigation.map_version_collaborators FROM PUBLIC, anon, authenticated;

CREATE FUNCTION camp_navigation.map_version_access(v camp_navigation.map_versions) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN (v).owner_id = auth.uid() THEN 'owner'
    WHEN EXISTS(SELECT 1 FROM camp_navigation.map_version_collaborators c JOIN auth.users u ON u.id = c.user_id
      WHERE c.version_id = (v).id AND c.user_id = auth.uid() AND u.raw_app_meta_data->>'role' = 'admin') THEN 'editor'
    ELSE 'viewer' END;
$$;
REVOKE ALL ON FUNCTION camp_navigation.map_version_access(camp_navigation.map_versions) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION camp_navigation.map_version_metadata(p_version camp_navigation.map_versions) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object('id', (p_version).id, 'name', (p_version).name,
    'revision', (p_version).revision, 'savedAt', (p_version).updated_at, 'archivedAt', (p_version).archived_at,
    'owner', jsonb_build_object('id', (p_version).owner_id, 'name', COALESCE(NULLIF(btrim(owner.raw_user_meta_data->>'full_name'), ''), 'Administrator')),
    'lastEditedBy', CASE WHEN editor.id IS NULL THEN NULL ELSE jsonb_build_object('id', editor.id, 'name', COALESCE(NULLIF(btrim(editor.raw_user_meta_data->>'full_name'), ''), 'Administrator')) END,
    'access', camp_navigation.map_version_access(p_version),
    'publication', (SELECT jsonb_build_object('networkId', r.id::text, 'revision', r.map_version_revision,
      'publishedAt', r.created_at, 'active', r.active) FROM camp_navigation.releases r
      WHERE r.map_version_id = (p_version).id ORDER BY r.active DESC, r.created_at DESC, r.id DESC LIMIT 1))
  FROM auth.users owner LEFT JOIN auth.users editor ON editor.id = (p_version).last_edited_by
  WHERE owner.id = (p_version).owner_id;
$$;

CREATE OR REPLACE FUNCTION public.list_navigation_map_versions_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM camp_navigation.assert_admin();
  RETURN COALESCE((SELECT jsonb_agg(camp_navigation.map_version_metadata(v) || jsonb_build_object(
    'summary', jsonb_build_object('buildings', jsonb_array_length(v.network->'places'), 'paths', jsonb_array_length(v.network->'edges'), 'entrances', jsonb_array_length(v.network->'entrances')),
    'preview', jsonb_build_object('paths', COALESCE((SELECT jsonb_agg(e->'coordinates') FROM (SELECT e FROM jsonb_array_elements(v.network->'edges') e LIMIT 120) edges), '[]'::jsonb),
      'buildings', COALESCE((SELECT jsonb_agg(p->'point') FROM (SELECT p FROM jsonb_array_elements(v.network->'places') p WHERE p->'point' <> 'null'::jsonb LIMIT 120) places), '[]'::jsonb)))
    ORDER BY v.updated_at DESC, v.id) FROM camp_navigation.map_versions v), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.get_navigation_map_version_v1(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE selected camp_navigation.map_versions;
BEGIN
  PERFORM camp_navigation.assert_admin();
  SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'VERSION_NOT_FOUND'; END IF;
  RETURN camp_navigation.map_version_metadata(selected) || jsonb_build_object('network',
    CASE WHEN camp_navigation.map_version_access(selected) = 'viewer' THEN selected.network - 'reference' ELSE selected.network END);
END $$;

CREATE OR REPLACE FUNCTION public.save_navigation_map_version_v1(p_id uuid, p_name text, p_network jsonb, p_expected_revision integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE saved camp_navigation.map_versions;
BEGIN
  PERFORM camp_navigation.assert_admin();
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'INVALID_VERSION_NAME'; END IF;
  IF p_id IS NULL THEN
    IF p_expected_revision IS NOT NULL THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
  ELSE
    SELECT * INTO saved FROM camp_navigation.map_versions WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'VERSION_NOT_FOUND'; END IF;
    IF camp_navigation.map_version_access(saved) = 'viewer' THEN RAISE EXCEPTION 'VERSION_EDIT_FORBIDDEN'; END IF;
    IF p_expected_revision IS DISTINCT FROM saved.revision THEN RAISE EXCEPTION 'VERSION_CONFLICT'; END IF;
    IF saved.archived_at IS NOT NULL THEN RAISE EXCEPTION 'VERSION_ARCHIVED'; END IF;
  END IF;
  PERFORM camp_navigation.assert_network(p_network);
  PERFORM camp_navigation.assert_review(p_network);
  IF p_id IS NULL THEN
    INSERT INTO camp_navigation.map_versions(owner_id, name, network, last_edited_by)
      VALUES(auth.uid(), btrim(p_name), p_network, auth.uid()) RETURNING * INTO saved;
  ELSE
    UPDATE camp_navigation.map_versions SET name = btrim(p_name), network = p_network, last_edited_by = auth.uid(),
      revision = revision + 1, updated_at = clock_timestamp() WHERE id = saved.id RETURNING * INTO saved;
  END IF;
  INSERT INTO camp_navigation.workspaces(owner_id, network, map_version_id) VALUES(auth.uid(), p_network, saved.id)
    ON CONFLICT(owner_id) DO UPDATE SET network = EXCLUDED.network, map_version_id = EXCLUDED.map_version_id, updated_at = now();
  RETURN camp_navigation.map_version_metadata(saved);
END $$;

CREATE OR REPLACE FUNCTION public.get_navigation_network_v1(p_draft boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb;
BEGIN
  IF p_draft THEN
    PERFORM camp_navigation.assert_admin();
    SELECT jsonb_build_object('network', w.network, 'savedAt', w.updated_at, 'networkId', NULL,
      'mapVersion', CASE WHEN v.id IS NOT NULL AND v.network = w.network AND v.archived_at IS NULL
        AND camp_navigation.map_version_access(v) <> 'viewer' THEN camp_navigation.map_version_metadata(v) ELSE NULL END)
    INTO result FROM camp_navigation.workspaces w LEFT JOIN camp_navigation.map_versions v ON v.id = w.map_version_id
    WHERE w.owner_id = auth.uid() AND (v.archived_at IS NULL OR v.network IS DISTINCT FROM w.network);
  ELSE
    SELECT jsonb_build_object('network', camp_navigation.public_network(network), 'networkId', id::text, 'savedAt', created_at)
      INTO result FROM camp_navigation.releases WHERE active;
  END IF;
  RETURN result;
END $$;

CREATE FUNCTION public.list_navigation_map_collaborators_v1(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM camp_navigation.assert_admin();
  IF NOT EXISTS(SELECT 1 FROM camp_navigation.map_versions WHERE id = p_id AND owner_id = auth.uid()) THEN RAISE EXCEPTION 'VERSION_OWNER_REQUIRED'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id', u.id, 'name', COALESCE(NULLIF(btrim(u.raw_user_meta_data->>'full_name'), ''), 'Administrator'), 'email', u.email)
    ORDER BY u.email) FROM camp_navigation.map_version_collaborators c JOIN auth.users u ON u.id = c.user_id WHERE c.version_id = p_id), '[]'::jsonb);
END $$;

CREATE FUNCTION public.set_navigation_map_collaborator_v1(p_id uuid, p_email text, p_enabled boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE selected camp_navigation.map_versions; target uuid;
BEGIN
  PERFORM camp_navigation.assert_admin();
  SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR selected.owner_id <> auth.uid() THEN RAISE EXCEPTION 'VERSION_OWNER_REQUIRED'; END IF;
  IF p_enabled IS NULL THEN RAISE EXCEPTION 'INVALID_COLLABORATOR'; END IF;
  SELECT id INTO target FROM auth.users WHERE lower(email) = lower(btrim(p_email))
    AND (NOT p_enabled OR raw_app_meta_data->>'role' = 'admin');
  IF target IS NULL OR target = selected.owner_id THEN RAISE EXCEPTION 'INVALID_COLLABORATOR'; END IF;
  IF p_enabled THEN
    INSERT INTO camp_navigation.map_version_collaborators(version_id, user_id, added_by) VALUES(p_id, target, auth.uid()) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM camp_navigation.map_version_collaborators WHERE version_id = p_id AND user_id = target;
  END IF;
  RETURN public.list_navigation_map_collaborators_v1(p_id);
END $$;
REVOKE ALL ON FUNCTION public.list_navigation_map_collaborators_v1(uuid), public.set_navigation_map_collaborator_v1(uuid,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_navigation_map_collaborators_v1(uuid), public.set_navigation_map_collaborator_v1(uuid,text,boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
