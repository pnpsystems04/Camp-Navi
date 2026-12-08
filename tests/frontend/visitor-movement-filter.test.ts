import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import VisitorMovementFilter from "../../src/components/network/VisitorMovementFilter";

const counts = { all: 5, moving: 2, stationary: 1, unknown: 2 };
const noop = () => undefined;

test("movement controls show counts and keep unclassified visitors separate", () => {
  const html = renderToStaticMarkup(createElement(VisitorMovementFilter, { value: "moving", counts, ready: true, onChange: noop }));
  assert.match(html, /Filter visitor roster by reported movement/);
  assert.match(html, /All visitors<\/span><strong>5<\/strong>/);
  assert.match(html, /aria-pressed="true"[^>]*><span>Moving<\/span><strong>2<\/strong>/);
  assert.match(html, /Stationary<\/span><strong>1<\/strong>/);
  assert.match(html, /2 unclassified · roster only/);
  assert.match(html, /GPS drift can affect this estimate/);
});

test("movement counts omit the GPS estimate roster note when all visitors are classified", () => {
  const html = renderToStaticMarkup(createElement(VisitorMovementFilter, { value: "all", counts: { all: 3, moving: 2, stationary: 1, unknown: 0 }, ready: true, onChange: noop }));
  assert.doesNotMatch(html, /GPS estimate · roster only/);
  assert.match(html, /data-empty="true"/);
  assert.match(html, /How visitor movement is estimated/);
});

test("movement counts are unavailable while the live feed is unavailable", () => {
  const html = renderToStaticMarkup(createElement(VisitorMovementFilter, { value: "all", counts, ready: false, onChange: noop }));
  assert.equal((html.match(/disabled=""/g) ?? []).length, 3);
  assert.equal((html.match(/<strong>—<\/strong>/g) ?? []).length, 3);
  assert.match(html, /Movement status unavailable/);
});
