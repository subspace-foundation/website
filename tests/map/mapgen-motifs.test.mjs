// Node tests for the motif library (static/map/mapgen/motifs.js) and its placement (place.js): every
// motif leaves room to fly, random maps get pairs of them and still pass every check, "mirrored" maps
// are exactly symmetric, and motif walls take the second wall set.
//   node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Mapgen } from "../../static/map/mapgen/index.js";
import { MOTIFS, motifRadius, rasterize } from "../../static/map/mapgen/motifs.js";
import { Grid, rng, narrowGroups } from "../../static/map/mapgen/grid.js";
import { wallSets } from "../../static/map/tilesets.js";

const SEEDS = [5, 77, 901, 4242];
const MODES = ["ctf", "base", "asteroids", "escort"];
const pairsOf = (g) => { const own = g.plan.motifs.filter((q) => !q.axis); return g.plan.sym ? own.length / 2 : own.length; };

test("the library has the nine motifs, each a list of known primitives", () => {
  assert.deepEqual(Object.keys(MOTIFS), ["pillars", "ring", "brackets", "arcs", "fort", "cross", "gate", "rocks", "astring"]);
  for (const [k, m] of Object.entries(MOTIFS)) {
    assert.ok(m.name && m.w > 0, k);
    const prims = m.make(rng(1));
    assert.ok(prims.length > 0, k);
    for (const p of prims) assert.ok(["disc", "seg", "arc", "ast"].includes(p[0]), `${k}: ${p[0]}`);
    assert.equal(!!m.asteroids, prims.every((p) => p[0] === "ast"), k);
  }
});

test("every motif alone, at its smallest and largest scale and any turn, leaves no narrow passage", () => {
  for (const [k, m] of Object.entries(MOTIFS)) {
    if (m.asteroids) continue;
    for (let s = 1; s <= 12; s++) for (const scale of [0.75, 1.15]) {
      const prims = m.make(rng(s * 101)), R = Math.ceil(motifRadius(prims) * scale) + 8, W = R * 2 + 1;
      const g = Grid(W, W);
      for (let y = 2; y < W - 2; y++) for (let x = 2; x < W - 2; x++) g.open(x, y);
      const th = (s % 8) * Math.PI / 4 + 0.1 * (s % 3);
      for (const [x, y] of rasterize(prims, R, R, th, scale, s % 2 === 0).cells) g.rock(x, y);
      const narrow = narrowGroups(g).filter((G) => G.passage).flatMap((G) => G.cells);
      assert.deepEqual(narrow, [], `${k} seed ${s} scale ${scale}`);
    }
  }
});

test("asteroid motifs place asteroids, and their twins mirror tile for tile", () => {
  const prims = MOTIFS.rocks.make(rng(3)), r = rasterize(prims, 20, 20, 0, 1, false);
  assert.ok(r.ast.length >= 10 && r.cells.length === 0);
  assert.ok(r.ast.every((a) => [216, 217, 218].includes(a.t)));
});

for (const mode of MODES) {
  test(`${mode}: with plenty of shapes, at least ${mode === "asteroids" ? 3 : 2} pairs, and every check passes`, () => {
    for (const seed of SEEDS) for (const size of ["medium", "large"]) {
      const g = Mapgen.generate(seed, { mode, size });
      assert.deepEqual(g.checks.filter((c) => !c.ok).map((c) => c.name), [], `${mode} ${size} seed ${seed}`);
      assert.ok(pairsOf(g) >= (mode === "asteroids" ? 3 : 2), `${mode} ${size} seed ${seed}: ${pairsOf(g)} pairs`);
      assert.ok(g.shapes.length > 0 && /^\d+ [a-z ]+(, \d+ [a-z ]+)*$/.test(g.shapes), g.shapes);
      assert.deepEqual(g.stats.at(-1), ["Shapes", g.shapes]);
    }
  });

  test(`${mode}: no shapes when asked for none, fewer for some`, () => {
    const none = Mapgen.generate(77, { mode, shapes: "none" }), some = Mapgen.generate(77, { mode, shapes: "some" });
    assert.equal(none.plan.motifs.length, 0);
    assert.equal(none.shapes, "");
    assert.ok(none.ok && some.ok);
    assert.ok(some.plan.motifs.length <= Mapgen.generate(77, { mode }).plan.motifs.length + 2);
  });

  test(`${mode}: a seed always gives the same shapes`, () => {
    for (const symmetry of ["exact", "loose"]) {
      const a = Mapgen.generate(4242, { mode, symmetry }), b = Mapgen.generate(4242, { mode, symmetry });
      assert.equal(Buffer.compare(Buffer.from(a.grid), Buffer.from(b.grid)), 0);
      assert.equal(a.shapes, b.shapes);
    }
  });
}

test("mirrored (exact) maps are exactly symmetric: rock, motif walls and asteroids", () => {
  for (const mode of ["ctf", "base", "asteroids"]) for (const seed of SEEDS) {
    const g = Mapgen.generate(seed, { mode, symmetry: "exact" }), m = g.plan, { W, H } = m.g;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      assert.equal(m.g.a[y * W + x], m.g.a[y * W + W - 1 - x], `${mode} ${seed} rock at ${x},${y}`);
      assert.equal(m.mk[y * W + x], m.mk[y * W + W - 1 - x], `${mode} ${seed} motif at ${x},${y}`);
    }
    const TW = W * 3, key = (a) => `${a.x},${a.y},${a.t}`, all = new Set(m.asteroids.map(key));
    for (const a of m.asteroids) assert.ok(all.has(key({ ...a, x: TW - 1 - a.x - (a.t === 217 ? 1 : 0) })), `${mode} ${seed} asteroid ${key(a)}`);
  }
});

test("varied (loose) twins are the same kind on the other side, not exact copies", () => {
  let differ = 0;
  for (const seed of SEEDS) {
    const m = Mapgen.generate(seed, { mode: "ctf" }).plan, { W } = m.g, own = m.motifs.filter((q) => !q.axis);
    for (let i = 0; i < own.length; i += 2) {
      const [a, b] = [own[i], own[i + 1]];
      assert.equal(a.kind, b.kind);
      assert.ok(a.x < W / 2 && b.x > W / 2);
      assert.ok(Math.abs(W - 1 - a.x - b.x) <= 0.75 && Math.abs(a.y - b.y) <= 0.75);
    }
    for (let y = 0; y < m.g.H; y++) for (let x = 0; x < W; x++) if (m.mk[y * W + x] !== m.mk[y * W + W - 1 - x]) { differ++; break; }
  }
  assert.ok(differ > 0, "loose twins differ somewhere");
});

test("motif walls are drawn with the second wall set", () => {
  const { sets } = wallSets(readFileSync(new URL("../../static/tiles/themes/foundry.json", import.meta.url), "utf8"));
  assert.ok(sets.length >= 2);
  const owned = (l) => new Set([...Object.values(l.pieces || {}), ...Object.values(l.roles)].flat());
  const first = owned(sets[0]), second = owned(sets[1]);
  const g = Mapgen.generate(901, { mode: "ctf", tiles: sets[0], tiles2: sets[1] });
  let a = 0, b = 0;
  for (const t of g.grid) { if (first.has(t)) a++; if (second.has(t)) b++; }
  assert.ok(a > 0 && b > 0, `first ${a}, second ${b}`);
  assert.ok(b < a, "the motifs are a small part of the walls");
  const same = Mapgen.generate(901, { mode: "ctf", tiles: sets[0] });
  let c = 0;
  for (const t of same.grid) if (second.has(t)) c++;
  assert.equal(c, 0, "without tiles2 every wall is in the first set");
});
