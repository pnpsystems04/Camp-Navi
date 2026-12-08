import assert from "node:assert/strict";
import test from "node:test";
import { createElement, isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AdminAccountShortcut from "../../src/components/admin/AdminAccountShortcut";
import AdminAccountsPanel from "../../src/components/admin/AdminAccountsPanel";
import AdminInvitePasswordSetup, { readStaffInviteFromUrl } from "../../src/components/admin/AdminInvitePasswordSetup";
import AdminProfilePage from "../../src/components/admin/AdminProfilePage";

const noFetchDuringRender = async () => { throw new Error("No request expected during server rendering"); };

test("the Admin profile control opens the profile page and identifies the current page", () => {
  let opened = 0;
  const element = AdminAccountShortcut({ name: "Test Supervisor", email: "super@example.test", active: true, compact: true, onOpen() { opened++; } });
  assert.ok(isValidElement<{ onClick: () => void }>(element));
  assert.equal(element.type, "button");
  element.props.onClick();
  assert.equal(opened, 1);
  const html = renderToStaticMarkup(element);
  assert.match(html, /aria-label="Open profile for Test Supervisor"/);
  assert.match(html, /aria-current="page"/);
  assert.doesNotMatch(html, /aria-haspopup|aria-expanded/);
  assert.match(html, /Test Supervisor · Profile/);
});

test("the expanded profile shortcut displays the administrator's email", () => {
  let opened = 0;
  const element = AdminAccountShortcut({ name: "Regular Admin", email: "admin@example.test", active: false, onOpen() { opened++; } });
  assert.ok(isValidElement<{ onClick: () => void }>(element));
  assert.equal(element.type, "button");
  element.props.onClick();
  assert.equal(opened, 1);
  const html = renderToStaticMarkup(element);
  assert.match(html, /Open profile for Regular Admin/);
  assert.match(html, /admin@example.test/);
  assert.doesNotMatch(html, /aria-current|Admin accounts/);
});

test("profile displays the account email and phone contact and escapes stored values", () => {
  const html = renderToStaticMarkup(createElement(AdminProfilePage, { name: "Maria <Cruz>", email: "maria@example.test", department: "Operations & Planning", workPhone: "local 123" }));
  assert.match(html, /<section[^>]*id="admin_profile_workspace"/);
  assert.match(html, /Your profile/);
  for (const value of ["Name", "Maria &lt;Cruz&gt;", "Email", "maria@example.test", "Department", "Operations &amp; Planning", "Contact", "local 123"]) assert.ok(html.includes(value), value);
  assert.doesNotMatch(html, /bg-linear-to-r|<button|<input|<Cruz>|<dialog|aria-modal|Close profile|Back to civilian map/);
});

test("Admin profile exposes account management and shows fallbacks for missing details", () => {
  const staffAccounts = createElement(AdminAccountsPanel, { currentUserId: "admin", fetchAsAdmin: noFetchDuringRender });
  const html = renderToStaticMarkup(createElement(AdminProfilePage, { name: "  ", email: "admin@example.test", department: "  ", staffAccounts }));
  assert.match(html, />admin<\/dd>/);
  assert.match(html, />Not set<\/dd>/);
  assert.match(html, />Admin<\/dd>/);
  assert.match(html, /<\/dl>.*<h2[^>]*>Personnel directory<\/h2>.*New account/);
  assert.doesNotMatch(html, /Manage staff accounts/);
});

test("the Admin personnel directory includes account actions directly below profile details", () => {
  const staffAccounts = createElement(AdminAccountsPanel, { currentUserId: "admin", fetchAsAdmin: noFetchDuringRender });
  const html = renderToStaticMarkup(createElement(AdminProfilePage, { name: "Maria Cruz", email: "maria@example.test", department: "Operations", staffAccounts }));
  assert.match(html, /<\/dl>.*<h2[^>]*>Personnel directory<\/h2>.*<table/);
  assert.match(html, /Search personnel/);
  assert.match(html, /<th[^>]*>Personnel<\/th>.*<th[^>]*>Email<\/th>.*<th[^>]*>Department<\/th>.*<th[^>]*>Access type<\/th>.*<th[^>]*>Phone Contact<\/th>/);
  assert.match(html, /New account.*Last sign-in.*Actions/);
  assert.doesNotMatch(html, /View staff accounts|<dialog/);
});

test("profile names fall back to the email sign-in name when no display name is saved", () => {
  const html = renderToStaticMarkup(createElement(AdminProfilePage, { name: "  ", email: "operator@example.test", department: "" }));
  assert.match(html, />operator<\/dd>/);
  assert.match(html, />Admin<\/dd>/);
  assert.doesNotMatch(html, /Personnel directory/);
});

test("signed-in profile renders Option C 3-card layout with direct Edit profile and Change password triggers, Last sign-in in Security, and zero field duplication", () => {
  const html = renderToStaticMarkup(createElement(AdminProfilePage, {
    name: "Admin Demo",
    email: "admin@campcrame.gov.ph",
    department: "DICTM",
    workPhone: "+63 917 123 4567",
    lastSignInAt: "2026-11-19T00:30:00.000Z",
    emailChange: {
      request: async () => "next@campcrame.gov.ph",
      verify: async () => true,
    },
    passwordChange: {
      update: async () => "updated" as const,
      sendCode: async () => {},
    },
    onSave: async () => {},
  }));
  assert.match(html, /Profile &amp; Contact/);
  assert.match(html, /Edit profile/);
  assert.match(html, />Security<\/h2>/);
  assert.match(html, /Change password/);
  assert.match(html, /Email OTP Verification/);
  assert.match(html, /Last sign-in/);
  assert.match(html, /Nov 19, 2026/);
  assert.equal((html.match(/admin@campcrame\.gov\.ph/g) ?? []).length, 1);
  assert.doesNotMatch(html, /<input|Save Profile Changes|Update Password|Read-only|Locked|Editing unlocked|2FA Enforced|Reset 2FA|Current Password|Personnel directory/);
});

test("Personnel directory exposes role, facility, and archived filters alongside search", () => {
  const html = renderToStaticMarkup(createElement(AdminAccountsPanel, { currentUserId: "admin", fetchAsAdmin: noFetchDuringRender }));
  assert.match(html, /aria-label="Search personnel"/);
  assert.match(html, /aria-label="Filter by role"/);
  assert.match(html, /All Roles.*<option value="admin">Admin<\/option>.*<option value="editor">Editor<\/option>/);
  assert.match(html, /<option value="archived">Archived \(0\)<\/option>/);
  assert.match(html, /aria-label="Filter by facility"/);
  assert.match(html, /All Facilities/);
  assert.match(html, /aria-pressed="false"[^>]*>.*Archived \(0\)/);
});

test("officer interactive profile keeps account management hidden and exposes Edit profile directly", () => {
  const html = renderToStaticMarkup(createElement(AdminProfilePage, {
    name: "Officer Cruz",
    email: "officer@campcrame.gov.ph",
    department: "Gate 2",
    roleLabel: "Gate officer",
    onSave: async () => {},
  }));
  assert.match(html, /<h1[^>]*>Your profile<\/h1>/);
  assert.match(html, /Edit profile/);
  assert.match(html, />Gate officer<\/dd>/);
  assert.doesNotMatch(html, /<input|Personnel directory|Account &amp; Staff Management/);
});

test("invite link parsing and password creation UI support Gmail invitation links", () => {
  assert.equal(readStaffInviteFromUrl({ search: "", hash: "" }), null);
  assert.equal(readStaffInviteFromUrl({ search: "?token_hash=abc&type=recovery", hash: "" }), null);
  assert.deepEqual(
    readStaffInviteFromUrl({ search: "?token_hash=invite_hash_123&type=invite", hash: "" }),
    { kind: "token_hash", tokenHash: "invite_hash_123" },
  );
  assert.deepEqual(
    readStaffInviteFromUrl({ search: "", hash: "#access_token=at_123&refresh_token=rt_456&type=invite" }),
    { kind: "session", accessToken: "at_123", refreshToken: "rt_456" },
  );
  assert.deepEqual(
    readStaffInviteFromUrl({ search: "", hash: "#error=access_denied&error_code=otp_expired&type=invite" }),
    { kind: "error", message: "This invitation link is invalid or has expired. Ask an administrator to send a new account invite." },
  );

  const setupHtml = renderToStaticMarkup(createElement(AdminInvitePasswordSetup, {
    invite: { kind: "token_hash", tokenHash: "invite_hash_123" },
    onComplete() {},
    onBack() {},
  }));
  assert.match(setupHtml, /Set your password/);
  assert.match(setupHtml, /Use 12–128 characters with at least one uppercase letter \(A–Z\) and one number \(0–9\)/);
  assert.match(setupHtml, /New password.*Confirm new password.*Create password/);

  const errorHtml = renderToStaticMarkup(createElement(AdminInvitePasswordSetup, {
    invite: { kind: "error", message: "This invitation link is invalid or has expired. Ask an administrator to send a new account invite." },
    onComplete() {},
    onBack() {},
  }));
  assert.match(errorHtml, /Invitation unavailable.*invalid or has expired.*Back to sign in/);
});
