// Node tests for the Base duel random map mode (static/map/mapgen/duel.js, website#266): two classic
// bases (basegen.js) packed against each other with one door between them (website#323), mirrored or
// each its own, or one long point-symmetric base; every check passes on the final tiles, the 1-tile
// inner walls survive as drawn, wildness varies the bases, and options it no longer has (windows) are
// ignored.
//   node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Mapgen } from "../../static/map/mapgen/index.js";
import { minGap } from "../../static/map/mapgen/basegen.js";
import { FLAG_TILE } from "../../static/map/labels.js";
import { wallSets } from "../../static/map/tilesets.js";

const N = 1024, SIZES = ["small", "medium", "large", "huge"], LAYOUTS = ["two-bases", "balanced", "long"];
const isWall = (t) => t >= 1 && t <= 161;
/** The map's tiles, 1 where wall, row by row. */
function walls(g) {
  const [ox, oy] = g.origin, [w, h] = g.size, out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = isWall(g.grid[(oy + y) * N + ox + x]) ? 1 : 0;
  return out;
}

test("Base duel keeps its name and id, and is a base mode with 7-tile corridors by default", () => {
  assert.equal(Mapgen.MODES.duel, "Base duel");
  assert.deepEqual(Mapgen.BASE_MODES.duel, { width: 7, layouts: true });
  assert.deepEqual(Object.keys(Mapgen.BASE_LAYOUTS), ["two-bases", "balanced", "long"]);
  const g = Mapgen.generate(5, { mode: "duel" });
  assert.equal(g.plan.layout, "two-bases");
  assert.equal(g.plan.width, 7);
  assert.equal(g.plan.parts.length, 2);
});

test("100 seeds x every size x both layouts x widths 5, 7 and 10: every check passes, with a spawn, base and flag per team", () => {
  for (const layout of LAYOUTS) for (const size of SIZES) for (const width of [5, 7, 10]) for (let seed = 1; seed <= 100; seed++) {
    const g = Mapgen.generate(seed, { mode: "duel", size, layout, width });
    const where = `${layout} ${size} width ${width} seed ${seed}`;
    assert.deepEqual(g.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.value}`), [], where);
    for (const kind of ["spawn", "base", "flagspot"]) {
      const teams = g.labels.filter((l) => l.kind === kind).map((l) => (kind === "flagspot" ? l.name.split(" ")[0] : l.team));
      assert.equal(teams.length, 2, `${where}: ${kind}`);
    }
    const fair = g.checks.find((c) => c.id === "fair"), [a, b] = fair.value.split(" / ").map((v) => parseInt(v, 10));
    assert.ok(Math.abs(a - b) <= a * 0.05, `${where}: journeys ${fair.value}`);
  }
});

test("each team spawns in its goal room, its flag on a flag tile there; the goal room is its base", () => {
  for (const layout of LAYOUTS) for (const seed of [3, 41, 977]) {
    const g = Mapgen.generate(seed, { mode: "duel", layout });
    for (const t of [0, 1]) {
      const s = g.labels.find((l) => l.kind === "spawn" && l.team === t), b = g.labels.find((l) => l.kind === "base" && l.team === t);
      const f = g.labels.find((l) => l.kind === "flagspot" && l.name.startsWith(["Red", "Blue"][t]));
      const inside = (p) => p.x >= b.x && p.y >= b.y && p.x < b.x + b.w && p.y < b.y + b.h;
      assert.ok(inside(s) && inside(f), `${layout} ${seed} team ${t}`);
      assert.equal(g.grid[s.y * N + s.x], 0, "spawn on open space");
      assert.equal(g.grid[f.y * N + f.x], FLAG_TILE);
    }
    const red = g.labels.find((l) => l.kind === "spawn" && l.team === 0), blue = g.labels.find((l) => l.kind === "spawn" && l.team === 1);
    assert.ok(red.x < blue.x, "Red at the left");
    assert.ok(g.labels.some((l) => l.kind === "area" && l.name === (layout === "long" ? "Middle hall" : "Door")), "the middle hall or the door is named");
  }
});

test("mirrored bases are exact mirror images at every wildness, the balanced fallback too; Long base is an exact 180 degree turn", () => {
  const mirror = (g, where) => { const a = walls(g), [w, h] = g.size; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) assert.equal(a[y * w + x], a[y * w + w - 1 - x], `${where} at ${x},${y}`); };
  for (const wild of [0, 0.5, 1]) for (const seed of [2, 19, 404]) for (const curve of [0, 1]) {
    mirror(Mapgen.generate(seed, { mode: "duel", curve, wild }), `two bases ${seed} wildness ${wild}`);
    const l = Mapgen.generate(seed, { mode: "duel", layout: "long", curve, wild }), b = walls(l), [W, H] = l.size;
    for (let i = 0; i < W * H; i++) assert.equal(b[i], b[W * H - 1 - i], `long ${seed} wildness ${wild} at ${i % W},${Math.floor(i / W)}`);
  }
  // each its own, when no other base is close enough: the mirror, as exact
  let fell = 0;
  for (const wild of [0.5, 1]) for (let seed = 1; seed <= 80 && fell < 2; seed++) {
    const g = Mapgen.generate(seed, { mode: "duel", layout: "balanced", wild, size: "small" });
    if (g.plan.mirrored) { fell++; mirror(g, `balanced fallback ${seed} wildness ${wild}`); }
  }
  assert.ok(fell >= 1, "a fallback was found to check");
});

test("in the final tiles, after the tile layout's tidying, every inner wall is 1 tile thick and no corridor is narrower than allowed", () => {
  const { sets } = wallSets(readFileSync(new URL("../../static/tiles/themes/foundry.json", import.meta.url), "utf8"));
  for (const layout of LAYOUTS) for (const width of [5, 7, 10]) for (const seed of [6, 66]) for (const thickness of [0, 1]) {
    const g = Mapgen.generate(seed, { mode: "duel", layout, width, thickness, tiles: sets[0] }), wl = walls(g), [w] = g.size, gap = minGap(width);
    const where = `${layout} width ${width} seed ${seed} thickness ${thickness}`;
    // the tiles are the plan's, as drawn: nothing cut or rounded
    for (let i = 0; i < wl.length; i++) if (g.plan.a[i] === 0) assert.equal(wl[i], 0, `${where}: open at ${i % w},${Math.floor(i / w)}`);
    for (const { b, ox, oy, flip } of g.plan.parts) {
      const at = (x, y) => wl[(oy + y) * w + ox + (flip ? b.W - 1 - x : x)], inMask = (cx, cy) => cx < b.nx && cy < b.ny && b.mask[cy * b.nx + cx];
      for (let cy = 0; cy < b.ny; cy++) for (let cx = 0; cx < b.nx; cx++) if (inMask(cx, cy)) {
        assert.ok(b.cw[cx] >= gap && b.rh[cy] >= gap, `${where}: a ${b.cw[cx]} x ${b.rh[cy]} cell`);
        // the cell is open all through, so a wall beside it is exactly the 1-tile wall line
        for (let y = b.Y0[cy] + 1; y < b.Y0[cy + 1]; y++) for (let x = b.X0[cx] + 1; x < b.X0[cx + 1]; x++) assert.equal(at(x, y), 0, `${where}: cell ${cx},${cy}`);
        const c = cy * b.nx + cx, linked = (d) => b.open.has(c < d ? `${c}|${d}` : `${d}|${c}`);
        if (inMask(cx + 1, cy) && !linked(c + 1)) for (let y = b.Y0[cy] + 1; y < b.Y0[cy + 1]; y++) assert.equal(at(b.X0[cx + 1], y), 1, `${where}: wall right of ${cx},${cy}`);
        if (inMask(cx, cy + 1) && !linked(c + b.nx)) for (let x = b.X0[cx] + 1; x < b.X0[cx + 1]; x++) assert.equal(at(x, b.Y0[cy + 1]), 1, `${where}: wall below ${cx},${cy}`);
      }
    }
  }
});

test("at the default width the corridors are not all one width", () => {
  for (const layout of LAYOUTS) for (let seed = 1; seed <= 20; seed++) {
    for (const { b } of Mapgen.generate(seed, { mode: "duel", layout }).plan.parts) assert.ok(new Set([...b.cw, ...b.rh]).size >= 2, `${layout} seed ${seed}`);
  }
});

test("under 6 tiles the width check says it follows the width set; at 6 and over it is the usual rule", () => {
  const five = Mapgen.generate(8, { mode: "duel", width: 5 }).checks.find((c) => c.id === "width");
  assert.match(five.name, /no gap under 5 tiles \(the width set\)/);
  for (const width of [6, 7, 10]) assert.equal(Mapgen.generate(8, { mode: "duel", width }).checks.find((c) => c.id === "width").name, "Wide enough to fly: no gap under 6 tiles");
  const ids = Mapgen.generate(8, { mode: "duel" }).checks.map((c) => c.id);
  assert.deepEqual(ids, ["width", "closed", "walls", "connected", "path", "spawns", "journey", "fair"]);
  assert.ok(!ids.includes("chokes"), "no accidental-chokes check: a base is corridors by design");
});

test("a saved setting with options the generator no longer has still opens it, with the same map", () => {
  const plain = Mapgen.generate(12, { mode: "duel" }), old = Mapgen.generate(12, { mode: "duel", windows: true, doors: true, shapes: "plenty", symmetry: "exact" });
  assert.equal(Buffer.compare(Buffer.from(plain.grid), Buffer.from(old.grid)), 0);
  assert.deepEqual(plain.labels, old.labels);
  // unknown values fall back to the defaults
  const odd = Mapgen.generate(12, { mode: "duel", layout: "spiral", loops: "lots", width: "" });
  assert.equal(Buffer.compare(Buffer.from(plain.grid), Buffer.from(odd.grid)), 0);
});

test("the settings change the map: layout, width, loops and the Walls slider", () => {
  const base = Mapgen.generate(21, { mode: "duel" });
  assert.equal(Mapgen.generate(21, { mode: "duel", layout: "long" }).plan.parts.length, 1);
  assert.ok(Mapgen.generate(21, { mode: "duel", width: 10 }).size[1] > base.size[1], "wider corridors, a bigger base");
  const loops = (l) => [1, 2, 3, 4, 5, 6, 7, 8].reduce((s, seed) => s + Mapgen.generate(seed, { mode: "duel", loops: l }).plan.parts[0].b.links.length, 0);
  assert.equal(loops("none"), 0);
  assert.ok(loops("some") > loops("rare"), "more loops with some");
  // curved: the base's turns are cut at 45 degrees, so the tiles differ
  const straight = walls(Mapgen.generate(21, { mode: "duel", curve: 0 })), curved = walls(Mapgen.generate(21, { mode: "duel", curve: 1 }));
  assert.notDeepEqual(straight, curved);
});

test("bigger map sizes give bigger bases and longer paths", () => {
  const path = (size) => Mapgen.generate(9, { mode: "duel", size }).plan.parts[0].b.paths[0].tiles;
  assert.ok(path("small") < path("medium") && path("medium") < path("large") && path("large") <= path("huge"), SIZES.map(path).join(" < "));
});

// ---- packed bases and wildness (website#323) -------------------------------------------------------

/** The shared wall's open rows: the door. */
const doorRows = (g) => {
  const p = g.plan, xs = p.parts[1].ox, rows = [];
  for (let y = 0; y < p.H; y++) if (!p.a[y * p.W + xs]) rows.push(y);
  return rows;
};

test("two bases are packed against each other: one shared wall, one door in it across both entrances, no middle", () => {
  for (const layout of ["two-bases", "balanced"]) for (const wild of [0, 0.5, 1]) for (let seed = 1; seed <= 40; seed++) {
    const g = Mapgen.generate(seed, { mode: "duel", layout, wild }), p = g.plan, where = `${layout} wildness ${wild} seed ${seed}`;
    const [L, R] = p.parts, rows = doorRows(g);
    assert.equal(R.ox, L.ox + L.b.W - 1, `${where}: the right base starts on the left one's last column`);
    assert.ok(rows.length >= minGap(7), `${where}: a door ${rows.length} tall`);
    assert.equal(rows[rows.length - 1] - rows[0] + 1, rows.length, `${where}: one door`);
    assert.deepEqual([p.door.y, p.door.h], [rows[0], rows.length]);
    for (const { b, oy } of p.parts) { const e = b.entrances[0]; assert.ok(rows[0] >= oy + e.y && rows[rows.length - 1] < oy + e.y + e.h, `${where}: inside each entrance`); }
    assert.ok(!g.labels.some((l) => l.name === "Middle hall"), `${where}: no middle hall`);
  }
});

test("each its own: the other base is a different layout of the same outline and size, its main path as long within 3%, or the mirror, said so", () => {
  let own = 0, mirrored = 0;
  for (const wild of [0, 0.5, 1]) for (let seed = 1; seed <= 40; seed++) {
    const p = Mapgen.generate(seed, { mode: "duel", layout: "balanced", wild }).plan, [L, R] = p.parts.map((x) => x.b);
    assert.equal(p.layout, "balanced");
    if (p.mirrored) { mirrored++; assert.equal(L, R); continue; }
    own++;
    assert.notEqual(L, R);
    assert.deepEqual([R.nx, R.ny, R.cw, R.rh, R.entrances[0].cell], [L.nx, L.ny, L.cw, L.rh, L.entrances[0].cell]);
    assert.ok(R.a.some((v, i) => v !== L.a[i]), `seed ${seed}: a layout of its own`);
    assert.ok(Math.abs(R.paths[0].tiles - L.paths[0].tiles) <= 0.03 * L.paths[0].tiles, `seed ${seed}: ${L.paths[0].tiles} / ${R.paths[0].tiles}`);
  }
  assert.ok(own >= 110, `${own} of 120 found a base of their own, ${mirrored} mirrored`);
  // the mirrored ones are flagged, for the editor's status line
  assert.equal(Mapgen.generate(1, { mode: "duel" }).plan.mirrored, false);
});

test("wildness: every check passes at 0.5 and 1, in every layout and size, and the outlines and sizes vary", () => {
  const shapes = new Set(), sizes = new Set();
  for (const layout of LAYOUTS) for (const size of SIZES) for (const wild of [0.5, 1]) for (let seed = 1; seed <= 15; seed++) {
    const g = Mapgen.generate(seed, { mode: "duel", size, layout, wild, curve: (seed % 3) / 2 });
    assert.deepEqual(g.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.value}`), [], `${layout} ${size} wildness ${wild} seed ${seed}`);
    assert.equal(g.plan.wild, wild);
    if (layout !== "long") { shapes.add(g.plan.shape); sizes.add(`${g.plan.parts[0].b.nx}x${g.plan.parts[0].b.ny}`); }
  }
  assert.ok(shapes.size >= 8, [...shapes].join(", "));
  assert.ok(sizes.size >= 15, `${sizes.size} sizes`);
  // wildness 0 (the default) is today's bases, packed
  const tame = Mapgen.generate(7, { mode: "duel" }).plan, zero = Mapgen.generate(7, { mode: "duel", wild: 0 }).plan;
  assert.equal(Buffer.compare(Buffer.from(tame.a), Buffer.from(zero.a)), 0);
  assert.deepEqual(tame.parts[0].b.rooms, []);
});

test("each team's flag is where a ship of the narrowest gap reaches it, even when a wall near it is cut at an angle", () => {
  for (const layout of ["two-bases", "balanced"]) for (let seed = 1; seed <= 40; seed++) {
    const g = Mapgen.generate(seed, { mode: "duel", layout, wild: 1, curve: 0.9 });
    assert.ok(g.checks.find((c) => c.id === "width").ok, `${layout} seed ${seed}`);
  }
});

test("the same seed and settings draw the same map, in every layout and at every wildness", () => {
  for (const layout of LAYOUTS) for (const wild of [0, 0.5, 1]) for (const seed of [3, 51, 77]) {
    const o = { mode: "duel", layout, wild, curve: 0.5, size: "medium" }, a = Mapgen.generate(seed, o), b = Mapgen.generate(seed, o);
    assert.deepEqual(walls(a), walls(b), `${layout} wildness ${wild} seed ${seed}`);
    assert.deepEqual(a.labels, b.labels);
    assert.equal(a.plan.mirrored, b.plan.mirrored);
  }
});

test("each its own stays quick: the slowest seeds known draw a huge wild map in well under the time it once took", () => {
  // these took 2.6 to 15 s each when every one of 60 tries was a full base and the reach check was
  // quadratic; now a few hundred ms. The bound is loose for slow CI machines
  for (const seed of [51, 57, 75, 77, 2, 63]) for (const size of ["medium", "huge"]) {
    const t = performance.now();
    Mapgen.generate(seed, { mode: "duel", layout: "balanced", wild: 1, curve: 0.5, size });
    const ms = performance.now() - t;
    assert.ok(ms < 2500, `seed ${seed} ${size}: ${ms.toFixed(0)} ms`);
  }
});
