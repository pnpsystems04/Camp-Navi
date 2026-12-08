import assert from "node:assert/strict";
import test from "node:test";
import type { ActiveSession, AlertNotification } from "../../src/types";
import { snapshotCsv, snapshotDateStamp, snapshotDocument, snapshotTimestamp, visitorSnapshotRows } from "../../src/features/live/visitorSnapshotExport";

const session: ActiveSession = {
  sessionId: "session-a", userId: "user-a", userName: "Test Visitor", userType: "civilian",
  gateId: "gate-2", gateCode: "GATE_2", createdAt: "2026-11-04T08:00:00Z", lastActive: "2026-11-04T17:25:00Z",
  isGeofenced: true, isInRestrictedZone: false, status: "checked_out", latitude: 14.6, longitude: 121.05,
  lastLocationAt: "2026-11-04T08:30:00Z",
};
const event: AlertNotification = {
  id: "event-a", sessionId: "session-a", userName: "Test Visitor", userType: "civilian", kind: "checkin",
  severity: "info", timestamp: "2026-11-04T08:00:00Z", message: "Recorded check-in",
};

test("snapshot distinguishes session last activity from a recorded check-in and labels old GPS honestly", () => {
  const rows = visitorSnapshotRows([session], [event]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].eventType, "Session last activity");
  assert.equal(rows[0].status, "checked out");
  assert.equal(rows[0].timestamp, "11/5/2026, 1:25:00 AM");
  assert.match(rows[0].details, /Latest reported GPS: 14.600000, 121.050000; observed: 11\/4\/2026, 4:30:00 PM/);
  assert.doesNotMatch(rows[0].details, /Active visitor|current location/);
  assert.equal(rows[1].eventType, "Check-in");
  assert.equal(rows[1].timestamp, "11/4/2026, 4:00:00 PM");
  assert.equal(rows[1].gate, "GATE_2");
  const fallback = visitorSnapshotRows([{ ...session, lastActive: "", latitude: undefined, longitude: undefined }], [])[0];
  assert.equal(fallback.eventType, "Session created");
  assert.equal(fallback.timestamp, "11/4/2026, 4:00:00 PM");
  assert.match(fallback.details, /No reported GPS position/);
  assert.equal(snapshotTimestamp("bad date"), "Not recorded");
});

test("snapshot row, filename and document times stay Philippine time across device timezones", () => {
  const originalZone = process.env.TZ;
  const now = Date.parse("2026-11-04T17:25:00Z");
  const results: string[] = [];
  try {
    for (const zone of ["UTC", "America/Los_Angeles", "Asia/Manila"]) {
      process.env.TZ = zone;
      const rows = visitorSnapshotRows([session], [event]);
      assert.equal(snapshotDateStamp(now), "2026-11-05");
      const document = snapshotDocument(rows, now);
      assert.match(document, /Exported 11\/5\/2026, 1:25:00 AM · Philippine time \(Asia\/Manila\)/);
      assert.match(document, /This is not a complete visit history/);
      results.push(snapshotCsv(rows) + document);
    }
    assert.equal(results[0], results[1]);
    assert.equal(results[1], results[2]);
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
});

test("snapshot CSV preserves multiline Unicode text safely and document output escapes user markup", () => {
  const malicious = { ...event, userName: '  =HYPERLINK("test")', message: 'Visitor <script>alert(1)</script>, José\n"quoted"' };
  const rows = visitorSnapshotRows([], [malicious]);
  const csv = snapshotCsv(rows);
  assert.match(csv, /^Reference time \(Asia\/Manila\),Visitor,Role,Gate,Record type,Status,Details\r\n/);
  assert.ok(csv.includes('"\'  =HYPERLINK(""test"")"'));
  assert.ok(csv.includes('"Visitor <script>alert(1)</script>, José\n""quoted"""'));
  const document = snapshotDocument(rows, Date.parse("2026-11-04T17:25:00Z"));
  assert.ok(document.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!document.includes("<script>"));
});
