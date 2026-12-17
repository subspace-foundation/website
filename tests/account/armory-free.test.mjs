// Free images (website#376): the slots of a cell sheet the game never draws are offered in My Armory
// as free images. They are listed from the slot table (CELLMAPS in static/armory/armory-kit.js).
// Run: node --test tests/account/
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../../static/armory/armory-kit.js", import.meta.url), "utf8");
const ctx = { window: { addEventListener() {} }, document: { addEventListener() {}, createElement: () => ({ setAttribute() {}, append() {} }) },
  setInterval: () => 0, matchMedia: () => ({ addEventListener() {} }) };
vm.runInNewContext(source, ctx);
const Kit = ctx.window.ArmoryKit;
// arrays made in the vm are copied into this realm, so deepEqual compares only their values
const at = (kind) => [...Kit.freeImages(kind).map((f) => f.i)];
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);

test("every cell sheet lists exactly its never-drawn slots as free images, in order", () => {
  for (const [kind, m] of Object.entries(Kit.CELLMAPS)) {
    const unused = [...m.cells.flatMap((c, i) => (c?.unused ? [i] : []))];
    assert.deepEqual(at(kind), unused, kind);
    for (const f of Kit.freeImages(kind)) {
      assert.equal(f.name, m.cells[f.i].name, `${kind} ${f.i}: name`);
      assert.equal(f.use, m.cells[f.i].use, `${kind} ${f.i}: use`);
    }
  }
});

test("the free images are the slots the game client never draws", () => {
  // item icons: the second rocket, the key, the empty box and the five blanks; not the rocket (43) the
  // game shows, nor the empty-slot marker (48) it cuts from
  assert.deepEqual(at("icons"), [44, 45, 47, 49, 50, 51, 52, 53]);
  // the item counts: only 2 to 10 are drawn
  assert.deepEqual(at("icondoor"), [0, 1, ...range(11, 23)]);
  // the energy bar: only its frame is drawn
  assert.deepEqual(at("hlthbar"), [1]);
  // every energy digit is drawn
  assert.deepEqual(at("engyfont"), []);
});

test("a sheet without cells has no free images", () => {
  for (const kind of ["bombs", "ship", "banner", "nothing"]) assert.deepEqual(at(kind), [], kind);
});

test("freeWords names them, counting repeats and cutting a long list short", () => {
  assert.equal(Kit.freeWords("icons"), "Rocket (second picture), Key, Blank (5) and Empty box");
  assert.equal(Kit.freeWords("hlthbar"), "Second half");
  assert.equal(Kit.freeWords("icondoor"), "Count 0, Count 1, Count 11, Cell 12 and 11 more");
  assert.equal(Kit.freeWords("engyfont"), "");
});
