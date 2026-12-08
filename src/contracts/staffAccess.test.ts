import assert from "node:assert/strict";
import test from "node:test";
import {
  buildExpectedVisitorsMetric,
  buildVisitorMapArrivalMetric,
  canAccessVisitorArrivals,
  canEditMaps,
  canOpenStaffView,
  canViewAnalyticsArrivals,
  canViewExpectedVisitors,
  getDirectoryStaffRole,
  isStaffUser,
  isStaffUserArchived,
  staffRole,
} from "./staffAccess";
import {
  parseAdminAccountArchiveInput,
  parseAdminAccountInput,
  parseAdminAccountRemovalInput,
  parseOfficerAccessUpdate,
} from "./adminAccounts";

test("staff roles separate operational access from map editing", () => {
  for (const role of ["gate_officer", "lobby_officer", "editor", "admin"] as const) {
    const identity = { app_metadata: { role } };
    assert.equal(isStaffUser(identity), true);
    for (const view of ["map", "activity", "simulator", "profile"])
      assert.equal(canOpenStaffView(identity, view), true);
    assert.equal(canOpenStaffView(identity, "visitors"), role !== "editor");
    assert.equal(canOpenStaffView(identity, "analytics"), false);
    assert.equal(canEditMaps(identity), role === "admin" || role === "editor");
    assert.equal(
      canOpenStaffView(identity, "builder"),
      role === "admin" || role === "editor",
    );
  }
  assert.equal(isStaffUser({ app_metadata: { role: "civilian" } }), false);
  assert.equal(isStaffUser({ app_metadata: { role: "unknown" } }), false);
  assert.equal(canOpenStaffView({ app_metadata: { role: "civilian" } }, "simulator"), false);
  assert.equal(canOpenStaffView({ app_metadata: { role: "civilian" } }, "profile"), false);
});

test("account input validates lobby assignments and rejects privilege injection", () => {
  const base = {
    name: "Officer Example",
    email: "officer@example.test",
  };
  assert.equal(
    parseAdminAccountInput({ ...base, role: "editor" }).role,
    "editor",
  );
  assert.equal(
    parseOfficerAccessUpdate({ role: "editor", facilityIds: [] }).role,
    "editor",
  );
  assert.equal(
    parseAdminAccountInput({ ...base, role: "gate_officer" }).role,
    "gate_officer",
  );
  assert.deepEqual(
    parseAdminAccountInput(
      { ...base, role: "lobby_officer", facilityIds: ["hospital"] },
    ).facilityIds,
    ["hospital"],
  );
  for (const extra of [
    { password: "Synthetic-password-123" },
    { email: "officer@campnavi.local" },
    { role: "superadmin" },
    { superadmin: true },
    { role: "lobby_officer" },
    { role: "gate_officer", facilityIds: ["hospital"] },
    { role: "editor", facilityIds: ["hospital"] },
    { role: "lobby_officer", facilityIds: ["hospital", "hospital"] },
    { role: "lobby_officer", facilityIds: ["../private"] },
  ])
    assert.throws(() => parseAdminAccountInput({ ...base, ...extra }));
});

test("archived or banned staff lose active capabilities while preserving directory role", () => {
  const archivedByFlag = { app_metadata: { role: "admin", archived: true } };
  assert.equal(isStaffUserArchived(archivedByFlag), true);
  assert.equal(staffRole(archivedByFlag), null);
  assert.equal(isStaffUser(archivedByFlag), false);
  assert.equal(canEditMaps(archivedByFlag), false);
  assert.equal(canOpenStaffView(archivedByFlag, "profile"), false);
  assert.equal(getDirectoryStaffRole(archivedByFlag), "admin");

  const archivedByBan = {
    app_metadata: { role: "lobby_officer" },
    banned_until: "2099-01-01T00:00:00.000Z",
  };
  assert.equal(isStaffUserArchived(archivedByBan, Date.parse("2026-01-01T00:00:00.000Z")), true);
  assert.equal(isStaffUser(archivedByBan), false);
  assert.equal(getDirectoryStaffRole(archivedByBan), "lobby_officer");

  const restored = {
    app_metadata: { role: "lobby_officer", archived: false },
    banned_until: "2020-01-01T00:00:00.000Z",
  };
  assert.equal(isStaffUserArchived(restored, Date.parse("2026-01-01T00:00:00.000Z")), false);
  assert.equal(staffRole(restored), "lobby_officer");
});

test("archive and removal confirmation parsers validate payloads", () => {
  assert.deepEqual(parseAdminAccountArchiveInput({ archived: true }), {
    ok: true,
    value: { archived: true },
  });
  assert.deepEqual(parseAdminAccountArchiveInput({ archived: false }), {
    ok: true,
    value: { archived: false },
  });
  for (const invalid of [null, {}, { archived: "true" }, { archived: true, extra: 1 }]) {
    const parsed = parseAdminAccountArchiveInput(invalid);
    assert.equal(parsed.ok, false);
    if (!parsed.ok) assert.equal(parsed.code, "INVALID_ACCOUNT_INPUT");
  }

  assert.deepEqual(
    parseAdminAccountRemovalInput({ confirmEmail: " Officer@Example.Test " }, "officer@example.test"),
    { ok: true, value: { confirmEmail: "officer@example.test" } },
  );
  for (const bad of [{}, { confirmEmail: "" }, { confirmEmail: "other@example.test" }, { confirmEmail: "officer@example.test", extra: true }]) {
    const parsed = parseAdminAccountRemovalInput(bad, "officer@example.test");
    assert.equal(parsed.ok, false);
    if (!parsed.ok) assert.equal(parsed.code, "CONFIRMATION_MISMATCH");
  }
});

test("expected visitors metrics are restricted to lobby officers across visitor map and analytics", () => {
  for (const role of ["admin", "gate_officer", "lobby_officer"] as const) {
    assert.equal(canAccessVisitorArrivals(role), true);
  }
  for (const role of ["editor", null] as const) {
    assert.equal(canAccessVisitorArrivals(role), false);
  }

  assert.equal(canViewAnalyticsArrivals("admin"), true);
  for (const role of ["editor", "gate_officer", "lobby_officer", null] as const) {
    assert.equal(canViewAnalyticsArrivals(role), false);
  }

  assert.equal(canViewExpectedVisitors("lobby_officer"), true);
  for (const role of ["admin", "editor", "gate_officer", null] as const) {
    assert.equal(canViewExpectedVisitors(role), false);
  }

  const inbox = { unreadCount: 2, expectedCount: 4 };
  for (const role of ["admin", "gate_officer"] as const) {
    assert.equal(buildExpectedVisitorsMetric(role, inbox, null), undefined);
    assert.deepEqual(buildVisitorMapArrivalMetric(role, inbox, null), {
      label: "Unread arrivals",
      count: 2,
      status: "ready",
    });
    assert.deepEqual(buildVisitorMapArrivalMetric(role, null, null), {
      label: "Unread arrivals",
      count: undefined,
      status: "loading",
    });
    assert.deepEqual(buildVisitorMapArrivalMetric(role, null, "Unavailable"), {
      label: "Unread arrivals",
      count: undefined,
      status: "unavailable",
    });
  }

  assert.equal(buildExpectedVisitorsMetric("editor", inbox, null), undefined);
  assert.equal(buildVisitorMapArrivalMetric("editor", inbox, null), null);
  assert.equal(buildExpectedVisitorsMetric(null, inbox, null), undefined);
  assert.equal(buildVisitorMapArrivalMetric(null, inbox, null), null);

  assert.deepEqual(buildExpectedVisitorsMetric("lobby_officer", inbox, null), {
    count: 4,
    status: "ready",
  });
  assert.deepEqual(buildVisitorMapArrivalMetric("lobby_officer", inbox, null), {
    label: "Expected visitors",
    count: 4,
    status: "ready",
  });
  assert.deepEqual(buildExpectedVisitorsMetric("lobby_officer", null, null), {
    count: undefined,
    status: "loading",
  });
  assert.deepEqual(buildVisitorMapArrivalMetric("lobby_officer", null, null), {
    label: "Expected visitors",
    count: undefined,
    status: "loading",
  });
  const legacyInbox = { unreadCount: 0 };
  assert.deepEqual(buildExpectedVisitorsMetric("lobby_officer", legacyInbox, null), {
    count: undefined,
    status: "unavailable",
  });
  assert.deepEqual(buildVisitorMapArrivalMetric("lobby_officer", legacyInbox, null), {
    label: "Expected visitors",
    count: undefined,
    status: "unavailable",
  });
  assert.deepEqual(buildExpectedVisitorsMetric("lobby_officer", null, "Unavailable"), {
    count: undefined,
    status: "unavailable",
  });
  assert.deepEqual(buildVisitorMapArrivalMetric("lobby_officer", null, "Unavailable"), {
    label: "Expected visitors",
    count: undefined,
    status: "unavailable",
  });
});
