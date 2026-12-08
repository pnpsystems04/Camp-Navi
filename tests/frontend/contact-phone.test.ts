import assert from "node:assert/strict";
import test from "node:test";
import { isCampusPhoneNumber } from "../../src/features/navigation/contactPhone";

test("campus contacts support existing landlines and extensions while rejecting malformed values", () => {
  for (const value of ["(02) 8723-0401", "02 8723-0401 local 123", "+63 (02) 8723-0401 local 5301", "+63 2 8723 0401", "8723-0401", "local 5301", "5301"]) {
    assert.equal(isCampusPhoneNumber(value), true, value);
  }
  for (const value of ["", "hello", "12", "1234567", "8723-0401<script>", "02 8723-0401 local abc", "99999999999999999"]) {
    assert.equal(isCampusPhoneNumber(value), false, value);
  }
});
