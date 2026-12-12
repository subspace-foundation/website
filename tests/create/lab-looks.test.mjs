import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { LOOKS, look, fromPicture, snapSheet, lookTemplateProblem } from "../../static/create/lab/looks.js";
import { SHEETS } from "../../static/create/lab/graphics.js";
import { MAPART } from "../../static/create/lab/mapart.js";
import { BURSTS } from "../../static/create/lab/bursts.js";
import { NAMED } from "../../static/create/lab/palettes.js";

/** A made-up drawing: a green gem with a dark outline and a pale facet. */
function gem(N = 32, body = [60, 190, 90]) {
  const data = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const d = Math.abs(x + 0.5 - N / 2) + Math.abs(y + 0.5 - N / 2);
      if (d < N * 0.44) data.set(d > N * 0.38 ? [20, 60, 30, 255] : x < N * 0.45 && y < N * 0.45 ? [170, 240, 170, 255] : [...body, 255], (y * N + x) * 4);
    }
  return { width: N, height: N, data };
}
const hash = (img) => createHash("sha256").update(img.data).digest("hex").slice(0, 16);
function hueOfRows(img, y0, y1) {
  let sx = 0, sy = 0;
  for (let y = y0; y < y1; y++)
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      if (!img.data[i + 3]) continue;
      const r = img.data[i] / 255, g = img.data[i + 1] / 255, b = img.data[i + 2] / 255, mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
      if (!d) continue;
      const h = mx === r ? ((g - b) / d / 6 + 1) % 1 : mx === g ? (b - r) / d / 6 + 1 / 3 : (r - g) / d / 6 + 2 / 3;
      sx += Math.cos(h * 2 * Math.PI) * d; sy += Math.sin(h * 2 * Math.PI) * d;
    }
  return ((Math.atan2(sy, sx) / (2 * Math.PI)) % 1 + 1) % 1;
}
const gap = (a, b) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));

test("looks: each mode's defaults, and anything given wins", () => {
  assert.deepEqual(LOOKS, ["clean", "game", "reference"]);
  assert.deepEqual(look(), { mode: "game", clean: false, halo: true, crackle: true, tints: true, rows: null });
  assert.deepEqual(look("clean"), { mode: "clean", clean: true, halo: false, crackle: false, tints: true, rows: null });
  assert.equal(look("reference").clean, true);
  assert.equal(look("bogus").mode, "game");
  assert.deepEqual(look("clean", { halo: true, rows: [2, "3", 2] }).rows, [2, 3]);
  assert.equal(look("clean", { halo: true }).halo, true);
});

test("every kind a picture makes comes out at its stock size, as the game reads it", () => {
  const kinds = [...Object.keys(SHEETS), ...Object.keys(MAPART), ...Object.keys(BURSTS)];
  for (const kind of kinds) {
    const img = fromPicture(kind, 5, gem());
    const spec = SHEETS[kind] ?? MAPART[kind] ?? BURSTS[kind];
    assert.deepEqual([img.width, img.height], [spec.width, spec.height], kind);
    let drawn = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      const a = img.data[i + 3];
      assert.ok(a === 0 || a === 255, `${kind}: alpha ${a}`);
      if (a) { drawn++; assert.ok(img.data[i] || img.data[i + 1] || img.data[i + 2], `${kind}: never pure black`); }
    }
    assert.ok(drawn > 0, `${kind} draws something`);
  }
});

test("the same seed and picture give the same sheet", () => {
  assert.equal(hash(fromPicture("bombs", 9, gem())), hash(fromPicture("bombs", 9, gem())));
  assert.notEqual(hash(fromPicture("bombs", 9, gem())), hash(fromPicture("bombs", 10, gem())));
  assert.equal(hash(fromPicture("over2", 1, gem())), hash(fromPicture("over2", 2, gem())), "a rock's turn needs no seed");
});

test("clean keeps the picture's colours on the first row and turns the rest a little", () => {
  const img = fromPicture("bombs", 3, gem(), null, look("clean"));
  assert.ok(gap(hueOfRows(img, 0, 16), 0.38) < 0.06, `first row stays green: ${hueOfRows(img, 0, 16).toFixed(2)}`);
  // each level turns 0.4 of the way its row colour is from the first's: never all the way round
  const hues = [1, 2, 3].map((r) => hueOfRows(img, r * 16, r * 16 + 16));
  hues.forEach((h, i) => assert.ok(gap(h, 0.38) < 0.25, `level ${i + 2} stays near green: ${h.toFixed(2)}`));
  assert.ok(gap(hues[0], hues[2]) > 0.02, "levels still read apart");
  // the game's look gives the flag's teams their own colours
  const s = SHEETS.flag, data = new Uint8ClampedArray(s.width * s.height * 4);
  for (let x = 0; x < s.width; x++) for (let y = 4; y < 12; y++) { data.set([230, 30, 30, 255], (y * s.width + x) * 4); data.set([30, 60, 230, 255], ((y + 16) * s.width + x) * 4); }
  const flag = fromPicture("flag", 3, gem(), { width: s.width, height: s.height, data });
  assert.ok(gap(hueOfRows(flag, 0, 16), 0) < 0.08, `theirs red: ${hueOfRows(flag, 0, 16).toFixed(2)}`);
  assert.ok(gap(hueOfRows(flag, 16, 32), 0.63) < 0.08, `yours blue: ${hueOfRows(flag, 16, 32).toFixed(2)}`);
});

test("with rows chosen, only those are drawn; the rest are the template's", () => {
  const s = SHEETS.bombs, data = new Uint8ClampedArray(s.width * s.height * 4);
  for (let i = 0; i < data.length; i += 4) if ((i / 4) % 3) data.set([200, 160, 40, 255], i);
  const template = { width: s.width, height: s.height, data };
  const img = fromPicture("bombs", 4, gem(), template, look("game", { rows: [1] }));
  const row = (pic, r) => pic.data.subarray(r * 16 * s.width * 4, (r + 1) * 16 * s.width * 4).join();
  assert.equal(row(img, 0), row(template, 0));
  assert.equal(row(img, 5), row(template, 5));
  assert.notEqual(row(img, 1), row(template, 1));
  // an empty row in the template stays empty
  const holes = new Uint8ClampedArray(data); holes.fill(0, 0, 16 * s.width * 4);
  const out = fromPicture("bombs", 4, gem(), { width: s.width, height: s.height, data: holes });
  assert.ok(!out.data.subarray(0, 16 * s.width * 4).some(Boolean));
  assert.match(lookTemplateProblem("over1", { width: 1, height: 1 }), /240×32/);
});

test("an asteroid from a picture rolls as a rock through every frame", () => {
  const img = fromPicture("over1", 0, gem());
  const cell = (c, r) => { const out = []; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) out.push(img.data[((r * 16 + y) * img.width + c * 16 + x) * 4 + 3] ? 1 : 0); return out.join(""); };
  const frames = new Set(); for (let r = 0; r < 2; r++) for (let c = 0; c < 15; c++) frames.add(cell(c, r));
  assert.ok(frames.size > 15, `${frames.size} different frames`);
  assert.ok(gap(hueOfRows(img, 0, 32), 0.38) < 0.06, "it keeps the picture's colours");
});

test("snapSheet keeps a sheet to a palette, all of it or only some rows", () => {
  const img = fromPicture("bombs", 2, gem());
  const pal = NAMED.ember, ok = new Set(pal.map((c) => c.join()));
  const all = snapSheet("bombs", img, pal, true);
  for (let i = 0; i < all.data.length; i += 4) if (all.data[i + 3]) assert.ok(ok.has([...all.data.subarray(i, i + 3)].join()));
  const some = snapSheet("bombs", img, pal, true, [0]);
  assert.equal(some.data.subarray(16 * img.width * 4).join(), img.data.subarray(16 * img.width * 4).join(), "other rows left as they are");
  assert.throws(() => fromPicture("engyfont", 1, gem()), /can be made from a picture/);
  assert.throws(() => fromPicture("bombs", 1, null), /Load a picture/);
});
