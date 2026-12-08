import assert from "node:assert/strict";
import test from "node:test";
import { fetchVisitorSession } from "../../src/lib/visitorSessionRecovery";

test("visitor recovery sends the credential only as a header and disables caching", async t => {
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    assert.equal(input, "/api/live/visitor-session");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture-token");
    assert.equal(init?.cache, "no-store");
    return Response.json({ activation: null });
  });
  assert.equal(await fetchVisitorSession("fixture-token"), null);
});

test("a recovery outage reports failure instead of pretending the visitor has no active visit", async t => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  await assert.rejects(fetchVisitorSession("fixture-token"), /Unable to restore your visit/);
});
