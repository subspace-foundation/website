import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { SHEETS, LABELS, fresh, recolor, templateProblem } from "../../static/create/lab/graphics.js";

const hash = (img) => createHash("sha256").update(img.data).digest("hex").slice(0, 16);

// The stock sizes, as the site service's sheets.rs lists them (what the game reads).
const STOCK = {
  bullets: [20, 50], bombs: [160, 208], mines: [160, 128], shrapnel: [80, 48], prizes: [160, 16],
  powerb: [160, 48], flag: [160, 32], shield: [160, 16], super: [160, 16], warppnt: [160, 16],
};

/** A made-up template: each row a solid disc in its own colour (no stock art in the repo). */
function template(kind, hueOf = (r) => r * 37) {
  const s = SHEETS[kind], data = new Uint8ClampedArray(s.width * s.height * 4);
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++) {
      const r = Math.floor(y / s.cell), cx = (x % s.cell) + 0.5 - s.cell / 2, cy = (y % s.cell) + 0.5 - s.cell / 2;
      if (cx * cx + cy * cy > (s.cell / 2.5) ** 2) continue;
      const h = hueOf(r) % 360, k = (h % 60) / 60;
      const rgb = [[255, 255 * k, 40], [255 * (1 - k), 255, 40], [40, 255, 255 * k], [40, 255 * (1 - k), 255], [255 * k, 40, 255], [255, 40, 255 * (1 - k)]][Math.floor(h / 60)];
      data.set([...rgb.map(Math.round), 255], (y * s.width + x) * 4);
    }
  return { width: s.width, height: s.height, data };
}

function frameFilled(img, cell, row, col) {
  for (let y = row * cell; y < (row + 1) * cell; y++)
    for (let x = col * cell; x < (col + 1) * cell; x++) if (img.data[(y * img.width + x) * 4 + 3]) return true;
  return false;
}

function noPureBlack(img) {
  for (let i = 0; i < img.data.length; i += 4)
    if (img.data[i + 3] && !img.data[i] && !img.data[i + 1] && !img.data[i + 2]) return false;
  return true;
}

test("the layouts match the game's stock sizes", () => {
  assert.deepEqual(Object.keys(SHEETS).sort(), Object.keys(STOCK).sort());
  for (const [kind, [w, h]] of Object.entries(STOCK)) {
    assert.deepEqual([SHEETS[kind].width, SHEETS[kind].height], [w, h], kind);
    assert.ok(LABELS[kind], `${kind} has a label`);
  }
});

test("New draws every kind at its stock size, every frame filled, with no pure black and only clear or solid pixels", () => {
  for (const kind of Object.keys(SHEETS)) {
    for (const seed of [0, 7, 123456]) {
      const img = fresh(kind, seed), s = SHEETS[kind];
      assert.deepEqual([img.width, img.height], STOCK[kind]);
      for (let r = 0; r < s.rows.length; r++)
        for (let c = 0; c < s.frames; c++) {
          // The powerball trail burns out by its last frames; every other frame must show something.
          if (s.rows[r].role === "trail" && c >= s.frames - 3) continue;
          assert.ok(frameFilled(img, s.cell, r, c), `${kind} seed ${seed} row ${r} frame ${c} is empty`);
        }
      assert.ok(noPureBlack(img), `${kind} has pure black`);
      for (let i = 3; i < img.data.length; i += 4) assert.ok(img.data[i] === 0 || img.data[i] === 255);
    }
  }
});

test("the same seed gives the same pixels; another seed a different sheet", () => {
  for (const kind of ["bombs", "mines", "powerb"]) {
    assert.equal(hash(fresh(kind, 99)), hash(fresh(kind, 99)));
    assert.notEqual(hash(fresh(kind, 99)), hash(fresh(kind, 100)));
  }
  const t = template("bombs");
  assert.equal(hash(recolor(t, 5)), hash(recolor(t, 5)));
  assert.equal(hash(fresh("bombs", 5, t)), hash(fresh("bombs", 5, t)));
});

test("rows read apart: each level and type gets its own colour", () => {
  const img = fresh("bombs", 3), s = SHEETS.bombs;
  const meanHue = (r) => {
    let sx = 0, sy = 0;
    for (let y = r * s.cell; y < (r + 1) * s.cell; y++)
      for (let x = 0; x < s.cell; x++) {
        const k = (y * img.width + x) * 4;
        if (!img.data[k + 3]) continue;
        const [R, G, B] = [img.data[k], img.data[k + 1], img.data[k + 2]], max = Math.max(R, G, B), d = max - Math.min(R, G, B);
        if (!d) continue;
        const h = max === R ? ((G - B) / d + 6) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
        sx += Math.cos((h / 6) * 2 * Math.PI) * d;
        sy += Math.sin((h / 6) * 2 * Math.PI) * d;
      }
    return Math.atan2(sy, sx);
  };
  const hues = s.rows.map((_, r) => meanHue(r));
  for (let a = 0; a < 4; a++)
    for (let b = a + 1; b < 4; b++) {
      const gap = Math.abs(Math.atan2(Math.sin(hues[a] - hues[b]), Math.cos(hues[a] - hues[b])));
      assert.ok(gap > 0.3, `levels ${a + 1} and ${b + 1} look alike (${gap.toFixed(2)})`);
    }
});

test("with a template each row keeps its colour and an empty row stays empty", () => {
  const s = SHEETS.mines, t = template("mines", (r) => [0, 120, 240, 60, 0, 120, 240, 60][r]);
  // Empty the last row of the template.
  t.data.fill(0, (s.height - s.cell) * s.width * 4);
  const img = fresh("mines", 11, t);
  for (let c = 0; c < s.frames; c++) assert.ok(!frameFilled(img, s.cell, s.rows.length - 1, c), "the emptied row was drawn");
  // Row 0 (red in the template) comes out mostly red; row 1 (green) mostly green.
  const tally = (r) => {
    const sum = [0, 0, 0];
    for (let y = r * s.cell; y < (r + 1) * s.cell; y++)
      for (let x = 0; x < s.width; x++) {
        const k = (y * s.width + x) * 4;
        if (img.data[k + 3]) for (let c = 0; c < 3; c++) sum[c] += img.data[k + c];
      }
    return sum;
  };
  const [r0, r1] = [tally(0), tally(1)];
  assert.ok(r0[0] > r0[1] && r0[0] > r0[2], `row 0 is not red: ${r0}`);
  assert.ok(r1[1] > r1[0] && r1[1] > r1[2], `row 1 is not green: ${r1}`);
});

test("Recolor keeps alpha and shapes exactly and turns the hue", () => {
  const t = template("bombs");
  const out = recolor(t, 42);
  assert.deepEqual([out.width, out.height], [t.width, t.height]);
  let changed = 0;
  for (let i = 0; i < t.data.length; i += 4) {
    assert.equal(out.data[i + 3], t.data[i + 3]);
    if (!t.data[i + 3]) assert.deepEqual([...out.data.subarray(i, i + 4)], [0, 0, 0, 0]);
    else if (out.data[i] !== t.data[i] || out.data[i + 1] !== t.data[i + 1] || out.data[i + 2] !== t.data[i + 2]) changed++;
  }
  assert.ok(changed > 0);
  assert.ok(noPureBlack(out));
  assert.equal(t.data[3 + 4 * (7 * 160 + 7)], 255, "the template itself is untouched");
});

test("Recolor works on any size and treats pure black as see-through", () => {
  const pic = { width: 3, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255, 200, 30, 30, 255, 10, 10, 10, 0]) };
  const out = recolor(pic, 1);
  assert.deepEqual([...out.data.subarray(0, 4)], [0, 0, 0, 0]);
  assert.equal(out.data[7], 255);
  assert.deepEqual([...out.data.subarray(8, 12)], [0, 0, 0, 0]);
});

test("a template of the wrong size, an unknown kind and a bad seed are refused", () => {
  assert.equal(templateProblem("bombs", template("bombs")), null);
  assert.match(templateProblem("bombs", template("mines")), /Bombs is 160×208 pixels; this picture is 160×128/);
  assert.throws(() => fresh("bombs", 1, template("mines")), /160×208/);
  assert.match(templateProblem("lasers", template("mines")), /no graphic called lasers/);
  assert.throws(() => fresh("lasers", 1), /no graphic called lasers/);
  for (const bad of [-1, 2 ** 31, 0.5, "1"]) {
    assert.throws(() => fresh("bombs", bad), RangeError);
    assert.throws(() => recolor(template("bombs"), bad), RangeError);
  }
  assert.throws(() => recolor(null, 1), /Load a picture/);
});
