import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  DEFAULT_MAP_PRESENTATION_V1,
} from "../../src/contracts/mapPresentationV1";
import { parseMapPresentationV1 } from "../../src/lib/mapPresentation";

test("frontend source excludes privileged credentials and retired editor ports", () => {
  const srcDir = path.resolve(process.cwd(), "src");
  const forbiddenKeywords = ["CampusEditor", "FloorEditor", "SUPABASE_SERVICE_ROLE_KEY"];

  function scanDirectory(dir: string): string[] {
    const files = fs.readdirSync(dir, { withFileTypes: true });
    const violations: string[] = [];
    for (const file of files) {
      const fullPath = path.join(dir, file.name);
      if (file.isDirectory()) {
        violations.push(...scanDirectory(fullPath));
      } else if (/\.(ts|tsx|js|jsx)$/.test(file.name) && !file.name.includes(".test.")) {
        const content = fs.readFileSync(fullPath, "utf-8");
        for (const keyword of forbiddenKeywords) {
          if (content.includes(keyword)) {
            violations.push(`${fullPath} contains forbidden keyword '${keyword}'`);
          }
        }
      }
    }
    return violations;
  }

  const violations = scanDirectory(srcDir);
  assert.deepEqual(violations, [], `Architectural boundary violations found: ${violations.join(", ")}`);
});

test("retained presentation contract safeguards civilian layer visibility", () => {
  // Validate that default presentation conforms to the public contract
  const defaultParsed = parseMapPresentationV1(DEFAULT_MAP_PRESENTATION_V1 as any);
  assert.equal(defaultParsed.version, 1);
  assert.equal(defaultParsed.public.style_token, "standard");
  assert.deepEqual(defaultParsed.public.layer_order, [
    "pathways",
    "buildings",
    "facility_labels",
    "entrances",
    "gates",
  ]);

  // Rejecting invalid style token
  assert.throws(() => {
    parseMapPresentationV1({
      version: 1,
      public: {
        style_token: "neon-glow" as any,
        layers: DEFAULT_MAP_PRESENTATION_V1.public.layers,
        layer_order: ["pathways", "buildings", "facility_labels", "entrances", "gates"],
      },
    } as any);
  }, /unapproved style or layer setting/);

  // Rejecting tampered layer order missing required layers
  assert.throws(() => {
    parseMapPresentationV1({
      version: 1,
      public: {
        style_token: "standard",
        layers: DEFAULT_MAP_PRESENTATION_V1.public.layers,
        layer_order: ["pathways", "buildings"] as any,
      },
    } as any);
  }, /unapproved style or layer setting/);
});

