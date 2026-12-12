// Restyle in place (static/map/restyle.js): a map's wall slots redrawn in a built-in theme, with no tile
// number changed, beside Auto tile.
//   node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { usage, groups, layoutSlots, followsLayout, isBlank, blankUsed, restyle, fillBlank, THEME_CHOICES, themeLayout } from "../../static/map/restyle.js";
import { THEMES, MASKS, TS, COLS, SHEET_W, SHEET_H, maskAt, piece, sheet, layout, makeStyle, rng } from "../../static/tiles/tilegen.js";
import { Bmp, LvlFile } from "../../static/map/tiles.js";
import { Elvl } from "../../static/map/elvl.js";
import * as Labels from "../../static/map/labels.js";
import { prefixFor, sameArt } from "../../static/map/tilesets.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const n = 96;
const isW = (t) => t >= 1 && t <= 161;

/** The 16 x 16 RGBA of slot t of a sheet. */
function slot(rgba, t) {
  const out = new Uint8ClampedArray(TS * TS * 4), sx = ((t - 1) % COLS) * TS, sy = Math.floor((t - 1) / COLS) * TS;
  for (let y = 0; y < TS; y++) out.set(rgba.subarray(((sy + y) * SHEET_W + sx) * 4, ((sy + y) * SHEET_W + sx + TS) * 4), y * TS * 4);
  return out;
}
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const maskOf = (g, x, y) => maskAt((u, v) => u >= 0 && v >= 0 && u < n && v < n && isW(g[v * n + u]), x, y);

/** Random wall blobs and bars, as a 0/1 grid. */
function walls(seed) {
  const r = rng(seed), w = new Uint8Array(n * n);
  for (let k = 0; k < 14; k++) {
    const x0 = 2 + Math.floor(r() * (n - 20)), y0 = 2 + Math.floor(r() * (n - 20));
    const ww = 1 + Math.floor(r() * 14), hh = 1 + Math.floor(r() * 14);
    for (let y = y0; y < y0 + hh; y++) for (let x = x0; x < x0 + ww; x++) w[y * n + x] = 1;
  }
  return w;
}
/** A map that places every wall cell in its own slot per mask: each slot is always placed the same way. */
function onePerMask(seed) {
  const w = walls(seed), g = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (w[y * n + x]) g[y * n + x] = 1 + MASKS.indexOf(maskOf(w, x, y));
  return g;
}
/** A base tileset whose specials are a known pattern. */
function base() {
  const b = new Uint8ClampedArray(SHEET_W * SHEET_H * 4);
  for (let i = 0; i < b.length; i += 4) { b[i] = (i >> 2) % 251; b[i + 1] = 40; b[i + 2] = 90; b[i + 3] = 255; }
  return b;
}

test("usage: each slot's commonest neighbour mask (the lowest on a tie), and how often it's placed", () => {
  const g = new Uint8Array(n * n);
  for (let x = 10; x < 20; x++) g[10 * n + x] = 3; // a bar of tile 3: ends E and W, middles E|W
  g[40 * n + 40] = 7; // a lone tile 7
  const u = usage(g, n);
  assert.deepEqual([...u.keys()].sort((a, b) => a - b), [3, 7]);
  assert.equal(u.get(3).count, 10);
  assert.equal(u.get(3).mask, 2 | 8, "a horizontal bar's middle");
  assert.equal(u.get(3).masks.get(2), 1); assert.equal(u.get(3).masks.get(8), 1);
  assert.equal(u.get(7).mask, 0);
  const tie = new Uint8Array(n * n); tie[5 * n + 5] = 9; tie[5 * n + 6] = 9; // masks E and W once each
  assert.equal(usage(tie, n).get(9).mask, 2, "lowest mask on a tie");
  const nonWall = new Uint8Array(n * n); nonWall[0] = 170; nonWall[1] = 200;
  assert.equal(usage(nonWall, n).size, 0, "specials and flags are not walls");
});

test("groups: slots whose tiles touch make one structure, biggest first", () => {
  const g = new Uint8Array(n * n);
  for (let x = 0; x < 30; x++) { g[5 * n + x] = x < 15 ? 1 : 2; } // tiles 1 and 2 touch: one structure of 30
  for (let x = 0; x < 10; x++) g[40 * n + x] = 4; // 10 tiles
  g[60 * n + 60] = 5; // 1 tile
  assert.deepEqual(groups(g, usage(g, n), n), [[1, 2], [4], [5]]);
});

test("restyling never changes a tile number, and keeps every slot outside the walls", () => {
  for (const seed of [1, 2, 3]) {
    const g = onePerMask(seed);
    g[3 * n + 3] = 170; g[3 * n + 5] = 216; g[4 * n + 4] = 191; // a flag, an object, a special
    const before = g.slice(), b = base();
    for (const id of Object.keys(THEMES)) {
      const r = restyle(g, b, id, n);
      assert.ok(same(g, before), "the grid is untouched");
      for (let t = 162; t <= 190; t++) assert.ok(same(slot(r.rgba, t), slot(b, t)), `${id}: slot ${t} kept`);
      assert.ok(r.redrawn > 0);
    }
  }
});

test("every used slot is drawn as the generated piece for its commonest mask, in its structure's set", () => {
  const g = onePerMask(4), r = restyle(g, null, "foundry", n), styles = THEMES.foundry.sets.map(makeStyle);
  const use = usage(g, n);
  assert.equal(r.plan.size, use.size, "a map that doesn't follow the layout: every used slot redrawn");
  for (const [t, p] of r.plan) {
    assert.equal(p.mask, use.get(t).mask);
    assert.ok(same(slot(r.rgba, t), piece(styles[p.set], p.mask)), `slot ${t}`);
  }
});

test("where each slot is always placed the same way, every wall cell shows the piece for its own mask: joined as one picture", () => {
  for (const seed of [5, 6, 7]) {
    const g = onePerMask(seed), r = restyle(g, null, "station", n), styles = THEMES.station.sets.map(makeStyle);
    let cells = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const t = g[y * n + x]; if (!isW(t)) continue;
      const p = r.plan.get(t);
      assert.ok(same(slot(r.rgba, t), piece(styles[p.set], maskOf(g, x, y))), `cell ${x},${y}`);
      cells++;
    }
    assert.ok(cells > 200);
    // touching tiles share a set, so the outline carries across every joint as tests/tiles checks for pieces
    for (let y = 0; y < n; y++) for (let x = 0; x + 1 < n; x++) {
      const a = g[y * n + x], b = g[y * n + x + 1];
      if (isW(a) && isW(b)) assert.equal(r.plan.get(a).set, r.plan.get(b).set);
    }
  }
});

test("a structure keeps one set; the biggest structures take the theme's sets in turn", () => {
  const g = new Uint8Array(n * n);
  const bar = (y, len, t0) => { for (let x = 0; x < len; x++) g[y * n + 2 + x] = t0 + (x % 3); };
  bar(10, 60, 1); bar(20, 40, 10); bar(30, 20, 20); bar(40, 10, 30); bar(50, 5, 40);
  const r = restyle(g, null, "ruins", n);
  const setOf = (t) => r.plan.get(t).set;
  assert.equal(r.structures, 5);
  for (const t0 of [1, 10, 20, 30, 40]) assert.equal(setOf(t0), setOf(t0 + 1), "one set per structure");
  assert.deepEqual([1, 10, 20, 30, 40].map(setOf), [0, 1, 2, 3, 0], "biggest first, in turn");
});

test("a map that follows the theme's layout keeps its layout slots; only the others are redrawn", () => {
  const spec = themeLayout("foundry"), w = walls(8), g = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (w[y * n + x]) g[y * n + x] = [spec.sets[0].pieces[String(maskOf(w, x, y))]].flat()[0];
  g[1 * n + 1] = 150; g[1 * n + 2] = 150; // a pair of a slot the layout doesn't name for set 1's masks
  const named = layoutSlots(layout(THEMES.foundry.sets));
  assert.ok(followsLayout(usage(g, n), spec));
  const r = restyle(g, null, "foundry", n), fresh = sheet(THEMES.foundry.sets).rgba;
  assert.ok(r.follows);
  for (const t of usage(g, n).keys()) if (named.has(t)) {
    assert.ok(!r.plan.has(t), `named slot ${t} not redrawn`);
    assert.ok(same(slot(r.rgba, t), slot(fresh, t)), `named slot ${t} keeps its piece`);
  }
  if (!named.has(150)) assert.ok(r.plan.has(150), "a slot the layout doesn't name is redrawn");
  assert.ok(!followsLayout(usage(onePerMask(8), n), spec), "a map with its own scheme doesn't follow it");
});

test("Fill them: only the used wall slots that are one flat colour get art; every other slot keeps its own", () => {
  const g = onePerMask(9), b = base(), use = usage(g, n);
  const flat = [...use.keys()].slice(0, 5), black = [...use.keys()].slice(5, 8);
  const paint = (t, c) => { const sx = ((t - 1) % COLS) * TS, sy = Math.floor((t - 1) / COLS) * TS;
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) { const i = ((sy + y) * SHEET_W + sx + x) * 4; b[i] = c[0]; b[i + 1] = c[1]; b[i + 2] = c[2]; } };
  for (const t of flat) paint(t, [200, 0, 200]);
  for (const t of black) paint(t, [0, 0, 0]);
  paint(160, [9, 9, 9]); // flat, but not used by the map
  assert.deepEqual([...blankUsed(b, use)].sort((x, y) => x - y), [...flat, ...black].sort((x, y) => x - y));
  const r = fillBlank(g, b, "crimson-works", n);
  assert.deepEqual([...r.plan.keys()].sort((x, y) => x - y), [...flat, ...black].sort((x, y) => x - y));
  for (let t = 1; t <= 190; t++) {
    if (r.plan.has(t)) assert.ok(!isBlank(r.rgba, t), `slot ${t} filled`);
    else assert.ok(same(slot(r.rgba, t), slot(b, t)), `slot ${t} kept`);
  }
});

test("the restyled tileset is an 8-bit 304 x 160 BMP with no see-through wall art; Download keeps the eLVL data", () => {
  const g = onePerMask(10), r = restyle(g, null, "foundry", n);
  const bmp = Bmp.write(Bmp.quantize(r.rgba, SHEET_W, SHEET_H)), img = Bmp.read(bmp);
  assert.equal(img.width, 304); assert.equal(img.height, 160);
  assert.equal(bmp[28], 8, "8-bit");
  for (const t of usage(g, n).keys()) {
    const sx = ((t - 1) % COLS) * TS, sy = Math.floor((t - 1) / COLS) * TS;
    for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) assert.notEqual(img.pixels[(sy + y) * 304 + sx + x], 0, `slot ${t} has a see-through pixel`);
  }
  const ruins = new Uint8Array(readFileSync(join(ROOT, "static", "tiles", "themes", "ruins.bmp")));
  const map = Labels.prefixWith(null, [Labels.create("base", 10, 10)], ruins);
  const out = prefixFor(map, "restyled", bmp);
  assert.ok(sameArt(LvlFile.split(out).bmp, bmp), "the new tileset");
  assert.equal(Elvl.regions(out).length, 1, "the region kept");
});

test("the themes restyling offers are the built-in ones", () => {
  assert.deepEqual(THEME_CHOICES.map((c) => c.id), Object.keys(THEMES));
  assert.equal(THEME_CHOICES[0].name, "Foundry");
  assert.throws(() => restyle(new Uint8Array(n * n), null, "nope", n), /no theme/);
});

test("the map editor offers Auto tile (the default) and Restyle in place side by side", () => {
  const html = readFileSync(join(ROOT, "templates", "map.html"), "utf8");
  const sel = html.match(/<select id="wallmode"[\s\S]*?<\/select>/)[0];
  assert.match(sel, /<option value="auto" selected>Auto tile/);
  assert.match(sel, /<option value="restyle">Restyle in place/);
  const page = readFileSync(join(ROOT, "static", "map", "page.js"), "utf8");
  for (const id of ["restylego", "fillblank", "tileundo", "wallmode", "restyletheme"]) assert.match(page, new RegExp(`\\$\\("${id}"\\)\\.addEventListener|\\$\\("${id}"\\)`));
});

// ---- the Walls controls (restyleMap and fillMap, which the map editor's buttons call) ------------------
import { restyleMap, fillMap, keepsArt } from "../../static/map/restyle.js";

/** A stand-in for a tileset whose art may not go into a map (the classic tiles are never in the repo):
    every pixel a colour of its own pattern. */
function stranger(seed) {
  const r = rng(seed), b = new Uint8ClampedArray(SHEET_W * SHEET_H * 4);
  for (let i = 0; i < b.length; i += 4) { b[i] = 200 + Math.floor(r() * 55); b[i + 1] = Math.floor(r() * 255); b[i + 2] = 3 + Math.floor(r() * 9); b[i + 3] = 255; }
  return b;
}
const sheetOf = (bmp) => { const img = Bmp.read(bmp), out = new Uint8ClampedArray(SHEET_W * SHEET_H * 4);
  img.pixels.forEach((p, i) => out.set([img.palette[p * 3], img.palette[p * 3 + 1], img.palette[p * 3 + 2], 255], i * 4)); return out; };

test("which shown tilesets' art may go into the map: its own, a handed-over one, the Foundry; never the classic tiles", () => {
  assert.deepEqual(["own", "handoff", "foundry", "classic", "classic:metals"].map(keepsArt), [true, true, true, false, false]);
});

test("restyling from the classic tiles or a Classic community sheet carries no pixel of theirs into the map", () => {
  const ruins = new Uint8Array(readFileSync(join(ROOT, "static", "tiles", "themes", "ruins.bmp")));
  const g = onePerMask(11), map = Labels.prefixWith(null, [Labels.create("base", 10, 10)], ruins);
  for (const choice of ["classic", "classic:metals"]) {
    const a = restyleMap({ grid: g, prefix: map, shown: stranger(1), choice, themeId: "foundry", n });
    const b = restyleMap({ grid: g, prefix: map, shown: stranger(2), choice, themeId: "foundry", n });
    assert.ok(a.changed); assert.equal(a.keptArt, false);
    assert.ok(same(a.bmp, b.bmp), "the result doesn't depend on the shown sheet at all");
    const out = sheetOf(a.bmp), base = stranger(1);
    for (let t = 1; t <= 190; t++) assert.ok(!same(slot(out, t), slot(base, t)), `slot ${t} isn't the shown sheet's`);
    const fresh = sheet(THEMES.foundry.sets).rgba, specials = sheetOf(Bmp.write(Bmp.quantize(fresh, SHEET_W, SHEET_H)));
    for (let t = 162; t <= 190; t++) assert.ok(same(slot(out, t), slot(specials, t)), `special ${t} is the theme's`);
    const colours = new Set(); for (let i = 0; i < base.length; i += 4) colours.add((base[i] << 16) | (base[i + 1] << 8) | base[i + 2]);
    let shared = 0; for (let i = 0; i < out.length; i += 4) if (colours.has((out[i] << 16) | (out[i + 1] << 8) | out[i + 2])) shared++;
    assert.equal(shared, 0, "not one pixel's colour from the shown sheet");
    assert.equal(Elvl.regions(a.prefix).length, 1, "the map's region kept");
  }
});

test("restyling from the map's own, a handed-over or the Foundry tileset keeps its specials", () => {
  const g = onePerMask(12), own = stranger(3);
  for (const choice of ["own", "handoff", "foundry"]) {
    const r = restyleMap({ grid: g, prefix: null, shown: own, choice, themeId: "ruins", n });
    assert.ok(r.keptArt);
    // the 8-bit write may round colours (own has hundreds), so: much nearer the shown sheet than the theme's
    const out = sheetOf(r.bmp), theme = sheet(THEMES.ruins.sets).rgba, diff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0);
    for (let t = 162; t <= 190; t++) assert.ok(diff(slot(out, t), slot(own, t)) * 4 < diff(slot(out, t), slot(theme, t)), `${choice}: special ${t} kept`);
  }
});

test("Restyle on a map with no walls changes nothing; on a map that follows the layout it hands Auto tile the theme's wall sets", () => {
  const empty = restyleMap({ grid: new Uint8Array(n * n), prefix: null, shown: null, choice: "classic", themeId: "foundry", n });
  assert.equal(empty.changed, false); assert.equal(empty.bmp, undefined);
  assert.equal(restyleMap({ grid: onePerMask(13), prefix: null, shown: null, choice: "classic", themeId: "foundry", n }).sets, null, "a map with its own scheme: no wall sets");
  const spec = themeLayout("station"), w = walls(13), g = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (w[y * n + x]) g[y * n + x] = [spec.sets[0].pieces[String(maskOf(w, x, y))]].flat()[0];
  const r = restyleMap({ grid: g, prefix: null, shown: null, choice: "foundry", themeId: "station", n });
  assert.ok(r.follows); assert.equal(r.sets.length, 4); assert.ok(r.sets[0].name.endsWith(spec.sets[0].name));
});

test("Fill them draws only the blank used slots of the map's own tileset and writes it into the prefix", () => {
  const g = onePerMask(14), own = base(), use = usage(g, n), t0 = [...use.keys()][0];
  const sx = ((t0 - 1) % COLS) * TS, sy = Math.floor((t0 - 1) / COLS) * TS;
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) own.set([0, 0, 0], ((sy + y) * SHEET_W + sx + x) * 4);
  const r = fillMap({ grid: g, prefix: null, own, themeId: "foundry", n });
  assert.ok(r.changed); assert.deepEqual([...r.plan.keys()], [t0]);
  assert.ok(!isBlank(sheetOf(r.bmp), t0));
  assert.equal(fillMap({ grid: g, prefix: null, own: sheetOf(r.bmp), themeId: "foundry", n }).changed, false, "nothing left to fill");
});
