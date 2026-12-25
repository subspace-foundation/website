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

/** Every panel of set `si` on g (top-left indices), each asserted whole; no stray panel tile of any set. */
function panelsOf(g, s, si) {
  const all = new Set(s.flatMap((l) => l.motifs[0].tiles)), mine = s[si].motifs[0].tiles, tops = [];
  for (let i = 0; i < N * N; i++) {
    if (!all.has(g[i])) continue;
    const x = i % N, y = (i - x) / N, bx = x - (x % 2), by = y - (y % 2), o = s.find((l) => l.motifs[0].tiles.includes(g[i])).motifs[0].tiles;
    assert.deepEqual([g[by * N + bx], g[by * N + bx + 1], g[(by + 1) * N + bx], g[(by + 1) * N + bx + 1]], o, `a whole panel at ${bx},${by}`);
    if (g[i] === mine[0]) tops.push(i);
  }
  return tops;
}

test("changing the wall set with panels on recolours the panels too, with sets 2 and 3 (the wall set choice's retile)", () => {
  const s = sets(true);
  const g = rock(s[0], "panels"), before = panelsOf(g, s, 0);
  assert.ok(before.length >= 10);
  for (const [from, to] of [[0, 1], [1, 2], [2, 0]]) {
    Autotile.retile(g, [s[from]], [s[to]]);
    assert.deepEqual(panelsOf(g, s, to), before, `set ${from + 1} to set ${to + 1}: the same panels, in set ${to + 1}`);
    assert.equal(panelsOf(g, s, from).length, 0);
  }
  Autotile.setFill("flat");
});

test("Auto tile over walls drawn in another set lays that set's panels in one pass (sets 2 and 3)", () => {
  const s = sets(true);
  const g = rock(s[0], "flat");
  Autotile.setFill("panels");
  Autotile.tidy(g, s[1], [100, 100, 139, 129]);
  const two = panelsOf(g, s, 1);
  assert.ok(two.length >= 10, `${two.length} panels in set 2 after one pass`);
  Autotile.tidy(g, s[2]);
  assert.deepEqual(panelsOf(g, s, 2), two, "set 3, whole map: the same blocks");
  Autotile.setFill("flat");
});

test("Auto tile on a selection that cuts panels leaves no part of a panel, in either direction", () => {
  const s = sets(true);
  // a selection whose edge runs through blocks: odd columns 101..119, so every block it touches at
  // x 100 or 120 is cut
  const sel = [];
  for (let y = 100; y <= 129; y++) for (let x = 101; x <= 120; x++) sel.push(y * N + x);
  // flat rock, then fill with panels in the selection only: only panels wholly inside it
  const g = rock(s[0], "flat");
  Autotile.setFill("panels");
  Autotile.tidyCells(g, s[0], sel, false);
  const inside = panelsOf(g, s, 0);
  assert.ok(inside.length >= 2, `${inside.length} panels inside the selection`);
  for (const i of inside) { const x = i % N; assert.ok(x >= 101 && x + 1 <= 120, `panel at ${x} lies inside`); }
  // the rule itself (before the clean-up after a pass): a cell lays its panel tile only when every
  // other cell of the block is drawn in the set this pass, or already holds its panel tile
  const full = rock(s[0], "panels"), [top] = panels(full), tx = top % N, ty = (top - tx) / N;
  const flat = rock(s[0], "flat"), only = (cells) => (i) => (cells.includes(i) ? s[0] : undefined);
  const right = [top + 1, top + N + 1], left = [top, top + N];
  Autotile.setFill("panels");
  assert.notEqual(Autotile.pieceAt(s[0], flat, tx + 1, ty, only(right)), full[top + 1], "half the block in the pass, the rest plain: no panel");
  assert.equal(Autotile.pieceAt(s[0], full, tx + 1, ty, only(right)), full[top + 1], "the rest already the panel: the panel");
  assert.equal(Autotile.pieceAt(s[0], flat, tx + 1, ty, only([...left, ...right])), full[top + 1], "the whole block in the pass: the panel");
  // panelled rock, then the selection auto tiled in set 2: cut panels of set 1 go back to plain pieces
  const h = rock(s[0], "panels"), changes = Autotile.tidyCells(h, s[1], sel, false);
  panelsOf(h, s, 0); panelsOf(h, s, 1); // every panel left, of either set, is whole
  for (const i of panelsOf(h, s, 1)) { const x = i % N; assert.ok(x >= 101 && x + 1 <= 120); }
  assert.ok(changes.every(([i, o, n]) => o !== n && h[i] === n), "the changes are what the grid holds");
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
