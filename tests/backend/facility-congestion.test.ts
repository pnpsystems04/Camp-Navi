import assert from "node:assert/strict";
import test from "node:test";
import {
  computeCongestionLevel,
  buildFacilityCongestionReport,
  STANDARD_CAMP_FACILITIES,
} from "../../server/facilityCongestion";

test("computeCongestionLevel assigns appropriate levels based on visitor threshold", () => {
  const low = computeCongestionLevel(4);
  assert.equal(low.level, "light");
  assert.match(low.label, /Light Foot Traffic/);
  assert.ok(low.estimatedWaitMinutes <= 10);

  const med = computeCongestionLevel(15);
  assert.equal(med.level, "moderate");
  assert.match(med.label, /Moderate Queue/);
  assert.ok(med.estimatedWaitMinutes >= 15 && med.estimatedWaitMinutes <= 30);

  const high = computeCongestionLevel(32);
  assert.equal(high.level, "high");
  assert.match(high.label, /High Volume/);
  assert.ok(high.estimatedWaitMinutes >= 45);
});

test("buildFacilityCongestionReport populates standard Camp Crame facilities", () => {
  const report = buildFacilityCongestionReport([
    { code: "OSS", name: "One-Stop Shop", activeCount: 28 },
    { code: "FEO", name: "Firearms Office", activeCount: 12 },
  ]);

  assert.ok(report.facilities.length >= STANDARD_CAMP_FACILITIES.length);
  const oss = report.facilities.find((f) => f.code === "OSS");
  assert.ok(oss);
  assert.equal(oss?.activeCount, 28);
  assert.equal(oss?.level, "high");

  const feo = report.facilities.find((f) => f.code === "FEO");
  assert.ok(feo);
  assert.equal(feo?.activeCount, 12);
  assert.equal(feo?.level, "moderate");

  const gym = report.facilities.find((f) => f.code === "MPC_GYM");
  assert.ok(gym);
  assert.equal(gym?.activeCount, 0);
  assert.equal(gym?.level, "light");
});
