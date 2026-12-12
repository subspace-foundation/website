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
import * as Rock from "../../static/map/rockfill.js";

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

test("the page offers flat, with details and empty, flat first; it starts flat whatever the browser restored", () => {
  assert.match(html, /<select id="fillpiece" autocomplete="off"[^>]*><option value="flat">flat fill<\/option><option value="details">fill with details<\/option><option value="empty">empty fill<\/option><\/select>/);
  assert.match(page, /\nshowFill\("flat"\);\n/);
  // the select is set only through showFill, which also sets Autotile's mode
  assert.match(page, /const showFill = \(m\) => \{ fillNow = Autotile\.setFill\(m\) === "details" \? "details" : m === "empty" \? "empty" : "flat"; \$\("fillpiece"\)\.value = fillNow; \};/);
  assert.equal((page.match(/\$\("fillpiece"\)\.value = /g) || []).length, 1);
  assert.equal((page.match(/Autotile\.setFill\(/g) || []).length, 1);
});

test("the page: every change of fill is one undo step that carries the choice, and undo puts the choice back with the tiles", () => {
  assert.match(page, /const now = fillNow, step = now === "empty" \? Rock\.hollow\(grid\) : was === "empty" \? Rock\.refill\(grid, inLabel, insideOf\) : \[\];/);
  assert.match(page, /step\.push\(\.\.\.\(sets\.length \? Autotile\.retile\(grid, sets, sets\) : \[\]\)\);/);
  assert.match(page, /step\.fill = \[was, now\];/);
  assert.match(page, /if \(s\.fill\) showFill\(s\.fill\[dir === "undo" \? 0 : 1\]\);/);
  assert.match(page, /step\.undone = `Fill undone: /);
  // a map opened or generated sets the choice from its tiles
  assert.match(page, /showFill\(fillOfMap\(\)\);/);
  assert.match(page, /Number\(\$\("genthick"\)\.value\) \|\| \(\$\("fillpiece"\)\.value === "empty" \? 1 : 0\)/);
});

test("hollowing leaves a band one tile deep; filling back fills the sealed hollows and nothing else", () => {
  const g = new Uint8Array(N * N);
  const fill = (x0, y0, w, h, t) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) g[y * N + x] = t; };
  fill(100, 100, 30, 20, 21);         // a block of rock
  fill(200, 100, 12, 12, 21); fill(202, 102, 8, 8, 0); // a closed room with walls two thick: hollowing makes them one
  fill(300, 100, 10, 10, 21); fill(303, 103, 4, 4, 0); g[103 * N + 303] = 0; // a room with a label in it
  fill(400, 100, 10, 10, 21); g[105 * N + 405] = 170; // rock with a flag tile in it
  const before = g.slice();
  const h = Rock.hollow(g);
  assert.ok(h.length > 0);
  for (const [i, was, now] of h) {
    assert.equal(was, 21); assert.equal(now, 0);
    const x = i % N, y = (i - x) / N;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) assert.ok(before[(y + dy) * N + x + dx], "only tiles walled in all round");
  }
  // the band: every wall that's left touches open space or what was hollowed, one tile deep
  assert.equal(g[100 * N + 100], 21); assert.equal(g[101 * N + 101], 0); assert.equal(g[119 * N + 129], 21);
  assert.equal(g[105 * N + 405], 170, "a special stays");
  const kept = (x, y) => x >= 303 && y >= 103 && x < 307 && y < 107;
  const r = Rock.refill(g, kept, () => 33);
  // every hollowed tile is filled back (as the inside piece), the labelled room and the open space aren't
  const filled = new Set(r.map(([i]) => i));
  for (const [i] of h) assert.ok(filled.has(i), `hollowed ${i % N},${Math.floor(i / N)} is filled back`);
  for (const [i, was, now] of r) { assert.equal(was, 0); assert.equal(now, 33); }
  assert.equal(g[104 * N + 304], 0, "the labelled room stays open");
  assert.equal(g[50 * N + 50], 0, "the open space stays open");
  assert.ok(filled.has(104 * N + 204), "a sealed room is filled too: it can't be told from hollowed rock");
});

test("an empty fill: every base mode drawn as a band of wall round hollow rock passes every check, the rock's inside empty", () => {
  const isWall = (t) => t >= 1 && t <= 161;
  for (const mode of Object.keys(Mapgen.BASE_MODES)) for (const layout of Object.keys(Mapgen.BASE_MODES[mode].layouts ? Mapgen.BASE_LAYOUTS : { default: 1 })) for (const thickness of [1, 2]) for (let seed = 1; seed <= 5; seed++) {
    const o = { mode, thickness, wild: 0.5, ...(layout === "default" ? {} : { layout }) }, where = `${mode} ${layout} thickness ${thickness} seed ${seed}`;
    const g = Mapgen.generate(seed, o), solid = Mapgen.generate(seed, { ...o, thickness: 0 });
    assert.deepEqual(g.checks.filter((c) => !c.ok).map((c) => `${c.id}: ${c.value}`), [], where);
    // the same map: every wall of the hollow one is wall in the solid one; the solid one's open tiles,
    // and a band `thickness` deep round them, are as they were; every rock tile further in is empty
    const [ox, oy] = g.origin, [w, h] = g.size, at = (m, x, y) => m.grid[(oy + y) * N + ox + x];
    const open = (x, y) => x >= 0 && y >= 0 && x < w && y < h && !isWall(at(solid, x, y));
    let hollowed = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const a = at(g, x, y), b = at(solid, x, y);
      if (!isWall(b)) { assert.equal(isWall(a), false, `${where}: ${x},${y} open in both`); continue; }
      let near = false;
      for (let dy = -thickness; dy <= thickness && !near; dy++) for (let dx = -thickness; dx <= thickness; dx++) if (open(x + dx, y + dy)) { near = true; break; }
      if (near) assert.ok(isWall(a), `${where}: ${x},${y} is in the band`);
      else if (x >= thickness && y >= thickness && x < w - thickness && y < h - thickness) { assert.equal(a, 0, `${where}: ${x},${y} inside the rock is empty`); hollowed++; }
    }
    assert.ok(hollowed > 0, `${where}: some rock was hollowed`);
  }
});
