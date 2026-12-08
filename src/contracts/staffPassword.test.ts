import assert from "node:assert/strict";
import test from "node:test";
import { generateStaffInitialPassword, isValidStaffPassword, staffPasswordMaxLength } from "./staffPassword";

test("initial staff passwords include the name and satisfy the password policy for varied names", () => {
  assert.equal(generateStaffInitialPassword("   "), "");
  for (const name of ["ITMS Lobby", "a", "123", "José María", "李明", "🙂", "A".repeat(100)]) {
    const password = generateStaffInitialPassword(name);
    assert.equal(isValidStaffPassword(password), true);
    assert.ok(password.length <= staffPasswordMaxLength);
    assert.match(password, /^[A-Za-z0-9]+-A7[0-9a-f]{32}$/);
  }
  assert.match(generateStaffInitialPassword("ITMS Lobby"), /^ITMSLobby-/);
  assert.match(generateStaffInitialPassword("José María"), /^JoseMaria-/);
});

test("the same staff name receives an independent random initial password each time", () => {
  const passwords = new Set(Array.from({ length: 20 }, () => generateStaffInitialPassword("Officer Cruz")));
  assert.equal(passwords.size, 20);
});
