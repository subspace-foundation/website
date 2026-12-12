import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { turn, relight, rotAxis, ramps, LEVELS, Relief } from "../../static/create/lab/relief.js";

/** A made-up drawing: a disc with a dark rim and a light patch. */
function drawing(S = 16) {
  const data = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const r = Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2);
      if (r < S * 0.44) data.set(r > S * 0.36 ? [70, 55, 45, 255] : x > S * 0.6 && y < S * 0.45 ? [200, 190, 170, 255] : [140, 115, 90, 255], (y * S + x) * 4);
    }
  return { width: S, height: S, data };
}
const AXIS = [Math.sin(0.28), Math.cos(0.28), 0];
const hash = (f) => createHash("sha256").update(f.data).digest("hex").slice(0, 16);

test("the unturned frame is the drawing exactly, as a slab and as a ball", () => {
  const d = drawing();
  assert.deepEqual([...turn(d, 4, AXIS)[0].data], [...d.data]);
  assert.deepEqual([...turn(d, 4, AXIS, { sphere: true, depth: 0.75, metal: 0, gain: 0.4, shine: 0, brightest: 1.15 })[0].data], [...d.data]);
});

test("a turned frame draws only the drawing's colours and their lit and dark steps", () => {
  const d = drawing(), steps = ramps(d), allowed = new Set();
  for (let i = 0; i < steps.length; i += 3) allowed.add(`${steps[i]},${steps[i + 1]},${steps[i + 2]}`);
  for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3]) allowed.add(`${d.data[i]},${d.data[i + 1]},${d.data[i + 2]}`);
  assert.equal(LEVELS.length, 7);
  for (const f of turn(d, 10, AXIS)) {
    for (let i = 0; i < f.data.length; i += 4) {
      assert.ok(f.data[i + 3] === 0 || f.data[i + 3] === 255);
      if (f.data[i + 3]) assert.ok(allowed.has(`${f.data[i]},${f.data[i + 1]},${f.data[i + 2]}`));
    }
  }
});

test("a turn narrows a slab mid-turn and comes back round; a ball stays round", () => {
  const d = drawing(), area = (f) => { let n = 0; for (let i = 3; i < f.data.length; i += 4) if (f.data[i]) n++; return n; };
  const slab = turn(d, 8, AXIS);
  assert.ok(area(slab[2]) < area(slab[0]) * 0.5, `edge-on: ${area(slab[2])} of ${area(slab[0])}`);
  assert.ok(area(slab[4]) > area(slab[0]) * 0.8, "the back shows half way round");
  const ball = turn(d, 8, AXIS, { sphere: true, depth: 0.75, metal: 0, gain: 0.4, shine: 0, brightest: 1.15 });
  for (const f of ball) assert.ok(area(f) > area(d) * 0.75, "a rock keeps its size as it rolls");
  assert.equal(new Set(ball.map(hash)).size, 8, "every frame differs");
  assert.deepEqual(turn(d, 8, AXIS).map(hash), slab.map(hash), "the same drawing turns the same way every time");
});

test("rotAxis is a proper turn", () => {
  const R = rotAxis([1, 2, 3], 1.1);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const d = R[i][0] * R[j][0] + R[i][1] * R[j][1] + R[i][2] * R[j][2];
      assert.ok(Math.abs(d - (i === j ? 1 : 0)) < 1e-9);
    }
  const Q = rotAxis([0, 0, 1], Math.PI / 2);
  assert.ok(Math.abs(Q[1][0] - 1) < 1e-12 && Math.abs(Q[0][1] + 1) < 1e-12);
  assert.ok(new Relief(drawing()).pts.length > 0);
});

test("relight: only lit pixels change, and only brighter, in their own colour", () => {
  const d = drawing(24), [lit] = relight([d], 1);
  let changed = 0;
  for (let i = 0; i < d.data.length; i += 4) {
    assert.equal(lit.data[i + 3], d.data[i + 3], "shape kept");
    if ([0, 1, 2].some((k) => lit.data[i + k] !== d.data[i + k])) {
      changed++;
      for (let k = 0; k < 3; k++) assert.ok(lit.data[i + k] >= d.data[i + k]);
      assert.ok(Math.max(d.data[i], d.data[i + 1], d.data[i + 2]) >= 60, "dark outlines don't shine");
    }
  }
  assert.ok(changed > 0 && changed < 24 * 24 * 0.3, `a small highlight: ${changed}`);
  assert.deepEqual([...relight([d], 0)[0].data], [...d.data], "strength 0 is no shine");
});
