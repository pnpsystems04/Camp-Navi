-- Keep one latest activity entry per map version, updating in place on new revisions.
DELETE FROM camp_navigation.map_activity a
USING camp_navigation.map_activity b
WHERE a.map_id = b.map_id
  AND (a.revision < b.revision OR (a.revision = b.revision AND a.id < b.id));

DROP INDEX IF EXISTS camp_navigation.map_activity_map_id_idx;
CREATE UNIQUE INDEX map_activity_map_id_uidx ON camp_navigation.map_activity(map_id);

CREATE OR REPLACE FUNCTION camp_navigation.record_map_activity() RETURNS trigger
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
    VALUES(NEW.id,NEW.name,NEW.revision,activity_action,actor,COALESCE(actor_name,'Editor unavailable'),NEW.updated_at)
  ON CONFLICT (map_id) DO UPDATE SET
    id = DEFAULT,
    map_name = EXCLUDED.map_name,
    revision = EXCLUDED.revision,
    action = EXCLUDED.action,
    editor_id = EXCLUDED.editor_id,
    editor_name = EXCLUDED.editor_name,
    occurred_at = EXCLUDED.occurred_at;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION camp_navigation.record_map_activity() FROM PUBLIC, anon, authenticated;
