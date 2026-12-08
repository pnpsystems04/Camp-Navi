import assert from "node:assert/strict";
import test from "node:test";
import type { AlertNotification } from "../../types";
import { securityLedgerPage } from "./securityLedger";

const records: AlertNotification[] = Array.from({ length: 23 }, (_, index) => ({ id: `event-${index}`, sessionId: "test", userName: "Test visitor", userType: "civilian", timestamp: new Date(Date.parse("2026-10-22T00:00:00Z") + index * 60_000).toISOString(), message: "Test event", severity: index % 2 ? "warning" : "info", status: index % 2 ? "open" : "resolved" }));

test("ledger pages cover all loaded events once in newest-first order without mutating the source", () => {
  const before = structuredClone(records);
  const pages = [1, 2, 3].map((page) => securityLedgerPage(records, "all", "all", page));
  assert.deepEqual(pages.map((page) => page.items.length), [10, 10, 3]);
  assert.deepEqual(pages.map((page) => [page.first, page.last]), [[1, 10], [11, 20], [21, 23]]);
  const ids = pages.flatMap((page) => page.items.map((event) => event.id));
  assert.equal(new Set(ids).size, 23);
  assert.equal(ids[0], "event-22");
  assert.deepEqual(records, before);
});

test("filters and shrinking live snapshots clamp pagination to a real page", () => {
  const filtered = securityLedgerPage(records, "open", "warning", 3);
  assert.equal(filtered.total, 11);
  assert.equal(filtered.page, 2);
  assert.equal(filtered.items.length, 1);
  const empty = securityLedgerPage([], "all", "all", 8);
  assert.deepEqual([empty.page, empty.totalPages, empty.first, empty.last], [1, 1, 0, 0]);
  assert.equal(securityLedgerPage(records, "all", "all", -1).page, 1);
  assert.equal(securityLedgerPage(records.slice(0, 2), "all", "all", 8).page, 1);
});
