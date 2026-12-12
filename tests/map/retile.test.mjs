// Retiling walls when the map editor's tileset or wall set changes (Autotile.retile): the walls drawn in
// one set take another set's pieces for where they stand, so corners and junctions follow the new
// layout; walls in no known set are left alone; it is one list of changes, for one undo step.
//   node --test 'tests/map/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Autotile } from "../../static/map/autotile.js";
import { wallSets } from "../../static/map/tilesets.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const setsOf = (id) => wallSets(readFileSync(join(ROOT, "static", "tiles", "themes", `${id}.json`), "utf8")).sets;
const N = 1024;
/** A grid with a hollow room and a corridor stub joining it (corners, tees, edges), tidied with `l`. */
function room(l) {
  const g = new Uint8Array(N * N);
  const wall = (x, y) => { g[y * N + x] = 1; };
  for (let x = 100; x <= 130; x++) for (let y = 100; y <= 103; y++) { wall(x, y); wall(x, y + 27); }
  for (let y = 100; y <= 130; y++) for (let x = 100; x <= 103; x++) { wall(x, y); wall(x + 27, y); }
  for (let x = 131; x <= 150; x++) { wall(x, 112); wall(x, 118); }
  Autotile.tidy(g, l);
  return g;
}
/** The same wall sets with their pieces in other slots, as a sheet laid out differently would have them
    (the Foundry themes all share one layout, so a theme change alone moves nothing). */
function shuffled(sets) {
  const all = [...new Set(sets.flatMap((l) => [...Object.values(l.pieces || {}), ...Object.values(l.roles || {})].flat()))].sort((a, b) => a - b);
  const to = new Map(all.map((t, i) => [t, all[(i + 7) % all.length]]));
  const move = (v) => (Array.isArray(v) ? v.map((t) => to.get(t)) : to.get(v) ?? v);
  const remap = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, move(v)]));
  return sets.map((l) => ({ ...l, pieces: remap(l.pieces), roles: remap(l.roles) }));
}
const walls = (g) => { const w = []; for (let i = 0; i < N * N; i++) if (g[i]) w.push(i); return w; };

test("a new tileset's set retiles every wall to exactly what drawing in it gives", () => {
  const from = setsOf("foundry"), to = shuffled(setsOf("ruins"));
  // two Foundry themes share one layout: nothing to change between them
  const same = room(from[0]);
  assert.deepEqual(Autotile.retile(same, from, setsOf("ruins")), []);
  for (const k of [0, 1]) {
    const g = room(from[k]), want = room(to[k % to.length]);
    const before = Uint8Array.from(g), changes = Autotile.retile(g, from, to);
    assert.ok(changes.length > 0);
    assert.deepEqual(walls(g), walls(want), "no wall added or removed");
    for (const i of walls(g)) assert.equal(g[i], want[i], `set ${k} at ${i % N},${Math.floor(i / N)}`);
    // the changes are [index, old, new] and undo by writing the old tiles back
    for (let c = changes.length - 1; c >= 0; c--) g[changes[c][0]] = changes[c][1];
    assert.deepEqual(g, before);
  }
});

test("a new wall set recolours only the walls drawn in the set before it", () => {
  const sets = setsOf("foundry");
  const g = room(sets[0]);
  // a second structure in set 1, apart from the first
  const h = room(sets[1]);
  for (let i = 0; i < N * N; i++) if (h[i]) g[i + 300] = h[i];
  const other = walls(g).filter((i) => i % N >= 400);
  const kept = other.map((i) => g[i]);
  Autotile.retile(g, [sets[0]], [sets[2]]);
  assert.deepEqual(other.map((i) => g[i]), kept, "set 1's walls keep their tiles");
  const want = room(sets[2]);
  for (const i of walls(want)) assert.equal(g[i], want[i]);
});

test("walls in no known set, and maps with no sets either side, are left as they are", () => {
  const sets = setsOf("foundry");
  const g = new Uint8Array(N * N);
  g[5 * N + 5] = 200; g[6 * N + 5] = 170; // not plain walls
  const known = new Set(sets.flatMap((l) => [...Object.values(l.pieces || {}), ...Object.values(l.roles || {})].flat()));
  const loose = [...Array(161).keys()].map((t) => t + 1).find((t) => !known.has(t));
  if (loose) g[9 * N + 9] = loose;
  const before = Uint8Array.from(g);
  assert.deepEqual(Autotile.retile(g, sets, setsOf("ruins")), []);
  assert.deepEqual(Autotile.retile(room(sets[0]), [], sets), []);
  assert.deepEqual(Autotile.retile(room(sets[0]), sets, []), []);
  assert.deepEqual(g, before);
});
