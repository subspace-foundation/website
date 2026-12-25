// Panels (website#217): a sheet made with the Tileset tool's Panels option draws each set's 2 x 2 panel
// in four of its damage slots and lists it as the set's motif; the panel's ring is the plain inside
// piece, pixel for pixel, so it joins the rock round it with no seam. Sheets without panels don't change.
//   node --test 'tests/tiles/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "../../static/tiles/tilegen.js";
import { build, checks } from "../../static/tiles/tileset-file.js";
import { Bmp } from "../../static/map/tiles.js";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const THEMES_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../static/tiles/themes");

const ALL_SETS = Object.values(T.THEMES).flatMap((th) => th.sets);
const px = (rgba, x, y) => { const i = (y * T.TS + x) * 4; return [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]]; };

test("a panel's ring is the plain inside piece, pixel for pixel, in every built-in style; its plate is drawn", () => {
  for (const spec of ALL_SETS) {
    const s = T.makeStyle(spec), inside = T.piece(s, 255), parts = T.motif(s);
    assert.equal(parts.length, T.MOTIF_W * T.MOTIF_H);
    const W = T.MOTIF_W * T.TS, H = T.MOTIF_H * T.TS;
    let ring = 0, plate = 0;
    for (let py = 0; py < H; py++) for (let x0 = 0; x0 < W; x0++) {
      const tile = parts[Math.floor(py / T.TS) * T.MOTIF_W + Math.floor(x0 / T.TS)], x = x0 % T.TS, y = py % T.TS;
      const edge = Math.min(x0, py, W - 1 - x0, H - 1 - py);
      if (edge < T.MOTIF_INSET) { assert.deepEqual(px(tile, x, y), px(inside, x, y), `${spec.id}: ring pixel ${x0},${py}`); ring++; }
      else if (px(tile, x, y).join() !== px(inside, x, y).join()) plate++;
    }
    assert.ok(ring > 300, `${spec.id}: the ring is measured`);
    assert.ok(plate >= 4 * (W - 2 * T.MOTIF_INSET - 1), `${spec.id}: the plate's rim is drawn (${plate} pixels differ from plain rock)`);
  }
});

test("a sheet with panels: each set's panel in four of its damage slots, listed as its motif, the key naming them", () => {
  const specs = T.THEMES.foundry.sets, made = build(specs, "Panels", { panels: true });
  assert.deepEqual(T.checkLayout(made.layout), []);
  assert.ok(checks(made).every((c) => c.ok), JSON.stringify(checks(made).filter((c) => !c.ok)));
  const img = Bmp.read(made.bmp), tileIdx = (t) => {
    const sx = ((t - 1) % T.COLS) * T.TS, sy = Math.floor((t - 1) / T.COLS) * T.TS, o = [];
    for (let y = 0; y < T.TS; y++) for (let x = 0; x < T.TS; x++) o.push(img.pixels[(sy + y) * img.width + sx + x]);
    return o;
  };
  made.layout.sets.forEach((set, i) => {
    assert.deepEqual(set.motifs, [{ size: [2, 2], tiles: T.motifTiles(i) }]);
    const pieceTiles = new Set(Object.values(set.pieces).flat());
    for (const t of T.motifTiles(i)) {
      assert.ok(!pieceTiles.has(t), `${t} is the panel's alone`);
      assert.equal(T.slotOf(t).band, "damage", "without panels it is a damage slot");
      assert.equal(T.slotOf(t, true).band, "motif");
      assert.equal(made.layout.slots.find((s) => s.tile === t).band, "motif");
    }
    // in the 8-bit file, the panel's ring is the inside piece's own colours
    const inside = tileIdx(T.tileOf(i, 255));
    const [tl] = T.motifTiles(i), tlIdx = tileIdx(tl);
    for (let y = 0; y < T.MOTIF_INSET; y++) for (let x = 0; x < T.TS; x++) assert.equal(tlIdx[y * T.TS + x], inside[y * T.TS + x], `set ${i}: ring ${x},${y} in the file`);
  });
  // the fifth damage slot of each set (the shot on a left edge) keeps its edge piece; the spares stay
  assert.equal(T.PANEL_SLOTS.filter((s) => s.band === "damage").length, T.SETS);
  assert.equal(T.PANEL_SLOTS.filter((s) => s.band === "motif").length, 4 * T.SETS);
});

test("a sheet without panels is drawn and laid out as before: the committed built-in files, byte for byte", () => {
  // static/tiles/themes/* are written by tools/tilesets.mjs before this change and pinned by
  // tests/tiles/tilegen.test.mjs; a build without panels must still give exactly them
  for (const [id, th] of Object.entries(T.THEMES)) {
    for (const made of [build(th.sets, th.name), build(th.sets, th.name, { panels: false })]) {
      assert.deepEqual(new Uint8Array(made.bmp), new Uint8Array(readFileSync(join(THEMES_DIR, `${id}.bmp`))), `${id}.bmp`);
      const { licence, ...want } = JSON.parse(readFileSync(join(THEMES_DIR, `${id}.json`), "utf8"));
      assert.equal(licence, "CC0-1.0");
      assert.deepEqual(made.layout, want, `${id}.json`);
    }
  }
  const specs = T.THEMES.foundry.sets, plain = build(specs, "Plain");
  assert.ok(plain.layout.sets.every((s) => s.motifs === undefined));
  assert.deepEqual(plain.layout.slots.map((s) => s.band), T.SLOTS.map((s) => s.band));
  assert.ok(!plain.layout.slots.some((s) => s.band === "motif"));
  const panels = build(specs, "Plain", { panels: true });
  // only the panel slots differ between the two sheets
  const diff = new Set();
  const a = Bmp.read(plain.bmp), b = Bmp.read(panels.bmp);
  const rgb = (img, i) => { const p = img.pixels[i] * 3; return `${img.palette[p]},${img.palette[p + 1]},${img.palette[p + 2]}`; };
  for (let i = 0; i < a.pixels.length; i++) if (rgb(a, i) !== rgb(b, i)) { const x = i % a.width, y = Math.floor(i / a.width); diff.add(Math.floor(y / T.TS) * T.COLS + Math.floor(x / T.TS) + 1); }
  assert.deepEqual([...diff].sort((x, y) => x - y), [0, 1, 2].flatMap(T.motifTiles).sort((x, y) => x - y));
});

test("checkLayout: a motif's size and tiles must fit, and its tiles are its own", () => {
  const base = T.layout(T.THEMES.foundry.sets, { name: "x", panels: true });
  const withMotif = (mo, si = 0) => { const l = structuredClone(base); l.sets[si].motifs = mo; return T.checkLayout(l); };
  assert.deepEqual(withMotif([{ size: [2, 2], tiles: T.motifTiles(0) }]), []);
  assert.match(withMotif("no").join(), /motifs is not a list/);
  assert.match(withMotif([{ size: [1, 1], tiles: [153] }]).join(), /size is not/);
  assert.match(withMotif([{ size: [2, 2], tiles: [153, 154, 155] }]).join(), /needs 4 tiles/);
  assert.match(withMotif([{ size: [2, 2], tiles: [153, 154, 155, 200] }]).join(), /not a wall tile/);
  assert.match(withMotif([{ size: [2, 2], tiles: [T.tileOf(0, 255), 154, 155, 19] }]).join(), /also a piece/);
  assert.match(withMotif([{ size: [2, 2], tiles: T.motifTiles(1) }]).join(), /also in another set/);
  assert.match(withMotif([{ size: [2, 1], tiles: [153, 154] }, { size: [2, 1], tiles: [154, 155] }]).join(), /in another motif/);
});
