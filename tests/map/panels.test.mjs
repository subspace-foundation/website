// Fill with panels (website#217): with a tileset whose sets list a motif (the Tileset tool's Panels),
// rock walled in all round gets the set's 2 x 2 panel on some blocks of an aligned grid, chosen by the
// block's hash: the same map always gets the same panels, only where the whole block is rock all round,
// and a panel that stops fitting goes back to plain pieces. Flat and details are as before.
//   node --test 'tests/map/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { Autotile } from "../../static/map/autotile.js";
import { wallSets } from "../../static/map/tilesets.js";
import { THEMES, motifTiles, layout } from "../../static/tiles/tilegen.js";

const N = 1024;
const specs = THEMES.foundry.sets;
const sets = (panels) => {
  const { sets: s, errors } = wallSets(layout(specs, panels ? { name: "Panels", panels: true } : { name: "Plain" }));
  assert.deepEqual(errors, []);
  Autotile.clear();
  for (const l of s) Autotile.register(l);
  return s;
};
/** A solid block of rock (x0..x1, y0..y1), auto tiled with `l` in `fill` mode. */
function rock(l, fill, x0 = 100, y0 = 100, x1 = 139, y1 = 129) {
  Autotile.setFill(fill);
  const g = new Uint16Array(N * N);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) g[y * N + x] = 1;
  Autotile.tidy(g, l);
  return g;
}
const PANEL = new Set(motifTiles(0));
const panelCells = (g) => { const out = []; for (let i = 0; i < N * N; i++) if (PANEL.has(g[i])) out.push(i); return out; };
/** Every panel on g as its top-left index; asserts each is whole, in order, and on rock all round. */
function panels(g) {
  const tops = [], [tl, tr, bl, br] = motifTiles(0);
  for (const i of panelCells(g)) {
    if (g[i] !== tl) continue;
    assert.deepEqual([g[i + 1], g[i + N], g[i + N + 1]], [tr, bl, br], `panel at ${i % N},${(i / N) | 0} is whole`);
    const x = i % N, y = (i - x) / N;
    assert.equal(x % 2, 0); assert.equal(y % 2, 0);
    for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 2; dx++) assert.ok(g[(y + dy) * N + x + dx], `panel at ${x},${y}: rock all round`);
    tops.push(i);
  }
  assert.equal(panelCells(g).length, tops.length * 4, "no stray panel tiles");
  return tops;
}

test("the layout's motif reaches the map editor's wall sets; a bad one is left out and said", () => {
  const s = sets(true);
  s.forEach((l, i) => assert.deepEqual(l.motifs, [{ w: 2, h: 2, tiles: motifTiles(i) }]));
  assert.ok(sets(false).every((l) => l.motifs === undefined));
  const bad = structuredClone(layout(specs, { name: "x", panels: true }));
  bad.sets[0].motifs = [{ size: [2, 2], tiles: [1, 2, 3, 4] }];
  const r = wallSets(bad);
  assert.equal(r.sets.length, 3, "every set still auto tiles");
  assert.equal(r.sets[0].motifs, undefined);
  assert.match(r.errors.join(), /motif 1 left out/);
});

test("fill with panels lays whole panels on rock walled in all round, the same every time; flat and details lay none", () => {
  const s = sets(true);
  const g = rock(s[0], "panels"), tops = panels(g);
  assert.ok(tops.length >= 10, `${tops.length} panels on a 40 x 30 block`);
  assert.ok(tops.length < 150 / 2, "only some of the blocks");
  assert.deepEqual(panels(rock(s[0], "panels")), tops, "the same map, the same panels");
  // the rim of the rock keeps its edge pieces: no panel touches it
  for (const i of tops) { const x = i % N, y = (i - x) / N; assert.ok(x > 100 && y > 100 && x + 1 < 139 && y + 1 < 129); }
  for (const fill of ["flat", "details"]) assert.equal(panelCells(rock(s[0], fill)).length, 0, fill);
  // a set without motifs: panels is flat
  const plain = sets(false);
  const flat = rock(plain[0], "flat"), asPanels = rock(plain[0], "panels");
  assert.deepEqual(asPanels, flat);
  Autotile.setFill("flat");
});

test("a panel whose block stops being rock all round goes back to plain pieces as its cells are retiled; one undo list", () => {
  const s = sets(true);
  const g = rock(s[0], "panels"), [first] = panels(g), x = first % N, y = (first - x) / N;
  // dig a hole beside the panel's top-right tile, and retile round it as the editor does after drawing
  const hole = (y - 1) * N + x + 2;
  const before = g.slice();
  g[hole] = 0;
  const changes = Autotile.tidyCells(g, s[0], [hole]);
  assert.ok(!PANEL.has(g[first]) && !PANEL.has(g[first + 1]) && !PANEL.has(g[first + N]) && !PANEL.has(g[first + N + 1]), "the whole panel went back");
  panels(g); // the rest are still whole
  // the changes put it back exactly
  for (const [i, old] of changes) g[i] = old;
  g[hole] = before[hole];
  assert.deepEqual(g, before);
  Autotile.setFill("flat");
});

test("switching the fill retiles panels in and out (Autotile.retile, as the Fill choice does)", () => {
  const s = sets(true);
  const g = rock(s[0], "flat");
  Autotile.setFill("panels");
  const on = Autotile.retile(g, s, s);
  assert.ok(panels(g).length >= 10 && on.length === panels(g).length * 4);
  Autotile.setFill("flat");
  const off = Autotile.retile(g, s, s);
  assert.equal(panelCells(g).length, 0, "a panel's tiles count as the set's, so flat takes them back");
  assert.equal(off.length, on.length);
});
