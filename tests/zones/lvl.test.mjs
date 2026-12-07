// The .lvl decoder and picture behind My zones' map preview. Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeLvl, drawLvl, tileKind, MAP_TILES } from "../../static/lvl-view.js";

const entry = (x, y, t) => { const v = (x | (y << 12) | (t << 24)) >>> 0; return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24]; };
const lvl = (bmp, ...tiles) => Uint8Array.from([...bmp, ...tiles.flatMap((t) => entry(...t))]);
const unpack = (v) => [v & 0xfff, (v >>> 12) & 0xfff, v >>> 24];

test("tiles without a tileset", () => {
  const r = decodeLvl(lvl([], [0, 0, 1], [1023, 1023, 170], [512, 3, 172]));
  assert.deepEqual(Array.from(r.tiles, unpack), [[0, 0, 1], [1023, 1023, 170], [512, 3, 172]]);
  assert.equal(r.skipped, 0);
});

test("the tileset bitmap is skipped by its own size", () => {
  const bmp = [0x42, 0x4d, 10, 0, 0, 0, 9, 9, 9, 9]; // "BM", size 10, then filler
  const r = decodeLvl(lvl(bmp, [5, 6, 2]));
  assert.deepEqual(Array.from(r.tiles, unpack), [[5, 6, 2]]);
});

test("entries off the map or empty are skipped; a broken file is not a map", () => {
  const r = decodeLvl(lvl([], [1024, 0, 1], [3, 4, 0], [7, 8, 9]));
  assert.deepEqual(Array.from(r.tiles, unpack), [[7, 8, 9]]);
  assert.equal(r.skipped, 2);
  assert.equal(decodeLvl(Uint8Array.from([1, 2, 3])), null, "a ragged tail");
  assert.equal(decodeLvl(Uint8Array.from([0x42, 0x4d, 99, 0, 0, 0])), null, "a bitmap past the end");
  assert.equal(decodeLvl("not bytes"), null);
  assert.deepEqual(decodeLvl(new Uint8Array(0)).tiles.length, 0);
});

test("tile kinds", () => {
  assert.deepEqual([1, 161, 162, 170, 171, 172, 180, 217, 0].map(tileKind),
    ["wall", "wall", "door", "flag", "safe", "goal", "over", "object", "other"]);
});

test("drawing puts one pixel per tile", () => {
  let img;
  const ctx = {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (i) => { img = i; },
  };
  const canvas = { getContext: () => ctx };
  assert.equal(drawLvl(canvas, decodeLvl(lvl([], [2, 1, 171])).tiles), true);
  assert.equal(canvas.width, MAP_TILES);
  const o = (1 * MAP_TILES + 2) * 4;
  assert.deepEqual(Array.from(img.data.subarray(o, o + 4)), [60, 190, 100, 255]);
  assert.deepEqual(Array.from(img.data.subarray(0, 4)), [0, 0, 0, 255]);
  assert.equal(drawLvl({}, []), false, "no 2D context, no picture");
});
