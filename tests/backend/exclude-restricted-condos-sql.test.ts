import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationSql = readFileSync(
  new URL("../../supabase/migrations/20261123140000_exclude_restricted_condos.sql", import.meta.url),
  "utf8",
);

const sampleNetwork = {
  version: 1,
  name: "Camp Crame",
  entryNodeId: "gate-2",
  nodes: [
    { id: "gate-2", point: [121.053093, 14.610426] },
    { id: "n-nhq", point: [121.0532, 14.6091] },
    { id: "n-condo6", point: [121.051976, 14.606775] },
    { id: "n-condo15", point: [121.05237, 14.6048618] },
    { id: "n-quarters", point: [121.054981, 14.609913] },
  ],
  edges: [
    {
      id: "e-main",
      source: "gate-2",
      target: "n-nhq",
      coordinates: [[121.053093, 14.610426], [121.0532, 14.6091]],
      open: true,
      access: "public",
      direction: "both",
    },
  ],
  places: [
    { id: "nhq", name: "Philippine National Police Headquarters", code: "NHQ", aliases: [], point: [121.0532, 14.6091], access: "public" },
    { id: "campus-reference-5f706ee3b367bd6b", name: "CONDO 6", code: "", aliases: [], point: [121.051976, 14.606775], access: "public" },
    { id: "campus-reference-4913a4292cccdfdc", name: "Condo 15", code: "", aliases: [], point: [121.05237, 14.6048618], access: "public" },
    { id: "alias-condo", name: "Officer Housing", code: "", aliases: ["Officer Condominium"], point: [121.05237, 14.6048618], access: "public" },
    { id: "quarters", name: "Fiscal quarters", code: "", aliases: [], point: [121.054981, 14.609913], access: "public" },
  ],
  entrances: [
    { id: "ent-nhq", placeId: "nhq", nodeId: "n-nhq", name: "Main door", approved: true },
    { id: "ent-condo6", placeId: "campus-reference-5f706ee3b367bd6b", nodeId: "n-condo6", name: "Door", approved: true },
    { id: "ent-condo15", placeId: "campus-reference-4913a4292cccdfdc", nodeId: "n-condo15", name: "Door", approved: true },
    { id: "ent-alias", placeId: "alias-condo", nodeId: "n-condo15", name: "Door", approved: true },
    { id: "ent-quarters", placeId: "quarters", nodeId: "n-quarters", name: "Door", approved: true },
  ],
  review: {
    status: "verified",
    source: "Field check",
    note: "Verified",
    reviewedBy: "Admin",
    reviewedAt: "2026-11-23T00:00:00Z",
  },
};

test("exclude restricted condos migration removes condos from public projection, drafts, and workspaces", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE anon NOLOGIN;
      CREATE ROLE authenticated NOLOGIN;
      CREATE SCHEMA camp_navigation;
      CREATE FUNCTION camp_navigation.requires_verified_review(g JSONB) RETURNS BOOLEAN
      LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
      CREATE FUNCTION camp_navigation.edge_blocked(g JSONB, edge JSONB) RETURNS BOOLEAN
      LANGUAGE sql IMMUTABLE AS $$ SELECT false $$;
      CREATE FUNCTION camp_navigation.public_network(g JSONB) RETURNS JSONB
      LANGUAGE sql STABLE AS $$ SELECT g $$;

      CREATE TABLE camp_navigation.map_versions (
        id UUID PRIMARY KEY,
        owner_id UUID NOT NULL,
        name TEXT NOT NULL,
        network JSONB NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1,
        archived_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE camp_navigation.workspaces (
        owner_id UUID PRIMARY KEY,
        network JSONB NOT NULL,
        map_version_id UUID,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE camp_navigation.releases (
        id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        owner_id UUID NOT NULL,
        network JSONB NOT NULL,
        active BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
    `);

    const ownerId = "a0000000-0000-4000-8000-000000000001";
    const mapId = "b0000000-0000-4000-8000-000000000001";
    const cleanMapId = "b0000000-0000-4000-8000-000000000002";
    const cleanNetwork = {
      ...sampleNetwork,
      places: [sampleNetwork.places[0], sampleNetwork.places[4]],
      entrances: [sampleNetwork.entrances[0], sampleNetwork.entrances[4]],
    };

    await db.query(
      "INSERT INTO camp_navigation.map_versions(id, owner_id, name, network, revision) VALUES ($1, $2, 'With condos', $3::jsonb, 3), ($4, $2, 'Already clean', $5::jsonb, 1)",
      [mapId, ownerId, JSON.stringify(sampleNetwork), cleanMapId, JSON.stringify(cleanNetwork)],
    );
    await db.query(
      "INSERT INTO camp_navigation.workspaces(owner_id, network, map_version_id) VALUES ($1, $2::jsonb, $3)",
      [ownerId, JSON.stringify(sampleNetwork), mapId],
    );
    await db.query(
      "INSERT INTO camp_navigation.releases(owner_id, network, active) VALUES ($1, $2::jsonb, true)",
      [ownerId, JSON.stringify(sampleNetwork)],
    );

    await db.exec(migrationSql);

    // Idempotent re-run succeeds cleanly
    await db.exec(migrationSql);

    const predicate = await db.query<{
      condo6: boolean;
      condo15: boolean;
      aliasMatch: boolean;
      refIdMatch: boolean;
      quarters: boolean;
      dorm: boolean;
      substringFalsePositive: boolean;
    }>(`
      SELECT
        camp_navigation.is_restricted_condo_place('{"id":"x","name":"CONDO 6","code":"","aliases":[]}'::jsonb) AS "condo6",
        camp_navigation.is_restricted_condo_place('{"id":"x","name":"Condo 15","code":"","aliases":[]}'::jsonb) AS "condo15",
        camp_navigation.is_restricted_condo_place('{"id":"x","name":"Housing","code":"","aliases":["Officer Condominium"]}'::jsonb) AS "aliasMatch",
        camp_navigation.is_restricted_condo_place('{"id":"reference-5f706ee3b367bd6b","name":"Unnamed","code":"","aliases":[]}'::jsonb) AS "refIdMatch",
        camp_navigation.is_restricted_condo_place('{"id":"q","name":"Fiscal quarters","code":"","aliases":[]}'::jsonb) AS "quarters",
        camp_navigation.is_restricted_condo_place('{"id":"d","name":"PNP Training Service Dormitory","code":"","aliases":[]}'::jsonb) AS "dorm",
        camp_navigation.is_restricted_condo_place('{"id":"s","name":"Secondhand shop","code":"","aliases":[]}'::jsonb) AS "substringFalsePositive"
    `);
    assert.deepEqual(predicate.rows[0], {
      condo6: true,
      condo15: true,
      aliasMatch: true,
      refIdMatch: true,
      quarters: false,
      dorm: false,
      substringFalsePositive: false,
    });

    const release = await db.query<{ projected: typeof sampleNetwork }>(
      "SELECT camp_navigation.public_network(network) AS projected FROM camp_navigation.releases WHERE active",
    );
    assert.deepEqual(
      release.rows[0].projected.places.map(place => place.id),
      ["nhq", "quarters"],
    );
    assert.deepEqual(
      release.rows[0].projected.entrances.map(entrance => entrance.id),
      ["ent-nhq", "ent-quarters"],
    );
    assert.equal(
      release.rows[0].projected.nodes.some(node => node.id === "n-condo6" || node.id === "n-condo15"),
      false,
    );

    const version = await db.query<{ network: typeof sampleNetwork; revision: number }>(
      "SELECT network, revision FROM camp_navigation.map_versions WHERE id = $1",
      [mapId],
    );
    assert.equal(version.rows[0].revision, 3);
    assert.deepEqual(version.rows[0].network.places.map(place => place.id), ["nhq", "quarters"]);
    assert.deepEqual(version.rows[0].network.entrances.map(entrance => entrance.id), ["ent-nhq", "ent-quarters"]);

    const workspace = await db.query<{ matches: boolean }>(
      "SELECT w.network = v.network AS matches FROM camp_navigation.workspaces w JOIN camp_navigation.map_versions v ON v.id = w.map_version_id WHERE w.owner_id = $1",
      [ownerId],
    );
    assert.equal(workspace.rows[0].matches, true);
  } finally {
    await db.close();
  }
});
