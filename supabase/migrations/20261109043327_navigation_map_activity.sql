-- Preserve saved-map attribution without changing existing geometry or revisions.
CREATE TABLE camp_navigation.map_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  map_id uuid NOT NULL REFERENCES camp_navigation.map_versions(id) ON DELETE CASCADE,
  map_name text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  action text NOT NULL CHECK (action IN ('created', 'saved', 'archived', 'restored', 'baseline')),
  editor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  editor_name text NOT NULL,
  occurred_at timestamptz NOT NULL
);
ALTER TABLE camp_navigation.map_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON camp_navigation.map_activity FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE camp_navigation.map_activity_id_seq FROM PUBLIC, anon, authenticated;
CREATE INDEX map_activity_map_id_idx ON camp_navigation.map_activity(map_id);
CREATE INDEX map_activity_editor_id_idx ON camp_navigation.map_activity(editor_id);

-- Earlier revisions were not retained. These are starting records, not invented events.
INSERT INTO camp_navigation.map_activity(map_id,map_name,revision,action,editor_id,editor_name,occurred_at)
SELECT v.id,v.name,v.revision,'baseline',v.last_edited_by,
  COALESCE(NULLIF(btrim(u.raw_user_meta_data->>'full_name'),''),'Editor unavailable'),v.updated_at
FROM camp_navigation.map_versions v LEFT JOIN auth.users u ON u.id=v.last_edited_by
ORDER BY v.updated_at,v.id;

CREATE FUNCTION camp_navigation.record_map_activity() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE activity_action text; actor uuid; actor_name text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.revision = OLD.revision THEN RETURN NEW; END IF;
  activity_action := CASE WHEN TG_OP = 'INSERT' THEN 'created'
    WHEN NEW.archived_at IS NOT NULL AND OLD.archived_at IS NULL THEN 'archived'
    WHEN NEW.archived_at IS NULL AND OLD.archived_at IS NOT NULL THEN 'restored'
    ELSE 'saved' END;
  actor := auth.uid();
  SELECT COALESCE(NULLIF(btrim(raw_user_meta_data->>'full_name'),''),'Administrator')
    INTO actor_name FROM auth.users WHERE id=actor;
  INSERT INTO camp_navigation.map_activity(map_id,map_name,revision,action,editor_id,editor_name,occurred_at)
    VALUES(NEW.id,NEW.name,NEW.revision,activity_action,actor,COALESCE(actor_name,'Editor unavailable'),NEW.updated_at);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION camp_navigation.record_map_activity() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER record_map_activity AFTER INSERT OR UPDATE ON camp_navigation.map_versions
  FOR EACH ROW EXECUTE FUNCTION camp_navigation.record_map_activity();

CREATE FUNCTION public.list_navigation_map_activity_v1(p_before_id bigint DEFAULT NULL,p_limit integer DEFAULT 20) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE items jsonb; more boolean; cursor_id bigint;
BEGIN
  PERFORM camp_navigation.assert_admin();
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 50 OR (p_before_id IS NOT NULL AND p_before_id < 1) THEN
    RAISE EXCEPTION 'INVALID_ACTIVITY_PAGE';
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',a.id::text,'mapId',a.map_id,'mapName',a.map_name,
    'revision',a.revision,'action',a.action,'editorId',a.editor_id,'editorName',a.editor_name,'occurredAt',a.occurred_at)
    ORDER BY a.id DESC),'[]'::jsonb),min(a.id) INTO items,cursor_id
  FROM (SELECT * FROM camp_navigation.map_activity WHERE p_before_id IS NULL OR id < p_before_id ORDER BY id DESC LIMIT p_limit) a;
  SELECT EXISTS(SELECT 1 FROM camp_navigation.map_activity WHERE id < cursor_id) INTO more;
  RETURN jsonb_build_object('items',items,'hasMore',more,'nextCursor',CASE WHEN more THEN cursor_id::text ELSE NULL END);
END $$;
REVOKE ALL ON FUNCTION public.list_navigation_map_activity_v1(bigint,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_navigation_map_activity_v1(bigint,integer) TO authenticated;
