import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { canEditMaps } from "../../src/contracts/staffAccess";

test("canEditMaps grants map builder access to active admin and editor accounts only", () => {
  assert.equal(canEditMaps({ app_metadata: { role: "admin" } }), true);
  assert.equal(canEditMaps({ app_metadata: { role: "editor" } }), true);

  assert.equal(canEditMaps({ app_metadata: { role: "gate_officer" } }), false);
  assert.equal(canEditMaps({ app_metadata: { role: "lobby_officer" } }), false);
  assert.equal(canEditMaps({ app_metadata: { role: "civilian" } }), false);
  assert.equal(canEditMaps({ app_metadata: { role: "editor", archived: true } }), false);
  assert.equal(
    canEditMaps({
      app_metadata: { role: "editor" },
      banned_until: new Date(Date.now() + 60_000).toISOString(),
    }),
    false,
  );
});

test("map builder source, editor, and session recovery guard use canEditMaps instead of hardcoded admin checks", async () => {
  const files = [
    "src/hooks/useBuilderMapSource.ts",
    "src/components/network/NetworkMapBuilder.tsx",
    "src/App.tsx",
  ];

  for (const file of files) {
    const source = await readFile(resolve(file), "utf8");
    assert.doesNotMatch(
      source,
      /app_metadata\?\.role\s*(?:===|!==)\s*["']admin["']/,
      `${file} must not hardcode admin-only role checks`,
    );
    assert.match(source, /\bimport\b[\s\S]*\bcanEditMaps\b/, `${file} must import canEditMaps`);
    assert.match(source, /\bcanEditMaps\(/, `${file} must call canEditMaps`);
  }
});
