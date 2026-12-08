import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AdminPasswordRecovery, { RecoveryCodeInput } from "../../src/components/admin/AdminPasswordRecovery";

test("six visual OTP slots retain one labeled native input, paste/autofill semantics, and leading zeros", () => {
  const html = renderToStaticMarkup(createElement(RecoveryCodeInput, { value: "000042", disabled: false, invalid: false, onChange() {} }));
  assert.equal((html.match(/<input\b/g) || []).length, 1);
  assert.equal((html.match(/class="recovery-code-slot"/g) || []).length, 6);
  assert.match(html, /value="000042"/);
  assert.match(html, /inputMode="numeric"/);
  assert.match(html, /autoComplete="one-time-code"/);
  assert.match(html, /aria-hidden="true"/);
  assert.match(html, /<label[^>]*for="recovery-code"[^>]*>Six-digit recovery code<\/label>/);
  assert.match(html, /aria-describedby="admin-recovery-description recovery-code-hint"/);
  assert.match(html, /Checks automatically/);
});

test("code rejection is associated with its native field and loading can disable entry", () => {
  const html = renderToStaticMarkup(createElement(RecoveryCodeInput, { value: "111111", disabled: true, invalid: true, onChange() {} }));
  assert.match(html, /aria-invalid="true"/);
  assert.match(html, /aria-describedby="admin-recovery-description recovery-code-hint admin-recovery-error"/);
  assert.match(html, /<input[^>]*disabled=""/);
});

test("recovery starts with a focused task and explains undeliverable demo addresses only when applicable", () => {
  const render = (email: string) => renderToStaticMarkup(createElement(AdminPasswordRecovery, { initialEmail: email, onBack() {} }));
  const normal = render("admin@example.test");
  assert.match(normal, /Forgot password\?/);
  assert.match(normal, /Registered email address/);
  assert.match(normal, /Back to sign in/);
  assert.doesNotMatch(normal, /demo address/);
  assert.match(render("admin@campnavi.local"), /This demo address cannot receive email/);
});

test("app defaults to light theme instead of system dark preference", () => {
  const appSource = fs.readFileSync(path.resolve(process.cwd(), "src/App.tsx"), "utf-8");
  assert.match(appSource, /return saved \?\? false;/);
  assert.doesNotMatch(appSource, /prefers-color-scheme: dark/);
});

test("landing page shifts campus outline background upward below header", () => {
  const landingSource = fs.readFileSync(path.resolve(process.cwd(), "src/components/LandingPage.tsx"), "utf-8");
  assert.match(landingSource, /src=\{campusOutline\}[^>]*-top-14 sm:-top-20 lg:-top-24/);
  assert.match(landingSource, /className="absolute -left-1\/4 top-6 h-\[900px\]/);
});

test("recovery client and email templates enforce six-digit OTP codes without magic links", () => {
  const supabaseSource = fs.readFileSync(path.resolve(process.cwd(), "src/lib/supabase.ts"), "utf-8");
  assert.match(supabaseSource, /detectSessionInUrl:\s*false/);
  for (const templateFile of [
    "supabase/templates/admin-password-recovery.html",
    "supabase/templates/staff-reauthentication.html",
  ]) {
    const html = fs.readFileSync(path.resolve(process.cwd(), templateFile), "utf-8");
    assert.match(html, /\{\{\s*\.Token\s*\}\}/);
    assert.doesNotMatch(html, /ConfirmationURL|<a\s+href/i);
  }
});
