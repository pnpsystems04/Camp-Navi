import assert from "node:assert/strict";
import test from "node:test";
import { addEntrance, addWalkway, checkNetwork, connectJunction, createNavigationNetwork, deleteNodes, deletePathsAndNodes, deleteSelection, distanceMeters, edgeLength, findLooseNodeIds, moveNode, parseNetwork, publicNetwork, reachableNodes, searchPlaces } from "./graph";
import type { Coordinate, NavigationNetwork } from "./types";

const a: Coordinate=[121.053,14.608], b: Coordinate=[121.0534,14.608];
const middle: Coordinate=[121.0532,14.608], north: Coordinate=[121.0532,14.6083], south: Coordinate=[121.0532,14.6077];
function blank(): NavigationNetwork { return {version:1,name:"Fixture",entryNodeId:"gate",nodes:[{id:"gate",point:a}],edges:[],places:[],entrances:[]}; }

test("new workspace uses building names without fabricating placements or routes",() => {
  const graph=createNavigationNetwork();assert.equal(graph.edges.length,0);assert.equal(graph.nodes.length,1);
  assert.ok(graph.places.length>=5);assert.ok(graph.places.every((place) => place.point===null));assert.deepEqual(parseNetwork(graph),graph);
});
test("path endpoints reuse the gate and existing node IDs",() => {
  let graph=addWalkway(blank(),[a,middle]);graph=addWalkway(graph,[middle,b]);
  assert.equal(graph.nodes.length,3);assert.equal(graph.edges[0].source,"gate");assert.equal(graph.edges[0].target,graph.edges[1].source);
  assert.equal(reachableNodes(graph).size,3);assert.deepEqual(parseNetwork(graph),graph);
});
test("attaching a branch to a path midpoint splits the segment into a T junction",() => {
  const graph=addWalkway(addWalkway(blank(),[a,b]),[north,middle]);
  assert.equal(graph.edges.length,3);const junction=graph.nodes.find((node) => distanceMeters(node.point,middle)<0.01)!;
  assert.equal(graph.edges.filter((edge) => edge.source===junction.id || edge.target===junction.id).length,3);
  assert.equal(reachableNodes(graph).size,4);assert.deepEqual(parseNetwork(graph),graph);
});
test("a geometric crossing is disconnected until the explicit junction command",() => {
  const separate=addWalkway(addWalkway(blank(),[a,b]),[south,north]);
  assert.equal(reachableNodes(separate).size,2);
  const connected=connectJunction(separate,middle);
  assert.equal(connected.edges.length,4);assert.equal(reachableNodes(connected).size,5);assert.deepEqual(parseNetwork(connected),connected);
  assert.throws(() => connectJunction(blank(),north),/Click a path/);
});
test("moving a junction updates every incident endpoint and preserves interior bends",() => {
  const graph=addWalkway(addWalkway(blank(),[a,middle]),[middle,north,b]);const node=graph.nodes.find((node) => distanceMeters(node.point,middle)<0.01)!;
  const point: Coordinate=[middle[0]+0.00002,middle[1]+0.00002], moved=moveNode(graph,node.id,point);
  assert.deepEqual(moved.edges[0].coordinates.at(-1),point);assert.deepEqual(moved.edges[1].coordinates[0],point);
  assert.deepEqual(moved.edges[1].coordinates[1],north);assert.deepEqual(parseNetwork(moved),moved);
});
test("explicit junctions merge coincident endpoint IDs and keep entrance links attached",() => {
  const original=addWalkway(blank(),[a,b]);const existing=original.edges[0].target;
  const graph: NavigationNetwork={...original,nodes:[...original.nodes,{id:"separate",point:b},{id:"north",point:north}],
    edges:[...original.edges,{id:"branch",source:"north",target:"separate",coordinates:[north,b],open:true,access:"public",direction:"both"}],
    places:[{id:"place",name:"Building",code:"B",aliases:[],point:north,access:"public"}],
    entrances:[{id:"entrance",placeId:"place",nodeId:"separate",name:"Door",approved:true}]};
  const joined=connectJunction(graph,b);assert.ok(!joined.nodes.some((node) => node.id==="separate"));
  assert.equal(joined.entrances[0].nodeId,existing);assert.equal(reachableNodes(joined).size,3);assert.deepEqual(parseNetwork(joined),joined);
});
test("entrances attach to a building and split an existing path at their doorway",() => {
  const original={...addWalkway(blank(),[a,b]),places:[{id:"place",name:"Public building",code:"PB",aliases:[],point:north,access:"public" as const}]};
  const connected=addEntrance(original,"place",middle);
  assert.equal(connected.edges.length,2);assert.equal(connected.entrances[0].placeId,"place");assert.equal(checkNetwork(connected).length,0);
  const disconnected=addEntrance(original,"place",north);assert.ok(checkNetwork(disconnected).some((issue) => issue.message.includes("not reachable")));
});
test("reachability honors closures, access, and walking direction",() => {
  const graph=addWalkway(blank(),[a,b]);const end=graph.edges[0].target;
  for(const changes of [{open:false},{access:"restricted" as const},{access:"personnel" as const},{direction:"reverse" as const}]) {
    assert.equal(reachableNodes({...graph,edges:[{...graph.edges[0],...changes}]}).has(end),false);
  }
  assert.equal(reachableNodes({...graph,edges:[{...graph.edges[0],direction:"forward"}]},end).has("gate"),false);
});
test("building search ranks exact aliases, then prefixes, then partial matches",() => {
  const graph={...blank(),places:[
    {id:"partial",name:"Office of NHQ services",code:"OTHER",aliases:[],point:a,access:"public" as const},
    {id:"prefix",name:"NHQ Annex",code:"ANNEX",aliases:[],point:a,access:"public" as const},
    {id:"exact",name:"National Headquarters",code:"NHQ",aliases:["Main building"],point:a,access:"restricted" as const},
  ]};
  assert.deepEqual(searchPlaces(graph,"  nHq  ").map((place) => place.id),["exact","prefix","partial"]);
  assert.equal(searchPlaces(graph," MAIN   building ")[0].id,"exact");
  assert.deepEqual(searchPlaces(graph,"nhq",true).map((place) => place.id),["prefix","partial"]);
});
test("public projection removes private places, paths, nodes, entrances, and reference artwork",() => {
  let graph=addWalkway(blank(),[a,b]);graph={...graph,nodes:[...graph.nodes,{id:"private-node",point:north}],
    places:[{id:"private-place",name:"Private",code:"P",aliases:[],point:north,access:"restricted"}],
    entrances:[{id:"private-entrance",placeId:"private-place",nodeId:"private-node",name:"Private door",approved:true}],
    reference:{image:"data:image/png;base64,AA==",corners:[a,b,north,south],opacity:0.5}};
  const publicGraph=publicNetwork(graph);assert.equal(publicGraph.places.length,0);assert.equal(publicGraph.entrances.length,0);
  assert.ok(!publicGraph.nodes.some((node) => node.id==="private-node"));assert.equal(publicGraph.reference,undefined);
});
test("imports reject broken topology, duplicate IDs, invalid numbers, and outside-camp coordinates",() => {
  const graph=addWalkway(blank(),[a,b]);
  for(const bad of [
    {...graph,nodes:[...graph.nodes,graph.nodes[0]]}, {...graph,nodes:[{...graph.nodes[0],point:[0,0]}]},
    {...graph,edges:[{...graph.edges[0],source:"missing"}]},
    {...graph,edges:[{...graph.edges[0],coordinates:[north,b]}]},
    {...graph,edges:[{...graph.edges[0],coordinates:[[NaN,14.608],b]}]},
    {...graph,edges:[{...graph.edges[0],open:"yes"}]},
  ]) assert.throws(() => parseNetwork(bad));
  assert.throws(() => addWalkway(blank(),[a,a]),/half a meter/);
  assert.throws(() => addWalkway(blank(),[a,[0,0]]),/inside Camp/);
});
test("deletion keeps the graph referentially valid and preserves the entry node",() => {
  const graph=addWalkway(blank(),[a,b]);const result=deleteSelection(graph,{kind:"node",id:graph.edges[0].target});
  assert.equal(result.edges.length,0);assert.deepEqual(parseNetwork(result),result);
  assert.throws(() => deleteSelection(graph,{kind:"node",id:"gate"}),/starting point/);
});

test("removing one path preserves adjacent paths and facility associations while reporting the connection gap", () => {
  let graph = addWalkway(blank(), [a, middle]);
  graph = addWalkway(graph, [middle, b]);
  graph = addWalkway(graph, [middle, north]);
  graph = addEntrance({ ...graph, places: [{ id: "destination", name: "Destination", code: "D", aliases: [], point: b, access: "public" }] }, "destination", b);
  const before = structuredClone(graph), removedId = graph.edges[1].id;
  const result = deleteSelection(graph, { kind: "edge", id: removedId });
  assert.deepEqual(graph, before);
  assert.deepEqual(result.edges.map((edge) => edge.id), graph.edges.filter((edge) => edge.id !== removedId).map((edge) => edge.id));
  assert.deepEqual(result.nodes, graph.nodes);
  assert.deepEqual(result.places, graph.places);
  assert.deepEqual(result.entrances, graph.entrances);
  assert.deepEqual(parseNetwork(result), result);
  assert.ok(checkNetwork(result).some((issue) => issue.id === "destination" && issue.message.includes("not reachable")));
});
test("geographic edge lengths include curves rather than a straight-line shortcut",() => {
  assert.ok(edgeLength([a,north,b])>distanceMeters(a,b)*1.3);
});

test("deleteNodes removes multiple selected nodes cleanly and protects Gate 2", () => {
  let graph = addWalkway(blank(), [a, middle]);
  graph = addWalkway(graph, [middle, b]);
  graph = addWalkway(graph, [middle, north]);
  const extraIds = graph.nodes.filter((node) => node.id !== "gate").map((node) => node.id);
  const middleNode = graph.nodes.find((node) => distanceMeters(node.point, middle) < 0.01)!;
  const endB = graph.nodes.find((node) => distanceMeters(node.point, b) < 0.01)!;
  const reduced = deleteNodes(graph, [middleNode.id, endB.id, "gate"]);
  assert.equal(reduced.nodes.some((node) => node.id === "gate"), true);
  assert.equal(reduced.nodes.some((node) => node.id === middleNode.id || node.id === endB.id), false);
  assert.equal(reduced.edges.length, 0);
  assert.equal(extraIds.length, 3);
  assert.deepEqual(parseNetwork(reduced), reduced);
  assert.throws(() => deleteNodes(graph, ["gate"]), /starting point/);
});

test("findLooseNodeIds and deletePathsAndNodes prune newly orphaned endpoints while keeping entrances and connected hubs", () => {
  let graph = addWalkway(blank(), [a, middle]);
  graph = addWalkway(graph, [middle, south]);
  graph = addWalkway(graph, [south, b]);
  graph = addEntrance({ ...graph, places: [{ id: "dest", name: "Dest", code: "D", aliases: [], point: b, access: "public" }] }, "dest", b);
  const looseId = "loose-node";
  graph = { ...graph, nodes: [...graph.nodes, { id: looseId, point: north }] };

  assert.deepEqual(findLooseNodeIds(graph), [looseId]);

  const middleEdge = graph.edges[1];
  const southEdge = graph.edges[2];
  const southNode = graph.nodes.find((node) => distanceMeters(node.point, south) < 0.01)!;
  const middleNode = graph.nodes.find((node) => distanceMeters(node.point, middle) < 0.01)!;
  const entranceNode = graph.nodes.find((node) => node.id === graph.entrances[0].nodeId)!;
  assert.deepEqual(new Set(findLooseNodeIds(graph, new Set([middleEdge.id, southEdge.id]))), new Set([looseId, southNode.id]));

  const cleaned = deletePathsAndNodes(graph, [middleEdge.id, southEdge.id], [looseId], { pruneOrphanedPathEndpoints: true });
  assert.equal(cleaned.nodes.some((node) => node.id === southNode.id || node.id === looseId), false);
  assert.equal(cleaned.nodes.some((node) => node.id === middleNode.id), true);
  assert.equal(cleaned.nodes.some((node) => node.id === entranceNode.id), true);
  assert.equal(cleaned.nodes.some((node) => node.id === "gate"), true);
  assert.deepEqual(parseNetwork(cleaned), cleaned);
});

test("public projection and public search exclude restricted officer condos while preserving quarters and dormitories", () => {
  let graph = addWalkway(blank(), [a, b]);
  graph = {
    ...graph,
    nodes: [...graph.nodes, { id: "condo-node", point: north }, { id: "quarters-node", point: south }],
    places: [
      { id: "campus-reference-5f706ee3b367bd6b", name: "CONDO 6", code: "", aliases: [], point: north, access: "public" },
      { id: "custom-condo", name: "Officer Housing", code: "OC", aliases: ["Officer Condominium"], point: north, access: "public" },
      { id: "quarters", name: "Fiscal quarters", code: "", aliases: [], point: south, access: "public" },
      { id: "dorm", name: "PNP Training Service Dormitory", code: "", aliases: [], point: south, access: "public" },
    ],
    entrances: [
      { id: "e-condo", placeId: "campus-reference-5f706ee3b367bd6b", nodeId: "condo-node", name: "Door", approved: true },
      { id: "e-quarters", placeId: "quarters", nodeId: "quarters-node", name: "Door", approved: true },
    ],
  };

  assert.deepEqual(searchPlaces(graph, "", true).map((place) => place.id), ["quarters", "dorm"]);
  assert.deepEqual(searchPlaces(graph, "condo", true), []);
  assert.deepEqual(searchPlaces(graph, "condominium", true), []);
  const pub = publicNetwork(graph);
  assert.deepEqual(pub.places.map((place) => place.id), ["quarters", "dorm"]);
  assert.deepEqual(pub.entrances.map((entrance) => entrance.id), ["e-quarters"]);
  assert.equal(pub.nodes.some((node) => node.id === "condo-node"), false);
});
