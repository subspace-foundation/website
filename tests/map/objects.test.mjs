// Map objects (tiles 216-220): frame timing as oss-client's view.rs, sheet cutting, and the editor's
// own CC0 sprites used when the build has no classic over1-5. Run: node --test 'tests/map/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECTS, MAX_SIZE, OWN_LAYOUT, isObject, frameAt, framesOf, frameRect, ownImages } from "../../static/map/objects.js";

// The classic sheets' sizes (over1-5.bm2 in oss-client's assets/classic/graphics).
const CLASSIC = { 216: [240, 32], 217: [320, 96], 218: [240, 32], 219: [480, 192], 220: [320, 480] };

test("each object tile covers the cells the game gives it", () => {
  assert.deepEqual(Object.keys(OBJECTS).map(Number), [216, 217, 218, 219, 220]);
  assert.deepEqual([216, 217, 218, 219, 220].map((t) => OBJECTS[t].size), [1, 2, 1, 6, 5]);
  for (const o of Object.values(OBJECTS)) assert.equal(o.px, o.size * 16);
  assert.equal(MAX_SIZE, Math.max(...Object.values(OBJECTS).map((o) => o.size)));
  assert.ok(isObject(216) && isObject(220) && !isObject(215) && !isObject(221) && !isObject(170));
});

test("classic sheets cut into the frame counts view.rs uses", () => {
  const counts = Object.fromEntries(Object.entries(CLASSIC).map(([t, [w, h]]) => [t, framesOf(w, h, OBJECTS[t].px).count]));
  assert.deepEqual(counts, { 216: 30, 217: 30, 218: 30, 219: 10, 220: 24 });
  assert.deepEqual(frameRect(0, 15, 16), [0, 0]);
  assert.deepEqual(frameRect(16, 15, 16), [16, 16]);
  assert.deepEqual(frameRect(9, 4, 80), [80, 160]);
});

test("frames run through the whole sheet once per cycle, as anim_frame does", () => {
  assert.equal(frameAt(30, 1.5, 0), 0);
  assert.equal(frameAt(30, 1.5, 0.75), 15);
  assert.equal(frameAt(30, 1.5, 1.499), 29);
  assert.equal(frameAt(30, 1.5, 1.5), 0); // wraps
  assert.equal(frameAt(10, 1.0, 2.35), 3);
  assert.equal(frameAt(24, 2.5, -0.1), 23); // never out of range
  assert.equal(frameAt(1, 1.0, 5), 0);
  assert.equal(frameAt(10, 0, 5), 0);
});

test("our own sprites have the classic sheets' layout, so timing matches", () => {
  const imgs = ownImages();
  for (const t of [216, 217, 218, 219, 220]) {
    const img = imgs[t], [w, h] = CLASSIC[t], px = OBJECTS[t].px;
    assert.deepEqual([img.width, img.height], [w, h], `tile ${t}`);
    assert.equal(img.data.length, w * h * 4);
    const f = framesOf(img.width, img.height, px);
    assert.equal(f.count, OWN_LAYOUT[t].cols * OWN_LAYOUT[t].rows);
  }
});

test("our own sprites: something in the middle, nothing in the corners, and they move", () => {
  const imgs = ownImages();
  for (const t of [216, 217, 218, 219, 220]) {
    const img = imgs[t], px = OBJECTS[t].px, { cols, count } = framesOf(img.width, img.height, px);
    const alpha = (x, y) => img.data[(y * img.width + x) * 4 + 3];
    const frame = (i) => {
      const [fx, fy] = frameRect(i, cols, px), out = [];
      for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { const k = ((fy + y) * img.width + fx + x) * 4; out.push(img.data[k], img.data[k + 1], img.data[k + 2], img.data[k + 3]); }
      return out;
    };
    for (let i = 0; i < count; i++) {
      const [fx, fy] = frameRect(i, cols, px);
      assert.equal(alpha(fx, fy), 0, `tile ${t} frame ${i}: corner is clear`);
      assert.equal(alpha(fx + px - 1, fy + px - 1), 0, `tile ${t} frame ${i}: corner is clear`);
      assert.ok(alpha(fx + px / 2, fy + px / 2) > 0, `tile ${t} frame ${i}: the middle is drawn`);
    }
    assert.notDeepEqual(frame(0), frame(Math.floor(count / 3)), `tile ${t} animates`);
  }
});

test("our own sprites are the same every time", () => {
  const a = ownImages(), b = ownImages();
  for (const t of [216, 217, 218, 219, 220]) assert.deepEqual(a[t].data, b[t].data);
});
