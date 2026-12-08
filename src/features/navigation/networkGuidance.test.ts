import assert from "node:assert/strict";
import test from "node:test";
import { advanceNetworkProgress, canDisplayNetworkPosition, classifyNetworkBoundary, createNetworkManeuvers, initialNetworkProgress, locationQuality, matchNetworkPosition, projectOnRoute, splitRouteProgress, type NetworkFix } from "./networkGuidance";
import type { Coordinate, NavigationNetwork, NetworkRoute } from "../network/types";
import { distanceMeters, edgeLength } from "../network/graph";
import { createCrameCampusNetwork } from "../network/crameCampusNetwork";
import { draftRouteNetwork } from "../network/networkReview";
import { solveClientNavigationRoute } from "../network/clientRouteSolver";

const a: Coordinate = [121.053, 14.608], b: Coordinate = [121.0533,14.608], c: Coordinate = [121.0533,14.6077];
const network: NavigationNetwork = { version: 1, name: "Synthetic guidance fixture", entryNodeId: "a", nodes: [{id:"a",point:a},{id:"b",point:b},{id:"c",point:c}], edges: [{id:"ab",source:"a",target:"b",coordinates:[a,b],open:true,access:"public",direction:"both"},{id:"bc",source:"b",target:"c",coordinates:[b,c],open:true,access:"public",direction:"both"}], places:[{id:"destination",name:"Fixture",code:"FIX",aliases:[],point:c,access:"public"}], entrances:[{id:"door",placeId:"destination",nodeId:"c",name:"Fixture entrance",approved:true}] };
const route: NetworkRoute = {status:"found",networkId:"fixture",coordinates:[a,b,c],distanceM:edgeLength([a,b,c]),edgeIds:["ab","bc"],stops:["destination"],legs:[{placeId:"destination",distanceM:edgeLength([a,b,c]),coordinates:[a,b,c]}]};
const fix = (point: Coordinate, updatedAt = 100_000, accuracy = 5): NetworkFix => ({point,updatedAt,accuracy,source:"device"});

test("a fresh approximate location can recenter the map without becoming a guidance fix", () => {
  const approximate = fix(a, 100_000, 80);
  assert.equal(canDisplayNetworkPosition(approximate, 100_000), true);
  assert.equal(locationQuality(approximate, 100_000), "weak");
  assert.equal(matchNetworkPosition(network, approximate), null);
  const progress = advanceNetworkProgress(network, route, { ...approximate, point: c }, initialNetworkProgress(), 100_000);
  assert.equal(progress.arrived, false);
  assert.equal(progress.offsetM, 0);
  assert.equal(canDisplayNetworkPosition(fix(a), 100_000), true);
  for (const candidate of [null, fix(a, 84_999, 80), fix(a, 101_001, 80), fix(a, NaN), fix([NaN, 14]), fix([181, 14]), fix([121, 91]), fix(a, 100_000, NaN), fix(a, 100_000, -1), { ...approximate, accuracy: null }]) {
    assert.equal(canDisplayNetworkPosition(candidate, 100_000), false);
  }
  const simulated = { ...approximate, source: "simulated" as const };
  assert.equal(canDisplayNetworkPosition(simulated, 100_000), false);
  assert.equal(canDisplayNetworkPosition(simulated, 100_000, "simulation"), true);
});

test("location quality preserves source, actual age, invalid values, and future observations", () => {
  assert.equal(locationQuality(fix(a), 100_000), "fresh");
  assert.equal(locationQuality(fix(a), 116_000), "stale");
  assert.equal(locationQuality({...fix(a),source:"simulated"},100_000), "simulated");
  for(const accuracy of [NaN, Infinity, -1, 26]) assert.equal(locationQuality(fix(a,100_000,accuracy),100_000), "weak");
  assert.equal(locationQuality(fix(a,110_000),100_000), "weak");
});

test("soft matching projects a nearby fix and refuses ambiguous parallel paths", () => {
  const near = fix([a[0],a[1]+0.00005]);
  assert.ok(matchNetworkPosition(network, near));
  assert.ok(distanceMeters(near.point,a)>3);
  const parallel = structuredClone(network);
  const d: Coordinate = [a[0], a[1]+0.00006], e: Coordinate = [b[0], b[1]+0.00006];
  parallel.nodes.push({id:"d",point:d},{id:"e",point:e});
  parallel.edges.push({id:"de",source:"d",target:"e",coordinates:[d,e],open:true,access:"public",direction:"both"});
  assert.equal(matchNetworkPosition(parallel,fix([121.05315,14.60803])),null);
  assert.equal(matchNetworkPosition(parallel,fix([121.05315,14.60803]),{point:a,edgeId:"ab",distanceM:0})?.edgeId,"ab");
  parallel.edges[0].open=false;
  assert.notEqual(matchNetworkPosition(parallel,fix(a))?.edgeId,"ab");
});

test("structured maneuvers retain real turn geometry and route offsets", () => {
  const steps=createNetworkManeuvers(route,{destination:"Fixture office"});
  const turn=steps.find(step=>step.kind==="right");
  assert.deepEqual(turn?.point,b);
  assert.ok(Math.abs(turn!.offsetM-distanceMeters(a,b))<0.1);
  assert.equal(steps.at(-1)?.instruction,"Arrive at Fixture office.");
});

test("directions name routed streets without changing geometry, distances or turn offsets", () => {
  const named = structuredClone(network);
  named.edges[0].name = "First Street"; named.edges[1].name = "Second Street";
  const before = JSON.stringify(route);
  const steps = createNetworkManeuvers(route, { destination: "Fixture office" }, named.edges);
  assert.equal(steps[0].instruction, "Start on First Street.");
  assert.equal(steps.find(step => step.kind === "right")?.instruction, "Turn right onto Second Street.");
  assert.ok(Math.abs(steps[1].offsetM - distanceMeters(a, b)) < 0.1);
  assert.equal(steps.at(-1)?.instruction, "Arrive at Fixture office.");
  assert.equal(JSON.stringify(route), before);
  named.edges[1].name = "First Street";
  assert.equal(createNetworkManeuvers(route, {}, named.edges)[1].instruction, "Turn right to stay on First Street.");
});

test("street changes produce instructions on straight segments and reverse routes keep correct names", () => {
  const mid: Coordinate = [(a[0] + b[0]) / 2, a[1]];
  const named = structuredClone(network);
  named.edges = [
    { ...named.edges[0], id: "am", target: "mid", coordinates: [a, mid], name: "First Street" },
    { ...named.edges[0], id: "mb", source: "mid", coordinates: [mid, b], name: "Second Street" },
    { ...named.edges[1], name: "Third Street" },
  ];
  const straight = { ...route, edgeIds: ["am", "mb", "bc"], coordinates: [a, mid, b, c], legs: [{ ...route.legs[0], coordinates: [a, mid, b, c] }] };
  const continuation = createNetworkManeuvers(straight, {}, named.edges).find(step => step.kind === "continue");
  assert.equal(continuation?.instruction, "Continue onto Second Street.");
  assert.deepEqual(continuation.point, mid);
  assert.ok(Math.abs(continuation.offsetM - distanceMeters(a, mid)) < 0.1);
  const reversed = { ...straight, coordinates: [c, b, mid, a], edgeIds: ["bc", "mb", "am"], legs: [{ ...straight.legs[0], coordinates: [c, b, mid, a] }] };
  const reverseSteps = createNetworkManeuvers(reversed, {}, named.edges);
  assert.equal(reverseSteps[0].instruction, "Start on Third Street.");
  assert.equal(reverseSteps.find(step => step.kind === "left")?.instruction, "Turn left onto Second Street.");
});

test("unnamed, placeholder, closed and private paths do not borrow an unrelated street name", () => {
  const named = structuredClone(network);
  named.edges[0].name = "Proposed internal connection";
  named.edges.push({ ...named.edges[0], id: "unrouted-copy", name: "Unrelated Street" });
  let steps = createNetworkManeuvers(route, {}, named.edges);
  assert.equal(steps[0].instruction, "Follow the highlighted walking route.");
  assert.ok(steps.some(step => step.instruction === "Turn right onto the next mapped path."));
  assert.doesNotMatch(steps.map(step => step.instruction).join(" "), /Proposed|Unrelated Street/);
  named.edges[0].name = "Closed Street"; named.edges[0].open = false;
  named.edges[1].name = "Private Street"; named.edges[1].access = "restricted";
  steps = createNetworkManeuvers(route, {}, named.edges);
  assert.doesNotMatch(steps.map(step => step.instruction).join(" "), /Closed Street|Private Street|Unrelated Street/);
});

test("GPS partial edges recover exact street geometry and refuse ambiguous overlaps", () => {
  const named = structuredClone(network);
  named.edges[0].name = "First Street"; named.edges[1].name = "Second Street";
  const gpsRoute = solveClientNavigationRoute({ network: named, destinations: ["destination"], startPoint: [(a[0] + b[0]) / 2, a[1]] });
  assert.match(gpsRoute.edgeIds[0], /^gps_/);
  assert.equal(createNetworkManeuvers(gpsRoute, {}, named.edges)[0].instruction, "Start on First Street.");
  named.edges.push({ ...named.edges[0], id: "overlap", name: "Different Street" });
  assert.equal(createNetworkManeuvers(gpsRoute, {}, named.edges)[0].instruction, "Follow the highlighted walking route.");
});

test("the selected campus office route uses recorded General de los Reyes Street labels", () => {
  const campus = draftRouteNetwork(createCrameCampusNetwork());
  const campusRoute = solveClientNavigationRoute({ network: campus, destinations: ["campus-reference-f76648de36550ae7"] });
  const before = JSON.stringify(campusRoute);
  const steps = createNetworkManeuvers(campusRoute, Object.fromEntries(campus.places.map(place => [place.id, place.name])), campus.edges);
  assert.ok(steps.some(step => step.instruction.includes("General de los Reyes Street")));
  assert.doesNotMatch(steps.map(step => step.instruction).join(" "), /proposed|review required/i);
  assert.equal(JSON.stringify(campusRoute), before);
});

test("parallel branches remain ambiguous when their shared junction is far away",()=>{
  const fork=structuredClone(network);
  const end: Coordinate=[121.0533,14.60806];
  fork.nodes.push({id:"parallel-end",point:end});
  fork.edges.push({id:"parallel-branch",source:"a",target:"parallel-end",coordinates:[a,[121.053,14.60806],end],open:true,access:"public",direction:"both"});
  assert.equal(matchNetworkPosition(fork,fix([121.0532,14.60803])),null);
  assert.ok(matchNetworkPosition(fork,fix(a)));
});

test("small valid movements advance progress without changing route geometry", () => {
  const before=JSON.stringify(route);
  let state=advanceNetworkProgress(network,route,fix(a),initialNetworkProgress(),100_000);
  state=advanceNetworkProgress(network,route,fix([121.053025,14.608],103_000),state,103_000);
  assert.ok(state.offsetM>2&&state.offsetM<4);
  assert.equal(state.reroutePoint,null);
  assert.equal(JSON.stringify(route),before);
  const backwards=advanceNetworkProgress(network,route,fix(a,106_000),state,106_000);
  assert.equal(backwards.offsetM,state.offsetM);
});

test("stale, simulated, out-of-order, and implausible fixes cannot confirm arrival", () => {
  const state=advanceNetworkProgress(network,route,fix(a),initialNetworkProgress(),100_000);
  for(const candidate of [fix(c,80_000),{...fix(c,103_000),source:"simulated" as const},fix(c,99_000)]) assert.deepEqual(advanceNetworkProgress(network,route,candidate,state,103_000),state);
  const jumped=advanceNetworkProgress(network,route,fix([121.055,14.608],101_000),state,101_000);
  assert.equal(jumped.status,"uncertain");assert.equal(jumped.arrived,false);
});

test("arrival requires consecutive usable observations at the approved route end", () => {
  let state=initialNetworkProgress();
  for(const [point,time] of [[a,100_000],[b,110_000],[c,120_000],[c,123_000]] as const) state=advanceNetworkProgress(network,route,fix([...point],time),state,time);
  assert.equal(state.arrived,true);
  assert.equal(state.reroutePoint,null);
});

test("confirmed deviation reroutes only on another credible open path", () => {
  const alternate=structuredClone(network);
  const d: Coordinate=[121.053,14.60825], e: Coordinate=[121.0533,14.60825];
  alternate.nodes.push({id:"d",point:d},{id:"e",point:e});alternate.edges.push({id:"de",source:"d",target:"e",coordinates:[d,e],open:true,access:"public",direction:"both"});
  let state=advanceNetworkProgress(alternate,route,fix(a),initialNetworkProgress(),100_000);
  state=advanceNetworkProgress(alternate,route,fix(d,110_000),state,110_000);
  assert.equal(state.reroutePoint,null);
  state=advanceNetworkProgress(alternate,route,fix(d,113_000),state,113_000);
  assert.deepEqual(state.reroutePoint,d);
  assert.equal(state.status,"off_network");
  state=advanceNetworkProgress(alternate,route,fix(d,114_000),state,114_000);
  assert.equal(state.reroutePoint,null);
});

test("boundary uncertainty does not claim confirmed egress", () => {
  assert.equal(classifyNetworkBoundary(fix([121.053093,14.610426],100_000,20)),"uncertain");
  assert.equal(classifyNetworkBoundary(fix([121.058,14.611],100_000,5)),"outside");
});

test("route progress splitting retains geometry and avoids jumping to a loop endpoint", () => {
  const parts=splitRouteProgress(route.coordinates,10);
  assert.deepEqual(parts.completed[0],a);assert.deepEqual(parts.remaining.at(-1),c);
  assert.deepEqual(parts.completed.at(-1),parts.remaining[0]);
  const loop=[a,b,c,a];
  assert.ok(projectOnRoute(a,loop,0,30)!.offsetM<1);
});

test("already-there routes still require two accepted device fixes at the mapped entrance", () => {
  const atEntrance: NetworkRoute = { ...route, status: "already_there", coordinates: [c], distanceM: 0, edgeIds: [], legs: [{ placeId: "destination", distanceM: 0, coordinates: [c] }] };
  const first = advanceNetworkProgress(network, atEntrance, fix(c), initialNetworkProgress(), 100_000);
  assert.equal(first.arrived, false); assert.equal(first.arrivalCount, 1);
  const second = advanceNetworkProgress(network, atEntrance, fix(c, 101_000), first, 101_000);
  assert.equal(second.arrived, true); assert.equal(second.offsetM, 0);
  assert.equal(advanceNetworkProgress(network, atEntrance, { ...fix(c, 102_000), source: "simulated" }, initialNetworkProgress(), 102_000).arrived, false);
});

test("explicit simulation policy can replay arrival while operational guidance still rejects it", () => {
  const first = { ...fix(c), source: "simulated" as const };
  const second = { ...fix(c, 101_000), source: "simulated" as const };
  const atEntrance: NetworkRoute = { ...route, status: "already_there", coordinates: [c], distanceM: 0, edgeIds: [], legs: [{ placeId: "destination", distanceM: 0, coordinates: [c] }] };
  assert.equal(locationQuality(first, 100_000), "simulated");
  assert.equal(matchNetworkPosition(network, first), null);
  assert.ok(matchNetworkPosition(network, first, null, "simulation"));
  let state = advanceNetworkProgress(network, atEntrance, first, initialNetworkProgress(), 100_000, "simulation");
  assert.equal(state.arrived, false);
  state = advanceNetworkProgress(network, atEntrance, second, state, 101_000, "simulation");
  assert.equal(state.arrived, true);
  assert.equal(advanceNetworkProgress(network, atEntrance, second, initialNetworkProgress(), 101_000).arrived, false);
  assert.equal(matchNetworkPosition(network, { ...first, accuracy: 80 }, null, "simulation"), null);
});
