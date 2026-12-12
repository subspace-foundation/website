// Node tests for the Base pack random map mode (static/map/mapgen/pack.js, website#267): many small
// classic bases in a grid of slots round a central arena, each with its Bnn_0 / Bnn_1 regions; every
// check passes on the final tiles, every entrance can be reached from the arena, and a seed always
// gives the same map.
//   node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import { Mapgen } from "../../static/map/mapgen/index.js";
import { minGap } from "../../static/map/mapgen/basegen.js";

const N = 1024, SIZES = ["small", "medium", "large", "huge"];
const isOpen = (t) => t === 0 || t === 170;
const failed = (g) => g.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.value}`);

test("Base pack is a base mode with 6-tile corridors by default and no layouts", () => {
  assert.equal(Mapgen.MODES.pack, "Base pack");
  assert.deepEqual(Mapgen.BASE_MODES.pack, { width: 6 });
  const g = Mapgen.generate(4, { mode: "pack" });
  assert.equal(g.plan.width, 6);
  assert.ok(g.plan.pack);
});

for (const width of [5, 6, 10]) {
  test(`50 seeds x every size at width ${width}: every check passes and every entrance is reached from the arena`, () => {
    for (const size of SIZES) for (let seed = 1; seed <= 50; seed++) {
      const g = Mapgen.generate(seed, { mode: "pack", size, width }), where = `${size} width ${width} seed ${seed}`;
      assert.deepEqual(failed(g), [], where);
      const w = g.checks.find((c) => c.id === "width");
      assert.equal(w.name, width < 6 ? `Wide enough to fly: no gap under ${width} tiles (the width set)` : "Wide enough to fly: no gap under 6 tiles", where);
      assert.match(w.value, /every entrance from the arena/, where);
      for (const id of ["bases", "connected", "apart", "regions"]) assert.ok(g.checks.some((c) => c.id === id), `${where}: ${id}`);
    }
  });
}

test("at medium size and width 6 about 40 bases, none empty, each with a main path of at least 100 tiles", () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { plan } = Mapgen.generate(seed, { mode: "pack", size: "medium", width: 6 });
    assert.ok(plan.packed.length >= 36 && plan.packed.length <= 44, `seed ${seed}: ${plan.packed.length} bases`);
    for (const p of plan.packed) {
      assert.ok(p.b.paths.length >= 1 && p.b.paths.reduce((t, q) => t + q.tiles, 0) >= 100, `seed ${seed} ${p.name}`);
      assert.ok(p.b.W >= 25 && p.b.W <= 52 && p.b.H >= 25 && p.b.H <= 52, `seed ${seed} ${p.name}: ${p.b.W} x ${p.b.H}`);
    }
  }
  // the slot counts of the mockup, at width 6
  assert.deepEqual(SIZES.map((size) => Mapgen.generate(1, { mode: "pack", size }).plan.packed.length), [16, 40, 96, 216]);
});

test("every base has exactly one Bnn_0 and one Bnn_1 region, unique and numbered in reading order", () => {
  for (const size of ["small", "medium", "huge"]) {
    const g = Mapgen.generate(9, { mode: "pack", size }), { packed } = g.plan, digits = Math.max(2, String(packed.length).length);
    const regions = g.labels.filter((l) => l.kind === "base");
    assert.equal(regions.length, 2 * packed.length);
    assert.equal(new Set(regions.map((l) => l.name)).size, regions.length, "unique names");
    packed.forEach((p, i) => {
      const name = `B${String(i + 1).padStart(digits, "0")}`;
      assert.equal(p.name, name);
      const own = regions.filter((l) => l.name.startsWith(name + "_"));
      assert.deepEqual(own.map((l) => [l.name, l.team]), [[`${name}_0`, 0], [`${name}_1`, 1]]);
      if (i) {
        const [pi, pj] = packed[i - 1].slot, [ci, cj] = p.slot;
        assert.ok(cj > pj || (cj === pj && ci > pi), `${name} after ${packed[i - 1].name} in reading order`);
      }
    });
    // _0 is the goal room, inside the base and open; _1 is open space just outside the entrance
    const [ox, oy] = g.origin;
    for (const p of packed) {
      const r0 = regions.find((l) => l.name === `${p.name}_0`), r1 = regions.find((l) => l.name === `${p.name}_1`);
      assert.ok(r0.x >= ox + p.ox && r0.y >= oy + p.oy && r0.x + r0.w <= ox + p.ox + p.b.W && r0.y + r0.h <= oy + p.oy + p.b.H, `${size} ${p.name}_0 inside its base`);
      // (a symmetric base's goal room may hold its 1-tile pillar)
      for (const [r, walls] of [[r0, p.b.sym === "free" ? 0 : 1], [r1, 0]]) {
        let n = 0;
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (!isOpen(g.grid[y * N + x])) n++;
        assert.ok(n <= walls, `${size} ${r.name}: ${n} wall tiles`);
      }
      const e = p.entrance, touch = r1.x <= ox + e.x + e.w && r1.x + r1.w >= ox + e.x && r1.y <= oy + e.y + e.h && r1.y + r1.h >= oy + e.y;
      assert.ok(touch, `${size} ${p.name}_1 beside its entrance`);
    }
  }
});

test("the bases vary: at medium size at least 3 shapes and 2 symmetries for most seeds", () => {
  let varied = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { packed } = Mapgen.generate(seed, { mode: "pack", size: "medium" }).plan;
    if (new Set(packed.map((p) => p.b.shape)).size >= 3 && new Set(packed.map((p) => p.b.sym)).size >= 2) varied++;
  }
  assert.ok(varied >= 16, `${varied} of 20 seeds`);
});

test("the same seed and options give the same map; other options another", () => {
  const a = Mapgen.generate(77, { mode: "pack", size: "small", width: 7, loops: "some", curve: 0.5 }), b = Mapgen.generate(77, { mode: "pack", size: "small", width: 7, loops: "some", curve: 0.5 });
  assert.equal(Buffer.compare(Buffer.from(a.grid), Buffer.from(b.grid)), 0);
  assert.deepEqual(a.labels, b.labels);
  for (const o of [{ width: 8 }, { loops: "none" }, { curve: 1 }]) {
    const c = Mapgen.generate(77, { mode: "pack", size: "small", width: 7, loops: "some", curve: 0.5, ...o });
    assert.notEqual(Buffer.compare(Buffer.from(a.grid), Buffer.from(c.grid)), 0, JSON.stringify(o));
  }
});

test("the Walls slider: all straight at 0, all rounded at 1, some of each in the middle; the arena round only when curved", () => {
  const rounded = (curve) => Mapgen.generate(5, { mode: "pack", size: "medium", curve }).plan;
  const at = (curve) => rounded(curve).packed.filter((p) => p.b.curve >= 0.5).length;
  assert.equal(at(0), 0);
  assert.equal(at(1), rounded(1).packed.length);
  const half = at(0.5);
  assert.ok(half > 5 && half < 35, `${half} of 40 rounded at 0.5`);
  assert.equal(rounded(0).arena.round, false);
  assert.equal(rounded(1).arena.round, true);
});

test("the tiles are the plan's as drawn: 1-tile inner walls, open space round each base and the arena's ring with four gaps", () => {
  for (const width of [5, 6, 10]) {
    const g = Mapgen.generate(13, { mode: "pack", size: "small", width }), m = g.plan, [ox, oy] = g.origin, gap = minGap(width);
    for (let y = 0; y < m.H; y++) for (let x = 0; x < m.W; x++) assert.equal(isOpen(g.grid[(oy + y) * N + ox + x]) ? 0 : 1, m.a[y * m.W + x], `width ${width} at ${x},${y}`);
    for (const { b, ox: bx, oy: by } of m.packed) for (let cy = 0; cy < b.ny; cy++) for (let cx = 0; cx < b.nx; cx++) {
      if (!b.mask[cy * b.nx + cx]) continue;
      assert.ok(b.cw[cx] >= gap && b.rh[cy] >= gap);
      // the cell is open all through: the walls beside it are the 1-tile wall lines
      for (let y = b.Y0[cy] + 1; y < b.Y0[cy + 1]; y++) for (let x = b.X0[cx] + 1; x < b.X0[cx + 1]; x++) assert.equal(m.a[(by + y) * m.W + bx + x], 0);
    }
    // the ring's four gaps: open straight out from the arena's middle in each direction
    const { x: cx, y: cy, r } = m.arena;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let t = Math.ceil(r - 4); t <= r + 1; t++) assert.equal(m.a[Math.round(cy + dy * t) * m.W + Math.round(cx + dx * t)], 0, `width ${width}: the ring's gap ${dx},${dy}`);
    }
  }
});
