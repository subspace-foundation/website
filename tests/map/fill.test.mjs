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

test("the page offers flat, with details, with panels (hidden until a set has one) and empty, flat first; it starts flat whatever the browser restored", () => {
  assert.match(html, /<select id="fillpiece" autocomplete="off"[^>]*><option value="flat">flat fill<\/option><option value="details">fill with details<\/option><option value="panels" hidden disabled>fill with panels<\/option><option value="empty">empty fill<\/option><\/select>/);
  assert.match(page, /\nshowFill\("flat"\);\n/);
  // the select is set only through showFill, which also sets Autotile's mode
  assert.match(page, /const showFill = \(m\) => \{ const f = Autotile\.setFill\(m\); fillNow = f === "details" \|\| f === "panels" \? f : m === "empty" \? "empty" : "flat"; \$\("fillpiece"\)\.value = fillNow; \};/);
  // with panels is offered only when a wall set has a panel (website#217)
  assert.match(page, /panelsOpt\.hidden = panelsOpt\.disabled = !sets\.some\(\(l\) => l\.motifs && l\.motifs\.length\);/);
  // and a tileset without panels puts the fill back to flat
  assert.match(page, /if \(panelsOpt && panelsOpt\.disabled && fillNow === "panels"\) showFill\("flat"\);/);
  assert.equal((page.match(/\$\("fillpiece"\)\.value = /g) || []).length, 1);
  assert.equal((page.match(/Autotile\.setFill\(/g) || []).length, 1);
});

test("the page: every change of fill is one undo step that carries the choice, and undo puts the choice back with the tiles", () => {
  assert.match(page, /const step = now === "empty" \? Rock\.hollow\(grid\) : back \? Rock\.refill\(grid, hollowed, inLabel, insideOf\) : \[\];/);
  assert.match(page, /step\.push\(\.\.\.\(sets\.length \? Autotile\.retile\(grid, sets, sets\) : \[\]\)\);/);
  assert.match(page, /step\.fill = \[was, now\];/);
  assert.match(page, /if \(s\.fill\) showFill\(s\.fill\[dir === "undo" \? 0 : 1\]\);/);
  assert.match(page, /step\.undone = `Fill undone: /);
  // a map opened or generated sets the choice from its tiles
  assert.match(page, /showFill\(fillOfMap\(\)\);/);
  assert.match(page, /Number\(\$\("genthick"\)\.value\) \|\| \(\$\("fillpiece"\)\.value === "empty" \? 1 : 0\)/);
});

test("hollowing leaves a band one tile deep; filling back fills only what was hollowed, still empty and sealed", () => {
  const g = new Uint8Array(N * N);
  const fill = (x0, y0, w, h, t) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) g[y * N + x] = t; };
  fill(100, 100, 30, 20, 21);                           // a block of rock
  fill(200, 100, 12, 12, 21); fill(202, 102, 8, 8, 0);  // a closed room drawn by hand, walls two thick: hollowing thins them
  fill(300, 100, 64, 64, 21); fill(302, 102, 60, 60, 0); // a big closed ring room, unlabelled
  fill(400, 100, 10, 10, 21); g[105 * N + 405] = 170;   // rock with a flag tile in it
  const before = g.slice();
  const h = Rock.hollow(g);
  assert.ok(h.length > 0);
  for (const [i, was, now] of h) {
    assert.equal(was, 21); assert.equal(now, 0);
    const x = i % N, y = (i - x) / N;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) assert.ok(before[(y + dy) * N + x + dx] >= 1 && before[(y + dy) * N + x + dx] <= 161, "only tiles walled in all round by plain wall");
  }
  assert.equal(g[100 * N + 100], 21); assert.equal(g[101 * N + 101], 0); assert.equal(g[119 * N + 129], 21);
  assert.equal(g[105 * N + 405], 170, "a special stays, with its wall round it");
  const cells = h.map(([i]) => i);
  // a hollow the user opened up since (a door knocked through to the open space) is no longer sealed
  g[110 * N + 100] = 0; g[110 * N + 101] = 0;
  const r = Rock.refill(g, cells, () => false, () => 33), filled = new Set(r.map(([i]) => i));
  for (const [, was, now] of r) { assert.equal(was, 0); assert.equal(now, 33); }
  for (const i of filled) assert.ok(cells.includes(i), "only hollowed cells are filled");
  assert.equal(g[105 * N + 115], 0, "the block opened to the open space stays open");
  assert.ok(filled.has(103 * N + 403), "the hollowed rock round the flag is filled back");
  // rooms drawn by hand stay open, the small one and the big ring one, labelled or not
  for (const [x, y] of [[205, 105], [203, 103], [330, 130], [302, 102], [361, 161]]) assert.equal(g[y * N + x], 0, `room tile ${x},${y} stays open`);
  assert.equal(g[50 * N + 50], 0, "the open space stays open");
  assert.deepEqual(Rock.refill(g, [], () => false, () => 33), [], "nothing hollowed: nothing filled");
});

test("an opened map's hollows aren't known: leaving empty fills nothing and says so; a generated one knows the generator's", () => {
  // a file opened (or a map replaced with no hollows given) clears what was hollowed
  assert.match(page, /change\.hollowSet = \[hollowed, pendingHollow\]; hollowed = pendingHollow; pendingHollow = new Set\(\);/);
  assert.match(page, /: !known \? "Can't tell rock from rooms on this map, so nothing was filled: fill hollow rock by hand/);
  // the fill puts back only those cells
  assert.match(page, /Rock\.refill\(grid, hollowed, inLabel, insideOf\)/);
  // Randomize with hollow rock: the cells empty here but wall in the same map drawn solid
  assert.equal((page.match(/pendingHollow = thickness \? hollowOf\(g\.grid, (Mapgen|LvlGen)\.generate\(seed, \{ \.\.\.opts, thickness: 0 \}\)\.grid\) : new Set\(\);/g) || []).length, 2);
  // undo and redo keep the set with the tiles
  assert.match(page, /if \(s\.hollowed\) for \(const i of s\.hollowed\) dir === "undo" \? hollowed\.delete\(i\) : hollowed\.add\(i\);/);
  assert.match(page, /if \(s\.refilled\) for \(const i of s\.refilled\) dir === "undo" \? hollowed\.add\(i\) : hollowed\.delete\(i\);/);
  // and what the generator hollowed is exactly the rock a solid map has there
  const o = { mode: "duel", layout: "two-bases", wild: 0.5 }, hol = Mapgen.generate(4, { ...o, thickness: 1 }), sol = Mapgen.generate(4, o);
  const known = []; for (let i = 0; i < N * N; i++) if (!hol.grid[i] && sol.grid[i] >= 1 && sol.grid[i] <= 161) known.push(i);
  const g = hol.grid.slice(), r = Rock.refill(g, known, () => false, () => 21);
  assert.equal(r.length, known.length, "every hollow of a generated map is sealed and filled back");
  for (let i = 0; i < N * N; i++) assert.equal(!!g[i], !!sol.grid[i], "the solid map's rock exactly");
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
