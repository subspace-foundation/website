// The map editor's fill (website#332): rock is filled flat by default, every inside tile the plain inside
// piece; "with details" scatters the style's detail pieces through it as before; "empty" makes random
// maps draw rock as its outline. Other pieces' variants are scattered as before.
//   node --test 'tests/map/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Autotile } from "../../static/map/autotile.js";
import { wallSets } from "../../static/map/tilesets.js";
import { Mapgen } from "../../static/map/mapgen/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sets = wallSets(readFileSync(join(ROOT, "static", "tiles", "themes", "foundry.json"), "utf8")).sets;
const page = readFileSync(join(ROOT, "static", "map", "page.js"), "utf8");
const html = readFileSync(join(ROOT, "templates", "map.html"), "utf8");
const N = 1024;
/** A solid block of rock 40 x 30, tidied with l: its middle is all inside tiles. */
function block(l) {
  const g = new Uint8Array(N * N);
  for (let y = 100; y < 130; y++) for (let x = 100; x < 140; x++) g[y * N + x] = 1;
  Autotile.tidy(g, l);
  return g;
}
const inside = (g) => { const t = new Set(); for (let y = 102; y < 128; y++) for (let x = 102; x < 138; x++) t.add(g[y * N + x]); return t; };

test("a flat fill is the plain inside piece only; with details the detail is scattered through it", () => {
  try {
    for (const l of sets) {
      const v = l.pieces["255"];
      assert.ok(Array.isArray(v) && new Set(v).size > 1, `${l.name} has a detail to scatter`);
      assert.equal(Autotile.setFill("flat"), "flat");
      assert.deepEqual([...inside(block(l))], [v[0]], `${l.name}: flat`);
      assert.equal(Autotile.setFill("details"), "details");
      assert.deepEqual([...inside(block(l))].sort(), [...new Set(v)].sort(), `${l.name}: with details`);
    }
  } finally { Autotile.setFill("flat"); }
});

test("flat is the default, and anything but details is flat (empty is the generator's business)", () => {
  assert.equal(Autotile.setFill("empty"), "flat");
  assert.equal(Autotile.setFill(undefined), "flat");
  assert.deepEqual([...inside(block(sets[0]))], [sets[0].pieces["255"][0]]);
  // a role's variants other than the fill are still scattered
  const g = new Uint8Array(N * N); for (let x = 100; x < 140; x++) g[100 * N + x] = 1;
  Autotile.tidy(g, { id: "v", roles: { "bar-h": [11, 12, 13], fill: [5, 6] } });
  assert.ok(new Set(g.subarray(100 * N + 102, 100 * N + 138)).size >= 2);
});

test("refilling retiles only the rock that changes, every set's walls in their own set", () => {
  try {
    Autotile.setFill("details");
    const g = block(sets[1]), before = g.slice();
    Autotile.setFill("flat");
    const step = Autotile.retile(g, sets, sets), plain = sets[1].pieces["255"][0];
    assert.ok(step.length > 0);
    for (const [i, was, now] of step) { assert.equal(before[i], was); assert.equal(now, plain); assert.notEqual(was, plain); }
    assert.equal(Autotile.retile(g, sets, sets).length, 0, "a second refill changes nothing");
  } finally { Autotile.setFill("flat"); }
});

test("the page offers flat, with details and empty, flat first, and wires them", () => {
  assert.match(html, /<select id="fillpiece"[^>]*><option value="flat">flat fill<\/option><option value="details">fill with details<\/option><option value="empty">empty fill<\/option><\/select>/);
  assert.match(page, /\$\("fillpiece"\)\.addEventListener\("change", \(e\) => \{\n  Autotile\.setFill\(e\.target\.value\);/);
  assert.match(page, /Autotile\.retile\(grid, sets, sets\)/);
  assert.match(page, /step\.undone = `Refill undone: /);
  assert.match(page, /Number\(\$\("genthick"\)\.value\) \|\| \(\$\("fillpiece"\)\.value === "empty" \? 1 : 0\)/);
});

test("an empty fill: base maps drawn as a band of wall round hollow rock pass every check, its inside empty", () => {
  for (const mode of ["base", "duel"]) for (const layout of ["two-bases", "balanced", "long"]) for (const thickness of [1, 2]) for (let seed = 1; seed <= 6; seed++) {
    if (mode === "base" && layout !== "two-bases") continue;
    const g = Mapgen.generate(seed, { mode, layout, thickness, wild: 0.5 });
    assert.deepEqual(g.checks.filter((c) => !c.ok).map((c) => `${c.id}: ${c.value}`), [], `${mode} ${layout} thickness ${thickness} seed ${seed}`);
    const solid = Mapgen.generate(seed, { mode, layout, wild: 0.5 }), count = (x) => x.grid.reduce((n, t) => n + (t >= 1 && t <= 161 ? 1 : 0), 0);
    assert.ok(count(g) < count(solid), "fewer wall tiles than solid rock");
  }
});
