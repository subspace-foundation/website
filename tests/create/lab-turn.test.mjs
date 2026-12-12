import { test } from "node:test";
import assert from "node:assert/strict";
import { DIRECTIONS, ROCKS, SHIP, defaultTurn, turnable, turned, turnSheet, cellOf } from "../../static/create/lab/turn.js";
import { MAPART } from "../../static/create/lab/mapart.js";
import { SHEETS } from "../../static/create/lab/graphics.js";

function sheetWith(w, h, cell, draw) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let r = 0; r * cell < h; r++)
    for (let c = 0; c * cell < w; c++)
      if (draw(c, r))
        for (let y = 2; y < cell - 2; y++)
          for (let x = 3; x < cell - 2; x++) data.set(x < cell / 2 ? [200, 120, 60, 255] : [120, 70, 40, 255], ((r * cell + y) * w + c * cell + x) * 4);
  return { width: w, height: h, data };
}
const same = (a, b) => a.data.every((v, i) => v === b.data[i]);

test("which way each kind turns", () => {
  assert.deepEqual(Object.keys(DIRECTIONS), ["right", "left", "toward", "away"]);
  for (const v of Object.values(DIRECTIONS)) assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-12);
  assert.deepEqual(ROCKS, { over1: "right", over2: "toward", over3: "right" });
  assert.equal(defaultTurn("ship"), "plain");
  assert.equal(defaultTurn("ship3"), "plain");
  assert.equal(defaultTurn("over2"), "toward");
  assert.equal(defaultTurn("mines"), "right", "mines tumble");
  assert.equal(defaultTurn("bombs"), null, "bombs spin in the picture");
  assert.deepEqual(turnable("ship"), ["plain", "relit"]);
  assert.deepEqual(turnable("prizes"), ["right", "left", "toward", "away", "flat"]);
  assert.deepEqual(turnable("goal"), []);
});

test("an asteroid sheet turns once through every drawn frame from its first", () => {
  const m = MAPART.over1, sheet = sheetWith(m.width, m.height, m.cell, (c, r) => r === 0 || c < 5);
  const out = turnSheet("over1", sheet, "right");
  assert.ok(same(cellOf(out, 0, 0, 16, 16), cellOf(sheet, 0, 0, 16, 16)), "the first frame is kept");
  assert.ok(!same(cellOf(out, 7, 0, 16, 16), cellOf(sheet, 7, 0, 16, 16)), "the others turn");
  assert.ok(!cellOf(out, 9, 1, 16, 16).data.some(Boolean), "an empty frame stays empty");
  const flat = turnSheet("over1", sheet, "flat");
  assert.ok(same(cellOf(flat, 0, 0, 16, 16), cellOf(sheet, 0, 0, 16, 16)));
  for (let i = 3; i < flat.data.length; i += 4) assert.ok(flat.data[i] === 0 || flat.data[i] === 255);
});

test("an item turns its tumbling rows only", () => {
  const s = SHEETS.mines, sheet = sheetWith(s.width, s.height, 16, () => true);
  const out = turnSheet("mines", sheet, "toward");
  assert.ok(!same(cellOf(out, 3, 0, 16, 16), cellOf(sheet, 3, 0, 16, 16)), "regular rows tumble");
  for (let c = 0; c < 10; c++) assert.ok(same(cellOf(out, c, 5, 16, 16), cellOf(sheet, c, 5, 16, 16)), "EMP rows (flicker) are kept");
  const coin = turnSheet("mines", sheet, "flat");
  for (let i = 0; i < coin.data.length; i += 4) {
    assert.ok(coin.data[i + 3] === 0 || coin.data[i + 3] === 255);
    if (coin.data[i + 3]) assert.ok(coin.data[i] || coin.data[i + 1] || coin.data[i + 2], "never pure black");
  }
  assert.equal(turned("prizes", cellOf(sheet, 0, 0, 16, 16), 6, "right").length, 6);
});

test("a ship is kept as it is, or relit; wrong sheets and turns are refused", () => {
  const ship = sheetWith(SHIP.width, SHIP.height, SHIP.cell, () => true);
  assert.ok(same(turnSheet("ship", ship, "plain"), ship));
  const lit = turnSheet("ship", ship, "relit", 1);
  for (let i = 3; i < ship.data.length; i += 4) assert.equal(lit.data[i], ship.data[i]);
  assert.ok(!same(lit, ship), "the shine shows somewhere");
  assert.throws(() => turnSheet("ship", sheetWith(36, 36, 36, () => true), "relit"), /360×144/);
  assert.throws(() => turnSheet("bombs", ship, "right"), /can't turn that way/);
  assert.throws(() => turnSheet("over1", sheetWith(20, 20, 20, () => true), "right"), /16×16 frames/);
});
