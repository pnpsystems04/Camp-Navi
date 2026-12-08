import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  hardeningMigration,
  OWNER,
  OTHER,
  prelaunchSchema,
  productionFunction,
  seedVisit,
  VISIT,
} from "../fixtures/prelaunchDatabase";

import {
  parseVisitorSosDispatchResult,
  summarizeSosDispatch,
  type VisitorSosDispatchResult,
} from "../../src/lib/visitorSos";
const migration = readFileSync(
  new URL(
    "../../supabase/migrations/20261109053002_staff_roles_and_visitor_arrivals.sql",
    import.meta.url,
  ),
  "utf8",
);
const lifecycleMigration = readFileSync(
  new URL(
    "../../supabase/migrations/20261111090000_visitor_visit_lifecycle_consistency.sql",
    import.meta.url,
  ),
  "utf8",
);
const sosMigration = readFileSync(new URL("../../supabase/migrations/20261111100000_visitor_sos_notifications.sql", import.meta.url), "utf8");
const targetedSosMigration = readFileSync(new URL("../../supabase/migrations/20261202100000_targeted_four_unit_visitor_sos.sql", import.meta.url), "utf8");
const truthfulSosMigration = readFileSync(new URL("../../supabase/migrations/20261207120000_truthful_sos_dispatch_coverage.sql", import.meta.url), "utf8");
const arrivalDestinationMigration = readFileSync(new URL("../../supabase/migrations/20261111110000_staff_arrival_destination.sql", import.meta.url), "utf8");
const expectedVisitorsMigration = readFileSync(new URL("../../supabase/migrations/20261113090524_lobby_expected_visitors.sql", import.meta.url), "utf8");
const editorAndArrivalsMigration = readFileSync(new URL("../../supabase/migrations/20261122190000_editor_role_and_officer_arrivals.sql", import.meta.url), "utf8");
interface ArrivalInbox {
  items: Array<{ id: string; name: string; purpose: string; destinationName: string | null; destinationId: string | null; createdAt: string; unread: boolean }>;
  unreadCount: number;
  expectedCount?: number;
}
const LOBBY = "60000000-0000-4000-8000-000000000001",
  UNRELATED = "60000000-0000-4000-8000-000000000002",
  GATE = "60000000-0000-4000-8000-000000000003";
test("staff SQL enforces assigned facilities, protected media, atomic admission and durable arrivals", async (t) => {
  const db = new PGlite();
  try {
    await db.exec(prelaunchSchema());
    await db.exec(
      productionFunction(
        "20260826010109_cycle_8_two_app_roles.sql",
        "private.campnavi_is_session_actor",
      ),
    );
    await db.exec(
      productionFunction(
        "20260820100000_cycle_6_live_operations_privacy.sql",
        "public.check_out_live_session_v1",
      ),
    );
    await db.exec(hardeningMigration);
    await db.exec(`
      CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb,raw_user_meta_data jsonb,deleted_at timestamptz,banned_until timestamptz);
      CREATE SCHEMA camp_navigation;
      CREATE TABLE camp_navigation.releases(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,network jsonb,active boolean);
      CREATE TABLE camp_navigation.map_versions(id uuid,network jsonb,updated_at timestamptz,archived_at timestamptz);
      CREATE FUNCTION public.fixture_map_edit() RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN PERFORM camp_navigation.assert_admin(); END $$;
      CREATE FUNCTION camp_navigation.public_network(jsonb) RETURNS jsonb LANGUAGE sql AS $$SELECT $1$$;
      CREATE TABLE public.camp_roadblocks(id text,created_by uuid,updated_by uuid);
      CREATE TABLE public.restricted_zones(id text,canvas_id uuid,is_active boolean,geom jsonb);
      CREATE FUNCTION extensions.ST_GeomFromText(text,integer) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;
      CREATE FUNCTION extensions.ST_GeomFromGeoJSON(text) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;
      CREATE FUNCTION extensions.ST_MakeEnvelope(float,float,float,float,integer) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;
      CREATE FUNCTION extensions.ST_Covers(jsonb,jsonb) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
      DROP FUNCTION private.campnavi_active_safety(float,float);
      ALTER TABLE public.visitor_visits ADD CONSTRAINT visitor_visits_destination_check CHECK(true);
      ALTER TABLE public.visitor_profile_access_events ADD COLUMN admin_user_id uuid,ADD COLUMN visitor_visit_id uuid,ADD COLUMN action text,ADD COLUMN media_kind text;
      ALTER TABLE public.visitor_profile_access_events ALTER COLUMN id SET NOT NULL,ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY;
      ALTER TABLE public.visitor_media ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON public.visitor_media TO authenticated;
      DROP POLICY fixture_visit_owner ON public.visitor_visits;
      CREATE POLICY visitor_visits_owner_select ON public.visitor_visits FOR SELECT TO authenticated USING(false);
      CREATE POLICY visitor_media_owner_select ON public.visitor_media FOR SELECT TO authenticated USING(false);
      DROP POLICY fixture_storage_owner_read ON storage.objects;
      CREATE POLICY visitor_verification_owner_select ON storage.objects FOR SELECT TO authenticated USING(false);
      ALTER TABLE public.active_sessions ALTER COLUMN created_at SET DEFAULT now(),ALTER COLUMN last_active SET DEFAULT now();
    `);
    await db.exec(migration);
    await db.exec(lifecycleMigration);
    await db.exec(sosMigration);
    await db.exec(targetedSosMigration);
    await db.exec(truthfulSosMigration);
    await db.exec(arrivalDestinationMigration);
    await db.exec(expectedVisitorsMigration);
    await db.query(
      'INSERT INTO auth.users(id,raw_app_meta_data,raw_user_meta_data) VALUES($1,\'{}\',\'{}\'),($2,\'{"role":"admin"}\',\'{}\'),($3,\'{"role":"lobby_officer","facility_ids":["hospital"]}\',\'{}\'),($4,\'{"role":"lobby_officer","facility_ids":["office"]}\',\'{}\'),($5,\'{"role":"gate_officer"}\',\'{}\')',
      [OWNER, OTHER, LOBBY, UNRELATED, GATE],
    );
    await db.exec(seedVisit());
    for (const kind of ["id_front", "id_back", "current_photo"]) {
      const path = `${OWNER}/${VISIT}/${kind}.jpg`;
      await db.query(
        'INSERT INTO storage.objects(bucket_id,name,metadata) VALUES(\'visitor-verification\',$1,\'{"mimetype":"image/jpeg","size":100}\')',
        [path],
      );
      await db.query(
        "INSERT INTO public.visitor_media(visitor_visit_id,kind,storage_path,mime_type,byte_size,retention_until) VALUES($1,$2,$3,'image/jpeg',100,now()+interval '24 hours')",
        [VISIT, kind, path],
      );
    }
    async function asUser(id: string, claimedRole = "civilian") {
      await db.exec("RESET ROLE");
      await db.query("SELECT set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({
          sub: id,
          role: "authenticated",
          is_anonymous: id === OWNER,
          app_metadata: { role: claimedRole },
        }),
      ]);
      await db.exec("SET ROLE authenticated");
    }
    const activate = () =>
      db.query<{ value: { sessionId: string; visitorVisitId: string } }>(
        "SELECT public.activate_visitor_navigation_v1($1,'hospital',14.608,121.053,'Test Visitor','Submit documents') value",
        [VISIT],
      );
    await t.test(
      "no publication or invalid destination leaves no active session or notification",
      async () => {
        await asUser(OWNER);
        await assert.rejects(activate(), /NO_PUBLISHED_VISITOR_MAP/);
        await db.exec("RESET ROLE");
        assert.equal(
          (await db.query("SELECT * FROM public.active_sessions")).rows.length,
          0,
        );
        assert.equal(
          (await db.query("SELECT * FROM public.visitor_arrivals")).rows.length,
          0,
        );
        await db.query(
          "INSERT INTO camp_navigation.releases(network,active) VALUES($1,true)",
          [
            JSON.stringify({
              places: [
                { id: "hospital", name: "Test Hospital", access: "public" },
              ],
              entrances: [{ placeId: "hospital", approved: true }],
              restrictedAreas: [],
            }),
          ],
        );
        await asUser(OWNER);
        await assert.rejects(
          db.query(
            "SELECT public.activate_visitor_navigation_v1($1,'missing',14.608,121.053,'Visitor','Documents')",
            [VISIT],
          ),
          /INVALID_VISITOR_DESTINATION/,
        );
      },
    );
    let sessionId = "";
    await t.test(
      "activation retry reuses one GPS session and one durable arrival",
      async () => {
        await asUser(OWNER);
        const first = (await activate()).rows[0].value;
        const second = (await activate()).rows[0].value;
        assert.equal(first.visitorVisitId, VISIT);
        assert.equal(first.sessionId, second.sessionId);
        sessionId = first.sessionId;
        await db.exec("RESET ROLE");
        assert.equal(
          (await db.query("SELECT * FROM public.active_sessions")).rows.length,
          1,
        );
        assert.equal(
          (await db.query("SELECT * FROM public.visitor_arrivals")).rows.length,
          1,
        );
        const checkinAlerts = (
          await db.query<{ session_id: string; kind: string; status: string }>(
            "SELECT session_id, kind, status FROM public.alerts WHERE session_id = $1",
            [sessionId],
          )
        ).rows;
        assert.deepEqual(checkinAlerts, [
          { session_id: sessionId, kind: "checkin", status: "open" },
        ]);
      },
    );
    await t.test("SOS routes separately to Health Service, destination facility, nearest facilities, and gate officers", async () => {
      const secondLobby = "60000000-0000-4000-8000-000000000004";
      const thirdLobby = "60000000-0000-4000-8000-000000000005";
      const bannedLobby = "60000000-0000-4000-8000-000000000006";
      const destinationLobby = "60000000-0000-4000-8000-000000000008";
      await db.exec("RESET ROLE");
      await db.query(`INSERT INTO auth.users(id,raw_app_meta_data,banned_until) VALUES
        ($1,'{"role":"lobby_officer","facility_ids":["near","near2"]}',NULL),
        ($2,'{"role":"lobby_officer","facility_ids":["near2"]}',NULL),
        ($3,'{"role":"lobby_officer","facility_ids":["hospital"]}',now()+interval '1 day'),
        ($4,'{"role":"lobby_officer","facility_ids":["itms_dest"]}',NULL)`,
        [secondLobby, thirdLobby, bannedLobby, destinationLobby]);
      await db.query("UPDATE camp_navigation.releases SET network=jsonb_set(network,'{places}',$1::jsonb) WHERE active", [JSON.stringify([
        { id: "hospital", name: "Test Hospital", access: "public", point: [121.053, 14.608] },
        { id: "near", name: "PNP Grandstand", access: "public", point: [121.0531, 14.608] },
        { id: "near2", name: "Finance Building", access: "public", point: [121.0532, 14.608] },
        { id: "itms_dest", name: "ITMS Headquarters", access: "public", point: [121.057, 14.608] },
        { id: "office", name: "Far Office", access: "public", point: [121.058, 14.608] },
      ])]);
      await db.query(
        "UPDATE public.visitor_visits SET destination_place_id='itms_dest', destination_name='ITMS Headquarters' WHERE id=$1",
        [VISIT],
      );
      await db.query("UPDATE public.active_sessions SET current_latitude=14.608,current_longitude=121.0531,last_location_at=now() WHERE session_id=$1", [sessionId]);
      const send = async () => (await db.query<{ value: unknown }>("SELECT public.send_visitor_sos_v1($1) value", [VISIT])).rows[0].value;
      const inbox = async (history: boolean) => (await db.query<{ value: Array<{ id: string; latitude: number | null; acknowledgedAt: string | null; destinationName: string | null; nearestFacilityName: string | null }> }>(
        "SELECT public.list_visitor_sos_v1($1) value", [history],
      )).rows[0].value;
      const ack = (id: string) => db.query("SELECT public.acknowledge_visitor_sos_v1($1)", [id]);
      await asUser(UNRELATED, "lobby_officer");
      await assert.rejects(() => send(), /ACTIVE_VISIT_REQUIRED/);
      await asUser(OWNER, "admin");
      const firstSend = parseVisitorSosDispatchResult(await send());
      const id = firstSend.id;
      assert.equal(firstSend.destinationName, "ITMS Headquarters");
      assert.equal(firstSend.nearestFacilityName, "PNP Grandstand");
      assert.equal(firstSend.deduplicated, false);
      assert.equal(firstSend.totalRecipients, 5);
      assert.deepEqual(firstSend.groups.map(g => [g.kind, g.status, g.recipientCount, g.reason]), [
        ["health_service", "queued", 1, null],
        ["destination", "queued", 1, null],
        ["nearest", "queued", 3, null],
        ["gate", "queued", 1, null],
      ]);
      assert.equal(summarizeSosDispatch(firstSend).coveredCount, 4);
      const repeatSend = parseVisitorSosDispatchResult(await send());
      assert.equal(repeatSend.id, id);
      assert.equal(repeatSend.deduplicated, true);
      assert.deepEqual(repeatSend.groups, firstSend.groups);
      await assert.rejects(inbox(false), /STAFF_REQUIRED/);
      await db.exec("RESET ROLE");
      const deliveries = (await db.query<{ recipient_id: string }>(
        "SELECT recipient_id FROM public.visitor_sos_receipts WHERE sos_id=$1 ORDER BY recipient_id", [id],
      )).rows.map(row => row.recipient_id);
      assert.deepEqual(deliveries, [LOBBY, GATE, secondLobby, thirdLobby, destinationLobby]);
      await asUser(UNRELATED, "lobby_officer");
      assert.deepEqual(await inbox(false), []);
      assert.equal((await db.query("SELECT sos_id FROM public.visitor_sos_receipts")).rows.length, 0);
      await assert.rejects(ack(id), /SOS_ACCESS_DENIED/);
      await asUser(GATE, "gate_officer");
      const gateAlert = (await inbox(false))[0];
      assert.equal(gateAlert.latitude, 14.608);
      assert.equal(gateAlert.destinationName, "ITMS Headquarters");
      assert.equal(gateAlert.nearestFacilityName, "PNP Grandstand");
      assert.deepEqual(await inbox(true), []);
      await ack(id);
      const history = await inbox(true);
      assert.equal(history[0].id, id);
      assert.ok(history[0].acknowledgedAt);
      await ack(id);
      assert.deepEqual(await inbox(true), history);
      assert.deepEqual(await inbox(false), []);
      await asUser(LOBBY, "lobby_officer");
      assert.equal((await inbox(false))[0].id, id);
      assert.deepEqual(await inbox(true), []);
      await asUser(destinationLobby, "lobby_officer");
      assert.equal((await inbox(false))[0].id, id);
      await asUser(OTHER, "admin");
      assert.equal((await inbox(true))[0].id, id);
      await db.exec("RESET ROLE");
      await db.query("UPDATE private.visitor_sos SET created_at=now()-interval '31 seconds' WHERE id=$1", [id]);
      await db.query("UPDATE public.active_sessions SET last_location_at=now()-interval '3 minutes' WHERE session_id=$1", [sessionId]);
      await asUser(OWNER);
      const staleSend = parseVisitorSosDispatchResult(await send());
      assert.equal(staleSend.deduplicated, false);
      assert.equal(staleSend.totalRecipients, 3);
      assert.deepEqual(staleSend.groups.map(g => [g.kind, g.status, g.recipientCount, g.reason]), [
        ["health_service", "queued", 1, null],
        ["destination", "queued", 1, null],
        ["nearest", "skipped", 0, "stale_gps"],
        ["gate", "queued", 1, null],
      ]);
      const staleSummary = summarizeSosDispatch(staleSend);
      assert.equal(staleSummary.coveredCount, 3);
      assert.match(staleSummary.summaryText, /SOS queued for 3 of 4 response groups\./);
      assert.match(staleSummary.summaryText, /GPS location is outdated/);
      await db.exec("RESET ROLE");
      const fallback = (await db.query<{ recipient_id: string }>("SELECT recipient_id FROM public.visitor_sos_receipts WHERE sos_id=$1 ORDER BY recipient_id", [staleSend.id])).rows.map(r => r.recipient_id);
      assert.deepEqual(fallback, [LOBBY, GATE, destinationLobby]);
      await asUser(GATE, "gate_officer");
      const staleAlert = (await inbox(false))[0];
      assert.equal(staleAlert.latitude, null);
      assert.equal(staleAlert.nearestFacilityName, null);
      assert.equal(staleAlert.destinationName, "ITMS Headquarters");
      await db.exec("RESET ROLE");
      await db.query(
        "UPDATE public.visitor_visits SET destination_place_id='hospital', destination_name='Test Hospital' WHERE id=$1",
        [VISIT],
      );
    });
    await t.test(
      "completed arrivals reach the assigned lobby and admin with registration summaries and independent read status",
      async () => {
        const loadInbox = async () => (await db.query<{ value: ArrivalInbox }>(
          "SELECT public.staff_visitor_inbox_v1() value",
        )).rows[0].value;
        await asUser(LOBBY, "lobby_officer");
        const inbox = await loadInbox();
        assert.equal(inbox.unreadCount, 1);
        assert.equal(inbox.expectedCount, 1);
        assert.equal(inbox.items.length, 1);
        const arrival = inbox.items[0];
        assert.deepEqual(arrival, {
          id: VISIT,
          name: "Test Visitor",
          purpose: "Submit documents",
          destinationName: "Test Hospital",
          destinationId: "hospital",
          createdAt: arrival.createdAt,
          unread: true,
        });
        assert.ok(Number.isFinite(Date.parse(arrival.createdAt)));
        assert.equal(
          (await db.query("SELECT * FROM storage.objects")).rows.length,
          3,
        );
        await db.query(
          "SELECT public.record_visitor_profile_access_v1($1,'profile_opened')",
          [VISIT],
        );
        await db.query("SELECT public.mark_visitor_arrival_read_v1($1)", [
          VISIT,
        ]);
        assert.deepEqual(await loadInbox(), {
          items: [{ ...arrival, unread: false }],
          unreadCount: 0,
          expectedCount: 1,
        });
        await asUser(OTHER, "admin");
        assert.deepEqual(await loadInbox(), { items: [arrival], unreadCount: 1 });
        await asUser(UNRELATED, "lobby_officer");
        assert.deepEqual(await loadInbox(), { items: [], unreadCount: 0, expectedCount: 0 });
        assert.equal((await db.query("SELECT * FROM public.visitor_arrivals")).rows.length, 0);
        assert.equal(
          (await db.query("SELECT * FROM public.visitor_visits")).rows.length,
          0,
        );
        assert.equal(
          (await db.query("SELECT * FROM public.visitor_media")).rows.length,
          0,
        );
        assert.equal(
          (await db.query("SELECT * FROM storage.objects")).rows.length,
          0,
        );
        await assert.rejects(
          db.query(
            "SELECT public.record_visitor_profile_access_v1($1,'profile_opened')",
            [VISIT],
          ),
          /VISITOR_ACCESS_DENIED/,
        );
        await assert.rejects(
          db.query("SELECT public.mark_visitor_arrival_read_v1($1)", [VISIT]),
          /VISITORS_ACCESS_DENIED/,
        );
      },
    );
    await t.test(
      "gate officers can inspect GPS visitor profiles but cannot access lobby inbox or map editing",
      async () => {
        await asUser(GATE, "gate_officer");
        assert.equal(
          (await db.query("SELECT * FROM public.visitor_visits")).rows.length,
          1,
        );
        await db.query(
          "SELECT public.record_visitor_profile_access_v1($1,'profile_opened')",
          [VISIT],
        );
        await assert.rejects(
          db.query("SELECT public.staff_visitor_inbox_v1()"),
          /VISITORS_ACCESS_DENIED/,
        );
        await assert.rejects(
          db.query("SELECT public.fixture_map_edit()"),
          /ADMIN_REQUIRED/,
        );
      },
    );
    await t.test(
      "role revocation takes effect even with stale admin or lobby JWT metadata",
      async () => {
        await db.exec("RESET ROLE");
        await db.query(
          'UPDATE auth.users SET raw_app_meta_data=\'{"role":"gate_officer"}\' WHERE id=$1',
          [OTHER],
        );
        await asUser(OTHER, "admin");
        await assert.rejects(
          db.query("SELECT public.staff_facilities_v1()"),
          /ADMIN_REQUIRED/,
        );
        await db.exec("RESET ROLE");
        await db.query(
          "UPDATE auth.users SET raw_app_meta_data='{}' WHERE id=$1",
          [LOBBY],
        );
        await asUser(LOBBY, "lobby_officer");
        assert.equal(
          (await db.query("SELECT * FROM storage.objects")).rows.length,
          0,
        );
        await assert.rejects(
          db.query("SELECT public.staff_visitor_inbox_v1()"),
          /VISITORS_ACCESS_DENIED/,
        );
        assert.ok(sessionId);
        await db.exec("RESET ROLE");
        await db.query("UPDATE auth.users SET raw_app_meta_data=$2::jsonb WHERE id=$1",
          [LOBBY, JSON.stringify({ role: "lobby_officer", facility_ids: ["hospital"] })]);
      },
    );
    await t.test(
      "closing a visit synchronizes active_sessions and visitor_visits, clears coordinates, and records one exit alert",
      async () => {
        await asUser(OWNER);
        await db.query(
          "SELECT public.close_visitor_visit_v1($1,$2,'client_exit')",
          [VISIT, sessionId],
        );
        await db.query(
          "SELECT public.check_out_live_session_v1($1,$2,'client_exit')",
          [sessionId, OWNER],
        );
        await db.exec("RESET ROLE");
        const sessionRow = (
          await db.query<{
            status: string;
            current_latitude: number | null;
            current_longitude: number | null;
            ended_reason: string | null;
          }>(
            "SELECT status, current_latitude, current_longitude, ended_reason FROM public.active_sessions WHERE session_id = $1",
            [sessionId],
          )
        ).rows[0];
        assert.deepEqual(sessionRow, {
          status: "checked_out",
          current_latitude: null,
          current_longitude: null,
          ended_reason: "client_exit",
        });
        const visitRow = (
          await db.query<{ status: string; ended: boolean }>(
            "SELECT status, checked_out_at IS NOT NULL AS ended FROM public.visitor_visits WHERE id = $1",
            [VISIT],
          )
        ).rows[0];
        assert.deepEqual(visitRow, { status: "checked_out", ended: true });
        const alertKinds = (
          await db.query<{ kind: string }>(
            "SELECT kind FROM public.alerts WHERE session_id = $1 ORDER BY created_at, kind",
            [sessionId],
          )
        ).rows.map((row) => row.kind);
        assert.deepEqual(alertKinds, ["checkin", "exit"]);
        await asUser(LOBBY, "lobby_officer");
        const { rows: [{ value }] } = await db.query<{ value: ArrivalInbox }>("SELECT public.staff_visitor_inbox_v1() value");
        assert.equal(value.expectedCount, 0);
        assert.equal(value.items[0]?.id, VISIT);
        await db.exec("RESET ROLE");
      },
    );
    await t.test(
      "editor and gate officer arrivals migration grants editor map access, gate officer arrivals inbox, and archived metadata blocks",
      async () => {
        const EDITOR = "60000000-0000-4000-8000-000000000007";
        await db.exec("RESET ROLE");
        await db.exec(editorAndArrivalsMigration);
        await db.query(
          'INSERT INTO auth.users(id,raw_app_meta_data,raw_user_meta_data) VALUES($1,\'{"role":"editor"}\',\'{}\')',
          [EDITOR],
        );

        await asUser(EDITOR, "editor");
        await db.query("SELECT public.fixture_map_edit()");
        const editorInbox = (await db.query<{ value: ArrivalInbox }>("SELECT public.staff_visitor_inbox_v1() value")).rows[0].value;
        assert.equal(editorInbox.items[0]?.id, VISIT);
        assert.equal("expectedCount" in editorInbox, false);
        await assert.rejects(db.query("SELECT public.staff_facilities_v1()"), /ADMIN_REQUIRED/);

        await asUser(GATE, "gate_officer");
        const gateInbox = (await db.query<{ value: ArrivalInbox }>("SELECT public.staff_visitor_inbox_v1() value")).rows[0].value;
        assert.equal(gateInbox.items[0]?.id, VISIT);
        assert.equal("expectedCount" in gateInbox, false);
        await assert.rejects(db.query("SELECT public.fixture_map_edit()"), /ADMIN_REQUIRED/);

        await asUser(OTHER, "admin");
        const adminInbox = (await db.query<{ value: ArrivalInbox }>("SELECT public.staff_visitor_inbox_v1() value")).rows[0].value;
        assert.equal("expectedCount" in adminInbox, false);

        await asUser(LOBBY, "lobby_officer");
        const lobbyInbox = (await db.query<{ value: ArrivalInbox }>("SELECT public.staff_visitor_inbox_v1() value")).rows[0].value;
        assert.equal(lobbyInbox.expectedCount, 0);

        await db.exec("RESET ROLE");
        await db.query(
          'UPDATE auth.users SET raw_app_meta_data=\'{"role":"editor","archived":true}\' WHERE id=$1',
          [EDITOR],
        );
        await asUser(EDITOR, "editor");
        await assert.rejects(db.query("SELECT public.fixture_map_edit()"), /ADMIN_REQUIRED/);
        await assert.rejects(db.query("SELECT public.staff_visitor_inbox_v1()"), /VISITORS_ACCESS_DENIED/);
        await db.exec("RESET ROLE");
      },
    );
  } finally {
    await db.close();
  }
});

test("SOS dispatch reports missing GPS, missing/archived responders, multi-group overlap, acknowledgement, and zero-recipient failure", async () => {
  const db = new PGlite();
  try {
    await db.exec(prelaunchSchema());
    await db.exec(productionFunction("20260826010109_cycle_8_two_app_roles.sql", "private.campnavi_is_session_actor"));
    await db.exec(productionFunction("20260820100000_cycle_6_live_operations_privacy.sql", "public.check_out_live_session_v1"));
    await db.exec(hardeningMigration);
    await db.exec(`
      CREATE TABLE auth.users(id uuid PRIMARY KEY,raw_app_meta_data jsonb,raw_user_meta_data jsonb,deleted_at timestamptz,banned_until timestamptz);
      CREATE SCHEMA camp_navigation;
      CREATE TABLE camp_navigation.releases(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,network jsonb,active boolean);
      CREATE TABLE camp_navigation.map_versions(id uuid,network jsonb,updated_at timestamptz,archived_at timestamptz);
      CREATE FUNCTION camp_navigation.public_network(jsonb) RETURNS jsonb LANGUAGE sql AS $$SELECT $1$$;
      CREATE TABLE public.camp_roadblocks(id text,created_by uuid,updated_by uuid);
      CREATE TABLE public.restricted_zones(id text,canvas_id uuid,is_active boolean,geom jsonb);
      CREATE FUNCTION extensions.ST_GeomFromText(text,integer) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;
      CREATE FUNCTION extensions.ST_GeomFromGeoJSON(text) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;
      CREATE FUNCTION extensions.ST_MakeEnvelope(float,float,float,float,integer) RETURNS jsonb LANGUAGE sql AS $$SELECT '{}'::jsonb$$;
      CREATE FUNCTION extensions.ST_Covers(jsonb,jsonb) RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
      DROP FUNCTION private.campnavi_active_safety(float,float);
      ALTER TABLE public.visitor_visits ADD CONSTRAINT visitor_visits_destination_check CHECK(true);
      ALTER TABLE public.visitor_profile_access_events ADD COLUMN admin_user_id uuid,ADD COLUMN visitor_visit_id uuid,ADD COLUMN action text,ADD COLUMN media_kind text;
      ALTER TABLE public.visitor_profile_access_events ALTER COLUMN id SET NOT NULL,ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY;
      ALTER TABLE public.visitor_media ENABLE ROW LEVEL SECURITY;
      GRANT SELECT ON public.visitor_media TO authenticated;
      DROP POLICY fixture_visit_owner ON public.visitor_visits;
      CREATE POLICY visitor_visits_owner_select ON public.visitor_visits FOR SELECT TO authenticated USING(false);
      CREATE POLICY visitor_media_owner_select ON public.visitor_media FOR SELECT TO authenticated USING(false);
      DROP POLICY fixture_storage_owner_read ON storage.objects;
      CREATE POLICY visitor_verification_owner_select ON storage.objects FOR SELECT TO authenticated USING(false);
      ALTER TABLE public.active_sessions ALTER COLUMN created_at SET DEFAULT now(),ALTER COLUMN last_active SET DEFAULT now();
    `);
    await db.exec(migration);
    await db.exec(lifecycleMigration);
    await db.exec(sosMigration);
    await db.exec(targetedSosMigration);
    await db.exec(truthfulSosMigration);
    await db.exec(seedVisit());
    await db.query("INSERT INTO auth.users(id,raw_app_meta_data,raw_user_meta_data) VALUES($1,'{}','{}')", [OWNER]);
    await db.query(
      "INSERT INTO camp_navigation.releases(network,active) VALUES($1::jsonb,true)",
      [JSON.stringify({
        places: [
          { id: "hospital", name: "PNP General Hospital", access: "public", point: [121.053, 14.608] },
          { id: "itms_dest", name: "ITMS Headquarters", access: "public", point: [121.057, 14.608] },
          { id: "near", name: "PNP Grandstand", access: "public", point: [121.0531, 14.608] },
        ],
      })],
    );
    await db.query(
      "INSERT INTO public.active_sessions(session_id,user_id,user_name,user_type,gate_id,gate_code,current_latitude,current_longitude,last_location_at,expires_at,visitor_visit_id,status) VALUES('sess_1',$1,'Visitor','civilian','gate_2','GATE_BONI_2',NULL,NULL,NULL,now()+interval '2 hours',$2,'active')",
      [OWNER, VISIT],
    );
    await db.query(
      "UPDATE public.visitor_visits SET status='active',session_id='sess_1',destination_place_id='itms_dest',destination_name='ITMS Headquarters',activated_at=now() WHERE id=$1",
      [VISIT],
    );

    const asVisitor = async () => {
      await db.exec("RESET ROLE");
      await db.query("SELECT set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({ sub: OWNER, role: "authenticated", is_anonymous: true, app_metadata: { role: "civilian" } }),
      ]);
      await db.exec("SET ROLE authenticated");
    };
    const asOfficer = async (id: string) => {
      await db.exec("RESET ROLE");
      await db.query("SELECT set_config('request.jwt.claims',$1,false)", [
        JSON.stringify({ sub: id, role: "authenticated", app_metadata: { role: "lobby_officer" } }),
      ]);
      await db.exec("SET ROLE authenticated");
    };
    const send = async (): Promise<VisitorSosDispatchResult> =>
      parseVisitorSosDispatchResult((await db.query<{ value: unknown }>("SELECT public.send_visitor_sos_v1($1) value", [VISIT])).rows[0].value);

    // 1. Zero eligible recipients (and archived officers must not count as eligible)
    const archivedGate = "70000000-0000-4000-8000-000000000001";
    await db.query(
      'INSERT INTO auth.users(id,raw_app_meta_data,raw_user_meta_data) VALUES($1,\'{"role":"gate_officer","archived":true}\',\'{}\')',
      [archivedGate],
    );
    await asVisitor();
    await assert.rejects(() => send(), /NO_SOS_RECIPIENTS/);
    await db.exec("RESET ROLE");
    assert.equal((await db.query("SELECT id FROM private.visitor_sos")).rows.length, 0);
    assert.equal((await db.query("SELECT sos_id FROM private.visitor_sos_groups")).rows.length, 0);

    // 2. Missing GPS + missing gate/hospital responders + multi-group single officer
    const multiOfficer = "70000000-0000-4000-8000-000000000002";
    await db.query(
      'INSERT INTO auth.users(id,raw_app_meta_data,raw_user_meta_data) VALUES($1,\'{"role":"lobby_officer","facility_ids":["hospital","itms_dest","near"]}\',\'{}\')',
      [multiOfficer],
    );
    await asVisitor();
    const missingGps = await send();
    assert.equal(missingGps.totalRecipients, 1);
    assert.deepEqual(missingGps.groups, [
      { kind: "health_service", status: "queued", recipientCount: 1, reason: null },
      { kind: "destination", status: "queued", recipientCount: 1, reason: null },
      { kind: "nearest", status: "skipped", recipientCount: 0, reason: "missing_gps" },
      { kind: "gate", status: "unavailable", recipientCount: 0, reason: "no_eligible_responders" },
    ]);
    await db.exec("RESET ROLE");
    const receipts = (await db.query<{ recipient_id: string; matched_groups: string[] }>(
      "SELECT recipient_id, matched_groups FROM public.visitor_sos_receipts WHERE sos_id=$1",
      [missingGps.id],
    )).rows;
    assert.deepEqual(receipts, [{ recipient_id: multiOfficer, matched_groups: ["destination", "health_service"] }]);

    // 3. Deduplicated repeat call after acknowledgement updates covered group statuses
    await asOfficer(multiOfficer);
    await db.query("SELECT public.acknowledge_visitor_sos_v1($1)", [missingGps.id]);
    await asVisitor();
    const afterAck = await send();
    assert.equal(afterAck.id, missingGps.id);
    assert.equal(afterAck.deduplicated, true);
    assert.deepEqual(afterAck.groups, [
      { kind: "health_service", status: "acknowledged", recipientCount: 1, reason: null },
      { kind: "destination", status: "acknowledged", recipientCount: 1, reason: null },
      { kind: "nearest", status: "skipped", recipientCount: 0, reason: "missing_gps" },
      { kind: "gate", status: "unavailable", recipientCount: 0, reason: "no_eligible_responders" },
    ]);

    // 4. Fresh GPS + missing destination + missing hospital + active gate officer
    await db.exec("RESET ROLE");
    await db.query("UPDATE private.visitor_sos SET created_at=now()-interval '31 seconds'");
    await db.query("UPDATE auth.users SET raw_app_meta_data='{\"role\":\"lobby_officer\",\"facility_ids\":[\"near\"]}' WHERE id=$1", [multiOfficer]);
    const activeGate = "70000000-0000-4000-8000-000000000003";
    await db.query('INSERT INTO auth.users(id,raw_app_meta_data,raw_user_meta_data) VALUES($1,\'{"role":"gate_officer"}\',\'{}\')', [activeGate]);
    await db.query("UPDATE public.visitor_visits SET destination_facility_id=10, destination_place_id=NULL, destination_name='Legacy Office' WHERE id=$1", [VISIT]);
    await db.query("UPDATE public.active_sessions SET current_latitude=14.608,current_longitude=121.0531,last_location_at=now() WHERE session_id='sess_1'");
    await asVisitor();
    const partialNoHospitalOrDest = await send();
    assert.equal(partialNoHospitalOrDest.totalRecipients, 2);
    assert.deepEqual(partialNoHospitalOrDest.groups, [
      { kind: "health_service", status: "unavailable", recipientCount: 0, reason: "no_eligible_responders" },
      { kind: "destination", status: "skipped", recipientCount: 0, reason: "no_destination" },
      { kind: "nearest", status: "queued", recipientCount: 1, reason: null },
      { kind: "gate", status: "queued", recipientCount: 1, reason: null },
    ]);
  } finally {
    await db.close();
  }
});
