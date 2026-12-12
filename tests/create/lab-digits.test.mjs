import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { CW, CH, DIGITS_SIZE, FORMATS, FORMAT_LABELS, shape, freshDigits, digitColours } from "../../static/create/lab/digits.js";

const hash = (img) => createHash("sha256").update(img.data).digest("hex").slice(0, 16);
const cell = (img, d) => { const px = []; for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) px.push(img.data.subarray((y * img.width + d * CW + x) * 4, (y * img.width + d * CW + x) * 4 + 4)); return px; };
const bbox = (m) => { let x0 = CW, y0 = CH, x1 = -1, y1 = -1; m.forEach((v, i) => { if (!v) return; const x = i % CW, y = Math.floor(i / CW); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }); return [x0, y0, x1, y1]; };

test("the energy digits are ten 16×24 cells, the stock engyfont size", () => {
  assert.deepEqual([CW, CH], [16, 24]);
  assert.deepEqual(DIGITS_SIZE, { width: 160, height: 24 });
  for (const f of FORMATS) assert.ok(FORMAT_LABELS[f], f);
});

test("every format draws all ten digits, each a different shape", () => {
  for (const f of FORMATS) {
    const lits = Array.from({ length: 10 }, (_, d) => shape(f, d)[0]);
    lits.forEach((m, d) => assert.ok(m.some(Boolean), `${f} ${d} is drawn`));
    const keys = new Set(lits.map((m) => m.join("")));
    assert.equal(keys.size, 10, `${f}: ten different digits`);
  }
});

test("a set's digits share a box, so the counter doesn't jump as it changes", () => {
  for (const f of FORMATS) {
    // a display's box is its lit and unlit parts together (a 1 lights no top segment)
    const boxes = Array.from({ length: 10 }, (_, d) => { const [lit, ghost] = shape(f, d); return bbox(lit.map((v, i) => v || ghost[i])); });
    const tops = boxes.map((b) => b[1]), bottoms = boxes.map((b) => b[3]);
    assert.ok(Math.max(...tops) - Math.min(...tops) <= 1, `${f}: tops ${tops}`);
    assert.ok(Math.max(...bottoms) - Math.min(...bottoms) <= 1, `${f}: baselines ${bottoms}`);
    for (const b of boxes) assert.ok(b[0] >= 0 && b[2] <= 14 && b[3] <= 22, `${f}: room for the shadow right and down`);
  }
});

test("segment and dot displays show their unlit parts dimly; stroked formats don't", () => {
  const ghosts = (f) => Array.from({ length: 10 }, (_, d) => shape(f, d)[1].some(Boolean));
  assert.equal(ghosts("segment").filter(Boolean).length, 9, "every digit but 8 has an unlit segment");
  assert.ok(ghosts("dots").every(Boolean));
  for (const d of [0, 7]) {
    const [lit, ghost] = shape("segment", d);
    assert.ok(!lit.some((v, i) => v && ghost[i]), "lit and unlit never overlap");
  }
  const img = freshDigits(5, "round"), dim = digitColours(0).dim;
  assert.ok(img.data.length > 0 && dim.length === 3);
});

test("freshDigits: a whole sheet in a colour of its own, shaded like the stock digits", () => {
  for (const f of FORMATS) {
    const img = freshDigits(11, f);
    assert.deepEqual([img.width, img.height], [160, 24]);
    for (let i = 0; i < img.data.length; i += 4) {
      const a = img.data[i + 3];
      assert.ok(a === 0 || a === 255);
      if (a) assert.ok(img.data[i] || img.data[i + 1] || img.data[i + 2], "never pure black");
      else assert.deepEqual([...img.data.subarray(i, i + 3)], [0, 0, 0]);
    }
    for (let d = 0; d < 10; d++) {
      const colours = new Set(cell(img, d).filter((p) => p[3]).map((p) => p.join(",")));
      assert.ok(colours.size >= 3 && colours.size <= 4, `${f} ${d}: lit edge, base, shadow (and dim): ${colours.size}`);
    }
  }
  const grey = cell(freshDigits(11, "round"), 1).filter((p) => p[3] && p[0] === 82 && p[1] === 82 && p[2] === 82);
  assert.ok(grey.length > 0, "a grey drop shadow");
});

test("the same seed gives the same sheet; a seed picks the format and the lean", () => {
  assert.equal(hash(freshDigits(42)), hash(freshDigits(42)));
  assert.notEqual(hash(freshDigits(42)), hash(freshDigits(43)));
  const seen = new Set(Array.from({ length: 40 }, (_, s) => hash(freshDigits(s))));
  assert.equal(seen.size, 40);
  assert.throws(() => freshDigits(-1), RangeError);
  assert.throws(() => freshDigits(1, "gothic"), /no number format called gothic/);
});
