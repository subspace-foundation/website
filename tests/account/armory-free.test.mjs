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
  // item icons: the second rocket, the key and the five blanks; not the rocket (43) the game shows, nor
  // the two cells it cuts the empty-slot markers from (48, and the empty box, 50)
  assert.deepEqual(at("icons"), [44, 45, 47, 49, 51, 52, 53]);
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
  assert.equal(Kit.freeWords("icons"), "Rocket (second picture), Key and Blank (5)");
  assert.equal(Kit.freeWords("hlthbar"), "Second half");
  assert.equal(Kit.freeWords("icondoor"), "Count 0, Count 1, Count 11, Cell 12 and 11 more");
  assert.equal(Kit.freeWords("engyfont"), "");
});

test("on a digit sheet a free image takes a whole picture, and restyling the digits leaves free images alone", () => {
  // the editor's state, set from inside the kit (as armory-layers.test.mjs does)
  const c2 = { ...ctx, window: { addEventListener() {} } };
  vm.runInNewContext(source.replace("window.ArmoryKit = (() => {", `window.ArmoryKit = (() => {
    window.probe = (state) => { ced = state; return { target: layerTarget().kind, digits: [...digitCells()] }; };`), c2);
  const m = c2.window.ArmoryKit.CELLMAPS.icondoor;
  for (const scope of ["all", "one"]) {
    assert.equal(c2.window.probe({ map: m, pick: 12, scope }).target, "cell", `a free count cell, scope ${scope}`);
    assert.equal(c2.window.probe({ map: m, pick: 5, scope }).target, scope === "all" ? "digits" : "digit", `count 5, scope ${scope}`);
  }
  assert.deepEqual([...c2.window.probe({ map: m, pick: 5, scope: "all" }).digits], range(2, 10), "All digits restyles only the counts the game draws");
});
