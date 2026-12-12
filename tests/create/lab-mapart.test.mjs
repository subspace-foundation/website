import { test } from "node:test";
import assert from "node:assert/strict";
import { MAPART, MAPART_LABELS, FROM_PICTURE, mapArtFromPicture, mapArtTemplateProblem } from "../../static/create/lab/mapart.js";

// The stock sizes, as the site service's sheets.rs lists them.
const STOCK = { over1: [240, 32], over2: [320, 96], over3: [240, 32], over4: [480, 192], over5: [320, 480], goal: [144, 32], wall: [160, 32] };

/** A made-up drawing (no stock art in the repo): a grey hub, three spokes and a green rim. */
function drawing(W = 48, rim = [90, 200, 120]) {
  const data = new Uint8ClampedArray(W * W * 4);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const dx = x + 0.5 - W / 2, dy = y + 0.5 - W / 2, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      if (r < W * 0.44 && (r > W * 0.34 || r < W * 0.12 || Math.abs(Math.sin(a * 1.5)) < 0.15)) data.set([...(r > W * 0.34 ? rim : [200, 200, 210]), 255], (y * W + x) * 4);
    }
  return { width: W, height: W, data };
}

function meanHue(img, y0 = 0, y1 = img.height) {
  let sx = 0, sy = 0;
  for (let y = y0; y < y1; y++)
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      if (!img.data[i + 3]) continue;
      const r = img.data[i] / 255, g = img.data[i + 1] / 255, b = img.data[i + 2] / 255, max = Math.max(r, g, b), d = max - Math.min(r, g, b);
      if (!d) continue;
      const h = max === r ? ((g - b) / d / 6 + 1) % 1 : max === g ? (b - r) / d / 6 + 1 / 3 : (r - g) / d / 6 + 2 / 3;
      sx += Math.cos(h * 2 * Math.PI) * d; sy += Math.sin(h * 2 * Math.PI) * d;
    }
  return ((Math.atan2(sy, sx) / (2 * Math.PI)) % 1 + 1) % 1;
}
const gap = (a, b) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));
const frame = (img, cell, r, c) => { const out = []; for (let y = r * cell; y < (r + 1) * cell; y++) for (let x = c * cell; x < (c + 1) * cell; x++) out.push(...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)); return out.join(","); };

test("the layouts match the game's stock sizes", () => {
  assert.deepEqual(Object.keys(MAPART).sort(), Object.keys(STOCK).sort());
  for (const [k, [w, h]] of Object.entries(STOCK)) {
    assert.deepEqual([MAPART[k].width, MAPART[k].height], [w, h], k);
    assert.ok(MAPART_LABELS[k], k);
  }
  assert.deepEqual(FROM_PICTURE, ["over4", "over5", "goal", "wall"]);
});

test("the station and the wormhole keep the drawing's colours and turn through every frame", () => {
  for (const k of ["over4", "over5"]) {
    const img = mapArtFromPicture(k, drawing());
    assert.deepEqual([img.width, img.height], STOCK[k]);
    assert.ok(gap(meanHue(img), 0.38) < 0.08, `${k} stays green: ${meanHue(img).toFixed(2)}`);
    const s = MAPART[k], frames = new Set();
    for (let r = 0; r < s.rows.length; r++) for (let c = 0; c < s.frames; c++) frames.add(frame(img, s.cell, r, c));
    assert.ok(frames.size >= s.frames, `${k} turns: ${frames.size} different frames`);
  }
});

test("the goal and bricks glow in place in each team's colour", () => {
  for (const k of ["goal", "wall"]) {
    const img = mapArtFromPicture(k, drawing());
    assert.ok(gap(meanHue(img, 0, 16), 0.0) < 0.08, `${k}: theirs red`);
    assert.ok(gap(meanHue(img, 16, 32), 0.6) < 0.08, `${k}: yours blue`);
    // glowing keeps the shape: every frame of a row covers the same pixels
    const cover = (c) => { const out = []; for (let y = 0; y < 16; y++) for (let x = c * 16; x < c * 16 + 16; x++) out.push(img.data[(y * img.width + x) * 4 + 3] ? 1 : 0); return out.join(""); };
    assert.equal(new Set(Array.from({ length: MAPART[k].frames }, (_, c) => cover(c))).size, 1, `${k} keeps its edges`);
  }
  // bricks fill their cell edge to edge; the goal is inset
  const edge = (img) => img.data[3] || img.data[(15 * img.width + 15) * 4 + 3] || img.data[(8 * img.width) * 4 + 3];
  const solid = { width: 16, height: 16, data: new Uint8ClampedArray(16 * 16 * 4).map((_, i) => (i % 4 === 3 ? 255 : 150)) };
  assert.ok(edge(mapArtFromPicture("wall", solid)));
  assert.ok(!mapArtFromPicture("goal", solid).data[3]);
});

test("a template sets each team's colour, and an empty row stays empty", () => {
  const s = MAPART.goal, data = new Uint8ClampedArray(s.width * s.height * 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < s.width; x++) if ((x % 16) > 3 && (x % 16) < 12 && y > 3 && y < 12) data.set([240, 220, 40, 255], (y * s.width + x) * 4);
  const img = mapArtFromPicture("goal", drawing(), { width: s.width, height: s.height, data });
  assert.ok(gap(meanHue(img, 0, 16), 0.15) < 0.08, `theirs takes the template's yellow: ${meanHue(img, 0, 16).toFixed(2)}`);
  for (let i = 16 * s.width * 4; i < img.data.length; i += 4) assert.equal(img.data[i + 3], 0, "the empty row stays empty");
  assert.match(mapArtTemplateProblem("goal", { width: 10, height: 10 }), /144×32.*10×10/);
  assert.equal(mapArtTemplateProblem("goal", { width: 144, height: 32 }), null);
});

test("pictures come out as the game reads them; asteroids and bad input are refused", () => {
  const img = mapArtFromPicture("over5", drawing(80));
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3];
    assert.ok(a === 0 || a === 255);
    if (a) assert.ok(img.data[i] || img.data[i + 1] || img.data[i + 2]);
  }
  assert.throws(() => mapArtFromPicture("over1", drawing()), /turning tools/);
  assert.throws(() => mapArtFromPicture("bullets", drawing()), /no map art called bullets/);
  assert.throws(() => mapArtFromPicture("goal", null), /Load a picture/);
});
