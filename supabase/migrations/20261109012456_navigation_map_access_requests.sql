-- Requests never grant editing by themselves. Only the version owner can decide.
CREATE TABLE camp_navigation.map_version_access_requests (
  version_id uuid NOT NULL REFERENCES camp_navigation.map_versions(id) ON DELETE CASCADE,
  requester_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  PRIMARY KEY(version_id, requester_id)
);
ALTER TABLE camp_navigation.map_version_access_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON camp_navigation.map_version_access_requests FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_navigation_map_access_request_v1(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE selected camp_navigation.map_versions; request camp_navigation.map_version_access_requests;
BEGIN
  PERFORM camp_navigation.assert_admin();
  SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'VERSION_NOT_FOUND'; END IF;
  IF camp_navigation.map_version_access(selected) <> 'viewer' THEN RETURN jsonb_build_object('status','approved'); END IF;
  SELECT * INTO request FROM camp_navigation.map_version_access_requests WHERE version_id = p_id AND requester_id = auth.uid();
  RETURN jsonb_build_object('status', CASE WHEN request.status IN ('pending','declined') THEN request.status ELSE 'none' END);
END $$;

CREATE FUNCTION public.request_navigation_map_access_v1(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE selected camp_navigation.map_versions;
BEGIN
  PERFORM camp_navigation.assert_admin();
  IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id = auth.uid() AND raw_app_meta_data->>'role' = 'admin') THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'VERSION_NOT_FOUND'; END IF;
  IF selected.archived_at IS NOT NULL THEN RAISE EXCEPTION 'VERSION_ARCHIVED'; END IF;
  IF camp_navigation.map_version_access(selected) <> 'viewer' THEN RETURN jsonb_build_object('status','approved'); END IF;
  INSERT INTO camp_navigation.map_version_access_requests(version_id, requester_id) VALUES(p_id, auth.uid())
    ON CONFLICT(version_id,requester_id) DO UPDATE SET status = 'pending', requested_at = clock_timestamp(), decided_at = NULL, decided_by = NULL
      WHERE map_version_access_requests.status <> 'pending';
  RETURN jsonb_build_object('status','pending');
END $$;

CREATE FUNCTION public.list_navigation_map_access_requests_v1(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM camp_navigation.assert_admin();
  IF NOT EXISTS(SELECT 1 FROM camp_navigation.map_versions WHERE id = p_id AND owner_id = auth.uid()) THEN RAISE EXCEPTION 'VERSION_OWNER_REQUIRED'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',u.id,'name',COALESCE(NULLIF(btrim(u.raw_user_meta_data->>'full_name'),''),'Administrator'),
    'email',u.email,'requestedAt',r.requested_at) ORDER BY r.requested_at)
    FROM camp_navigation.map_version_access_requests r JOIN auth.users u ON u.id = r.requester_id
    WHERE r.version_id = p_id AND r.status = 'pending'), '[]'::jsonb);
END $$;

-- Manual collaborator changes also settle pending requests and record revocations.
CREATE OR REPLACE FUNCTION public.set_navigation_map_collaborator_v1(p_id uuid, p_email text, p_enabled boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE selected camp_navigation.map_versions; target uuid;
BEGIN
  PERFORM camp_navigation.assert_admin();
  SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR selected.owner_id <> auth.uid() THEN RAISE EXCEPTION 'VERSION_OWNER_REQUIRED'; END IF;
  IF p_enabled IS NULL THEN RAISE EXCEPTION 'INVALID_COLLABORATOR'; END IF;
  SELECT id INTO target FROM auth.users WHERE lower(email) = lower(btrim(p_email)) AND (NOT p_enabled OR raw_app_meta_data->>'role' = 'admin');
  IF target IS NULL OR target = selected.owner_id THEN RAISE EXCEPTION 'INVALID_COLLABORATOR'; END IF;
  IF p_enabled THEN
    INSERT INTO camp_navigation.map_version_collaborators(version_id,user_id,added_by) VALUES(p_id,target,auth.uid()) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM camp_navigation.map_version_collaborators WHERE version_id = p_id AND user_id = target;
  END IF;
  UPDATE camp_navigation.map_version_access_requests SET status = CASE WHEN p_enabled THEN 'approved' ELSE 'declined' END,
    decided_at = clock_timestamp(), decided_by = auth.uid() WHERE version_id = p_id AND requester_id = target;
  RETURN public.list_navigation_map_collaborators_v1(p_id);
END $$;

CREATE FUNCTION public.decide_navigation_map_access_request_v1(p_id uuid, p_requester uuid, p_approve boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE selected camp_navigation.map_versions; request camp_navigation.map_version_access_requests; address text;
BEGIN
  PERFORM camp_navigation.assert_admin();
  SELECT * INTO selected FROM camp_navigation.map_versions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR selected.owner_id <> auth.uid() THEN RAISE EXCEPTION 'VERSION_OWNER_REQUIRED'; END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'INVALID_REQUEST'; END IF;
  SELECT * INTO request FROM camp_navigation.map_version_access_requests WHERE version_id = p_id AND requester_id = p_requester FOR UPDATE;
  IF NOT FOUND OR request.status <> 'pending' THEN RAISE EXCEPTION 'ACCESS_REQUEST_NOT_PENDING'; END IF;
  IF p_approve THEN
    IF selected.archived_at IS NOT NULL THEN RAISE EXCEPTION 'VERSION_ARCHIVED'; END IF;
    SELECT email INTO address FROM auth.users WHERE id = p_requester;
    PERFORM public.set_navigation_map_collaborator_v1(p_id,address,true);
  ELSE
    UPDATE camp_navigation.map_version_access_requests SET status = 'declined', decided_at = clock_timestamp(), decided_by = auth.uid()
      WHERE version_id = p_id AND requester_id = p_requester;
  END IF;
  RETURN jsonb_build_object('requests',public.list_navigation_map_access_requests_v1(p_id),
    'collaborators',public.list_navigation_map_collaborators_v1(p_id));
END $$;

CREATE OR REPLACE FUNCTION camp_navigation.map_version_metadata(p_version camp_navigation.map_versions) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object('id',(p_version).id,'name',(p_version).name,'revision',(p_version).revision,
    'savedAt',(p_version).updated_at,'archivedAt',(p_version).archived_at,
    'owner',jsonb_build_object('id',(p_version).owner_id,'name',COALESCE(NULLIF(btrim(owner.raw_user_meta_data->>'full_name'),''),'Administrator')),
    'lastEditedBy',CASE WHEN editor.id IS NULL THEN NULL ELSE jsonb_build_object('id',editor.id,'name',COALESCE(NULLIF(btrim(editor.raw_user_meta_data->>'full_name'),''),'Administrator')) END,
    'access',camp_navigation.map_version_access(p_version),
    'pendingRequests',CASE WHEN (p_version).owner_id = auth.uid() THEN (SELECT count(*) FROM camp_navigation.map_version_access_requests r WHERE r.version_id = (p_version).id AND r.status = 'pending') ELSE 0 END,
    'publication',(SELECT jsonb_build_object('networkId',r.id::text,'revision',r.map_version_revision,'publishedAt',r.created_at,'active',r.active)
      FROM camp_navigation.releases r WHERE r.map_version_id = (p_version).id ORDER BY r.active DESC,r.created_at DESC,r.id DESC LIMIT 1))
  FROM auth.users owner LEFT JOIN auth.users editor ON editor.id = (p_version).last_edited_by WHERE owner.id = (p_version).owner_id;
$$;

REVOKE ALL ON FUNCTION public.get_navigation_map_access_request_v1(uuid), public.request_navigation_map_access_v1(uuid),
  public.list_navigation_map_access_requests_v1(uuid), public.decide_navigation_map_access_request_v1(uuid,uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_navigation_map_access_request_v1(uuid), public.request_navigation_map_access_v1(uuid),
  public.list_navigation_map_access_requests_v1(uuid), public.decide_navigation_map_access_request_v1(uuid,uuid,boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
