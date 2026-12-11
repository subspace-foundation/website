// Node tests for the Base duel random map mode (static/map/mapgen/duel.js): every check passes, the
// bomb lines are straight open runs end to end, each window is a one-tile slot in a one-tile wall
// between two corridors, and a seed always gives the same map.
//   node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import { Mapgen, DOOR_TILE } from "../../static/map/mapgen/index.js";
import { windowTiles } from "../../static/map/mapgen/duel.js";
import { FLAG_TILE } from "../../static/map/labels.js";

const N = 1024, S = 3;
const SEEDS = [5, 77, 901, 4242];
const count = (grid, t) => { let n = 0; for (const v of grid) if (v === t) n++; return n; };

test("Base duel is a mode, about 9 : 4", () => {
  assert.equal(Mapgen.MODES.duel, "Base duel");
  const g = Mapgen.generate(5, { mode: "duel" });
  assert.deepEqual(g.size, [567, 252]);
});

test("every check passes at three sizes, including routes, doors and the central hall", () => {
  for (const size of ["small", "medium", "large"]) for (const seed of SEEDS) {
    const g = Mapgen.generate(seed, { mode: "duel", size });
    assert.deepEqual(g.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.value}`), [], `${size} seed ${seed}`);
    for (const id of ["connected", "width", "chokes", "planned", "routes", "doors", "fair", "battle"]) assert.ok(g.checks.some((c) => c.id === id), `${size} ${seed} checks ${id}`);
    assert.ok(g.plan.checks.doors >= 2);
    assert.ok(g.plan.sym);
  }
});

test("labels as CTF: each team's spawn, base (start hall and flag room) and flag", () => {
  const g = Mapgen.generate(77, { mode: "duel" });
  assert.deepEqual(g.labels.map((l) => l.name), ["Red spawn", "Blue spawn", "Red base", "Blue base", "Red flag", "Blue flag"]);
  assert.equal(count(g.grid, FLAG_TILE), 2);
  const [red, blue] = g.labels.filter((l) => l.kind === "base");
  assert.equal(red.x - g.origin[0], g.origin[0] + g.size[0] - (blue.x + blue.w)); // mirrored
});

test("bomb lines run dead straight and open from end to end", () => {
  for (const seed of SEEDS) {
    const g = Mapgen.generate(seed, { mode: "duel" }), [ox, oy] = g.origin, TW = g.size[0];
    assert.ok(g.plan.bomb.length >= 1 && g.plan.bomb.length <= 2);
    for (const b of g.plan.bomb) {
      const y = oy + b.y * S + 1, from = b.x0 * S, to = TW - 1 - b.x0 * S;
      for (let x = from; x <= to; x++) assert.equal(g.grid[y * N + ox + x], 0, `seed ${seed}: bomb line at row ${b.y}, tile ${x}`);
      assert.ok(to - from > TW * 0.5, "across the whole maze, flag-room side to flag-room side");
    }
  }
});

test("windows: 4 to 10, each a one-tile slot in a one-tile wall between two open corridors", () => {
  for (const seed of SEEDS) {
    const g = Mapgen.generate(seed, { mode: "duel" }), [ox, oy] = g.origin, TW = g.size[0], ws = g.plan.windows;
    assert.ok(ws.length >= 4 && ws.length <= 10 && ws.length % 2 === 0, `seed ${seed}: ${ws.length} windows`);
    for (const w of ws) {
      const cut = windowTiles(w, ox, oy, N, TW, S), walls = cut.filter(([, v]) => v).map(([i]) => i);
      assert.equal(walls.length, 2);
      const [a, b] = walls.sort((p, q) => p - q), step = w.dir === "h" ? N : 1, across = w.dir === "h" ? 1 : N;
      assert.equal(b - a, 2 * step, "a wall tile either side of the slot");
      const slot = a + step;
      assert.notEqual(g.grid[a], 0); assert.notEqual(g.grid[b], 0);
      assert.equal(g.grid[slot], 0, "the slot is open");
      for (const i of [a, b]) { assert.equal(g.grid[i - across], 0, "one tile thick"); assert.equal(g.grid[i + across], 0, "one tile thick"); }
      // through the slot, open all the way to the corridors on both sides
      for (const dir of [-1, 1]) {
        let i = slot, n = 0;
        while (g.grid[i + dir * across] === 0 && n < 40) { i += dir * across; n++; }
        assert.ok(n >= w.t * S / 2 + 2, `seed ${seed}: open ${n} tiles past the slot`);
      }
    }
    assert.ok(g.stats.some(([k, v]) => k.startsWith("Windows") && v === String(ws.length)));
  }
});

test("windows can be turned off: the wall stays whole", () => {
  const on = Mapgen.generate(901, { mode: "duel" }), off = Mapgen.generate(901, { mode: "duel", windows: false }), [ox, oy] = on.origin;
  assert.ok(on.plan.windows.length > 0);
  for (const w of on.plan.windows) for (const [i] of windowTiles(w, ox, oy, N, on.size[0], S)) assert.notEqual(off.grid[i], 0);
  assert.ok(!off.stats.some(([k]) => k.startsWith("Windows")));
});

test("real doors on the flag rooms' chokes when asked", () => {
  const g = Mapgen.generate(77, { mode: "duel", doors: true });
  assert.ok(count(g.grid, DOOR_TILE) > 0);
  assert.equal(count(Mapgen.generate(77, { mode: "duel" }).grid, DOOR_TILE), 0);
});

test("a seed always gives the same map, mirrored left to right", () => {
  const a = Mapgen.generate(31337, { mode: "duel" }), b = Mapgen.generate(31337, { mode: "duel" });
  assert.equal(Buffer.compare(Buffer.from(a.grid), Buffer.from(b.grid)), 0);
  assert.deepEqual(a.labels, b.labels);
  const e = Mapgen.generate(31337, { mode: "duel", symmetry: "exact" }).plan, { W, H } = e.g;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) assert.equal(e.g.a[y * W + x], e.g.a[y * W + W - 1 - x], `rock at ${x},${y}`);
});
