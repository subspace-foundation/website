import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  ship, shipSet, frames, sheet, rng, slotSeed, newSeed, PALETTES, HULLS, SHIP_NAMES, SIZE, CELL, FRAMES,
} from "../../static/create/lab/procgen.js";

const hash = (img) => createHash("sha256").update(img.data).digest("hex").slice(0, 16);
const alpha = (img, x, y) => img.data[(y * img.width + x) * 4 + 3];
const SEEDS = Array.from({ length: 120 }, (_, i) => i * 17_896_423 % 2 ** 31);

test("the generator gives the same numbers for the same seed", () => {
  const a = rng(42), b = rng(42);
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
  assert.notEqual(rng(42)(), rng(43)());
  const s = newSeed();
  assert.ok(Number.isInteger(s) && s >= 0 && s < 2 ** 31);
});

test("a seed always gives the same ship and the same sheet (golden pixels)", () => {
  // The sheets turn about the centre of the ship's solid pixels, so each frame passes ship-visual's
  // skin rules (website#34): that moved every sheet's pixels, not the ships.
  const golden = {
    0: ["db6424eb7f1e566f", "52552226e39844e9"],
    1: ["66a95f26e8f945d9", "7f2082829a18a91a"],
    12345: ["a6d69b94b56b7293", "3fca0aa4e06e86af"],
    2147483647: ["354e8dfd11321171", "c9e9013082870a88"],
  };
  for (const [seed, [pic, sh]] of Object.entries(golden)) {
    const p = ship(Number(seed));
    assert.equal(hash(p), pic, `ship ${seed}`);
    assert.equal(hash(sheet(p)), sh, `sheet ${seed}`);
  }
  assert.notEqual(hash(ship(5)), hash(ship(6)));
});

test("every ship is one connected, left-right symmetric shape with no pure black", () => {
  for (const seed of SEEDS) {
    for (const opts of [{}, ...Object.keys(HULLS).map((hull) => ({ hull })), ...Object.keys(PALETTES).map((palette) => ({ palette }))]) {
      const p = ship(seed, opts);
      assert.equal(p.width, SIZE);
      let first = -1, drawn = 0;
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const k = (y * SIZE + x) * 4;
          if (!p.data[k + 3]) continue;
          drawn++;
          if (first < 0) first = y * SIZE + x;
          assert.ok(p.data[k] || p.data[k + 1] || p.data[k + 2], `pure black at ${x},${y} (seed ${seed})`);
          if (x > 0) {
            const m = (y * SIZE + (SIZE - x)) * 4;
            assert.deepEqual([...p.data.subarray(m, m + 4)], [...p.data.subarray(k, k + 4)], `not mirrored at ${x},${y} (seed ${seed})`);
          }
        }
      }
      // Flood fill (4-neighbours) from the first drawn pixel reaches every drawn pixel.
      const seen = new Uint8Array(SIZE * SIZE), stack = [first];
      seen[first] = 1;
      let reached = 0;
      while (stack.length) {
        const i = stack.pop(), x = i % SIZE, y = Math.floor(i / SIZE);
        reached++;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          const j = ny * SIZE + nx;
          if (nx >= 0 && ny >= 0 && nx < SIZE && ny < SIZE && !seen[j] && alpha(p, nx, ny)) { seen[j] = 1; stack.push(j); }
        }
      }
      assert.equal(reached, drawn, `seed ${seed} ${JSON.stringify(opts)} is in pieces`);
    }
  }
});

test("every frame fits inside its 36x36 cell as the ship turns", () => {
  for (const seed of SEEDS.slice(0, 30)) {
    const fs = frames(ship(seed));
    assert.equal(fs.length, FRAMES);
    for (const [i, f] of fs.entries()) {
      assert.equal(f.width, CELL);
      let drawn = 0;
      for (let y = 0; y < CELL; y++)
        for (let x = 0; x < CELL; x++)
          if (alpha(f, x, y)) {
            drawn++;
            assert.ok(x > 0 && y > 0 && x < CELL - 1 && y < CELL - 1, `seed ${seed} frame ${i} touches the edge`);
          }
      assert.ok(drawn > 150, `seed ${seed} frame ${i} is nearly empty`);
    }
  }
});

test("frame 0 points up and the frames turn clockwise, 9 degrees apart", () => {
  const fs = frames(ship(12345));
  const extreme = (f, better) => {
    let best = null;
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) if (alpha(f, x, y) && (!best || better([x, y], best))) best = [x, y];
    return best;
  };
  const [, top] = extreme(fs[0], (a, b) => a[1] < b[1]);
  const [right] = extreme(fs[10], (a, b) => a[0] > b[0]);
  const [, bottom] = extreme(fs[20], (a, b) => a[1] > b[1]);
  const [left] = extreme(fs[30], (a, b) => a[0] < b[0]);
  // The nose reaches furthest: up in frame 0, right in 10 (90 degrees clockwise), down in 20, left in 30.
  assert.ok(top <= 3 && right >= CELL - 4 && bottom >= CELL - 4 && left <= 3, JSON.stringify({ top, right, bottom, left }));
});

test("the sheet is 360x144 with frame n at column n mod 10, row n div 10", () => {
  const p = ship(99), fs = frames(p), s = sheet(p);
  assert.deepEqual([s.width, s.height], [360, 144]);
  for (const n of [0, 9, 10, 27, 39]) {
    const ox = (n % 10) * CELL, oy = Math.floor(n / 10) * CELL;
    for (let y = 0; y < CELL; y++) {
      const row = s.data.subarray(((oy + y) * 360 + ox) * 4, ((oy + y) * 360 + ox + CELL) * 4);
      assert.deepEqual(row, fs[n].data.subarray(y * CELL * 4, (y + 1) * CELL * 4));
    }
  }
});

test("a ship set has eight ships, one palette and mixed hulls; a locked ship survives a reroll", () => {
  const set = shipSet(777);
  assert.deepEqual(set.map((s) => s.name), SHIP_NAMES);
  assert.equal(new Set(set.map((s) => s.palette)).size, 1);
  assert.ok(new Set(set.map((s) => s.hull)).size >= 3);
  assert.equal(set[3].seed, slotSeed(777, 3));
  assert.equal(new Set(set.map((s) => s.seed)).size, 8);

  const palette = set[0].palette;
  const again = shipSet(888, { palette, locked: { 2: set[2].seed, 5: set[5].seed } });
  assert.equal(hash(again[2].picture), hash(set[2].picture));
  assert.equal(hash(again[5].picture), hash(set[5].picture));
  assert.notEqual(hash(again[0].picture), hash(set[0].picture));
  assert.ok(again.every((s) => s.palette === palette));
  assert.equal(shipSet(777, { palette: "teal" })[0].palette, "teal");
});

test("bad seeds and unknown names are refused", () => {
  for (const bad of [-1, 2 ** 31, 1.5, "3", undefined]) assert.throws(() => ship(bad), RangeError);
  assert.throws(() => ship(1, { palette: "plaid" }), /No palette called plaid/);
  assert.throws(() => ship(1, { hull: "blimp" }), /No hull called blimp/);
  assert.throws(() => shipSet(1, { palette: "plaid" }), /No palette/);
  assert.throws(() => shipSet(1, { locked: { 0: -5 } }), /Slot 0/);
  assert.throws(() => frames({ width: 4, height: 4, data: new Uint8ClampedArray(64) }), /empty/);
});
