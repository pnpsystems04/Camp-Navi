import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createElement, type ComponentProps, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type CivilianVisitorOnboarding from "../../src/components/CivilianVisitorOnboarding";

type Props = ComponentProps<typeof CivilianVisitorOnboarding>;
const output = resolve(".system_generated/tests/civilian-visitor-onboarding.mjs");
const bundled = await build({
  entryPoints: [resolve("src/components/CivilianVisitorOnboarding.tsx")],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  write: false,
  jsx: "automatic",
  define: { "import.meta.env.DEV": "false" },
  plugins: [{
    name: "stub-supabase-client",
    setup(builder) {
      builder.onResolve({ filter: /\/supabase$/ }, () => ({ path: "supabase", namespace: "test-supabase" }));
      builder.onLoad({ filter: /.*/, namespace: "test-supabase" }, () => ({
        contents: "export const typedSupabase = {}; export const supabase = {}; export const civilianDemoSupabase = {};",
        loader: "js",
      }));
    },
  }],
});
await mkdir(dirname(output), { recursive: true });
await writeFile(output, bundled.outputFiles[0].text);
const { default: Onboarding } = await import(pathToFileURL(output).href) as {
  default: ComponentType<Props>;
};

const noop = () => undefined;
const baseProps: Props = {
  qrToken: "test-visitor-qr-token",
  onActivated: noop,
  onCancel: noop,
};

test("step 1A renders the 5-step indicator, requirement pills, and terms reader without inline location controls", () => {
  const html = renderToStaticMarkup(createElement(Onboarding, baseProps));
  assert.match(html, /aria-label="Sign-in progress"/);
  assert.match(html, /1\. .*Consent.*2\. .*Location.*3\. .*Details.*4\. .*Photos.*5\. .*Review/);
  assert.match(html, /Before you begin/);
  assert.match(html, /WHAT YOU&#x27;LL NEED|WHAT YOU'LL NEED/);
  assert.match(html, /Valid ID.*Camera.*Location/);
  assert.match(html, /1\. Visitor terms.*2\. Privacy notice/);
  assert.match(html, /Scroll to end to unlock/);
  assert.match(html, /Continue to Privacy Notice/);
  assert.doesNotMatch(html, /Allow location/);
});

test("step 1B renders RA 10173 privacy notice summary badge, GPS purge note, and Continue to Location CTA", () => {
  const html = renderToStaticMarkup(
    createElement(Onboarding, {
      ...baseProps,
      initialStep: "terms",
      initialConsentDocument: "privacy",
    }),
  );
  assert.match(html, /Republic Act No\. 10173 · Data Privacy Act/);
  assert.match(html, /Live GPS is used strictly for in-camp navigation and safety monitoring, and is purged automatically on checkout\./);
  assert.match(html, /Continue to Location/);
  assert.doesNotMatch(html, /Allow location/);
});

test("step 2 renders the dedicated location pre-prompt without a skip option", () => {
  const html = renderToStaticMarkup(
    createElement(Onboarding, {
      ...baseProps,
      initialStep: "location",
      initialLocationStatus: "idle",
    }),
  );
  assert.match(html, /location-map-illustration\.svg/);
  assert.match(html, /Turn on location for camp guidance/);
  assert.match(html, /Required for active campus visits · Purged on checkout/);
  assert.match(html, /Enable location/);
  assert.match(html, /Cancel sign-in/);
  assert.doesNotMatch(html, /Maybe later/);
});

test("step 2 covers verified and denied location outcome cards", () => {
  const verified = renderToStaticMarkup(
    createElement(Onboarding, {
      ...baseProps,
      initialStep: "location",
      initialLocationStatus: "granted",
    }),
  );
  assert.match(verified, /Location enabled/);
  assert.match(verified, /VERIFIED/);
  assert.match(verified, /High-accuracy GPS active · Santolan Gate/);
  assert.match(
    verified,
    /mt-4 flex items-center justify-between gap-3">[^]*Back to consent[^]*Continue to visit details<\/span>/,
  );

  const denied = renderToStaticMarkup(
    createElement(Onboarding, {
      ...baseProps,
      initialStep: "location",
      initialLocationStatus: "denied",
    }),
  );
  assert.match(denied, /Location access blocked/);
  assert.match(denied, /DENIED/);
  assert.match(denied, /Tip: Open site permissions in your address bar/);
  assert.match(denied, /Retry location/);
  assert.match(denied, /Ask gate officer/);
});

test("step 3 omits manual full name input and preserves back to location and forward to photos", () => {
  const html = renderToStaticMarkup(
    createElement(Onboarding, {
      ...baseProps,
      initialStep: "details",
    }),
  );
  assert.match(html, /Tell us about your visit/);
  assert.doesNotMatch(html, /Full name as shown on your ID/);
  assert.match(html, /Purpose of visit/);
  assert.match(html, /Facility you are visiting/);
  assert.match(html, /Entry via Gate 2 \(Santolan Gate\)/);
  assert.match(html, /Back to location/);
  assert.match(html, /Continue to photos/);
});

test("step 4 explains automatic ID scanning and live timestamped face capture", () => {
  const html = renderToStaticMarkup(
    createElement(Onboarding, {
      ...baseProps,
      initialStep: "media",
    }),
  );
  assert.match(html, /Take clear photos/);
  assert.match(html, /automatically extracts your name and ID details/);
  assert.match(html, /taken live with a timestamp/);
  assert.doesNotMatch(html, /short guided check/);
  assert.doesNotMatch(html, /Smart scan ID/);
});
