import assert from "node:assert/strict";
import test from "node:test";
import { activateNavigationNetwork, calculateNetworkRoute, loadNavigationNetwork, NETWORK_CHANGED_EVENT, saveNavigationNetwork } from "../../src/lib/navigationNetwork";
import { createNavigationNetwork } from "../../src/features/network/graph";
import { createCrameArterialNetwork } from "../../src/features/network/crameArterialNetwork";
import { createCrameCampusNetwork } from "../../src/features/network/crameCampusNetwork";
import { confirmNetworkReview } from "../../src/features/network/networkReview";

function client(data:unknown,error:{message:string;code?:string}|null=null){
  const calls:Array<{name:string;args:Record<string,unknown>}>=[];
  return {calls,rpc:async(name:string,args:Record<string,unknown>) => {calls.push({name,args});return {data,error};}};
}

test("travel mode requests use the server mode endpoint and reject a route for the other mode", async () => {
  const route = { travelMode: "vehicle", status: "found", networkId: "42", coordinates: [[121.053,14.608],[121.0534,14.608]], edgeIds: ["road"], distanceM: 43, stops: ["place"], legs: [{ placeId: "place", distanceM: 43, coordinates: [[121.053,14.608],[121.0534,14.608]] }] };
  const db = client(route);
  await calculateNetworkRoute({ networkId: "42", destinations: ["place"], travelMode: "vehicle" }, db);
  assert.equal(db.calls[0].name, "calculate_navigation_route_v2");
  assert.equal(db.calls[0].args.p_travel_mode, "vehicle");
  assert.equal(db.calls[0].args.p_draft, null);
  await assert.rejects(calculateNetworkRoute({ networkId: "42", destinations: ["place"], travelMode: "walk" }, client(route)), /did not match/);
});
test("workspace save accepts incomplete graphs without activation or routing",async() => {
  const db=client({savedAt:"2026-10-17T00:00:00Z"});const graph=createNavigationNetwork();
  await saveNavigationNetwork(graph,db);assert.deepEqual(db.calls.map((call) => call.name),["save_navigation_network_v1"]);
  assert.deepEqual((await loadNavigationNetwork(true,client({network:graph,networkId:null,savedAt:"2026-10-17T00:00:00Z"})))?.network,graph);
});
test("routing and activation never transmit private reference artwork",async() => {
  const graph=createNavigationNetwork();graph.reference={image:"data:image/png;base64,AA==",opacity:0.5,corners:[[121.05,14.61],[121.056,14.61],[121.056,14.605],[121.05,14.605]]};
  const active=client({networkId:"42"});await activateNavigationNetwork(graph,active);assert.equal((active.calls[0].args.p_network as Record<string,unknown>).reference,undefined);
  const route=client(null,{message:"NO_AVAILABLE_ROUTE"});await assert.rejects(calculateNetworkRoute({network:graph,destinations:["place"]},route),/No available route/);
  assert.equal((route.calls[0].args.p_draft as Record<string,unknown>).reference,undefined);
});
test("routing rejects mismatched releases, destinations, malformed geometry and nonfinite distances",async() => {
  const route={status:"found",networkId:"42",coordinates:[[121.053,14.608],[121.0534,14.608]],edgeIds:["path"],distanceM:43,stops:["place"],legs:[{placeId:"place",distanceM:43,coordinates:[[121.053,14.608],[121.0534,14.608]]}]};
  assert.equal((await calculateNetworkRoute({networkId:"42",destinations:["place"]},client(route))).distanceM,43);
  for(const bad of [{...route,networkId:"41"},{...route,stops:["other"]},{...route,distanceM:NaN},{...route,coordinates:[[null,14.608]]},{...route,legs:[]}]) {
    await assert.rejects(calculateNetworkRoute({networkId:"42",destinations:["place"]},client(bad)),/did not match/);
  }
});
test("public route calls cannot contain a draft network unless explicitly supplied",async() => {
  const db=client(null,{code:"PGRST202",message:"missing"});await assert.rejects(calculateNetworkRoute({destinations:["place"],networkId:"42"},db),/setup is not installed/);
  assert.equal(db.calls[0].args.p_draft,null);assert.equal(db.calls[0].args.p_expected_network_id,"42");
});

test("an in-memory public snapshot never becomes an administrator draft RPC and notifies active listeners on NETWORK_CHANGED", async () => {
  const db=client(null,{message:"NETWORK_CHANGED"});
  let changedEvents=0;
  const target=new EventTarget();
  const previousWindow=(globalThis as {window?:EventTarget}).window;
  (globalThis as {window?:EventTarget}).window=target;
  target.addEventListener(NETWORK_CHANGED_EVENT,()=>{changedEvents+=1;});
  try {
    await assert.rejects(calculateNetworkRoute({network:createNavigationNetwork(),networkId:"42",destinations:["place"]},db),/map changed/);
  } finally {
    if(previousWindow===undefined) delete (globalThis as {window?:EventTarget}).window;
    else (globalThis as {window?:EventTarget}).window=previousWindow;
  }
  assert.equal(changedEvents,1);
  assert.equal(db.calls[0].args.p_draft,null);
  assert.equal(db.calls[0].args.p_expected_network_id,"42");
});

test("reviewed networks require the server policy before activation", async () => {
  const graph=createNavigationNetwork();
  graph.review={status:"verified",source:"Fixture",note:"Synthetic test review only",reviewedBy:"qa",reviewedAt:"2026-10-21T00:00:00Z"};
  for (const version of [1, 2]) {
    const old=client({version});
    await assert.rejects(activateNavigationNetwork(graph,old),/source review guard/);
    assert.deepEqual(old.calls.map(call=>call.name),["navigation_network_policy_v1"]);
  }
  const calls:string[]=[];
  const db={rpc:async(name:string)=>{calls.push(name);return {data:name==="navigation_network_policy_v1"?{version:3}:{networkId:"42"},error:null};}};
  assert.equal(await activateNavigationNetwork(graph,db),"42");
  assert.deepEqual(calls,["navigation_network_policy_v1","activate_navigation_network_v1"]);
});

test("source-derived imports cannot publish with missing review even after the Gate connector is deleted", async () => {
  for (const create of [createCrameArterialNetwork, createCrameCampusNetwork]) {
    for (const deleteConnector of [false, true]) {
      const graph=create(); delete graph.review;
      if (deleteConnector) graph.edges=graph.edges.filter((edge)=>!edge.id.endsWith("gate-connection"));
      const db=client({networkId:"42"});
      await assert.rejects(activateNavigationNetwork(graph,db),/field and access review/);
      assert.equal(db.calls.length,0);
    }
  }
});

test("reviewed source imports require the corrected server policy before publication", async () => {
  const graph=confirmNetworkReview(createCrameCampusNetwork(),"qa","Synthetic fixture review only; not field approval.");
  const old=client({version:2});
  await assert.rejects(activateNavigationNetwork(graph,old),/source review guard/);
  assert.deepEqual(old.calls.map((call)=>call.name),["navigation_network_policy_v1"]);
});
