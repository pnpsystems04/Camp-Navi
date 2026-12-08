import assert from "node:assert/strict";
import test from "node:test";
import { visitorLedgerEntries, visitorLedgerForActivity, visitorEvents, type VisitorLedgerRecord } from "./visitorLedger";
import { dailyActivityLogs } from "./activityLog";
import type { ActiveSession, AlertNotification } from "../../types";
import { loadVisitorActivityPage } from "../../lib/activityHistory";

const record = (id:string, session_id:string|null):VisitorLedgerRecord => ({id,session_id,full_name:"Same visitor name",purpose:"Office visit",status:"checked_out",gate_code:"GATE_BONI_2",destination_name:"Public office",submitted_at:null,activated_at:null,checked_out_at:null,created_at:"2026-10-22T00:00:00Z"});
const event = (id:string,sessionId:string):AlertNotification => ({id,sessionId,userName:"Same visitor name",userType:"civilian",message:"Check-in",kind:"checkin",timestamp:"2026-10-22T01:00:00Z",severity:"info"});

test("visitor rows use exactly the dated activity pages without leaking other dates or later visit timestamps", () => {
  const events = [event("today", "session-a"), { ...event("yesterday", "session-b"), timestamp: "2026-10-21T01:00:00Z" }];
  const scoped = dailyActivityLogs(events, [], "2026-10-22", "", "all").map(log => log.rawObj);
  const records = [{ ...record("visit-a", "session-a"), checked_out_at: "2026-10-23T02:00:00Z" }, record("visit-b", "session-b")];
  const entries = visitorLedgerForActivity(records, [], scoped);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].visitId, "visit-a");
  assert.equal(entries[0].updatedAt, scoped[0].timestamp);
  assert.deepEqual(entries[0].events.map(event => event.id), ["today"]);
  assert.deepEqual(visitorLedgerForActivity(records, [], []), []);
});

test("date-scoped analytics still enrich exact live-visit links when the registration has no session ID", () => {
  const session: ActiveSession = { sessionId: "session-a", visitorVisitId: "visit-a", userId: "user", userName: "Name", userType: "civilian", gateId: "gate", gateCode: "gate", createdAt: "2026-10-22T00:00:00Z", lastActive: "2026-10-23T00:00:00Z", isGeofenced: true, isInRestrictedZone: false };
  const entries = visitorLedgerForActivity([record("visit-a", null)], [session], [event("selected-day", "session-a")]);
  assert.equal(entries[0].record?.id, "visit-a");
  assert.equal(entries[0].updatedAt, "2026-10-22T01:00:00Z");
});
test("visitor ledger joins archived records by exact session and keeps equal names separate", () => {
  const entries=visitorLedgerEntries([record("visit-a","session-a"),record("visit-b","session-b")],[],[event("a","session-a"),event("b","session-b"),event("c","session-c"),event("unlinked","")]);
  assert.equal(entries.length,3);
  assert.deepEqual(entries.find(e=>e.visitId==="visit-a")?.events.map(e=>e.id),["a"]);
  assert.deepEqual(entries.find(e=>e.visitId==="visit-b")?.events.map(e=>e.id),["b"]);
  assert.equal(entries.find(e=>e.sessionId==="session-c")?.visitId,null);
  assert.equal(entries.some(e=>e.events.some(e=>e.id==="unlinked")),false);
});
test("a live session can supply a missing link without overwriting a conflicting stored session", () => {
  const session:ActiveSession={sessionId:"session-live",userId:"user",userName:"Same visitor name",userType:"civilian",visitorVisitId:"visit",gateId:"gate",gateCode:"gate",createdAt:"2026-10-22T00:00:00Z",lastActive:"2026-10-22T02:00:00Z",isGeofenced:true,isInRestrictedZone:false};
  assert.equal(visitorLedgerEntries([record("visit",null)],[session],[]).length,1);
  const entries=visitorLedgerEntries([record("visit","session-original")],[session],[event("original","session-original"),event("live","session-live")]);
  assert.equal(entries.length,2);
  assert.deepEqual(entries.find(e=>e.visitId==="visit")?.events.map(e=>e.id),["original"]);
});
test("visitor timeline rejects unrelated events and merges latest live state without duplicates", () => {
  const original=event("a","session-a"),updated={...original,status:"resolved" as const};
  assert.deepEqual(visitorEvents("session-a",[original,event("b","session-b")],[updated]),[updated]);
  assert.deepEqual(visitorEvents(null,[original],[updated]),[]);
});
test("visitor history loader scopes every page, passes cancellation and rejects another session", async () => {
  const abort=new AbortController();
  const page=await loadVisitorActivityPage(async (input,init)=>{
    const url=new URL(String(input),"http://localhost");
    assert.equal(url.searchParams.get("sessionId"),"session-a");
    assert.equal(url.searchParams.get("cursor"),"older");
    assert.equal(init?.signal,abort.signal); assert.equal(init?.cache,"no-store");
    return Response.json({items:[event("a","session-a")],hasMore:false,nextCursor:null});
  },"session-a","older",abort.signal);
  assert.equal(page.items.length,1);
  await assert.rejects(loadVisitorActivityPage(async()=>Response.json({items:[event("b","session-b")],hasMore:false,nextCursor:null}),"session-a",null),/does not match/);
  await assert.rejects(loadVisitorActivityPage(async()=>{throw new Error("Should not query");},"",null),/linked visitor session/);
});
