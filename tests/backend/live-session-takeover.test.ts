import assert from "node:assert/strict";
import test from "node:test";
import { parseLiveSessionTakeoverOperation } from "../../src/contracts/liveOperationsV1";
import { takeOverLiveSession } from "../../src/lib/liveOperations";
import type { CampNaviSupabaseClient } from "../../src/lib/supabase";

const operation = { contract_version: 1, kind: "campnavi.live-session-takeover", ended_session_ids: ["live_previous"] };

test("takeover sends only the owner identity through the supplied authenticated client", async () => {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const client = { rpc: async (name: string, args: Record<string, unknown>) => {
    calls.push({ name, args });
    return { data: operation, error: null };
  } } as unknown as CampNaviSupabaseClient;
  assert.deepEqual(await takeOverLiveSession("fixture-owner", client), operation);
  assert.deepEqual(calls, [{ name: "take_over_live_session_v1", args: { p_user_id: "fixture-owner" } }]);
});

test("malformed or inconsistent takeover replies cannot be treated as success", () => {
  assert.deepEqual(parseLiveSessionTakeoverOperation({ ...operation, ended_session_ids: [] }).ended_session_ids, []);
  for (const invalid of [
    { ...operation, contract_version: 2 },
    { ...operation, kind: "campnavi.live-session" },
    { ...operation, ended_session_ids: null },
    { ...operation, ended_session_ids: [12] },
    { ...operation, ended_session_ids: [""] },
    { ...operation, ended_session_ids: ["live_previous", "live_previous"] },
  ]) assert.throws(() => parseLiveSessionTakeoverOperation(invalid), /takeover response/);
});

test("a missing deployment or denied takeover stays an explicit failure", async () => {
  const missing = { rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Missing RPC" } }) } as unknown as CampNaviSupabaseClient;
  await assert.rejects(takeOverLiveSession("fixture-owner", missing), /unavailable on this deployment/);
  const denied = { rpc: async () => ({ data: null, error: { code: "42501", message: "SESSION_OWNER_REQUIRED" } }) } as unknown as CampNaviSupabaseClient;
  await assert.rejects(takeOverLiveSession("fixture-owner", denied), /SESSION_OWNER_REQUIRED/);
});
