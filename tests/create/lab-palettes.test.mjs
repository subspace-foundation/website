import { test } from "node:test";
import assert from "node:assert/strict";
import { GAME, NAMED, NAMES, MIN_LEVEL, ramp, roundHalfEven, coloursOf, gameColours, resolve, snap, guidedBy } from "../../static/create/lab/palettes.js";

const pic = (w, h, px) => { const data = new Uint8ClampedArray(w * h * 4); px.forEach((p, i) => data.set(p, i * 4)); return { width: w, height: h, data }; };

test("the game's palette: 544 colours, none pure black", () => {
  assert.equal(GAME.length, 544);
  assert.equal(new Set(GAME.map((c) => c.join())).size, 544);
  for (const c of GAME) assert.ok(Math.max(...c) > 0 && c.every((v) => v >= 0 && v <= 255));
  assert.deepEqual(GAME[0], [0, 18, 0]);
  assert.deepEqual(GAME.at(-1), [255, 255, 255]);
});

test("ramps shade a key from dark to light, as the Dare generator's do", () => {
  // worked by hand from palettes.py's ramp(), Python rounding (halves to even) included
  assert.deepEqual(ramp([200, 40, 24]), [[50, 10, 8], [105, 21, 13], [159, 32, 19], [204, 57, 42], [221, 124, 114], [238, 190, 186]]);
  assert.deepEqual([roundHalfEven(0.5), roundHalfEven(1.5), roundHalfEven(2.5), roundHalfEven(-0.5), roundHalfEven(2.6)], [0, 2, 2, -0, 3]);
  assert.deepEqual(NAMES, ["default", "reference", "ember", "ice", "toxic", "royal", "desert", "steel", "neon"]);
  for (const [name, colours] of Object.entries(NAMED)) {
    assert.equal(colours.length, 24, name);
    for (const c of colours) assert.ok(Math.min(...c) >= MIN_LEVEL, `${name}: never black`);
  }
});

test("a picture's colours are its own, at most so many, never black", () => {
  const few = pic(3, 1, [[10, 200, 30, 255], [10, 200, 30, 255], [3, 2, 1, 255]]);
  assert.deepEqual(coloursOf(few), [[8, 8, 8], [10, 200, 30]].sort((a, b) => ((a[0] << 16) | (a[1] << 8) | a[2]) - ((b[0] << 16) | (b[1] << 8) | b[2])));
  const many = pic(64, 4, Array.from({ length: 256 }, (_, i) => [i, 255 - i, (i * 7) % 256, 255]));
  const own = new Set(Array.from({ length: 256 }, (_, i) => [i, 255 - i, (i * 7) % 256].join()));
  const got = coloursOf(many, 12);
  assert.ok(got.length > 6 && got.length <= 12);
  for (const c of got) assert.ok(own.has(c.join()), `${c} is one of the picture's own`);
  assert.deepEqual(coloursOf(pic(1, 1, [[0, 0, 0, 255]])), [], "black is the background");
  assert.ok(gameColours(few).length === 546 && gameColours().length === 544);
});

test("snap: every drawn pixel takes a palette colour, hard-edged", () => {
  const p = pic(4, 1, [[250, 10, 10, 255], [10, 10, 240, 120], [200, 200, 200, 30], [0, 0, 0, 255]]);
  const out = snap(p, [[255, 0, 0], [0, 0, 255], [9, 9, 9]]);
  assert.deepEqual([...out.data], [255, 0, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0], "faint and black pixels see-through");
  // by light: a pale blue goes to the pale end of a red ramp, not to the nearest hue
  const reds = ramp([200, 40, 24]);
  const light = snap(pic(1, 1, [[200, 220, 255, 255]]), reds, true);
  assert.deepEqual([...light.data.subarray(0, 3)], reds.at(-1));
  const near = snap(pic(1, 1, [[40, 50, 200, 255]]), [[0, 0, 255], [255, 0, 0], [128, 128, 128]]);
  assert.deepEqual([...near.data.subarray(0, 3)], [0, 0, 255], "by colour: the nearest");
  assert.deepEqual([...snap(p, null).data], [...p.data], "no palette: as it came");
});

test("resolve names a palette's colours; guides follow the kinds", () => {
  assert.deepEqual(resolve(""), { colours: null, byLight: false });
  assert.equal(resolve("default").colours.length, 544);
  assert.deepEqual(resolve("ice"), { colours: NAMED.ice, byLight: true });
  assert.throws(() => resolve("reference"), /Choose a reference/);
  assert.throws(() => resolve("reference", { reference: pic(1, 1, [[0, 0, 0, 0]]) }), /no colours/);
  assert.throws(() => resolve("plaid"), /Unknown palette/);
  assert.ok(guidedBy("bombs").includes("ship"));
  assert.ok(guidedBy("explode1").includes("bombs") && !guidedBy("bombs").includes("explode1"));
  assert.deepEqual(guidedBy("tallfont"), []);
});
