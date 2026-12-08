import assert from "node:assert/strict";
import test from "node:test";
import {
  extractVisitorIdInfo,
  formatCaptureTimestamp,
} from "./visitorScanning";

test("extractVisitorIdInfo parses Philippine Driver's License name, type, and license number", () => {
  const sample = `
    REPUBLIC OF THE PHILIPPINES
    DEPARTMENT OF TRANSPORTATION
    LAND TRANSPORTATION OFFICE
    DRIVER'S LICENSE
    Last Name, First Name, Middle Name
    VASQUEZ, SEAN MARK PATRICIO
    Nationality Sex Date of Birth Weight (kg) Height(m)
    PHL M 2000/09/29 66 1.70
    Address
    194-E STA RITA MALINTA VALENZUELA
    CITY, NCR THIRD DISTRICT, 1440
    License No. Expiration Date Agency Code
    N26-24-017472 2028/09/29 N26
  `;
  const result = extractVisitorIdInfo(sample);
  assert.equal(result.idType, "Driver's License");
  assert.equal(result.idNumber, "N26-24-017472");
  assert.equal(result.fullName, "VASQUEZ, SEAN MARK PATRICIO");
  assert.equal(result.summary, "Driver's License · N26-24-017472");
  assert.ok(result.candidates.includes("VASQUEZ, SEAN MARK PATRICIO"));
});

test("extractVisitorIdInfo parses PhilSys and UMID multi-line formats", () => {
  const philsys = `
    REPUBLIKA NG PILIPINAS
    PHILIPPINE IDENTIFICATION CARD
    PCN 1234-5678-9012-3456
    Apelyido / Last Name
    DELA CRUZ
    Mga Pangalan / Given Names
    JUAN PEDRO
    Gitnang Apelyido / Middle Name
    REYES
  `;
  const philsysResult = extractVisitorIdInfo(philsys);
  assert.equal(philsysResult.idType, "PhilSys National ID");
  assert.equal(philsysResult.idNumber, "1234-5678-9012-3456");
  assert.equal(philsysResult.fullName, "DELA CRUZ, JUAN PEDRO REYES");

  const umid = `
    UNIFIED MULTI-PURPOSE ID
    CRN-0111-2233445-6
    SANTOS, MARIA CLARA
  `;
  const umidResult = extractVisitorIdInfo(umid);
  assert.equal(umidResult.idType, "UMID");
  assert.equal(umidResult.idNumber, "0111-2233445-6");
  assert.equal(umidResult.fullName, "SANTOS, MARIA CLARA");
});

test("extractVisitorIdInfo handles noisy or empty OCR output without throwing", () => {
  const empty = extractVisitorIdInfo("   \n  ");
  assert.equal(empty.fullName, "");
  assert.equal(empty.idType, "");
  assert.equal(empty.idNumber, "");
  assert.equal(empty.summary, "");
  assert.deepEqual(empty.candidates, []);
});

test("formatCaptureTimestamp formats local date and time consistently", () => {
  const sampleDate = new Date(2026, 10, 30, 14, 5, 9);
  assert.equal(formatCaptureTimestamp(sampleDate), "2026-11-30 14:05:09");
});
