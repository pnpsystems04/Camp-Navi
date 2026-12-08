-- Staff capabilities use current server-managed Auth metadata, including after demotion.
BEGIN;
CREATE OR REPLACE FUNCTION private.staff_metadata_v1() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT raw_app_meta_data FROM auth.users WHERE id = auth.uid()), '{}'::JSONB);
$$;
REVOKE ALL ON FUNCTION private.staff_metadata_v1() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.staff_metadata_v1() TO authenticated, service_role;
CREATE OR REPLACE FUNCTION camp_navigation.assert_admin() RETURNS VOID
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR private.staff_metadata_v1()->>'role' IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='ADMIN_REQUIRED';
  END IF;
END $$;

ALTER TABLE public.camp_roadblocks ADD COLUMN created_by_name TEXT NOT NULL DEFAULT 'Staff member',
  ADD COLUMN updated_by_name TEXT NOT NULL DEFAULT 'Staff member';
UPDATE public.camp_roadblocks r SET created_by_name = COALESCE(NULLIF(u.raw_user_meta_data->>'full_name',''),'Staff member') FROM auth.users u WHERE u.id=r.created_by;
UPDATE public.camp_roadblocks r SET updated_by_name = COALESCE(NULLIF(u.raw_user_meta_data->>'full_name',''),'Staff member') FROM auth.users u WHERE u.id=r.updated_by;

ALTER TABLE public.visitor_visits ADD COLUMN destination_place_id TEXT,
  ADD COLUMN navigation_release_id BIGINT REFERENCES camp_navigation.releases(id) ON DELETE SET NULL;
ALTER TABLE public.visitor_visits DROP CONSTRAINT visitor_visits_destination_check;
ALTER TABLE public.visitor_visits ADD CONSTRAINT visitor_visits_destination_check CHECK (
  status NOT IN ('active','checked_out') OR
  ((destination_facility_id IS NOT NULL OR destination_place_id IS NOT NULL) AND NULLIF(btrim(destination_name),'') IS NOT NULL));

CREATE OR REPLACE FUNCTION private.can_read_visitor_v1(p_visit UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.visitor_visits v WHERE v.id=p_visit AND v.retention_until>now() AND (
    private.staff_metadata_v1()->>'role' = 'admin'
    OR (v.activated_at IS NOT NULL AND private.staff_metadata_v1()->>'role' = 'gate_officer')
    OR (v.activated_at IS NOT NULL AND private.staff_metadata_v1()->>'role' = 'lobby_officer'
      AND COALESCE(private.staff_metadata_v1()->'facility_ids','[]'::JSONB) ? COALESCE(v.destination_place_id, 'legacy:'||v.destination_facility_id::TEXT))));
$$;
REVOKE ALL ON FUNCTION private.can_read_visitor_v1(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.can_read_visitor_v1(UUID) TO authenticated, service_role;

DROP POLICY visitor_visits_owner_select ON public.visitor_visits;
CREATE POLICY visitor_visits_owner_select ON public.visitor_visits FOR SELECT TO authenticated USING (
  anonymous_user_id=(SELECT auth.uid()) OR private.can_read_visitor_v1(id));
DROP POLICY visitor_media_owner_select ON public.visitor_media;
CREATE POLICY visitor_media_owner_select ON public.visitor_media FOR SELECT TO authenticated USING (
  deleted_at IS NULL AND retention_until>now() AND EXISTS(SELECT 1 FROM public.visitor_visits v
    WHERE v.id=visitor_visit_id AND (v.anonymous_user_id=(SELECT auth.uid()) OR private.can_read_visitor_v1(v.id))));
DROP POLICY visitor_verification_owner_select ON storage.objects;
CREATE POLICY visitor_verification_owner_select ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id='visitor-verification' AND EXISTS(SELECT 1 FROM public.visitor_media m JOIN public.visitor_visits v ON v.id=m.visitor_visit_id
    WHERE m.storage_path=name AND m.deleted_at IS NULL AND m.retention_until>now()
      AND (v.anonymous_user_id=(SELECT auth.uid()) OR private.can_read_visitor_v1(v.id))));

CREATE OR REPLACE FUNCTION public.record_visitor_profile_access_v1(p_visit_id UUID,p_action TEXT,p_media_kind TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT private.can_read_visitor_v1(p_visit_id) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='VISITOR_ACCESS_DENIED'; END IF;
  IF p_action NOT IN ('profile_opened','media_viewed','record_opened') OR (p_media_kind IS NOT NULL AND p_media_kind NOT IN ('id_front','id_back','current_photo')) THEN RAISE EXCEPTION 'INVALID_PROFILE_ACCESS_ACTION'; END IF;
  INSERT INTO public.visitor_profile_access_events(admin_user_id,visitor_visit_id,action,media_kind) VALUES(auth.uid(),p_visit_id,p_action,p_media_kind);
  RETURN jsonb_build_object('visit_id',p_visit_id,'action',p_action);
END $$;

CREATE FUNCTION public.staff_facilities_v1() RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF private.staff_metadata_v1()->>'role' IS DISTINCT FROM 'admin' AND COALESCE(auth.jwt()->>'role','')<>'service_role' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='ADMIN_REQUIRED'; END IF;
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name,id) FROM (
    SELECT DISTINCT ON (p->>'id') p->>'id' id,p->>'name' name FROM camp_navigation.map_versions v,
      LATERAL jsonb_array_elements(v.network->'places') p WHERE v.archived_at IS NULL AND p->>'access'='public'
      ORDER BY p->>'id',v.updated_at DESC,v.id
  ) directory),'[]'::JSONB);
END $$;

CREATE TABLE public.visitor_arrivals (
  visit_id UUID PRIMARY KEY REFERENCES public.visitor_visits(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE public.visitor_arrival_reads (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  visit_id UUID NOT NULL REFERENCES public.visitor_arrivals(visit_id) ON DELETE CASCADE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(user_id,visit_id)
);
ALTER TABLE public.visitor_arrivals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_arrival_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY visitor_arrivals_staff_read ON public.visitor_arrivals FOR SELECT TO authenticated USING (
  private.staff_metadata_v1()->>'role' IN ('admin','lobby_officer') AND private.can_read_visitor_v1(visit_id));
CREATE POLICY visitor_arrival_reads_owner ON public.visitor_arrival_reads FOR SELECT TO authenticated USING (user_id=(SELECT auth.uid()));
REVOKE ALL ON public.visitor_arrivals,public.visitor_arrival_reads FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.visitor_arrivals,public.visitor_arrival_reads TO authenticated;
GRANT ALL ON public.visitor_arrivals,public.visitor_arrival_reads TO service_role;
CREATE INDEX visitor_arrivals_created_idx ON public.visitor_arrivals(created_at DESC,visit_id DESC);

CREATE FUNCTION private.record_visitor_arrival_v1() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.status='active' AND NEW.activated_at IS NOT NULL THEN
    INSERT INTO public.visitor_arrivals(visit_id,created_at) VALUES(NEW.id,NEW.activated_at) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.record_visitor_arrival_v1() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER record_visitor_arrival AFTER INSERT OR UPDATE OF status ON public.visitor_visits FOR EACH ROW EXECUTE FUNCTION private.record_visitor_arrival_v1();
INSERT INTO public.visitor_arrivals(visit_id,created_at) SELECT id,activated_at FROM public.visitor_visits WHERE activated_at IS NOT NULL AND retention_until>now() ON CONFLICT DO NOTHING;

CREATE FUNCTION public.staff_visitor_inbox_v1(p_before TIMESTAMPTZ DEFAULT NULL,p_before_id UUID DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result JSONB; unread BIGINT;
BEGIN
  IF COALESCE(private.staff_metadata_v1()->>'role','') NOT IN ('admin','lobby_officer') OR auth.uid() IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='VISITORS_ACCESS_DENIED'; END IF;
  SELECT count(*) INTO unread FROM public.visitor_arrivals a WHERE private.can_read_visitor_v1(a.visit_id)
    AND NOT EXISTS(SELECT 1 FROM public.visitor_arrival_reads r WHERE r.visit_id=a.visit_id AND r.user_id=auth.uid());
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id',v.id,'name',v.full_name,'purpose',v.purpose,'createdAt',a.created_at,
    'unread',NOT EXISTS(SELECT 1 FROM public.visitor_arrival_reads r WHERE r.visit_id=v.id AND r.user_id=auth.uid())) ORDER BY a.created_at DESC,a.visit_id DESC),'[]'::JSONB)
  INTO result FROM (SELECT * FROM public.visitor_arrivals a WHERE private.can_read_visitor_v1(a.visit_id)
    AND (p_before IS NULL OR (a.created_at,a.visit_id)<(p_before,COALESCE(p_before_id,'ffffffff-ffff-ffff-ffff-ffffffffffff'::UUID)))
    ORDER BY a.created_at DESC,a.visit_id DESC LIMIT 51) a JOIN public.visitor_visits v ON v.id=a.visit_id;
  RETURN jsonb_build_object('items',result,'unreadCount',unread);
END $$;
CREATE FUNCTION public.mark_visitor_arrival_read_v1(p_visit_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF COALESCE(private.staff_metadata_v1()->>'role','') NOT IN ('admin','lobby_officer') OR auth.uid() IS NULL OR NOT private.can_read_visitor_v1(p_visit_id) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='VISITORS_ACCESS_DENIED'; END IF;
  INSERT INTO public.visitor_arrival_reads(user_id,visit_id) VALUES(auth.uid(),p_visit_id) ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.staff_facilities_v1(),public.staff_visitor_inbox_v1(TIMESTAMPTZ,UUID),public.mark_visitor_arrival_read_v1(UUID) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.staff_facilities_v1() TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.staff_visitor_inbox_v1(TIMESTAMPTZ,UUID),public.mark_visitor_arrival_read_v1(UUID) TO authenticated;

DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.visitor_arrivals;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION private.campnavi_active_safety(
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION
)
RETURNS TABLE (
  map_canvas_id UUID,
  map_version BIGINT,
  is_within_geofence BOOLEAN,
  is_in_restricted_zone BOOLEAN,
  zone_id TEXT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH active_release AS (SELECT id,network FROM camp_navigation.releases WHERE active LIMIT 1), active_canvas AS (
    SELECT
      c.id,
      c.version,
      c.south_west_lat,
      c.south_west_lng,
      c.north_east_lat,
      c.north_east_lng
    FROM public.map_canvases AS c
    WHERE c.is_active
      AND c.status = 'published'
    ORDER BY c.version DESC
    LIMIT 1
  ), point AS (
    SELECT extensions.ST_SetSRID(
      extensions.ST_MakePoint(p_lng, p_lat),
      4326
    ) AS geom
  )
  SELECT NULL::UUID, r.id,
    extensions.ST_Covers(extensions.ST_GeomFromText('POLYGON((121.050085 14.609657,121.054872 14.610760,121.056697 14.606704,121.052081 14.604571,121.050085 14.609657))',4326),point.geom),
    EXISTS(SELECT 1 FROM jsonb_array_elements(COALESCE(r.network->'restrictedAreas','[]'::JSONB)) z WHERE extensions.ST_Covers(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(jsonb_build_object('type','Polygon','coordinates',jsonb_build_array(z->'coordinates'))::TEXT),4326),point.geom)),
    (SELECT z->>'id' FROM jsonb_array_elements(COALESCE(r.network->'restrictedAreas','[]'::JSONB)) z WHERE extensions.ST_Covers(extensions.ST_SetSRID(extensions.ST_GeomFromGeoJSON(jsonb_build_object('type','Polygon','coordinates',jsonb_build_array(z->'coordinates'))::TEXT),4326),point.geom) ORDER BY z->>'id' LIMIT 1)
  FROM active_release r CROSS JOIN point
  UNION ALL
  SELECT
    active_canvas.id,
    active_canvas.version,
    extensions.ST_Covers(
      extensions.ST_MakeEnvelope(
        active_canvas.south_west_lng,
        active_canvas.south_west_lat,
        active_canvas.north_east_lng,
        active_canvas.north_east_lat,
        4326
      ),
      point.geom
    ),
    EXISTS (
      SELECT 1
      FROM public.restricted_zones AS zone
      WHERE zone.canvas_id = active_canvas.id
        AND zone.is_active
        AND extensions.ST_Covers(zone.geom, point.geom)
    ),
    (
      SELECT zone.id::TEXT
      FROM public.restricted_zones AS zone
      WHERE zone.canvas_id = active_canvas.id
        AND zone.is_active
        AND extensions.ST_Covers(zone.geom, point.geom)
      ORDER BY zone.id
      LIMIT 1
    )
  FROM active_canvas
  CROSS JOIN point WHERE NOT EXISTS(SELECT 1 FROM active_release);
$$;

-- One transaction owns QR consumption, verified media, visit activation and arrival delivery.
CREATE FUNCTION public.activate_visitor_navigation_v1(p_visit_id UUID,p_place_id TEXT,p_lat DOUBLE PRECISION,p_lng DOUBLE PRECISION,p_full_name TEXT,p_purpose TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.visitor_visits; r camp_navigation.releases; q public.live_qr_challenges; g public.gates;
  place JSONB; safety RECORD; sid TEXT; actor UUID := auth.uid();
BEGIN
  IF actor IS NULL OR COALESCE(auth.jwt()->>'is_anonymous','false')<>'true'
    OR COALESCE(private.staff_metadata_v1()->>'role','civilian')<>'civilian' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='ANONYMOUS_VISITOR_REQUIRED'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::TEXT,0));
  SELECT * INTO v FROM public.visitor_visits WHERE id=p_visit_id AND anonymous_user_id=actor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='VISITOR_VISIT_OWNER_REQUIRED'; END IF;
  IF v.status='active' THEN
    IF NOT EXISTS(SELECT 1 FROM public.active_sessions WHERE session_id=v.session_id AND status='active' AND expires_at>now()) THEN RAISE EXCEPTION 'VISIT_ENDED'; END IF;
    SELECT * INTO safety FROM public.active_sessions WHERE session_id=v.session_id;
    RETURN jsonb_build_object('visitorVisitId',v.id,'sessionId',v.session_id,'userId',actor,'userName',v.full_name,'destinationKey',v.destination_place_id,'destinationName',v.destination_name,'gateCode',v.gate_code,
      'safety',jsonb_build_object('is_within_geofence',safety.is_geofenced,'is_in_restricted_zone',safety.is_in_restricted_zone,'zone_id',safety.current_zone_id,'map_canvas_id','navigation:'||v.navigation_release_id::TEXT,'map_version',v.navigation_release_id));
  END IF;
  v.full_name := btrim(p_full_name); v.purpose := btrim(p_purpose);
  IF v.status NOT IN ('capturing_media','ready_for_review','submitted') OR v.draft_expires_at<=now()
    OR length(btrim(COALESCE(v.full_name,''))) NOT BETWEEN 2 AND 80 OR length(btrim(COALESCE(v.purpose,''))) NOT BETWEEN 5 AND 500
    OR v.terms_accepted_at IS NULL OR v.privacy_notice_acknowledged_at IS NULL OR NOT private.campnavi_visitor_media_complete(v.id) THEN RAISE EXCEPTION 'VISITOR_VISIT_INCOMPLETE'; END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR NOT(p_lat BETWEEN -90 AND 90) OR NOT(p_lng BETWEEN -180 AND 180) THEN RAISE EXCEPTION 'INVALID_LOCATION'; END IF;
  SELECT * INTO r FROM camp_navigation.releases WHERE active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NO_PUBLISHED_VISITOR_MAP'; END IF;
  SELECT p INTO place FROM jsonb_array_elements(camp_navigation.public_network(r.network)->'places') p
    WHERE p->>'id'=p_place_id AND EXISTS(SELECT 1 FROM jsonb_array_elements(camp_navigation.public_network(r.network)->'entrances') e WHERE e->>'placeId'=p->>'id' AND (e->>'approved')::BOOLEAN);
  IF place IS NULL THEN RAISE EXCEPTION 'INVALID_VISITOR_DESTINATION'; END IF;
  SELECT * INTO q FROM public.live_qr_challenges WHERE token_id=v.qr_token_id FOR UPDATE;
  IF NOT FOUND OR q.consumed_at IS NOT NULL OR q.expires_at<=now() OR q.gate_code<>v.gate_code THEN RAISE EXCEPTION 'QR_TOKEN_EXPIRED_OR_USED'; END IF;
  SELECT * INTO g FROM public.gates WHERE code=v.gate_code;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVALID_GATE_CODE'; END IF;
  IF EXISTS(SELECT 1 FROM public.active_sessions WHERE user_id=actor::TEXT AND status='active') THEN RAISE EXCEPTION 'DUPLICATE_ACTIVE_SESSION'; END IF;
  SELECT * INTO safety FROM private.campnavi_active_safety(p_lat,p_lng);
  sid := 'live_'||gen_random_uuid()::TEXT;
  INSERT INTO public.active_sessions(session_id,user_id,user_name,user_type,gate_id,gate_code,current_latitude,current_longitude,
    is_geofenced,is_in_restricted_zone,current_zone_id,status,last_location_at,expires_at,visitor_visit_id,map_version)
  VALUES(sid,actor::TEXT,v.full_name,'civilian',g.id,g.code,p_lat,p_lng,safety.is_within_geofence,safety.is_in_restricted_zone,safety.zone_id,'active',now(),now()+INTERVAL '8 hours',v.id,r.id);
  UPDATE public.live_qr_challenges SET consumed_at=now(),consumed_by=actor::TEXT WHERE token_id=q.token_id;
  UPDATE public.visitor_visits SET full_name=v.full_name,purpose=v.purpose,status='active',session_id=sid,destination_place_id=p_place_id,destination_name=place->>'name',
    navigation_release_id=r.id,submitted_at=COALESCE(submitted_at,now()),activated_at=now(),updated_at=now(),media_retention_until=now()+INTERVAL '24 hours' WHERE id=v.id;
  INSERT INTO public.location_logs(id,session_id,latitude,longitude,is_within_geofence,is_in_restricted_zone,zone_id,map_version)
    VALUES('loc_'||gen_random_uuid()::TEXT,sid,p_lat,p_lng,safety.is_within_geofence,safety.is_in_restricted_zone,safety.zone_id,r.id);
  RETURN jsonb_build_object('visitorVisitId',v.id,'sessionId',sid,'userId',actor,'userName',v.full_name,'destinationKey',p_place_id,'destinationName',place->>'name','gateCode',g.code,'networkId',r.id,
    'safety',jsonb_build_object('is_within_geofence',safety.is_within_geofence,'is_in_restricted_zone',safety.is_in_restricted_zone,'zone_id',safety.zone_id,'map_canvas_id','navigation:'||r.id::TEXT,'map_version',r.id));
END $$;
REVOKE ALL ON FUNCTION public.activate_visitor_navigation_v1(UUID,TEXT,DOUBLE PRECISION,DOUBLE PRECISION,TEXT,TEXT) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.activate_visitor_navigation_v1(UUID,TEXT,DOUBLE PRECISION,DOUBLE PRECISION,TEXT,TEXT) TO authenticated;

COMMIT;
