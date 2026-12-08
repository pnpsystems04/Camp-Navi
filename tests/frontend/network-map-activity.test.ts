import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { latestActivityPerMap, MapActivityList } from "../../src/components/network/NetworkMapActivityHistory";
import { listNavigationMapActivity, type NavigationMapActivity, type RpcClient } from "../../src/lib/navigationNetwork";

const item: NavigationMapActivity = { id: "5", mapId: "11111111-1111-4111-8111-111111111111", mapName: "Main campus", revision: 3,
  action: "saved", editorId: "22222222-2222-4222-8222-222222222222", editorName: "Map Editor", occurredAt: "2026-11-08T09:30:00Z" };
function client(data: unknown) {
  const calls: unknown[] = [];
  const database: RpcClient = { rpc: async (name,args) => { calls.push({ name,args }); return { data,error:null }; } };
  return { database,calls };
}
test("map activity uses a bounded exact cursor and accepts validated shared attribution", async () => {
  const page = { items:[item],hasMore:true,nextCursor:item.id };
  const db = client(page);
  assert.deepEqual(await listNavigationMapActivity("7",db.database),page);
  assert.deepEqual(db.calls,[{name:"list_navigation_map_activity_v1",args:{p_before_id:"7",p_limit:20}}]);
  assert.deepEqual(await listNavigationMapActivity(null,client({items:[],hasMore:false,nextCursor:null}).database),{items:[],hasMore:false,nextCursor:null});
});
test("map activity rejects forged attribution, malformed cursors and overlapping or inconsistent pages", async () => {
  const db=client(null);
  await assert.rejects(listNavigationMapActivity("not-a-cursor",db.database),/valid activity page/);
  assert.deepEqual(db.calls,[]);
  for (const data of [
    {items:[{...item,editorId:"invalid"}],hasMore:false,nextCursor:null},
    {items:[{...item,action:"invented"}],hasMore:false,nextCursor:null},
    {items:[{...item,occurredAt:"yesterday"}],hasMore:false,nextCursor:null},
    {items:[item,item],hasMore:false,nextCursor:null},
    {items:[item],hasMore:true,nextCursor:"3"},
    {items:[],hasMore:true,nextCursor:"3"},
  ]) await assert.rejects(listNavigationMapActivity(null,client(data).database),/invalid map activity/);
  await assert.rejects(listNavigationMapActivity("5",client({items:[item],hasMore:false,nextCursor:null}).database),/pagination/);
});
test("activity identifies each map and editor, shows time ago with Philippine time details, and labels starting records", t => {
  t.mock.method(Date, "now", () => Date.parse("2026-11-08T14:30:00Z"));
  const html=renderToStaticMarkup(createElement(MapActivityList,{items:[item,{...item,id:"4",action:"baseline",mapName:"<script>Map</script>",editorName:"<img src=x>"}]}));
  assert.match(html,/>Saved<\/span>/);
  assert.match(html,/<dl><div><dt>By<\/dt><dd>Map Editor<\/dd><\/div>/);
  assert.match(html,/Main campus/);
  assert.match(html,/<div><dt>Revision<\/dt><dd>3<\/dd><\/div>/);
  assert.match(html,/>5h ago</);
  assert.match(html,/title="Nov 8, 2026, 5:30 PM · Philippine time"/);
  assert.match(html,/class="sr-only">Nov 8, 2026, 5:30 PM · Philippine time</);
  assert.match(html,/>Starting record<\/span>/);
  assert.match(html,/<dl><div><dt>Last edited by<\/dt><dd>&lt;img src=x&gt;<\/dd><\/div>/);
  assert.match(html,/<small>Latest known save before history tracking\.<\/small>/);
  assert.doesNotMatch(html,/<script|<img/);
  assert.match(html,/&lt;script&gt;/);
});
test("latestActivityPerMap collapses multiple revisions of the same map into its newest entry", () => {
  const otherMap = "33333333-3333-4333-8333-333333333333";
  const collapsed = latestActivityPerMap([
    { ...item, id: "9", revision: 7, action: "saved" },
    { ...item, id: "8", revision: 6, action: "saved" },
    { ...item, id: "3", revision: 1, action: "created" },
    { ...item, id: "2", mapId: otherMap, mapName: "Original map", revision: 1, action: "baseline" },
  ]);
  assert.deepEqual(collapsed.map(entry => ({ id: entry.id, mapId: entry.mapId, revision: entry.revision })), [
    { id: "9", mapId: item.mapId, revision: 7 },
    { id: "2", mapId: otherMap, revision: 1 },
  ]);
});
