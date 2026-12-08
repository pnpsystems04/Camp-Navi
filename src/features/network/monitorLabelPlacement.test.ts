import assert from "node:assert/strict";
import test from "node:test";
import { placeMonitorLabel, projectedBounds } from "./monitorLabelPlacement";

const viewport = { left: 0, top: 0, right: 800, bottom: 600 };
const building = { left: 300, top: 250, right: 400, bottom: 350 };
const size = { width: 150, height: 40 };

test("monitor names stay above the projected building with a gap from its outline", () => {
  const placement = placeMonitorLabel(building, size, viewport, [building]);
  assert.deepEqual(placement, { side: "top", bounds: { left: 275, right: 425, top: 202, bottom: 242 } });
  const rotated = projectedBounds([{x:350,y:180},{x:420,y:260},{x:340,y:340},{x:270,y:260}]);
  const tiltedPlacement = placeMonitorLabel(rotated, size, viewport, [rotated]);
  assert.equal(tiltedPlacement?.bounds.bottom, 172);
});

test("monitor labels hide rather than overlap adjacent buildings, names, GPS targets or controls", () => {
  for (const obstacle of [
    {left:410,top:210,right:470,bottom:300},
    {left:280,top:200,right:410,bottom:240},
    {left:315,top:200,right:359,bottom:244},
    {left:0,top:0,right:800,bottom:220},
  ]) assert.equal(placeMonitorLabel(building, size, viewport, [building,obstacle]), null);
  assert.equal(placeMonitorLabel(building, size, viewport, [building])?.side, "top");
});

test("monitor names never spill outside the viewport or fall back onto a neighbouring building", () => {
  assert.equal(placeMonitorLabel({left:0,top:100,right:20,bottom:150}, size, viewport, []), null);
  assert.equal(placeMonitorLabel({left:300,top:45,right:400,bottom:120}, size, viewport, []), null);
  assert.equal(placeMonitorLabel(building, {width:0,height:40}, viewport, []), null);
});
