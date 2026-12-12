// Node tests for the pen-drawn bases (static/map/mapgen/basegen.js and basecheck.js, website#265):
// every base passes its checks at every shape, symmetry and width; one main path covers most of it;
// extra links are rare; symmetric bases are exact images; corridors vary but never narrow below the
// gap allowed; sizes are as designed; a seed always gives the same base.
//   node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeBase, spiralRuns, stairRuns, shapeMask, minGap, SHAPES, OUTLINES, SYMMETRIES, OPEN, WALL, OUTSIDE } from "../../static/map/mapgen/basegen.js";
import { checkBase, flyable } from "../../static/map/mapgen/basecheck.js";

const WIDTHS = [5, 6, 7, 10];
const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
const failed = (r) => r.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.value}`);

test("every base passes its checks: 200 seeds x every shape, symmetry and width, straight and curved walls", () => {
  const ids = new Set();
  for (const shape of SHAPES) for (const sym of SYMMETRIES) for (const width of WIDTHS) for (const seed of SEEDS) {
    const b = makeBase(seed, { shape, sym, width, curve: seed % 2 }), r = checkBase(b);
    assert.deepEqual(failed(r), [], `${shape} ${sym} width ${width} seed ${seed}`);
    for (const c of r.checks) ids.add(c.id);
  }
  assert.deepEqual([...ids].sort(), ["closed", "connected", "fair", "path", "walls", "width"]);
});

test("one main path covers at least 90% of the cells; extra links are rare, and none with loops none: at every width", () => {
  let bases = 0, many = 0, runs = 0, paths = 0;
  for (const width of WIDTHS) for (const shape of SHAPES) for (const sym of SYMMETRIES) for (const seed of SEEDS.slice(0, 100)) {
    const where = `${shape} ${sym} width ${width} seed ${seed}`, b = makeBase(seed, { shape, sym, width }), r = checkBase(b);
    assert.ok(r.coverage >= 0.9, `${where}: ${r.coverage}`);
    bases++;
    if (b.links.length / b.paths.length > 1) many++;
    // the anti-spiral rule: no path has 4 or more same-way turns in a row more than twice
    for (const p of b.paths) { const k = spiralRuns(p.cells, b.nx, 4); assert.ok(k <= 2, `${where}: ${k} runs`); runs += k; paths++; }
    if (seed <= 25) assert.equal(makeBase(seed, { shape, sym, width, loops: "none" }).links.length, 0, where);
  }
  assert.ok(many / bases <= 0.2, `${many} of ${bases} bases have more than one extra link per half`);
  // measured when written: 2.6% of bases with more than one extra link per half, and about 0.6 runs of
  // 4 same-way turns per path
  assert.ok(runs / paths < 1, `${runs} runs of 4 same-way turns in ${paths} paths`);
});

test("mirror bases are exact left/right images and point bases exact half turns, tile for tile", () => {
  for (const shape of SHAPES) for (const width of [5, 7]) for (const seed of SEEDS.slice(0, 40)) {
    for (const sym of ["mirror", "point"]) {
      const { W, H, a, paths } = makeBase(seed, { shape, sym, width, curve: seed % 2 });
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const t = sym === "mirror" ? y * W + W - 1 - x : (H - 1 - y) * W + W - 1 - x;
        assert.equal(a[y * W + x], a[t], `${shape} ${sym} width ${width} seed ${seed} at ${x},${y}`);
      }
      assert.equal(paths[0].tiles, paths[1].tiles);
    }
  }
});

test("corridors vary along the path, never under 6 tiles unless the width set is, and wider straights appear", () => {
  let wide = 0;
  for (const width of WIDTHS) for (const seed of SEEDS.slice(0, 50)) {
    const b = makeBase(seed, { width }), all = [...b.cw, ...b.rh];
    assert.ok(new Set(all).size >= 2, `width ${width} seed ${seed}: ${all}`);
    assert.ok(Math.min(...all) >= minGap(width), `width ${width} seed ${seed}: ${all}`);
    assert.ok(Math.max(...all) <= width + 3);
    if (all.includes(width + 3)) wide++;
    const flat = makeBase(seed, { width, vary: false });
    assert.deepEqual(new Set([...flat.cw, ...flat.rh]), new Set([width]));
  }
  assert.ok(wide > 50, `${wide} of 200 bases have a wider straight`);
  assert.equal(minGap(5), 5); assert.equal(minGap(7), 6);
});

test("the 45 degree cuts round corners only where a ship of the narrowest gap still turns, and never close a path", () => {
  let cutBases = 0, bases = 0;
  for (const width of WIDTHS) for (const shape of SHAPES) for (const seed of SEEDS.slice(0, 25)) {
    const where = `${shape} width ${width} seed ${seed}`, sq = makeBase(seed, { shape, width, curve: 0 }), cv = makeBase(seed, { shape, width, curve: 1 });
    const { W, H, cw, rh, X0, Y0, nx, ny } = sq, m = minGap(width);
    // the same base either way: the Walls slider only cuts corners
    assert.deepEqual([cv.paths, cv.cw, cv.rh], [sq.paths, sq.cw, sq.rh], where);
    assert.deepEqual(failed(checkBase(cv)), [], where);
    const col = (x) => X0.findIndex((v, i) => i < nx && x > v && x < X0[i + 1]), row = (y) => Y0.findIndex((v, i) => i < ny && y > v && y < Y0[i + 1]);
    const cuts = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (sq.a[i] === OPEN && cv.a[i] !== OPEN) {
        // a cut is a single corner tile, inside a cell wider and higher than the narrowest gap
        const c = col(x), r = row(y);
        assert.ok(c >= 0 && r >= 0 && cw[c] > m && rh[r] > m, `${where}: a cut at ${x},${y} in a ${cw[c]} x ${rh[r]} cell`);
        cuts.push(i);
      } else if (sq.a[i] !== OPEN) assert.notEqual(cv.a[i], OPEN, `${where}: curving opened ${x},${y}`);
    }
    bases++;
    if (cuts.length) cutBases++;
    // every tile a ship reached on the straight base it still reaches, bar tiles next to a cut
    const before = flyable(sq), after = flyable(cv), near = new Uint8Array(W * H);
    for (const i of cuts) for (let dy = -m; dy <= m; dy++) for (let dx = -m; dx <= m; dx++) { const x = (i % W) + dx, y = Math.floor(i / W) + dy; if (x >= 0 && y >= 0 && x < W && y < H) near[y * W + x] = 1; }
    for (let i = 0; i < before.length; i++) if (before[i] && cv.a[i] === OPEN && !after[i]) assert.ok(near[i], `${where}: ${i % W},${Math.floor(i / W)} lost, far from any cut`);
  }
  // wide cells only: at width 5 and 6 the corridors are mostly exactly the narrowest gap
  assert.ok(cutBases / bases > 0.5, `${cutBases} of ${bases} curved bases cut a corner`);
});

test("sizes: about 75 tiles across for 9 x 9 cells at width 7, and 30-50 for the 4-6 cells of a pack's bases at width 6", () => {
  const mean = (xs) => xs.reduce((s, v) => s + v, 0) / xs.length;
  const across = (n, width) => mean(SEEDS.slice(0, 100).flatMap((s) => { const b = makeBase(s, { nx: n, ny: n, width }); return [b.W, b.H]; }));
  // a cell is its corridor (the width set, give or take, now and then 3 wider) and a 1-tile wall
  const near = (v, want) => assert.ok(Math.abs(v - want) <= want * 0.1, `${v} not within 10% of ${want}`);
  near(across(9, 7), 75);
  near(across(4, 6), 31);
  near(across(6, 6), 46);
});

test("the tiles: 1-tile walls, a closed outer wall, a gap per entrance on the side asked for, the goal room inside", () => {
  for (const sym of SYMMETRIES) for (const face of [0, 1, 2, 3]) {
    const b = makeBase(7, { sym, face, shape: "rect" }), { W, H, a } = b;
    assert.equal(b.entrances.length, sym === "free" ? 1 : 2);
    // a mirrored half can't open on the far side; its image does, so the base opens on the side asked for
    assert.ok(b.entrances.some((e) => e.side === face), `${sym} face ${face}: ${b.entrances.map((e) => e.side)}`);
    for (const e of b.entrances) {
      const w = e.w * e.h;
      assert.ok(w >= minGap(b.width), `${sym}: an entrance ${w} tiles wide`);
      for (let y = e.y; y < e.y + e.h; y++) for (let x = e.x; x < e.x + e.w; x++) assert.equal(a[y * W + x], OPEN);
    }
    // the border of the grid is wall or outside, never open, except in an entrance
    for (let x = 0; x < W; x++) for (const y of [0, H - 1]) if (a[y * W + x] === OPEN) assert.ok(b.entrances.some((e) => y >= e.y && y < e.y + e.h && x >= e.x && x < e.x + e.w));
    const g = b.goal;
    assert.ok(g.w >= minGap(b.width) && g.h >= minGap(b.width));
    assert.equal(a[Math.floor(g.y + 1) * W + Math.floor(g.x + 1)], OPEN);
    // every value is one of the three
    assert.ok(a.every((v) => v === OPEN || v === WALL || v === OUTSIDE));
  }
});

test("a seed always gives the same base; options outside their range are brought into it", () => {
  for (const shape of SHAPES) for (const sym of SYMMETRIES) {
    const o = { shape, sym, width: 8, loops: "some", curve: 1, face: 2 };
    const a = makeBase(99, o), b = makeBase(99, o);
    assert.deepEqual([...a.a], [...b.a]);
    assert.deepEqual(a.paths.map((p) => p.cells), b.paths.map((p) => p.cells));
    assert.notDeepEqual([...makeBase(100, o).a], [...a.a]);
  }
  assert.equal(makeBase(1, { width: 3 }).width, 5);
  assert.equal(makeBase(1, { width: 14 }).width, 10);
  assert.equal(makeBase(1, { shape: "star", sym: "spin" }).shape, "rect");
  assert.equal(makeBase(1, { sym: "mirror", nx: 9 }).nx, 10);
  assert.equal(makeBase(1, { sym: "point", ny: 7 }).ny, 8);
});

test("the Walls slider acts over its whole range: more corners cut, then longer cuts, then rounded ones", async () => {
  const { cornerStyle, cornerCut } = await import("../../static/map/mapgen/basegen.js");
  const steps = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map(cornerStyle);
  assert.deepEqual(steps[0], { share: 0, size: 0, round: false, outer: false });
  // every step of the slider differs from the one before
  for (let i = 1; i < steps.length; i++) assert.notDeepEqual(steps[i], steps[i - 1], `step ${i}`);
  // a 45-degree cut is a triangle; a rounded one leaves the open side of a quarter circle and fits its box
  assert.deepEqual(cornerCut(cornerStyle(0.5), 4).length, 3);
  assert.deepEqual(cornerCut(cornerStyle(0.5), 1), [[0, 0]]);
  const round = cornerCut(cornerStyle(1), 4);
  assert.ok(round.every(([i, j]) => i < 4 && j < 4) && round.length >= 6, JSON.stringify(round));
  assert.deepEqual(cornerCut(cornerStyle(1), 0), []);
  // open tiles fall step by step as the slider rises; every base still passes its checks
  const open = (b) => b.a.filter((v) => v === OPEN).length;
  for (const sym of SYMMETRIES) for (const seed of SEEDS.slice(0, 30)) {
    let last = Infinity;
    for (const curve of [0, 0.2, 0.4, 0.6, 0.8]) {
      const b = makeBase(seed, { sym, width: 8, curve }), n = open(b);
      assert.deepEqual(failed(checkBase(b)), [], `${sym} seed ${seed} curve ${curve}`);
      assert.ok(n <= last, `${sym} seed ${seed}: ${n} open tiles at ${curve}, ${last} below it`);
      last = n;
    }
    assert.ok(open(makeBase(seed, { sym, width: 8, curve: 0.2 })) < open(makeBase(seed, { sym, width: 8, curve: 0 })), `${sym} seed ${seed}: 0.2 cuts nothing`);
  }
});

test("a low Walls slider cuts the same corners at a tile and its image: symmetric bases stay exact", () => {
  for (const sym of ["mirror", "point"]) for (const seed of SEEDS.slice(0, 30)) for (const curve of [0.1, 0.2, 0.3, 0.8]) {
    const { W, H, a } = makeBase(seed, { sym, width: 8, curve });
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const t = sym === "mirror" ? y * W + W - 1 - x : (H - 1 - y) * W + W - 1 - x;
      assert.equal(a[y * W + x], a[t], `${sym} seed ${seed} curve ${curve} at ${x},${y}`);
    }
  }
});

// ---- wildness (website#323) ---------------------------------------------------------------------

/** The main path is the one way through: rooms counted as one stop each, the open cell links form a
    tree (no extra routes asked), each main path steps along it, and every wall the plan keeps is whole. */
function oneWayThrough(b) {
  const nx = b.nx, stop = new Map();
  b.rooms.forEach(([x, y, kw, kh], r) => { for (let j = 0; j < kh; j++) for (let i = 0; i < kw; i++) stop.set((y + j) * nx + x + i, `r${r}`); });
  const S = (c) => stop.get(c) ?? `c${c}`, key = (A, B) => (A < B ? `${A}|${B}` : `${B}|${A}`), edges = new Set(), adj = new Map();
  for (const k of b.open) { const [p, q] = k.split("|").map(Number), A = S(p), B = S(q); if (A !== B) edges.add(key(A, B)); }
  for (const e of edges) { const [A, B] = e.split("|"); for (const [u, v] of [[A, B], [B, A]]) { if (!adj.has(u)) adj.set(u, []); adj.get(u).push(v); } }
  const seen = new Set(); let parts = 0;
  for (const u of adj.keys()) if (!seen.has(u)) { parts++; const q = [u]; seen.add(u); while (q.length) for (const w of adj.get(q.pop())) if (!seen.has(w)) { seen.add(w); q.push(w); } }
  if (edges.size !== seen.size - parts) return "the cells make a loop";
  for (const p of b.paths) {
    const st = p.cells.map(S).filter((s, i, a) => i === 0 || s !== a[i - 1]);
    if (new Set(st).size !== st.length) return "a main path comes back through a room";
    for (let i = 1; i < st.length; i++) if (!edges.has(key(st[i - 1], st[i]))) return "a main path steps through a wall";
  }
  return "";
}

test("wildness: every outline, as a free base packed on its face, passes its checks; its face keeps a straight middle with the entrance on it", () => {
  for (const shape of OUTLINES) for (const wild of [0, 0.5, 1]) for (const seed of SEEDS.slice(0, 40)) {
    const where = `${shape} wildness ${wild} seed ${seed}`;
    const b = makeBase(seed, { shape, sym: "free", face: 0, flush: true, wild, nx: 7 + (seed % 6), ny: 7 + ((seed >> 2) % 6), curve: (seed % 3) / 2 });
    assert.deepEqual(failed(checkBase(b)), [], where);
    assert.equal(b.entrances[0].cell % b.nx, b.nx - 1, `${where}: entrance on the face's outer column`);
    for (let y = Math.floor(b.ny / 2 - 1); y <= Math.ceil(b.ny / 2); y++) assert.equal(b.mask[y * b.nx + b.nx - 1], 1, `${where}: face row ${y}`);
  }
});

test("wildness: an outline is one piece, and the outlines differ from one another", () => {
  const masks = new Set();
  for (const shape of OUTLINES) for (const seed of [1, 2, 3]) {
    const m = shapeMask(shape, 11, 9, seed, true), cells = [...m.keys()].filter((i) => m[i]);
    const seen = new Set([cells[0]]), q = [cells[0]];
    while (q.length) { const c = q.pop(), x = c % 11; for (const n of [x < 10 ? c + 1 : -1, x > 0 ? c - 1 : -1, c + 11, c - 11]) if (n >= 0 && n < m.length && m[n] && !seen.has(n)) { seen.add(n); q.push(n); } }
    assert.equal(seen.size, cells.length, `${shape} seed ${seed}`);
    if (seed === 1) masks.add(m.join(""));
  }
  assert.equal(masks.size, OUTLINES.length);
  // the outlines made for free bases stay off symmetric ones (a mirror could cut an L in two)
  assert.equal(makeBase(3, { shape: "L", sym: "mirror" }).shape, "rect");
});

test("wildness: the main path is still the one way through, at every symmetry", () => {
  for (const sym of SYMMETRIES) for (const wild of [0, 0.25, 0.5, 1]) for (const seed of SEEDS.slice(0, 50)) {
    const b = makeBase(seed, { sym, wild, loops: "none", curve: 0.3 });
    assert.equal(oneWayThrough(b), "", `${sym} wildness ${wild} seed ${seed}`);
  }
});

test("wildness: symmetric bases stay exact images, and pass their checks", () => {
  for (const sym of ["mirror", "point"]) for (const wild of [0.5, 1]) for (const seed of SEEDS.slice(0, 40)) for (const curve of [0, 1]) {
    const b = makeBase(seed, { sym, wild, curve }), { W, H, a } = b, where = `${sym} wildness ${wild} seed ${seed} curve ${curve}`;
    assert.deepEqual(failed(checkBase(b)), [], where);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) assert.equal(a[y * W + x], a[sym === "mirror" ? y * W + W - 1 - x : (H - 1 - y) * W + W - 1 - x], `${where} at ${x},${y}`);
  }
});

test("wildness: it brings rooms of every kind, diagonal corridors and wider straights; at 0 it brings none", () => {
  const kinds = new Set();
  let stairs = 0, diagonals = 0, wide = 0;
  for (const seed of SEEDS.slice(0, 60)) {
    const b = makeBase(seed, { sym: "free", wild: 1, nx: 11, ny: 11 });
    for (const r of b.rooms) kinds.add(r[4]);
    if (stairRuns(b.paths[0].cells, b.nx).length) stairs++;
    // a 45-degree cut: an open tile with wall to its right and below, but open diagonally down-right's
    // neighbours (a staircase edge two tiles long)
    let cut = 0;
    for (let y = 1; y + 2 < b.H; y++) for (let x = 1; x + 2 < b.W; x++) if (b.a[y * b.W + x] === OPEN && b.a[y * b.W + x + 1] === WALL && b.a[(y + 1) * b.W + x + 1] === OPEN && b.a[(y + 1) * b.W + x + 2] === WALL && b.a[(y + 2) * b.W + x + 2] === OPEN) cut++;
    if (cut >= 4) diagonals++;
    if (Math.max(...b.cw, ...b.rh) >= 2 * minGap(7) - 1) wide++;
    const tame = makeBase(seed, { sym: "free", nx: 11, ny: 11 });
    assert.equal(tame.rooms.length, 0);
  }
  assert.deepEqual([...kinds].sort(), ["island", "oct", "pillar", "plain", "round", "slalom"]);
  assert.ok(stairs >= 30 && diagonals >= 20 && wide >= 30, `${stairs} with staircases, ${diagonals} with diagonal walls, ${wide} with wide corridors`);
});
