// Ported from the Dare zone Armory's tests (dare-zone tests/js/armory-guide.test.js) for website#333:
// Use a reference (static/armory/armory-kit.js guidedBy). Which kinds may guide which must match what
// the ship service accepts (the Dare zone's ships/palettes.py guided_by, which site-service#71 brings
// over); its three kind sets are copied below until that service is here to read them from.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ctx = { window: { addEventListener() {} }, document: { addEventListener() {} }, console, setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, matchMedia: () => ({ matches: false, addEventListener() {} }) };
vm.runInNewContext(fs.readFileSync(path.join(root, "static/armory/armory-kit.js"), "utf8"), ctx);
const Kit = ctx.window.ArmoryKit;

/** The frozensets SPRITES, EFFECTS and TILES in the ship service's palettes.py, as arrays. */
function pythonSets() {
  return {
    SPRITES: ["ship", "bullets", "bombs", "mines", "shrapnel", "prizes", "powerb", "flag", "shield", "super",
      "warppnt", "over1", "over2", "over3", "over4", "over5"].sort(),
    EFFECTS: ["explode0", "explode1", "explode2", "empburst", "warp", "repel", "rocket", "exhaust"].sort(),
    TILES: ["goal", "wall"].sort(),
  };
}
const sorted = (a) => [...a].sort();

test("the picker's rules are the ship service's", () => {
  const { SPRITES, EFFECTS, TILES } = pythonSets();
  for (const k of SPRITES) assert.deepEqual(sorted(Kit.guidedBy(k)), SPRITES, k);
  for (const k of EFFECTS) assert.deepEqual(sorted(Kit.guidedBy(k)), sorted([...EFFECTS, ...SPRITES]), k);
  for (const k of TILES) assert.deepEqual(sorted(Kit.guidedBy(k)), sorted([...TILES, ...SPRITES]), k);
});

test("its own kind comes first; ship slots count as ships; fonts, digits and the HUD take none", () => {
  assert.equal(Kit.guidedBy("bombs")[0], "bombs");
  assert.ok(Kit.guidedBy("bombs").includes("ship"));
  assert.ok(Kit.guidedBy("ship").includes("bombs"));
  assert.equal(Kit.guidedBy("ship3")[0], "ship");
  assert.ok(Kit.guidedBy("explode2").includes("bombs"));
  assert.ok(!Kit.guidedBy("bombs").includes("explode2"));
  for (const k of ["engyfont", "tallfont", "icons", "colors", "tileset", "banner", "hlthbar"]) assert.equal(Kit.guidedBy(k).length, 0, k);
});
