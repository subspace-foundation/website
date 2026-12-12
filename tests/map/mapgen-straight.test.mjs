// Random maps: the Straight <-> Curved slider and clean joins (website#246). At curve 0 every wall
// edge is horizontal, vertical or a 45 degree staircase; at any curve the rock has no one-tile spurs
// and no walls that meet only at a corner, and the second wall set never touches the first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Mapgen } from "../../static/map/mapgen/index.js";
import { rockTiles, tidyRock, squareSteps } from "../../static/map/mapgen/tiles.js";
import { wallSets } from "../../static/map/tilesets.js";

const N = 1024, MODES = Object.keys(Mapgen.MODES), SEEDS = [3, 77];
const isWall = (t) => t >= 1 && t <= 169;

/**
 * Walks every wall outline of a generated map and counts what breaks the straight rule: a one-tile
 * step between two straight runs (jog), a run of two between single steps turning opposite ways (a
 * 2:1 slope), a one-tile bump; and, anywhere, a wall tile with open space on two opposite sides
 * (spur) or two walls that meet only at a corner (diag).
 */
function outline(g) {
  const [ox, oy] = g.origin, [w, h] = g.size;
  const rock = (x, y) => x < 0 || y < 0 || x >= w || y >= h || isWall(g.grid[(oy + y) * N + ox + x]);
  const out = new Map(), add = (x, y, d) => { const k = x * 4096 + y; if (!out.has(k)) out.set(k, []); out.get(k).push(d); };
  const f = { jog: 0, slope: 0, bump: 0, spur: 0, diag: 0 };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!rock(x, y)) continue;
    if (!rock(x, y - 1)) add(x, y, 0);
    if (!rock(x + 1, y)) add(x + 1, y, 1);
    if (!rock(x, y + 1)) add(x + 1, y + 1, 2);
    if (!rock(x - 1, y)) add(x, y + 1, 3);
    if ((!rock(x, y - 1) && !rock(x, y + 1)) || (!rock(x - 1, y) && !rock(x + 1, y))) f.spur++;
    for (const [dx, dy] of [[1, 1], [1, -1]]) if (rock(x + dx, y + dy) && !rock(x + dx, y) && !rock(x, y + dy)) f.diag++;
  }
  const step = [[1, 0], [0, 1], [-1, 0], [0, -1]], used = new Set();
  for (const [k0, ds] of out) for (const d0 of ds) {
    if (used.has(k0 * 4 + d0)) continue;
    const dirs = [];
    let k = k0, d = d0;
    for (;;) {
      if (used.has(k * 4 + d)) break;
      used.add(k * 4 + d); dirs.push(d);
      k = (Math.floor(k / 4096) + step[d][0]) * 4096 + (k % 4096) + step[d][1];
      const nx = out.get(k) || [], pick = [(d + 1) % 4, d, (d + 3) % 4].find((c) => nx.includes(c) && !used.has(k * 4 + c));
      if (pick === undefined) break;
      d = pick;
    }
    const runs = [];
    for (const x of dirs) { if (runs.length && runs[runs.length - 1].d === x) runs[runs.length - 1].n++; else runs.push({ d: x, n: 1 }); }
    if (runs.length > 1 && runs[0].d === runs[runs.length - 1].d) runs[0].n += runs.pop().n;
    const R = runs.length;
    if (R < 4) continue;
    const turn = (i) => ((runs[(i + 1) % R].d - runs[i].d + 4) % 4 === 1 ? 1 : -1);
    for (let i = 0; i < R; i++) {
      const p = runs[(i + R - 1) % R], c = runs[i], q = runs[(i + 1) % R], tin = turn((i + R - 1) % R), tout = turn(i);
      if (c.n === 1 && tin === tout) f.bump++;
      else if (c.n === 1 && p.n > 1 && q.n > 1) f.jog++;
      else if (c.n === 1 && p.n > 1 && q.n === 1 && runs[(i + 2) % R].n > 1 && turn((i + 1) % R) !== tout) f.jog++;
      else if (c.n === 2 && p.n === 1 && q.n === 1 && tin !== tout) f.slope++;
    }
  }
  return f;
}

/**
 * A base mode's inner walls are one tile thick on purpose (website#266): each is a spur along its
 * length and a bump at its end, so those two aren't counted there; jogs, 2:1 slopes and corner touches are.
 */
const base = (mode, f) => (Mapgen.BASE_MODES[mode] ? { ...f, spur: 0, bump: 0 } : f);

test("at curve 0 every wall edge is horizontal, vertical or a 45 degree staircase, in every mode", () => {
  for (const mode of MODES) for (const seed of SEEDS) {
    const g = Mapgen.generate(seed, { mode, size: "small", curve: 0 });
    assert.ok(g.ok, `${mode} ${seed}: ${g.checks.filter((c) => !c.ok).map((c) => c.name).join(", ")}`);
    assert.deepEqual(base(mode, outline(g)), { jog: 0, slope: 0, bump: 0, spur: 0, diag: 0 }, `${mode} seed ${seed}`);
  }
});

test("at any curve there are no one-tile spurs and no walls meeting only at a corner", () => {
  for (const curve of [0.5, 1]) for (const mode of MODES) {
    const f = base(mode, outline(Mapgen.generate(5, { mode, size: "small", curve })));
    assert.equal(f.spur, 0, `${mode} at ${curve}: spurs`);
    assert.equal(f.diag, 0, `${mode} at ${curve}: corner touches`);
  }
});

test("curve 1 is the default and keeps today's shapes; the same seed and curve give the same map", () => {
  const a = Mapgen.generate(42, { mode: "ctf", size: "small" }), b = Mapgen.generate(42, { mode: "ctf", size: "small", curve: 1 });
  assert.deepEqual(a.plan.g.a, b.plan.g.a);
  assert.ok(a.plan.nodes.some((n) => n.shape === "ellipse" || n.shape === "rrect"), "curved rooms at 1");
  const s1 = Mapgen.generate(42, { mode: "ctf", size: "small", curve: 0 }), s2 = Mapgen.generate(42, { mode: "ctf", size: "small", curve: 0 });
  assert.deepEqual(s1.grid, s2.grid);
  assert.ok(s1.plan.nodes.every((n) => !n.shape || n.shape === "oct" || n.shape === "box"), "only angular rooms at 0");
  assert.notDeepEqual(s1.plan.g.a, a.plan.g.a);
});

test("map checks pass at every size at curve 0, 0.5 and 1", () => {
  for (const curve of [0, 0.5, 1]) for (const size of ["small", "medium", "large", "huge"]) for (const mode of MODES) {
    if ((size === "large" || size === "huge") && curve !== 0.5) continue; // the big sizes once, to keep the run short
    const g = Mapgen.generate(11, { mode, size, curve });
    assert.ok(g.ok, `${mode} ${size} at ${curve}: ${g.checks.filter((c) => !c.ok).map((c) => `${c.name} (${c.value})`).join(", ")}`);
  }
});

test("the second wall set never touches the first, in every mode", () => {
  const { sets } = wallSets(readFileSync(new URL("../../static/tiles/themes/foundry.json", import.meta.url), "utf8"));
  const owned = (l) => new Set([...Object.values(l.pieces || {}), ...Object.values(l.roles)].flat());
  const first = owned(sets[0]), second = owned(sets[1]);
  let pieces = 0;
  for (const curve of [0, 1]) for (const mode of MODES) for (const seed of SEEDS) {
    const g = Mapgen.generate(seed, { mode, size: "small", curve, tiles: sets[0], tiles2: sets[1] });
    let seams = 0;
    for (let i = 0; i < N * N; i++) {
      if (!second.has(g.grid[i])) continue;
      pieces++;
      for (const j of [i - 1, i + 1, i - N, i + N]) if (first.has(g.grid[j]) && !second.has(g.grid[j])) seams++;
    }
    assert.equal(seams, 0, `${mode} seed ${seed} at ${curve}`);
  }
  assert.ok(pieces > 0, "some shapes still get the second set");
});

test("the straight cut: a 45 degree cell staircase comes out as a one-by-one tile staircase", () => {
  // cells: rock below the diagonal of a 6 x 6 grid
  const W = 6, H = 6, cells = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) cells[y * W + x] = x <= y ? 1 : 0;
  const R = rockTiles(cells, W, H, true), TW = W * 3;
  // away from the map's edge each tile row's rock ends one tile further right than the row above
  const ends = [];
  for (let y = 3; y < 15; y++) { let e = 0; while (e < TW && R[y * TW + e]) e++; ends.push(e); }
  for (let i = 1; i < ends.length; i++) assert.equal(ends[i] - ends[i - 1], 1, `row ${i + 3}: ${ends}`);
});

test("the tidy pass removes a spur and joins a corner touch", () => {
  const TW = 8, TH = 8, R = new Uint8Array(TW * TH);
  const set = (x, y) => { R[y * TW + x] = 1; };
  for (let x = 0; x < 8; x++) { set(x, 6); set(x, 7); } // a floor
  set(3, 5); // a one-tile spur on it
  set(1, 2); set(2, 2); set(1, 3); set(2, 3); set(3, 4); set(4, 4); // a block meeting a slab only at a corner
  tidyRock(R, TW, TH);
  squareSteps(R, TW, TH);
  const at = (x, y) => R[y * TW + x];
  assert.equal(at(3, 5) && !at(2, 5) && !at(4, 5) ? 1 : 0, 0, "the spur is gone or thickened");
  for (let y = 0; y < TH - 1; y++) for (let x = 0; x < TW - 1; x++) {
    const a = at(x, y), b = at(x + 1, y), c = at(x, y + 1), d = at(x + 1, y + 1);
    assert.ok(!(a + b + c + d === 2 && a === d), `corner touch at ${x},${y}`);
  }
});
