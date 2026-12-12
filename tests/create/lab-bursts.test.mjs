import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { BURSTS, BURST_LABELS, freshBurst, burstFromPicture, burstTemplateProblem } from "../../static/create/lab/bursts.js";

const hash = (img) => createHash("sha256").update(img.data).digest("hex").slice(0, 16);

// The stock sizes, as the site service's sheets.rs lists them (what the game reads).
const STOCK = {
  explode0: [112, 16], explode1: [288, 288], explode2: [320, 880], empburst: [400, 160],
  warp: [288, 144], repel: [480, 192], rocket: [312, 48], exhaust: [304, 32],
};

function frames(img, side) {
  const cols = img.width / side, out = [];
  for (let f = 0; f < cols * (img.height / side); f++) {
    const x0 = (f % cols) * side, y0 = Math.floor(f / cols) * side, px = [];
    for (let y = y0; y < y0 + side; y++) for (let x = x0; x < x0 + side; x++) px.push(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4));
    out.push(px);
  }
  return out;
}
const coverage = (px) => px.filter((p) => p[3]).length;
const brightness = (px) => px.reduce((s, p) => s + (p[3] ? 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2] : 0), 0) / Math.max(1, coverage(px));

/** The mean hue (0..1) of a sheet's drawn pixels, weighted by saturation. */
function meanHue(img) {
  let sx = 0, sy = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    if (!img.data[i + 3]) continue;
    const r = img.data[i] / 255, g = img.data[i + 1] / 255, b = img.data[i + 2] / 255, max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    if (!d) continue;
    const h = max === r ? ((g - b) / d / 6 + 1) % 1 : max === g ? (b - r) / d / 6 + 1 / 3 : (r - g) / d / 6 + 2 / 3;
    sx += Math.cos(h * 2 * Math.PI) * d; sy += Math.sin(h * 2 * Math.PI) * d;
  }
  return ((Math.atan2(sy, sx) / (2 * Math.PI)) % 1 + 1) % 1;
}
const hueGap = (a, b) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));

/** A made-up template (no stock art in the repo): a solid disc of `rgb` in every frame `use` allows. */
function template(kind, rgb, use = () => true) {
  const { side, width, height } = BURSTS[kind], data = new Uint8ClampedArray(width * height * 4), cols = width / side;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const f = Math.floor(y / side) * cols + Math.floor(x / side), cx = (x % side) + 0.5 - side / 2, cy = (y % side) + 0.5 - side / 2;
      if (use(f) && cx * cx + cy * cy <= (side / 3) ** 2) data.set([...(typeof rgb === "function" ? rgb(Math.floor(y / side)) : rgb), 255], (y * width + x) * 4);
    }
  return { width, height, data };
}

test("the layouts match the game's stock sizes, and every effect has a name", () => {
  assert.deepEqual(Object.keys(BURSTS).sort(), Object.keys(STOCK).sort());
  for (const [kind, [w, h]] of Object.entries(STOCK)) {
    const s = BURSTS[kind];
    assert.deepEqual([s.width, s.height], [w, h], kind);
    assert.equal(w % s.side, 0, kind);
    assert.equal(h % s.side, 0, kind);
    assert.ok(BURST_LABELS[kind], kind);
  }
});

test("every effect comes out at its stock size, as the game reads it", () => {
  for (const kind of Object.keys(BURSTS)) {
    const img = freshBurst(kind, 7);
    assert.deepEqual([img.width, img.height], STOCK[kind], kind);
    let drawn = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      const a = img.data[i + 3];
      assert.ok(a === 0 || a === 255, `${kind}: only clear or opaque pixels`);
      if (!a) assert.deepEqual([...img.data.subarray(i, i + 3)], [0, 0, 0], `${kind}: clear pixels are transparent black`);
      else { drawn++; assert.ok(img.data[i] || img.data[i + 1] || img.data[i + 2], `${kind}: never pure black`); }
    }
    assert.ok(drawn > 0, kind);
  }
});

test("the same seed gives the same sheet, and another seed another", () => {
  for (const kind of ["explode0", "empburst", "rocket", "exhaust"]) {
    assert.equal(hash(freshBurst(kind, 42)), hash(freshBurst(kind, 42)), kind);
    assert.notEqual(hash(freshBurst(kind, 42)), hash(freshBurst(kind, 43)), kind);
  }
  assert.throws(() => freshBurst("explode0", -1), RangeError);
  assert.throws(() => freshBurst("explode0", 1.5), RangeError);
  assert.throws(() => freshBurst("bullets", 1), /no effect called bullets/);
});

test("an explosion flashes, burns at its fullest, then cools darker and breaks up", () => {
  const side = BURSTS.explode1.side, f = frames(freshBurst("explode1", 3), side), n = f.length;
  const mid = Math.floor(n * 0.6), last = n - 1;
  assert.ok(coverage(f[1]) < coverage(f[mid]), "it grows from a small flash");
  assert.ok(brightness(f[last]) < brightness(f[mid]) * 0.6, "it cools darker");
  assert.ok(coverage(f[last]) < coverage(f[mid]), "it breaks up at the end");
});

test("repel only grows, and the rocket ends in smoke breaking up", () => {
  const radius = (px, side) => { let r = 0; px.forEach((p, i) => { if (p[3]) r = Math.max(r, Math.hypot((i % side) - side / 2, Math.floor(i / side) - side / 2)); }); return r; };
  const rs = frames(freshBurst("repel", 5), BURSTS.repel.side).map((px) => radius(px, BURSTS.repel.side));
  for (let i = 1; i < rs.length; i++) assert.ok(rs[i] >= rs[i - 1] - 1, `repel frame ${i} is no smaller`);
  const rocket = frames(freshBurst("rocket", 5), BURSTS.rocket.side);
  assert.ok(coverage(rocket.at(-1)) < coverage(rocket[Math.floor(rocket.length * 0.55)]), "the smoke thins out");
});

test("each frame is drawn in a few colours, as the stock frames are", () => {
  for (const kind of ["explode1", "warp"]) {
    const f = frames(freshBurst(kind, 9), BURSTS[kind].side);
    // 20 colours a frame as the game shows them (one more where black had to become near-black)
    for (const px of f) {
      const colours = new Set(px.filter((p) => p[3]).map((p) => p.join(",")));
      assert.ok(colours.size <= 21, `${kind}: ${colours.size} colours in a frame`);
    }
  }
});

test("a template sets the colour and which frames play; the rest stay empty", () => {
  const blue = [40, 90, 255], used = (f) => f < 6;
  const img = freshBurst("warp", 11, template("warp", blue, used));
  const f = frames(img, BURSTS.warp.side);
  f.forEach((px, i) => { if (i >= 6) assert.equal(coverage(px), 0, `frame ${i} stays empty`); });
  assert.ok(f.slice(1, 5).every((px) => coverage(px) > 0), "the used frames play");
  assert.ok(hueGap(meanHue(img), 0.63) < 0.1, `blue template, hue ${meanHue(img).toFixed(2)}`);
  const green = freshBurst("warp", 11, template("warp", [40, 230, 60]));
  assert.ok(hueGap(meanHue(green), 0.35) < 0.1, `green template, hue ${meanHue(green).toFixed(2)}`);
});

test("exhaust plays each row on its own, each in its template row's colour", () => {
  const rows = (r) => (r ? [40, 120, 255] : [255, 140, 30]);
  const img = freshBurst("exhaust", 4, template("exhaust", rows));
  const half = (y0) => ({ width: img.width, height: 16, data: img.data.slice(y0 * img.width * 4, (y0 + 16) * img.width * 4) });
  assert.ok(hueGap(meanHue(half(0)), 0.08) < 0.1, "thrusters stay orange");
  assert.ok(hueGap(meanHue(half(16)), 0.6) < 0.1, "afterburners stay blue");
  const f = frames(img, 16);
  assert.ok(coverage(f[0]) > 0 && coverage(f[19]) > 0, "each row starts its own animation");
});

test("a template of the wrong size is refused with its stock size", () => {
  assert.equal(burstTemplateProblem("repel", { width: 480, height: 192, data: new Uint8ClampedArray(480 * 192 * 4) }), null);
  assert.match(burstTemplateProblem("repel", { width: 100, height: 100 }), /480×192.*100×100/);
  assert.throws(() => freshBurst("repel", 1, { width: 10, height: 10, data: new Uint8ClampedArray(400) }), /480×192/);
});

test("an effect made from a drawing keeps the drawing's colours and the effect's timing", () => {
  // a green star, 40 px: the drawing at its fullest
  const W = 40, data = new Uint8ClampedArray(W * W * 4);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const dx = x + 0.5 - W / 2, dy = y + 0.5 - W / 2, a = Math.atan2(dy, dx), r = Math.hypot(dx, dy);
      if (r < W * (0.25 + 0.2 * Math.abs(Math.cos(a * 2.5)))) data.set([60, 220, 80, 255], (y * W + x) * 4);
    }
  const pic = { width: W, height: W, data };
  for (const kind of ["explode1", "empburst", "warp", "repel", "rocket"]) {
    const img = burstFromPicture(kind, 2, pic);
    assert.deepEqual([img.width, img.height], STOCK[kind], kind);
    const f = frames(img, BURSTS[kind].side);
    assert.ok(f.some((px) => coverage(px) > 0), kind);
    // green through the hot middle of the effect (the start is a white flash and the end cools)
    const middle = f.slice(Math.floor(f.length * 0.4), Math.floor(f.length * 0.6) + 1).flat().filter((p) => p[3]);
    const sheet = { width: middle.length, height: 1, data: Uint8ClampedArray.from(middle.flatMap((p) => [...p])) };
    assert.ok(hueGap(meanHue(sheet), 0.36) < 0.12, `${kind}: hue ${meanHue(sheet).toFixed(2)}`);
  }
  assert.throws(() => burstFromPicture("warp", 1, null), /Load a picture/);
});
