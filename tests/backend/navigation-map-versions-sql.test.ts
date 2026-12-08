import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createCrameCampusNetwork } from "../../src/features/network/crameCampusNetwork";

const uidA = "a0000000-0000-4000-8000-000000000001";
const uidB = "a0000000-0000-4000-8000-000000000002";
const graph = { version: 1, name: "Original campus", entryNodeId: "gate", nodes: [{ id: "gate", point: [121.053, 14.608] }], edges: [], places: [], entrances: [] };
interface Version {
  id: string; name: string; revision: number; savedAt: string; network?: typeof graph;
  owner?: { id: string; name: string }; lastEditedBy?: { id: string; name: string } | null; access?: "owner" | "editor" | "viewer";
  archivedAt?: string | null;
  pendingRequests?: number;
  publication?: { networkId: string; revision: number; publishedAt: string; active: boolean } | null;
  summary?: { buildings: number; paths: number; entrances: number };
  preview?: { paths: number[][][]; buildings: number[][] };
}

test("named navigation versions preserve drafts, enforce ownership and reject stale saves in PostgreSQL", async (t) => {
  const db = new PGlite();
  try {
    // PostGIS geometry and field-review validation have their own integration tests.
    // These stand-ins prove that the version RPC still calls both existing validators.
    await db.exec(`
      CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
      CREATE SCHEMA auth; CREATE SCHEMA camp_navigation;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
        SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT NULLIF(auth.jwt()->>'sub', '')::uuid $$;
      CREATE FUNCTION camp_navigation.assert_admin() RETURNS void LANGUAGE plpgsql AS $$
      BEGIN
        IF auth.uid() IS NULL OR auth.jwt()#>>'{app_metadata,role}' IS DISTINCT FROM 'admin' THEN
          RAISE EXCEPTION 'ADMIN_REQUIRED';
        END IF;
      END $$;
      CREATE FUNCTION camp_navigation.assert_network(g jsonb) RETURNS void LANGUAGE plpgsql AS $$
      BEGIN
        IF g->>'version' IS DISTINCT FROM '1' OR g ? 'invalidGeometry' THEN RAISE EXCEPTION 'INVALID_NETWORK'; END IF;
      END $$;
      CREATE FUNCTION camp_navigation.assert_review(g jsonb) RETURNS void LANGUAGE plpgsql AS $$
      BEGIN
        IF g ? 'invalidReview' THEN RAISE EXCEPTION 'INVALID_REVIEW'; END IF;
      END $$;
      CREATE FUNCTION camp_navigation.public_network(g jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT g $$;
      CREATE FUNCTION public.get_navigation_network_v1(p_draft boolean DEFAULT false) RETURNS jsonb LANGUAGE sql AS $$ SELECT NULL::jsonb $$;
      REVOKE ALL ON FUNCTION public.get_navigation_network_v1(boolean) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION public.get_navigation_network_v1(boolean) TO anon, authenticated;
      CREATE TABLE camp_navigation.workspaces(
        owner_id uuid PRIMARY KEY REFERENCES auth.users(id), network jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE camp_navigation.releases(
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, owner_id uuid REFERENCES auth.users(id),
        network jsonb NOT NULL, active boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
      );
      REVOKE ALL ON SCHEMA camp_navigation FROM PUBLIC, anon, authenticated;
      INSERT INTO auth.users VALUES ('${uidA}'), ('${uidB}');
    `);
    await db.query("INSERT INTO camp_navigation.workspaces(owner_id,network) VALUES ($1,$2::jsonb)", [uidA, JSON.stringify(graph)]);
    await db.query("INSERT INTO camp_navigation.releases(owner_id,network,active) VALUES ($1,$2::jsonb,true)", [uidA, JSON.stringify(graph)]);
    const migrationDirectory = new URL("../../supabase/migrations/", import.meta.url);
    const filename = readdirSync(migrationDirectory).find(name => name.endsWith("_navigation_map_versions.sql"));
    assert.ok(filename, "navigation map version migration exists");
    await db.exec(readFileSync(new URL(filename, migrationDirectory), "utf8"));
    const resumeFilename = readdirSync(migrationDirectory).find(name => name.endsWith("_navigation_map_version_resume.sql"));
    assert.ok(resumeFilename, "navigation version resume migration exists");
    await db.exec(readFileSync(new URL(resumeFilename, migrationDirectory), "utf8"));

    const claims = async (id: string | null, role = "admin") => {
      await db.exec("RESET ROLE; SET ROLE authenticated");
      await db.query("SELECT set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub: id, app_metadata: { role } })]);
    };
    const list = async () => (await db.query<{ data: Version[] }>("SELECT public.list_navigation_map_versions_v1() AS data")).rows[0].data;
    const get = async (id: string) => (await db.query<{ data: Version }>("SELECT public.get_navigation_map_version_v1($1::uuid) AS data", [id])).rows[0].data;
    const resume = async () => (await db.query<{ data: { network: typeof graph; networkId: string | null; mapVersion: Version | null } }>("SELECT public.get_navigation_network_v1(true) AS data")).rows[0].data;
    const save = async (id: string | null, name: string, network: unknown, revision: number | null) => (
      await db.query<{ data: Version }>("SELECT public.save_navigation_map_version_v1($1::uuid,$2,$3::jsonb,$4::integer) AS data", [id, name, JSON.stringify(network), revision])
    ).rows[0].data;
    let original: Version;
    let alternate: Version;

    await t.test("migration retains the existing workspace as an editable Original map", async () => {
      await claims(uidA);
      const versions = await list();
      assert.equal(versions.length, 1);
      original = versions[0];
      assert.equal(original.name, "Original map");
      assert.equal(original.revision, 1);
      assert.deepEqual((await get(original.id)).network, graph);
      assert.equal(original.network, undefined, "list returns metadata rather than every full map");
      const resumed = await resume();
      assert.deepEqual(resumed.network, graph);
      assert.equal(resumed.networkId, null);
      assert.equal(resumed.mapVersion?.id, original.id);
      assert.equal(resumed.mapVersion?.revision, 1);
      assert.deepEqual(original.summary, { buildings: 0, paths: 0, entrances: 0 });
      assert.deepEqual(original.preview, { paths: [], buildings: [] });
    });

    await t.test("creating and editing an alternate version cannot modify the original", async () => {
      alternate = await save(null, "Event access", { ...graph, name: "Event campus" }, null);
      assert.notEqual(alternate.id, original.id);
      assert.equal(alternate.revision, 1);
      assert.ok(Date.parse(alternate.savedAt));
      const updated = await save(alternate.id, "Event access revised", { ...graph, name: "Event revision two" }, alternate.revision);
      assert.equal(updated.id, alternate.id);
      assert.equal(updated.revision, 2);
      alternate = updated;
      assert.equal((await list()).length, 2);
      assert.deepEqual((await get(original.id)).network, graph);
      assert.equal((await get(alternate.id)).network?.name, "Event revision two");
      const resumed = await resume();
      assert.equal(resumed.mapVersion?.id, alternate.id);
      assert.equal(resumed.mapVersion?.revision, 2);
      assert.equal(resumed.network.name, "Event revision two");
    });

    await t.test("revision conflicts reject the whole save including legacy workspace writes", async () => {
      await assert.rejects(save(alternate.id, "Stale tab", { ...graph, name: "Stale overwrite" }, 1), /VERSION_CONFLICT/);
      assert.equal((await get(alternate.id)).revision, 2);
      assert.equal((await get(alternate.id)).name, "Event access revised");
      await db.exec("RESET ROLE");
      const workspace = (await db.query<{ network: typeof graph }>("SELECT network FROM camp_navigation.workspaces WHERE owner_id=$1", [uidA])).rows[0].network;
      assert.equal(workspace.name, "Event revision two");
      await claims(uidA);
    });

    await t.test("legacy workspace changes hide stale version identity without changing the saved version", async () => {
      await db.exec("RESET ROLE");
      await db.query("UPDATE camp_navigation.workspaces SET network=$2::jsonb WHERE owner_id=$1", [uidA, JSON.stringify({ ...graph, name: "Legacy draft changed separately" })]);
      await claims(uidA);
      const resumed = await resume();
      assert.equal(resumed.mapVersion, null, "a mismatched legacy draft must not resume as a saved named version");
      assert.equal(resumed.network.name, "Legacy draft changed separately");
      assert.equal((await get(alternate.id)).network?.name, "Event revision two");
    });

    await t.test("owner filtering prevents other administrators reading or overwriting private versions", async () => {
      await claims(uidB);
      assert.deepEqual(await list(), []);
      await assert.rejects(get(original.id), /VERSION_NOT_FOUND/);
      await assert.rejects(save(original.id, "Other owner overwrite", graph, original.revision), /VERSION_NOT_FOUND/);
      const own = await save(null, "Other administrator map", graph, null);
      assert.equal((await list()).length, 1);
      assert.equal((await list())[0].id, own.id);
      await claims(uidA);
      assert.equal((await list()).length, 2);
      assert.deepEqual((await get(original.id)).network, graph);
    });

    await t.test("invalid names and existing geometry/review rules remain enforced", async () => {
      await claims(uidA);
      for (const name of ["", "   ", "x".repeat(121)]) await assert.rejects(save(null, name, graph, null), /INVALID_VERSION_NAME/);
      await assert.rejects(save(null, "Bad geometry", { ...graph, invalidGeometry: true }, null), /INVALID_NETWORK/);
      await assert.rejects(save(null, "Bad review", { ...graph, invalidReview: true }, null), /INVALID_REVIEW/);
      await assert.rejects(save(alternate.id, "Missing revision", graph, null), /VERSION_CONFLICT/);
      await assert.rejects(save(null, "Invalid creation revision", graph, 1), /VERSION_CONFLICT/);
      const boundaryName = "x".repeat(120);
      alternate = await save(alternate.id, `  ${boundaryName}  `, { ...graph, name: "Named version boundary" }, alternate.revision);
      assert.equal(alternate.name, boundaryName, "valid names are trimmed and accept the exact length boundary");
      assert.equal((await list()).length, 2);
    });

    await t.test("version list summarizes the complete map while previews cap paths and placed buildings", async () => {
      const campus = createCrameCampusNetwork();
      campus.places.push({ id: "unplaced-preview-fixture", name: "Unplaced facility", code: "", aliases: [], point: null, access: "public" });
      const saved = await save(null, "Campus preview", campus, null);
      const listed = (await list()).find(item => item.id === saved.id)!;
      assert.deepEqual(listed.summary, { buildings: campus.places.length, paths: campus.edges.length, entrances: campus.entrances.length });
      assert.equal(listed.preview?.paths.length, 120);
      assert.equal(listed.preview?.buildings.length, 120);
      assert.deepEqual(listed.preview?.paths, campus.edges.slice(0, 120).map(edge => edge.coordinates));
      assert.deepEqual(listed.preview?.buildings, campus.places.filter(place => place.point !== null).slice(0, 120).map(place => place.point));
      assert.ok(listed.preview?.buildings.every(point => point !== null));
      const resumed = await resume();
      assert.equal(resumed.mapVersion?.id, saved.id);
      assert.equal(resumed.network.name, campus.name);
    });

    await t.test("civilian, anonymous and unauthenticated callers cannot use the version API", async () => {
      for (const [id, role] of [[uidA, "civilian"], [null, "admin"]] as const) {
        await claims(id, role);
        await assert.rejects(list(), /ADMIN_REQUIRED/);
        await assert.rejects(get(original.id), /ADMIN_REQUIRED/);
        await assert.rejects(save(null, "Unauthorized map", graph, null), /ADMIN_REQUIRED/);
      }
      await db.exec("RESET ROLE; SET ROLE anon");
      await assert.rejects(list(), /permission denied/);
      await assert.rejects(get(original.id), /permission denied/);
      await assert.rejects(save(null, "Anonymous map", graph, null), /permission denied/);
      await db.exec("RESET ROLE; SET ROLE authenticated");
      await assert.rejects(db.query("SELECT * FROM camp_navigation.map_versions"), /permission denied/);
    });

    await t.test("draft operations never alter the active visitor release", async () => {
      await db.exec("RESET ROLE");
      const releases = (await db.query<{ active: boolean; network: typeof graph }>("SELECT active,network FROM camp_navigation.releases")).rows;
      assert.deepEqual(releases, [{ active: true, network: graph }]);
      const protection = (await db.query<{ rls: boolean }>("SELECT relrowsecurity AS rls FROM pg_class WHERE oid='camp_navigation.map_versions'::regclass")).rows[0];
      assert.equal(protection.rls, true);
    });

    // The existing PostGIS/pgRouting publisher is a fixture dependency here.
    // The lifecycle wrapper must delegate to it and preserve its errors atomically.
    await db.exec(`CREATE FUNCTION public.activate_navigation_network_v1(p_network jsonb) RETURNS jsonb
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
      DECLARE release_id bigint;
      BEGIN
        PERFORM camp_navigation.assert_admin(); PERFORM camp_navigation.assert_network(p_network); PERFORM camp_navigation.assert_review(p_network);
        IF p_network#>>'{review,status}' = 'proposed' THEN RAISE EXCEPTION 'REVIEW_REQUIRED'; END IF;
        PERFORM pg_advisory_xact_lock(17092026);
        UPDATE camp_navigation.releases SET active=false WHERE active;
        INSERT INTO camp_navigation.releases(owner_id,network,active) VALUES(auth.uid(),p_network-'reference',true) RETURNING id INTO release_id;
        IF p_network ? 'fixturePublishFailure' THEN RAISE EXCEPTION 'PUBLIC_PATH_DISCONNECTED'; END IF;
        IF p_network ? 'fixtureInvalidConfirmation' THEN RETURN jsonb_build_object('networkId','99999999'); END IF;
        RETURN jsonb_build_object('networkId',release_id::text);
      END $$;
      REVOKE ALL ON FUNCTION public.activate_navigation_network_v1(jsonb) FROM PUBLIC,anon;
      GRANT EXECUTE ON FUNCTION public.activate_navigation_network_v1(jsonb) TO authenticated;`);
    const lifecycleFilename = readdirSync(migrationDirectory).find(name => name.endsWith("_navigation_map_version_lifecycle.sql"));
    assert.ok(lifecycleFilename, "navigation version lifecycle migration exists");
    await db.exec(readFileSync(new URL(lifecycleFilename, migrationDirectory), "utf8"));
    const archive = async (version: Version, revision = version.revision) => (await db.query<{ data: Version }>(
      "SELECT public.archive_navigation_map_version_v1($1::uuid,$2::integer) AS data", [version.id, revision])).rows[0].data;
    const restore = async (version: Version, revision = version.revision) => (await db.query<{ data: Version }>(
      "SELECT public.restore_navigation_map_version_v1($1::uuid,$2::integer) AS data", [version.id, revision])).rows[0].data;
    const publish = async (version: Version, revision = version.revision) => (await db.query<{ data: { networkId: string; versionId: string; revision: number; publishedAt: string } }>(
      "SELECT public.publish_navigation_map_version_v1($1::uuid,$2::integer) AS data", [version.id, revision])).rows[0].data;
    const sharedPublication = async () => (await db.query<{ data: { networkId: string; versionId: string | null; versionName: string | null; revision: number | null; publishedAt: string } | null }>(
      "SELECT public.get_navigation_publication_v1() AS data")).rows[0].data;
    const releaseRows = async () => {
      await db.exec("RESET ROLE");
      const rows = (await db.query<{ id: string; active: boolean; network: unknown; map_version_id: string | null; map_version_revision: number | null }>(
        "SELECT id::text,active,network,map_version_id,map_version_revision FROM camp_navigation.releases ORDER BY id")).rows;
      await claims(uidA);
      return rows;
    };
    let liveVersion: Version;
    let archivedVersion: Version;
    let firstPublication: { networkId: string; versionId: string; revision: number; publishedAt: string };
    const liveGraph = { ...graph, name: "Published saved graph", reference: { privateImage: "not for visitor publication" } };

    await t.test("shared publication identifies legacy releases and honestly reports no live map", async () => {
      await claims(uidA);
      const legacy = (await sharedPublication())!;
      assert.equal(legacy.networkId, "1");
      assert.equal(legacy.versionId, null);
      assert.equal(legacy.versionName, null);
      assert.equal(legacy.revision, null);
      assert.ok(Date.parse(legacy.publishedAt));
      assert.deepEqual(Object.keys(legacy).sort(), ["networkId", "publishedAt", "revision", "versionId", "versionName"]);
      await db.exec("RESET ROLE; UPDATE camp_navigation.releases SET active=false WHERE active");
      await claims(uidA);
      assert.equal(await sharedPublication(), null);
      await db.exec("RESET ROLE; UPDATE camp_navigation.releases SET active=true WHERE id=1");
      await claims(uidA);
    });

    await t.test("archive and restore preserve geometry, reject stale requests and block opening archived work", async () => {
      await claims(uidA);
      const candidate = await save(null, "Recoverable map", { ...graph, name: "Archived geometry" }, null);
      assert.equal(candidate.archivedAt, null);
      assert.equal(candidate.publication, null);
      await assert.rejects(archive(candidate, 0), /VERSION_CONFLICT/);
      archivedVersion = await archive(candidate);
      assert.equal(archivedVersion.revision, candidate.revision + 1);
      assert.ok(Date.parse(archivedVersion.archivedAt!));
      assert.equal((await list()).find(item => item.id === candidate.id)?.archivedAt, archivedVersion.archivedAt);
      await assert.rejects(get(candidate.id), /VERSION_ARCHIVED/);
      await assert.rejects(save(candidate.id, "Archived overwrite", graph, archivedVersion.revision), /VERSION_ARCHIVED/);
      await assert.rejects(publish(archivedVersion), /VERSION_ARCHIVED/);
      await assert.rejects(archive(archivedVersion), /VERSION_ARCHIVED/);
      assert.equal(await resume(), null, "a saved archived workspace must not silently reopen");
      await assert.rejects(restore(archivedVersion, candidate.revision), /VERSION_CONFLICT/);
      const restored = await restore(archivedVersion);
      assert.equal(restored.archivedAt, null);
      assert.equal(restored.revision, archivedVersion.revision + 1);
      assert.equal((await get(candidate.id)).network?.name, "Archived geometry");
      assert.equal((await resume()).mapVersion?.revision, restored.revision);
      await assert.rejects(restore(restored), /VERSION_NOT_ARCHIVED/);
      archivedVersion = restored;
      assert.deepEqual((await releaseRows()).map(item => ({ active: item.active, network: item.network })), [{ active: true, network: graph }]);
    });

    await t.test("lifecycle operations enforce administrator and owner checks", async () => {
      await claims(uidB);
      for (const operation of [archive, restore, publish]) await assert.rejects(operation(archivedVersion), /VERSION_NOT_FOUND/);
      assert.ok((await list()).every(item => item.id !== archivedVersion.id));
      for (const [id, role] of [[uidA, "civilian"], [null, "admin"]] as const) {
        await claims(id, role);
        for (const operation of [archive, restore, publish]) await assert.rejects(operation(archivedVersion), /ADMIN_REQUIRED/);
        await assert.rejects(sharedPublication(), /ADMIN_REQUIRED/);
      }
      await db.exec("RESET ROLE; SET ROLE anon");
      for (const operation of [archive, restore, publish]) await assert.rejects(operation(archivedVersion), /permission denied/);
      await assert.rejects(sharedPublication(), /permission denied/);
      await claims(uidA);
    });

    await t.test("publication uses the saved graph and associates the exact revision with its immutable release", async () => {
      liveVersion = await save(null, "Visitor map", liveGraph, null);
      firstPublication = await publish(liveVersion);
      assert.equal(firstPublication.versionId, liveVersion.id);
      assert.equal(firstPublication.revision, liveVersion.revision);
      assert.ok(Date.parse(firstPublication.publishedAt));
      const listed = (await list()).find(item => item.id === liveVersion.id)!;
      assert.deepEqual(listed.publication, { networkId: firstPublication.networkId, revision: 1, publishedAt: firstPublication.publishedAt, active: true });
      assert.deepEqual(await sharedPublication(), { ...firstPublication, versionName: liveVersion.name });
      const releases = await releaseRows();
      const live = releases.find(item => item.active)!;
      assert.equal(live.id, firstPublication.networkId);
      assert.equal(live.map_version_id, liveVersion.id);
      assert.equal(live.map_version_revision, 1);
      assert.deepEqual(live.network, { ...graph, name: liveGraph.name }, "private reference image is excluded from publication");
      assert.deepEqual((await get(liveVersion.id)).network, liveGraph, "saved draft keeps its private reference");
      assert.deepEqual(await publish(liveVersion), firstPublication, "publishing the already-live revision is idempotent");
      assert.equal((await releaseRows()).length, releases.length);
    });

    await t.test("saving a published map leaves the old visitor release live until the newer revision is published", async () => {
      liveVersion = await save(liveVersion.id, liveVersion.name, { ...liveGraph, name: "Newer saved draft" }, liveVersion.revision);
      assert.equal(liveVersion.revision, 2);
      assert.equal(liveVersion.publication?.revision, 1);
      assert.equal(liveVersion.publication?.active, true);
      assert.equal((await sharedPublication())?.revision, 1, "shared live metadata follows the published release, not the newer saved revision");
      assert.equal((await releaseRows()).find(item => item.active)?.id, firstPublication.networkId);
      await assert.rejects(archive(liveVersion), /ACTIVE_VERSION_CANNOT_ARCHIVE/);
      await assert.rejects(publish(liveVersion, 1), /VERSION_CONFLICT/);
      const second = await publish(liveVersion);
      assert.notEqual(second.networkId, firstPublication.networkId);
      assert.equal(second.revision, 2);
      const releases = await releaseRows();
      assert.deepEqual(releases.find(item => item.id === firstPublication.networkId)?.network, { ...graph, name: liveGraph.name });
      assert.equal(releases.find(item => item.id === firstPublication.networkId)?.active, false);
      assert.deepEqual(releases.find(item => item.active)?.network, { ...graph, name: "Newer saved draft" });
      assert.equal((await list()).find(item => item.id === liveVersion.id)?.publication?.revision, 2);
      assert.equal((await sharedPublication())?.revision, 2);
    });

    await t.test("existing publication guards and failed confirmation roll back any attempted release switch", async () => {
      const before = await releaseRows();
      for (const network of [{ ...graph, review: { status: "proposed" } }, { ...graph, fixturePublishFailure: true }, { ...graph, fixtureInvalidConfirmation: true }]) {
        const rejected = await save(null, "Rejected publication", network, null);
        await assert.rejects(publish(rejected), /REVIEW_REQUIRED|PUBLIC_PATH_DISCONNECTED|PUBLICATION_NOT_CONFIRMED/);
        assert.equal((await list()).find(item => item.id === rejected.id)?.publication, null);
        assert.deepEqual(await releaseRows(), before, "publication failure must preserve all release rows and the active visitor map");
      }
    });

    await t.test("global activity follows another administrator's publication and permits archiving a retired map", async () => {
      await claims(uidB);
      const other = await save(null, "Other owner's live map", { ...graph, name: "Other administrator visitor graph" }, null);
      const otherPublication = await publish(other);
      assert.equal((await list()).find(item => item.id === other.id)?.publication?.active, true);
      assert.ok((await list()).every(item => item.id !== liveVersion.id));
      await claims(uidA);
      assert.equal((await list()).find(item => item.id === liveVersion.id)?.publication?.active, false);
      const global = (await sharedPublication())!;
      assert.deepEqual(global, { ...otherPublication, versionName: other.name });
      assert.deepEqual(Object.keys(global).sort(), ["networkId", "publishedAt", "revision", "versionId", "versionName"], "global metadata must not expose another owner's draft or account");
      await assert.rejects(get(other.id), /VERSION_NOT_FOUND/, "global identification does not grant access to the other owner's map");
      const archived = await archive(liveVersion);
      assert.ok(archived.archivedAt);
      assert.equal(archived.publication?.active, false);
      assert.equal(archived.publication?.revision, 2, "archive retains the published snapshot's original revision");
      assert.equal((await releaseRows()).find(item => item.active)?.id, otherPublication.networkId);
      await assert.rejects(get(liveVersion.id), /VERSION_ARCHIVED/);
      const restored = await restore(archived);
      assert.equal(restored.archivedAt, null);
      assert.equal(restored.publication?.active, false);
      assert.equal(restored.publication?.revision, 2);
      assert.equal((await get(liveVersion.id)).network?.name, "Newer saved draft");
      assert.equal((await releaseRows()).find(item => item.active)?.id, otherPublication.networkId);
    });

    await t.test("all admins can view maps while owners control collaboration and only invited admins can save", async () => {
      await db.exec(`RESET ROLE;
        ALTER TABLE auth.users ADD COLUMN email text, ADD COLUMN raw_user_meta_data jsonb DEFAULT '{}', ADD COLUMN raw_app_meta_data jsonb DEFAULT '{"role":"admin"}';
        UPDATE auth.users SET email='owner@example.test', raw_user_meta_data='{"full_name":"Map Owner"}' WHERE id='${uidA}';
        UPDATE auth.users SET email='editor@example.test', raw_user_meta_data='{"full_name":"Map Editor"}' WHERE id='${uidB}';
        INSERT INTO auth.users(id,email,raw_app_meta_data) VALUES('a0000000-0000-4000-8000-000000000003','civilian@example.test','{"role":"civilian"}');`);
      const collaborationFile = readdirSync(migrationDirectory).find(name => name.endsWith("_navigation_map_collaboration.sql"));
      assert.ok(collaborationFile);
      await db.exec(readFileSync(new URL(collaborationFile, migrationDirectory), "utf8"));
      const members = async (id: string, email: string, enabled: boolean) => db.query("SELECT public.set_navigation_map_collaborator_v1($1,$2,$3)", [id, email, enabled]);
      await claims(uidA);
      const sharedGraph = { ...graph, reference: { private: "fixture-only reference" } };
      const shared = await save(null, "Shared map", sharedGraph, null);
      assert.equal(shared.access, "owner");
      assert.equal(shared.owner?.id, uidA);
      await assert.rejects(members(shared.id, "civilian@example.test", true), /INVALID_COLLABORATOR/);
      await claims(uidB);
      const visible = (await list()).find(item => item.id === shared.id)!;
      assert.equal(visible.access, "viewer");
      assert.equal(visible.owner?.name, "Map Owner");
      assert.equal(Object.hasOwn((await get(shared.id)).network!, "reference"), false);
      await assert.rejects(save(shared.id, "Unauthorized edit", graph, shared.revision), /VERSION_EDIT_FORBIDDEN/);
      await assert.rejects(members(shared.id, "editor@example.test", true), /VERSION_OWNER_REQUIRED/);
      await assert.rejects(archive(shared), /VERSION_NOT_FOUND/);
      await assert.rejects(publish(shared), /VERSION_NOT_FOUND/);
      await claims(uidA);
      await members(shared.id, "editor@example.test", true);
      await claims(uidB);
      assert.equal((await get(shared.id)).access, "editor");
      const edited = await save(shared.id, "Shared map edited", { ...graph, name: "Collaborator geometry" }, shared.revision);
      assert.equal(edited.owner?.id, uidA);
      assert.equal(edited.lastEditedBy?.name, "Map Editor");
      assert.equal(edited.revision, shared.revision + 1);
      assert.equal(((await db.query<{ data: { mapVersion: Version } }>("SELECT public.get_navigation_network_v1(true) AS data")).rows[0].data).mapVersion.id, shared.id);
      await assert.rejects(publish(edited), /VERSION_NOT_FOUND/);
      await claims(uidA);
      await assert.rejects(save(shared.id, "Conflicting owner edit", graph, shared.revision), /VERSION_CONFLICT/);
      await members(shared.id, "editor@example.test", false);
      await claims(uidB);
      await assert.rejects(save(shared.id, "Revoked edit", graph, edited.revision), /VERSION_EDIT_FORBIDDEN/);
      await assert.rejects(db.query("SELECT * FROM camp_navigation.map_version_collaborators"), /permission denied/);
      await claims(uidA);
      await members(shared.id, "editor@example.test", true);
      await db.exec(`RESET ROLE; UPDATE auth.users SET raw_app_meta_data='{"role":"civilian"}' WHERE id='${uidB}'`);
      await claims(uidB);
      await assert.rejects(save(shared.id, "Former admin edit", graph, edited.revision), /VERSION_EDIT_FORBIDDEN/);
      await claims("a0000000-0000-4000-8000-000000000003", "civilian");
      await assert.rejects(list(), /ADMIN_REQUIRED/);
      await assert.rejects(get(shared.id), /ADMIN_REQUIRED/);
      await claims(null);
      await assert.rejects(list(), /ADMIN_REQUIRED/);
    });
    await t.test("access requests are idempotent, owner-reviewed and never grant editing before approval", async () => {
      await db.exec(`RESET ROLE; UPDATE auth.users SET raw_app_meta_data='{"role":"admin"}' WHERE id='${uidB}'`);
      const accessFile = readdirSync(migrationDirectory).find(name => name.endsWith("_navigation_map_access_requests.sql"));
      assert.ok(accessFile);
      await db.exec(readFileSync(new URL(accessFile, migrationDirectory), "utf8"));
      const status = async (id: string) => (await db.query<{ data: { status: string } }>("SELECT public.get_navigation_map_access_request_v1($1) AS data", [id])).rows[0].data.status;
      const requestAccess = async (id: string) => (await db.query<{ data: { status: string } }>("SELECT public.request_navigation_map_access_v1($1) AS data", [id])).rows[0].data.status;
      const pending = async (id: string) => (await db.query<{ data: Array<{ id: string; email: string; requestedAt: string }> }>("SELECT public.list_navigation_map_access_requests_v1($1) AS data", [id])).rows[0].data;
      const decide = async (id: string, approve: boolean) => (await db.query<{ data: { requests: unknown[]; collaborators: Array<{ id: string }> } }>("SELECT public.decide_navigation_map_access_request_v1($1,$2,$3) AS data", [id, uidB, approve])).rows[0].data;
      const member = async (id: string, enabled: boolean) => db.query("SELECT public.set_navigation_map_collaborator_v1($1,'editor@example.test',$2)", [id, enabled]);
      await claims(uidA);
      const map = await save(null, "Access request map", graph, null);
      await claims(uidB);
      assert.equal(await status(map.id), "none");
      assert.equal(await requestAccess(map.id), "pending");
      assert.equal(await requestAccess(map.id), "pending");
      assert.equal(await status(map.id), "pending");
      assert.equal((await get(map.id)).access, "viewer");
      assert.equal((await get(map.id)).pendingRequests, 0, "other admins cannot see owner request counts");
      await assert.rejects(save(map.id, map.name, graph, map.revision), /VERSION_EDIT_FORBIDDEN/);
      await assert.rejects(pending(map.id), /VERSION_OWNER_REQUIRED/);
      await assert.rejects(decide(map.id, true), /VERSION_OWNER_REQUIRED/);
      await assert.rejects(db.query("SELECT * FROM camp_navigation.map_version_access_requests"), /permission denied/);
      await claims(uidA);
      const firstRequest = await pending(map.id);
      assert.equal(firstRequest.length, 1);
      assert.equal(firstRequest[0].id, uidB);
      assert.equal(firstRequest[0].email, "editor@example.test");
      assert.equal((await get(map.id)).pendingRequests, 1);
      await claims(uidB);
      await requestAccess(map.id);
      await claims(uidA);
      assert.deepEqual(await pending(map.id), firstRequest, "resending a pending request does not reorder it");
      assert.deepEqual(await decide(map.id, false), { requests: [], collaborators: [] });
      await assert.rejects(decide(map.id, true), /ACCESS_REQUEST_NOT_PENDING/);
      await claims(uidB);
      assert.equal(await status(map.id), "declined");
      await requestAccess(map.id);
      await claims(uidA);
      const approved = await decide(map.id, true);
      assert.equal(approved.requests.length, 0);
      assert.equal(approved.collaborators[0].id, uidB);
      assert.equal((await get(map.id)).revision, map.revision, "access decisions preserve saved geometry and revision");
      assert.deepEqual((await get(map.id)).network, graph);
      assert.equal((await get(map.id)).pendingRequests, 0);
      await claims(uidB);
      assert.equal(await status(map.id), "approved");
      assert.equal(await requestAccess(map.id), "approved");
      assert.equal((await get(map.id)).access, "editor");
      const edited = await save(map.id, map.name, { ...graph, name: "Approved collaborator edit" }, map.revision);
      assert.equal(edited.owner?.id, uidA);
      await claims(uidA);
      await member(map.id, false);
      await claims(uidB);
      assert.equal(await status(map.id), "declined");
      await requestAccess(map.id);
      await claims(uidA);
      await member(map.id, true);
      assert.equal((await pending(map.id)).length, 0, "manual invitations settle pending requests");
      await member(map.id, false);
      await claims(uidB);
      await requestAccess(map.id);
      await db.exec(`RESET ROLE; UPDATE auth.users SET raw_app_meta_data='{"role":"civilian"}' WHERE id='${uidB}'`);
      await claims(uidA);
      await assert.rejects(decide(map.id, true), /INVALID_COLLABORATOR/, "approval rechecks the registered administrator role");
      assert.equal((await pending(map.id)).length, 1);
      await claims(uidB);
      await assert.rejects(requestAccess(map.id), /ADMIN_REQUIRED/, "a stale JWT cannot create requests after demotion");
      await db.exec(`RESET ROLE; UPDATE auth.users SET raw_app_meta_data='{"role":"admin"}' WHERE id='${uidB}'`);
      await claims(uidA);
      await archive(edited);
      await assert.rejects(decide(map.id, true), /VERSION_ARCHIVED/);
      await claims(uidB);
      await assert.rejects(requestAccess(map.id), /VERSION_ARCHIVED/);
      await claims("a0000000-0000-4000-8000-000000000003", "civilian");
      await assert.rejects(requestAccess(map.id), /ADMIN_REQUIRED/);
      await claims(null);
      await assert.rejects(requestAccess(map.id), /ADMIN_REQUIRED/);
      await db.exec("RESET ROLE; SET ROLE anon");
      await assert.rejects(requestAccess(map.id), /permission denied/);
      await assert.rejects(status(map.id), /permission denied/);
    });
    await t.test("map activity keeps one latest record per map across edits and lifecycle actions with stable pagination", async () => {
      await db.exec("RESET ROLE");
      await db.exec(readFileSync(new URL("../../supabase/migrations/20261109043327_navigation_map_activity.sql", import.meta.url), "utf8"));
      await db.exec(readFileSync(new URL("../../supabase/migrations/20261123000000_navigation_map_activity_single_per_map.sql", import.meta.url), "utf8"));
      type Activity = { id: string; mapId: string; mapName: string; revision: number; action: string; editorId: string; editorName: string };
      const activity = async (before: string | null = null, limit = 20) => (await db.query<{data: {items: Activity[]; hasMore: boolean; nextCursor: string | null}}>("SELECT public.list_navigation_map_activity_v1($1::bigint,$2::integer) AS data",[before,limit])).rows[0].data;
      await claims(uidA);
      const baseline = await activity();
      assert.ok(baseline.items.length > 0);
      assert.ok(baseline.items.every(item => item.action === "baseline"));
      const created = await save(null,"History map",graph,null);
      await db.query("SELECT public.set_navigation_map_collaborator_v1($1,'editor@example.test',true)",[created.id]);
      await claims(uidB);
      const edited = await save(created.id,"History renamed",{...graph,name:"Collaborator geometry"},created.revision);
      const firstPage = await activity(null,1);
      assert.equal(firstPage.items[0].mapId,created.id);
      assert.equal(firstPage.items[0].mapName,"History renamed");
      assert.equal(firstPage.items[0].editorId,uidB);
      assert.equal(firstPage.items[0].editorName,"Map Editor");
      assert.equal(firstPage.items[0].action,"saved");
      assert.equal(firstPage.items[0].revision,edited.revision);
      assert.equal(firstPage.hasMore,true);
      const allAfterSave = await activity();
      assert.equal(allAfterSave.items.filter(entry => entry.mapId === created.id).length, 1, "revisions update the single activity row for that map");
      const secondPage = await activity(firstPage.nextCursor,1);
      assert.notEqual(secondPage.items[0].mapId, created.id);
      await assert.rejects(save(created.id,"Conflict",graph,created.revision),/VERSION_CONFLICT/);
      assert.equal((await activity(null,1)).items[0].id,firstPage.items[0].id,"failed saves create no activity");
      await claims(uidA);
      const archived = (await db.query<{data: Version}>("SELECT public.archive_navigation_map_version_v1($1,$2) AS data",[edited.id,edited.revision])).rows[0].data;
      assert.equal((await activity(null,1)).items[0].action, "archived");
      await db.query("SELECT public.restore_navigation_map_version_v1($1,$2)",[archived.id,archived.revision]);
      const latestAfterLifecycle = await activity();
      assert.equal(latestAfterLifecycle.items[0].mapId, created.id);
      assert.equal(latestAfterLifecycle.items[0].action, "restored");
      assert.equal(latestAfterLifecycle.items.filter(entry => entry.mapId === created.id).length, 1);
      assert.deepEqual((await get(created.id)).network,{...graph,name:"Collaborator geometry"});
      await assert.rejects(db.query("SELECT * FROM camp_navigation.map_activity"),/permission denied/);
      await assert.rejects(db.query("INSERT INTO camp_navigation.map_activity(map_name) VALUES('forged')"),/permission denied/);
      await assert.rejects(activity(null,51),/INVALID_ACTIVITY_PAGE/);
      await claims("a0000000-0000-4000-8000-000000000003","civilian");
      await assert.rejects(activity(),/ADMIN_REQUIRED/);
      await db.exec("RESET ROLE; SET ROLE anon");
      await assert.rejects(activity(),/permission denied/);
    });
    await t.test("active editor role can list, open, edit, save, and create map versions while archived/banned editors and officers are blocked", async () => {
      await db.exec(`RESET ROLE;
        CREATE ROLE service_role NOLOGIN;
        CREATE SCHEMA IF NOT EXISTS private;
        ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS banned_until timestamptz;
        INSERT INTO auth.users(id, email, raw_user_meta_data, raw_app_meta_data) VALUES
          ('a0000000-0000-4000-8000-000000000004', 'demoeditor@campnavi.local', '{"full_name":"Demo Editor"}', '{"role":"editor","archived":false}'),
          ('a0000000-0000-4000-8000-000000000005', 'gate@campnavi.local', '{"full_name":"Gate Officer"}', '{"role":"gate_officer"}'),
          ('a0000000-0000-4000-8000-000000000006', 'lobby@campnavi.local', '{"full_name":"Lobby Officer"}', '{"role":"lobby_officer","facility_ids":[]}');
        UPDATE auth.users SET raw_app_meta_data = '{"role":"admin"}' WHERE id = '${uidB}';`);
      const editorMigration = readdirSync(migrationDirectory).find(name => name.endsWith("_editor_map_versions_access.sql"));
      assert.ok(editorMigration, "editor map versions access migration exists");
      await db.exec(readFileSync(new URL(editorMigration, migrationDirectory), "utf8"));

      await claims(uidA, "admin");
      const adminOwned = await save(null, "Admin Owned Draft", { ...graph, name: "Admin Draft" }, null);

      await claims(uidB, "admin");
      assert.equal((await list()).find(item => item.id === adminOwned.id)?.access, "viewer");

      const uidEditor = "a0000000-0000-4000-8000-000000000004";
      await claims(uidEditor, "editor");
      const listedForEditor = await list();
      const target = listedForEditor.find(item => item.id === adminOwned.id)!;
      assert.equal(target.access, "editor");
      assert.equal((await get(adminOwned.id)).access, "editor");
      const editorSave = await save(adminOwned.id, "Admin Owned Draft", { ...graph, name: "Edited By Demo Editor" }, adminOwned.revision);
      assert.equal(editorSave.revision, adminOwned.revision + 1);
      assert.equal(editorSave.lastEditedBy?.name, "Demo Editor");
      const editorCreated = await save(null, "Demo Editor Map", { ...graph, name: "Editor Own Map" }, null);
      assert.equal(editorCreated.access, "owner");
      assert.ok((await db.query<{ data: { items: Array<{ mapId: string }> } }>("SELECT public.list_navigation_map_activity_v1(null, 20) AS data")).rows[0].data.items.length > 0);
      await sharedPublication();

      await db.exec(`RESET ROLE; UPDATE auth.users SET raw_app_meta_data = '{"role":"editor","archived":true}' WHERE id = '${uidEditor}'`);
      await claims(uidEditor, "editor");
      await assert.rejects(list(), /ADMIN_REQUIRED/);
      await assert.rejects(get(adminOwned.id), /ADMIN_REQUIRED/);
      await assert.rejects(save(adminOwned.id, "Blocked Archived Edit", graph, editorSave.revision), /ADMIN_REQUIRED/);

      await db.exec(`RESET ROLE; UPDATE auth.users SET raw_app_meta_data = '{"role":"editor","archived":false}', banned_until = now() + interval '1 hour' WHERE id = '${uidEditor}'`);
      await claims(uidEditor, "editor");
      await assert.rejects(list(), /ADMIN_REQUIRED/);
      await assert.rejects(save(null, "Blocked Banned Create", graph, null), /ADMIN_REQUIRED/);

      for (const [officerId, officerRole] of [["a0000000-0000-4000-8000-000000000005", "gate_officer"], ["a0000000-0000-4000-8000-000000000006", "lobby_officer"], ["a0000000-0000-4000-8000-000000000003", "civilian"]] as const) {
        await claims(officerId, officerRole);
        await assert.rejects(list(), /ADMIN_REQUIRED/);
        await assert.rejects(save(null, "Unauthorized Officer Map", graph, null), /ADMIN_REQUIRED/);
      }
    });
  } finally { await db.close(); }
});
