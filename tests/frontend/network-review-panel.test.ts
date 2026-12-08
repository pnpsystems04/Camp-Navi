import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import NetworkReviewPanel from "../../src/components/network/NetworkReviewPanel";
import { createNavigationNetwork } from "../../src/features/network/graph";
import { createCrameArterialNetwork } from "../../src/features/network/crameArterialNetwork";
import { createCrameCampusNetwork } from "../../src/features/network/crameCampusNetwork";

const noop=()=>{};
test("empty workspace offers a starter preview without claiming published routes",()=>{
  const html=renderToStaticMarkup(createElement(NetworkReviewPanel,{network:createNavigationNetwork(),onLoad:noop}));
  assert.match(html,/Preview full campus network/);assert.match(html,/166 catalogue access proposals/);
  assert.doesNotMatch(html,/Record field review/);
});

test("full campus coverage exposes honest connection gaps without offering a repeated import",()=>{
  const network=createCrameCampusNetwork();
  const html=renderToStaticMarkup(createElement(NetworkReviewPanel,{network,onLoad:noop,onInspect:noop}));
  assert.match(html,/166 of 169 catalogue names/);
  assert.match(html,/166 catalogue destinations currently have a path/);
  assert.match(html,/93 grouped listing locations/);
  assert.match(html,/not a count of verified buildings or doors/);
  assert.match(html,/Original source snapshot/);
  assert.match(html,/Inspect Oval inner loop/);assert.match(html,/Inspect EDSA footbridge fragment/);
  assert.doesNotMatch(html,/Preview full campus network/);
  network.entrances.forEach((entrance)=>{entrance.approved=false;});
  const changed=renderToStaticMarkup(createElement(NetworkReviewPanel,{network,onLoad:noop}));
  assert.match(changed,/0 catalogue destinations currently have a path/);
});

test("review status escapes note text and keeps review attestation in the publish dialog",()=>{
  const network=createCrameArterialNetwork();network.review!.note='<img src=x onerror=alert(1)>';
  const html=renderToStaticMarkup(createElement(NetworkReviewPanel,{network,onLoad:noop}));
  assert.match(html,/Proposed draft/);assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img/);
  assert.doesNotMatch(html,/Record field review/);
});
