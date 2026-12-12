// Node tests for the tile art generator (no browser): node --test tests/tiles/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as T from "../../static/tiles/tilegen.js";
import { Bmp } from "../../static/map/tiles.js";
import { themeFiles, THEMES_DIR } from "../../tools/tilesets.mjs";

const TS = T.TS;

// a random wall map as a Set of "x,y"
function randomMap(seed, w, h, fill = 0.45) {
  const r = T.rng(seed), walls = new Set();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (r() < fill) walls.add(`${x},${y}`);
  return walls;
}
const isWallOf = (walls) => (x, y) => walls.has(`${x},${y}`);
const allStyles = () => Object.values(T.THEMES).flatMap((t) => t.sets.map(T.makeStyle));

test("47 pieces; canon is idempotent and keeps the four sides", () => {
  assert.equal(T.MASKS.length, 47);
  for (let m = 0; m < 256; m++) {
    assert.equal(T.canon(T.canon(m)), T.canon(m));
    assert.equal(T.canon(m) & 15, m & 15);
  }
  assert.deepEqual(T.MASKS, [...T.MASKS].sort((a, b) => a - b));
  assert.equal(T.MASKS[0], 0);
  assert.equal(T.MASKS[46], 255);
});

test("the distance field matches a whole-map distance transform: pieces join as one picture", () => {
  // d of every pixel, read piece by piece, equals the Chebyshev distance (less one) from that pixel to
  // the nearest empty pixel of the whole map, wherever either is within 6 px.
  const w = 12, h = 10;
  for (let seed = 1; seed <= 5; seed++) {
    const walls = randomMap(seed, w, h), wall = isWallOf(walls);
    const emptyPx = (gx, gy) => !wall(Math.floor(gx / TS), Math.floor(gy / TS));
    for (const key of walls) {
      const [cx, cy] = key.split(",").map(Number), mask = T.maskAt(wall, cx, cy);
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        const [d] = T.field(mask, x, y), gx = cx * TS + x, gy = cy * TS + y;
        let best = T.FAR;
        ring: for (let r = 1; r <= 7; r++) {
          for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            if (emptyPx(gx + dx, gy + dy)) { best = r - 1; break ring; }
          }
        }
        if (best < 6 || d < 6) assert.equal(d, best, `seed ${seed} cell ${cx},${cy} px ${x},${y} mask ${mask}`);
      }
    }
  }
});

test("the outline's facing carries across tile edges", () => {
  const walls = randomMap(42, 24, 20), wall = isWallOf(walls);
  let checked = 0;
  for (const key of walls) {
    const [cx, cy] = key.split(",").map(Number);
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      if (!wall(cx + dx, cy + dy)) continue;
      const a = T.maskAt(wall, cx, cy), b = T.maskAt(wall, cx + dx, cy + dy);
      for (let k = 0; k < TS; k++) {
        const pa = dx ? [15, k] : [k, 15], pb = dx ? [0, k] : [k, 0];
        let [da, fa] = T.field(a, ...pa), [db, fb] = T.field(b, ...pb);
        da = Math.min(da, 8); db = Math.min(db, 8);
        assert.ok(Math.abs(da - db) <= 1, `${cx},${cy} -> ${dx},${dy} at ${k}`);
        const mitre = [[a, pa, da], [b, pb, db]].some(([m, p, d]) => T.outlineCandidates(m, ...p).filter((c) => c[0] === d).length > 1);
        if (da === db && da < 4 && !mitre) { assert.equal(fa, fb, `${cx},${cy} -> ${dx},${dy} at ${k}`); checked++; }
      }
    }
  }
  assert.ok(checked > 100);
});

test("pieces and variants never use black (see-through in the game)", () => {
  for (const s of allStyles()) {
    const px = [...T.MASKS.map((m) => T.piece(s, m)), ...[0, 1, 2, 3, 4, 5, 6].map((k) => T.variant(s, k))];
    for (const p of px) for (let i = 0; i < p.length; i += 4) assert.ok(p[i] + p[i + 1] + p[i + 2] >= 24, s.name);
  }
});

test("variants change only the middle of the inside piece, so they join it exactly", () => {
  for (const s of allStyles()) {
    const fill = T.piece(s, 255), seen = new Set();
    for (let k = 0; k < 7; k++) {
      const v = T.variant(s, k);
      let changed = 0;
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
        const i = (y * TS + x) * 4, same = v[i] === fill[i] && v[i + 1] === fill[i + 1] && v[i + 2] === fill[i + 2];
        if (!same) { changed++; assert.ok(x >= 3 && x <= 12 && y >= 3 && y <= 12, `${s.name} variant ${k} at ${x},${y}`); }
      }
      assert.ok(changed > 0, `${s.name} variant ${k} is a plain copy`);
      seen.add(Buffer.from(v).toString("base64"));
    }
    assert.ok(seen.size >= 4, s.name);
  }
});

test("every built-in wall set looks different", () => {
  const means = allStyles().map((s) => {
    const p = T.piece(s, 0), m = [0, 0, 0];
    for (let i = 0; i < p.length; i += 4) for (let c = 0; c < 3; c++) m[c] += p[i + c];
    return m.map((v) => Math.round(v / 256)).join(",");
  });
  // Red lit appears in two themes in different colours; ids may repeat across themes, looks may not
  assert.equal(new Set(means).size, means.length);
});

test("same seed, same art; another seed, other noise", () => {
  const a = T.sheet(T.THEMES.foundry.sets).rgba, b = T.sheet(T.THEMES.foundry.sets).rgba;
  assert.deepEqual(a, b);
  const reseeded = T.THEMES.foundry.sets.map((s) => ({ ...s, seed: s.seed + 1 }));
  assert.notDeepEqual(T.sheet(reseeded).rgba, a);
});

test("a sheet puts each set's pieces at their layout tiles, variants after, specials in place", () => {
  const sets = T.THEMES.station.sets, sh = T.sheet(sets), lay = T.layout(sets, { name: "Station" });
  assert.equal(sh.width, 304); assert.equal(sh.height, 160);
  const tileAt = (t) => {
    const out = new Uint8ClampedArray(TS * TS * 4), sx = ((t - 1) % 19) * TS, sy = Math.floor((t - 1) / 19) * TS;
    for (let y = 0; y < TS; y++) out.set(sh.rgba.subarray(((sy + y) * 304 + sx) * 4, ((sy + y) * 304 + sx + TS) * 4), y * TS * 4);
    return out;
  };
  sets.forEach((spec, i) => {
    const s = T.makeStyle(spec);
    for (const m of T.MASKS) {
      const t = lay.sets[i].pieces[String(m)], first = Array.isArray(t) ? t[0] : t;
      assert.equal(first, T.tileOf(i, m));
      // a drawn mask shows its own piece; the 14 others share the nearest drawn one
      assert.deepEqual(tileAt(first), T.piece(s, T.nearest(m)));
      assert.equal(T.nearest(m) === m, T.DRAWN.includes(m));
    }
  });
  for (const t of T.VARIANTS) { const v = T.variantOf(t); assert.deepEqual(tileAt(t), T.variant(T.makeStyle(sets[v.set]), v.k)); }
  assert.deepEqual(tileAt(162), T.special(T.makeStyle(sets[0]), 162));
  assert.ok(tileAt(170).every((v, i) => (i % 4 === 3 ? v === 255 : v === 0)), "the flag slot stays empty");
});

test("the v2 layout follows the rules, and the checker catches broken ones", () => {
  for (const t of Object.values(T.THEMES)) {
    const lay = T.layout(t.sets, { name: t.name, licence: "CC0-1.0" });
    assert.deepEqual(T.checkLayout(lay), []);
    assert.equal(lay.sets.length, 3);
    for (const set of lay.sets) {
      assert.equal(Object.keys(set.pieces).length, 47);
      assert.ok(set.pieces["255"].length > 4, "the inside piece lists variants");
    }
  }
  const good = T.layout(T.THEMES.ruins.sets);
  const broken = (f) => { const l = structuredClone(good); f(l); return T.checkLayout(l); };
  assert.match(broken((l) => { l.version = 1; })[0], /not 2/);
  assert.match(broken((l) => { l.sets[0].pieces["17"] = 5; })[0], /not a canonical mask/); // NE without N and E
  assert.match(broken((l) => { l.sets[0].pieces["0"] = 170; })[0], /not a wall tile/);
  assert.match(broken((l) => { l.sets[1].pieces["0"] = 1; }).join(), /also in another set/);
  assert.match(broken((l) => { l.sets[2].id = l.sets[0].id; }).join(), /id used twice/);
  assert.deepEqual(T.checkLayout({ format: "x" }), ['not a "subspace-tile-layout" file']);
});

test("the committed built-in tilesets are what tools/tilesets.mjs writes", () => {
  for (const id of Object.keys(T.THEMES)) {
    const want = themeFiles(id);
    assert.deepEqual(new Uint8Array(readFileSync(join(THEMES_DIR, `${id}.bmp`))), want.bmp, `${id}.bmp is stale: run node tools/tilesets.mjs`);
    assert.equal(readFileSync(join(THEMES_DIR, `${id}.json`), "utf8"), want.json, `${id}.json is stale: run node tools/tilesets.mjs`);
  }
});

test("a built-in tileset is an 8-bit 304x160 BMP of at most 255 colours, walls never see-through", () => {
  for (const id of Object.keys(T.THEMES)) {
    const bytes = readFileSync(join(THEMES_DIR, `${id}.bmp`));
    assert.equal(bytes.readUInt16LE(28), 8, `${id}: 8-bit`);
    const img = Bmp.read(new Uint8Array(bytes));
    assert.equal(img.width, 304); assert.equal(img.height, 160);
    assert.deepEqual([...img.palette.subarray(0, 3)], [0, 0, 0], "index 0 is black");
    for (let t = 1; t <= 161; t++) {
      const sx = ((t - 1) % 19) * TS, sy = Math.floor((t - 1) / 19) * TS;
      for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) assert.notEqual(img.pixels[(sy + y) * 304 + sx + x], 0, `${id} tile ${t}`);
    }
  }
});

test("a picture becomes a surface that wraps at the tile edges", () => {
  const w = 37, h = 23, rgba = new Uint8ClampedArray(w * h * 4);
  const r = T.rng(5);
  for (let i = 0; i < rgba.length; i += 4) { rgba[i] = 200 * r(); rgba[i + 1] = 60; rgba[i + 2] = 255 * r(); rgba[i + 3] = 255; }
  const { surface, base } = T.surfaceFromImage(rgba, w, h);
  assert.equal(surface.length, 16);
  for (let k = 0; k < 16; k++) {
    assert.equal(surface[k][0], surface[k][15]);
    assert.equal(surface[0][k], surface[15][k]);
  }
  assert.equal(base[1], 60);
  const s = T.makeStyle({ material: "stone", base, hi: [200, 200, 200], lo: [30, 30, 30], surface });
  assert.notDeepEqual(T.piece(s, 255), T.piece(T.makeStyle({ material: "stone", base, hi: [200, 200, 200], lo: [30, 30, 30], seed: 1 }), 255));
});

test("random maps auto-tiled with a built-in tileset use only its folded tiles, and nearly every edge its own piece", async () => {
  const { Mapgen } = await import("../../static/map/mapgen/index.js");
  const { Autotile } = await import("../../static/map/autotile.js");
  const { wallSets } = await import("../../static/map/tilesets.js");
  const lay = T.layout(T.THEMES.foundry.sets, { name: "Foundry" }), { sets } = wallSets(lay), N = 1024;
  Autotile.clear(); sets.forEach((l) => Autotile.register(l));
  const placed = new Set();
  for (let i = 0; i < T.SETS; i++) for (const m of T.DRAWN) placed.add(T.tileOf(i, m));
  T.VARIANTS.forEach((t) => placed.add(t));
  let edges = 0, exact = 0;
  for (const [mode, seed] of [["ctf", 3], ["base", 5], ["duel", 7], ["escort", 9]]) {
    const g = Mapgen.generate(seed, { mode, size: "small", tiles: sets[0], tiles2: sets[1] });
    for (let i = 0; i < N * N; i++) {
      const t = g.grid[i];
      if (t < 1 || t > 161) continue;
      assert.ok(placed.has(t), `${mode}: tile ${t} is a folded tile`);
      const m = Autotile.canon(Autotile.maskAt(g.grid, i % N, Math.floor(i / N)));
      if (m === 255) continue;
      edges++;
      if (T.DRAWN.includes(m)) exact++;
    }
  }
  Autotile.clear();
  assert.ok(exact / edges >= 0.995, `${exact} of ${edges} edge tiles drawn exactly`);
});

// ---- the band layout (v3, website#254) ----------------------------------------------------------------
const { n: N, e: E, s: S, w: W, ne: NE, se: SE, sw: SW, nw: NW } = T.B;

test("bands: the fold, then inside corners and turns in the fold's corner spots, tees and doubles in T R B L order", () => {
  for (let i = 0; i < T.SETS; i++) {
    const m = (c, r) => T.tileWhat(r * T.COLS + 6 * i + c + 1).mask;
    // inside corners: the cut sits in the same corner as the fold's corner in that spot
    assert.deepEqual([m(0, 4), m(1, 4), m(0, 5), m(1, 5)], [255 & ~NW, 255 & ~NE, 255 & ~SW, 255 & ~SE]);
    // turns: ┌ ┐ / └ ┘, the same spots
    assert.deepEqual([m(2, 4), m(3, 4), m(2, 5), m(3, 5)], [E | S, S | W, N | E, N | W]);
    // tees by their flat side: top, right, bottom, left
    assert.deepEqual([0, 1, 2, 3].map((c) => 15 & ~m(c, 6)), [N, E, S, W]);
    // double inside corners in the same order
    assert.deepEqual([0, 1, 2, 3].map((c) => m(c, 7)), [255 & ~NE & ~NW, 255 & ~NE & ~SE, 255 & ~SE & ~SW, 255 & ~SW & ~NW]);
    // columns 5-6: the edges with one inside corner, by flat side top, left, bottom, right (the inside
    // corner is the diagonal between the walled sides that is open)
    assert.deepEqual([m(4, 0), m(5, 0)], [E | S | W | SW, E | S | W | SE]);
    assert.deepEqual([m(4, 1), m(5, 1)], [N | E | S | NE, N | E | S | SE]);
    assert.deepEqual([m(4, 2), m(5, 2)], [N | E | W | NW, N | E | W | NE]);
    assert.deepEqual([m(4, 3), m(5, 3)], [N | S | W | NW, N | S | W | SW]);
    // the cross and the inside scuff, then the opposite double inside corners, then the triples
    assert.equal(m(4, 4), N | E | S | W);
    assert.equal(T.slotOf(4 * T.COLS + 6 * i + 6).label, "inside scuff");
    assert.deepEqual(T.tileWhat(4 * T.COLS + 6 * i + 6), { set: i, variant: 2 });
    assert.deepEqual([m(4, 5), m(5, 5)], [15 | NE | SW, 15 | SE | NW]);
    assert.deepEqual([m(4, 6), m(5, 6), m(4, 7), m(5, 7)], [15 | NE, 15 | SE, 15 | SW, 15 | NW]);
  }
});

test("bands: every one of the 47 masks is drawn, each set's own piece (website#359)", () => {
  assert.deepEqual([...T.DRAWN].sort((a, b) => a - b), T.MASKS);
  for (const t of Object.values(T.THEMES)) {
    const lay = T.layout(t.sets);
    lay.sets.forEach((set, i) => {
      for (const m of T.MASKS) {
        const tiles = [].concat(set.pieces[String(m)]);
        assert.deepEqual(T.tileWhat(tiles[0]), { set: i, mask: m }, `${t.name} set ${i + 1} mask ${m}`);
        assert.ok(["fold", "inside", "turns", "tees", "double", "edges", "triple", "extra"].includes(T.slotOf(tiles[0]).band));
      }
    });
  }
});

test("bands: every wall slot is in the key once, with a band and a label; layouts carry them", () => {
  assert.equal(T.SLOTS.length, T.WALL_LAST);
  assert.deepEqual(T.SLOTS.map((s) => s.t), Array.from({ length: T.WALL_LAST }, (_, k) => k + 1));
  for (const s of T.SLOTS) { assert.ok(T.BAND_NAMES.includes(s.band)); assert.ok(s.label); }
  const counts = {}; for (const s of T.SLOTS) counts[s.band] = (counts[s.band] || 0) + 1;
  assert.deepEqual(counts, { fold: 48, inside: 12, turns: 12, tees: 12, double: 18, edges: 24, triple: 12, damage: 15, extra: 8 });
  const lay = T.layout(T.THEMES.foundry.sets);
  assert.equal(lay.slots.length, 161);
  assert.deepEqual(T.checkLayout(lay), []);
  const old = { ...lay }; delete old.slots;
  assert.deepEqual(T.checkLayout(old), [], "a version 2 file without slots still loads");
  assert.ok(T.checkLayout({ ...lay, slots: [{ tile: 200, band: "fold" }] }).length);
  assert.ok(T.checkLayout({ ...lay, slots: [{ tile: 5, band: "roof" }] }).length);
});

test("bands: until the damage is drawn its slots hold the plain edge piece they go on", () => {
  const style = T.makeStyle(T.THEMES.foundry.sets[0]), s = T.sheet(T.THEMES.foundry.sets);
  const tile = (t) => { const out = new Uint8ClampedArray(TS * TS * 4), sx = ((t - 1) % T.COLS) * TS, sy = Math.floor((t - 1) / T.COLS) * TS; for (let y = 0; y < TS; y++) out.set(s.rgba.subarray(((sy + y) * T.SHEET_W + sx) * 4, ((sy + y) * T.SHEET_W + sx + TS) * 4), y * TS * 4); return out; };
  const top = T.canon(E | S | W | SE | SW), left = T.canon(N | E | S | NE | SE);
  const want = { "span start": top, "span middle": top, "span end": top, "shot top": top, "shot left": left };
  for (const sl of T.SLOTS.filter((x) => x.band === "damage" && x.set === 0)) assert.deepEqual(tile(sl.t), T.piece(style, want[sl.label]), sl.label);
});
