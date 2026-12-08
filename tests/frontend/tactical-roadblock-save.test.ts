import assert from "node:assert/strict";
import test from "node:test";
import { saveRoadblockDraft, saveRoadblockDrafts, saveTacticalRoadblock } from "../../src/lib/roadblocks";
import type { CampRoadblock } from "../../src/contracts/runtimeOperations";

test("multiple roadblock drafts save independently and a failed batch retains only unconfirmed changes for retry", async () => {
  const base = { title: "Maintenance roadblock", reason: "maintenance" as const, locationName: "Fixture walkway", description: "", center: [14.60785,121.0533] as [number,number], radiusMeters: 5, isActive: true,
    startsAt: new Date().toISOString(), expiresAt: new Date(Date.now()+3600_000).toISOString(), edgeId: "fixture", path: [[121.0533,14.60785],[121.0534,14.60785]] as [number,number][] };
  let remaining: CampRoadblock[] = [{ ...base, id: "draft-first" }, { ...base, id: "draft-second", description: "Second closure" }, { ...base, id: "roadblock-existing", revision: 2 }];
  const savedIds: string[] = [], calls: string[] = [];
  let fail = true;
  const fetchAsAdmin = async (url: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)); calls.push(`${init?.method} ${url}`);
    if (fail && body.description === "Second closure") return new Response("", { status: 503 });
    const id = init?.method === "PUT" ? "roadblock-existing" : `roadblock-${savedIds.length}`;
    return Response.json({ roadblock: { ...body, id, revision: (body.revision ?? 0) + 1 } });
  };
  const onSaved = (draft: CampRoadblock, saved: CampRoadblock) => { savedIds.push(saved.id); remaining = remaining.filter(block => block.id !== draft.id); };
  await assert.rejects(saveRoadblockDrafts(fetchAsAdmin, remaining, onSaved), /database migration/);
  assert.deepEqual(remaining.map(block => block.id), ["draft-second", "roadblock-existing"]);
  assert.equal(savedIds.length, 1);
  fail = false;
  await saveRoadblockDrafts(fetchAsAdmin, remaining, onSaved);
  assert.deepEqual(remaining, []);
  assert.equal(new Set(savedIds).size, 3);
  assert.deepEqual(calls, ["POST /api/admin/roadblocks", "POST /api/admin/roadblocks", "POST /api/admin/roadblocks", "PUT /api/admin/roadblocks/roadblock-existing"]);
});

test("save all validates every path and expiry before creating any roadblocks", async () => {
  let requests = 0;
  await assert.rejects(saveRoadblockDrafts(async () => { requests++; return Response.json({}); }, [{ id: "draft-invalid" } as CampRoadblock], () => {}), /Select a mapped path/);
  assert.equal(requests, 0);
});

test("position drafts require a matching confirmed database row and preserve conflict/failure states", async () => {
  const input = { title: "Fixture closure", reason: "maintenance" as const, locationName: "Fixture walkway", description: "", center: [14.60785,121.0533] as [number,number], radiusMeters: 15, isActive: true, startsAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 3600_000).toISOString() };
  const confirmed = { ...input, id: "roadblock-fixture", revision: 1 };
  const saved = await saveRoadblockDraft(async (url, init) => {
    assert.equal(url, "/api/admin/roadblocks"); assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), input);
    return Response.json({ roadblock: confirmed });
  }, input);
  assert.equal(saved.id, confirmed.id);
  await assert.rejects(saveRoadblockDraft(async () => Response.json({ roadblock: { ...confirmed, center: [14.608,121.054] } }), input), /did not confirm/);
  await assert.rejects(saveRoadblockDraft(async () => new Response("", { status: 409 }), input, confirmed), /changed in another window/);
  await assert.rejects(saveRoadblockDraft(async () => new Response("", { status: 503 }), input), /database migration/);
  await assert.rejects(saveRoadblockDraft(async () => Response.json({ roadblock: confirmed }), input, confirmed), /did not confirm/);
});

test("roadblock changes use the protected request helper and require server confirmation", async () => {
  const saved = [{ id: "test roadblock", isActive: true }];
  const result = await saveTacticalRoadblock(async (input, init) => {
    assert.equal(input, "/api/admin/roadblocks/test%20roadblock/toggle");
    assert.equal(init?.method, "POST");
    assert.deepEqual(JSON.parse(String(init?.body)), { active: true });
    return Response.json({ roadblocks: saved });
  }, "test roadblock", true);
  assert.deepEqual(result, saved);
  await assert.rejects(saveTacticalRoadblock(async () => new Response("", { status: 401 }), "test", true), /Unable to save/);
  await assert.rejects(saveTacticalRoadblock(async () => Response.json({ roadblocks: [{ id: "test", isActive: false }] }), "test", true), /did not confirm/);
  await assert.rejects(saveTacticalRoadblock(async () => { throw new Error("Network offline"); }, "test", true), /Network offline/);
});
