// The join check over the 40 stress maps (website#359): every built-in tileset, as committed, breaks
// none of its joins; the check does find a broken one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as T from "../../static/tiles/tilegen.js";
import { joinCheck, joinStress, STRESS_SEEDS } from "../../tools/joins.mjs";
import { THEMES_DIR } from "../../tools/tilesets.mjs";
import { Bmp } from "../../static/map/tiles.js";

const rgbaOf = (bytes) => {
  const img = Bmp.read(new Uint8Array(bytes)), out = new Uint8Array(img.width * img.height * 4);
  for (let i = 0; i < img.pixels.length; i++) { const p = img.pixels[i] * 3; out.set([img.palette[p], img.palette[p + 1], img.palette[p + 2], 255], i * 4); }
  return out;
};

test("every built-in tileset, as committed, breaks no join over the 40 stress maps, seed 1 (the join-check map) among them", () => {
  assert.equal(STRESS_SEEDS, 40);
  for (const id of Object.keys(T.THEMES)) {
    const r = joinStress(rgbaOf(readFileSync(join(THEMES_DIR, `${id}.bmp`))));
    assert.ok(r.joins > 10000, `${id}: ${r.joins} joins measured`);
    assert.deepEqual(r.bySeed, Array(STRESS_SEEDS).fill(0), `${id}: broken joins by map`);
    assert.deepEqual(r.byStyle, Array(T.SETS).fill(0));
  }
});

test("the join check finds a piece that doesn't join: an edge drawn in another set's colours", () => {
  const s = T.sheet(T.THEMES.foundry.sets), rgba = new Uint8Array(s.rgba);
  // set 1's top edge gets set 3's: every join of a top edge in set 1's third breaks
  const copy = (from, to) => { const fx = ((from - 1) % T.COLS) * T.TS, fy = Math.floor((from - 1) / T.COLS) * T.TS, tx = ((to - 1) % T.COLS) * T.TS, ty = Math.floor((to - 1) / T.COLS) * T.TS;
    for (let y = 0; y < T.TS; y++) rgba.set(s.rgba.subarray(((fy + y) * T.SHEET_W + fx) * 4, ((fy + y) * T.SHEET_W + fx + T.TS) * 4), ((ty + y) * T.SHEET_W + tx) * 4); };
  const top = T.canon(T.B.e | T.B.s | T.B.w | T.B.se | T.B.sw);
  copy(T.tileOf(2, top), T.tileOf(0, top));
  const r = joinStress(rgba, 5);
  assert.ok(r.byStyle[0] > 0 && r.byStyle[1] === 0 && r.byStyle[2] === 0, JSON.stringify(r.byStyle));
  assert.ok(joinCheck(rgba, 1).where.every(([, , , , a, b]) => a === top || b === top), "only joins with the swapped piece");
});

