import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import VisitorActivityModal from "../../src/components/admin/VisitorActivityModal";
import NetworkBuilderHeader from "../../src/components/network/NetworkBuilderHeader";
import type { VisitorLedgerEntry } from "../../src/features/live/visitorLedger";

const entry:VisitorLedgerEntry={key:"session:a",visitId:null,sessionId:"a",name:"Visitor <A>",events:[],updatedAt:"2026-10-22T00:00:00Z"};
test("visitor dialog separates activity review from audited protected-profile access",()=>{
 const html=renderToStaticMarkup(createElement(VisitorActivityModal,{entry,liveEvents:[],loadPage:async()=>({items:[],hasMore:false,nextCursor:null}),onClose(){},onOpenProfile(){}}));
 assert.match(html,/<dialog/); assert.match(html,/Close visitor activity/);
 assert.match(html,/No registration record is linked/); assert.doesNotMatch(html,/Open protected profile/);
 const registered=renderToStaticMarkup(createElement(VisitorActivityModal,{entry:{...entry,visitId:"visit-a"},liveEvents:[],loadPage:async()=>({items:[],hasMore:false,nextCursor:null}),onClose(){},onOpenProfile(){}}));
 assert.match(registered,/Open protected profile/); assert.doesNotMatch(registered,/Valid ID front/);
});
test("compact builder keeps file permissions while exposing secondary actions through a named menu",()=>{
 const html=renderToStaticMarkup(createElement(NetworkBuilderHeader,{name:"Camp Crame",view:"2d",drawing:true,canSave:false,saving:false,showNames:true,showReference:false,referenceTrigger:null,onView(){},onNames(){},onReference(){},onPreview(){},onOpen(){},onSave(){},onHelp(){}}));
 assert.match(html,/More builder actions/); assert.match(html,/Map view options/);
 assert.match(html,/<b class="network-map-title">Map Builder<\/b>/);
 assert.match(html,/disabled=""[^>]*aria-label="Save network"/);
 assert.match(html,/Map management/); assert.match(html,/Google Maps reference/); assert.match(html,/Visitor view/);
});
