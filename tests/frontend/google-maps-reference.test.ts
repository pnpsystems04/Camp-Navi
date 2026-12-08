import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import GoogleMapsReferencePanel from "../../src/components/network/GoogleMapsReferencePanel";
import { CAMP_GOOGLE_SATELLITE_EMBED, CAMP_GOOGLE_SATELLITE_REFERENCE } from "../../src/features/network/reference";

test("Google reference uses the share-generated satellite embed without an API key", () => {
  const embed = new URL(CAMP_GOOGLE_SATELLITE_EMBED);
  assert.equal(embed.origin, "https://www.google.com");
  assert.equal(embed.pathname, "/maps/embed");
  assert.equal(embed.searchParams.has("key"), false);
  assert.ok(embed.searchParams.get("pb")?.includes("!5e1"));
  const fullMap = new URL(CAMP_GOOGLE_SATELLITE_REFERENCE);
  assert.equal(fullMap.searchParams.get("basemap"), "satellite");
  assert.equal(fullMap.searchParams.has("key"), false);
});

test("reference panel distinguishes independent viewing from map editing and provides a way back", () => {
  const html = renderToStaticMarkup(createElement(GoogleMapsReferencePanel, { onClose: () => {} }));
  assert.ok(html.includes('aria-label="Google satellite reference"'));
  assert.ok(html.includes('title="Google Maps satellite reference for Camp Crame"'));
  assert.ok(html.includes("Draw on the Camp Navi map."));
  assert.ok(html.includes('aria-label="Close Google reference"'));
  assert.ok(html.includes('referrerPolicy="strict-origin-when-cross-origin"'));
  assert.ok(html.includes('rel="noopener noreferrer"'));
});
