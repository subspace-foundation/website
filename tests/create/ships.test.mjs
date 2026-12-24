import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetGeometry, frameAt, rebasedFrom, frameDegrees, frameForRadius, nextSheetId, FRAMES } from "../../static/create/ships.js";
import { sheetProblems, writeManifest } from "../../static/create/manifest.js";
import { buildPack } from "../../static/create/core.js";
import { png } from "./png.mjs";

test("sheet geometry follows the spec: 10x4 frames of 8 to 1024 pixels, not necessarily square", () => {
  assert.deepEqual(sheetGeometry(360, 144), { frameWidth: 36, frameHeight: 36 });
  assert.deepEqual(sheetGeometry(560, 224), { frameWidth: 56, frameHeight: 56 });
  assert.deepEqual(sheetGeometry(400, 120), { frameWidth: 40, frameHeight: 30 });
  assert.match(sheetGeometry(36, 36).problem, /divide by 10 and 4/);
  assert.match(sheetGeometry(70, 28).problem, /8 to 1024/);
  assert.match(sheetGeometry(10250, 4100).problem, /8 to 1024/);
});

test("frame n is at column n mod 10, row n div 10", () => {
  assert.deepEqual(frameAt(0, 36, 36), { x: 0, y: 0 });
  assert.deepEqual(frameAt(9, 36, 36), { x: 324, y: 0 });
  assert.deepEqual(frameAt(10, 36, 30), { x: 0, y: 30 });
  assert.deepEqual(frameAt(39, 40, 30), { x: 360, y: 90 });
});

test("rebasing keeps the clockwise order and wraps", () => {
  const order = Array.from({ length: FRAMES }, (_, i) => rebasedFrom(i, 10));
  assert.equal(order[0], 10);
  assert.equal(order[29], 39);
  assert.equal(order[30], 0);
  assert.deepEqual([...order].sort((a, b) => a - b), Array.from({ length: FRAMES }, (_, i) => i));
  assert.equal(rebasedFrom(5, 0), 5);
});

test("frames turn 9 degrees clockwise, a full turn over 40", () => {
  assert.equal(frameDegrees(0), 0);
  assert.equal(frameDegrees(10), 90);
  assert.equal(frameDegrees(FRAMES), 360);
});

test("frame size from radius, within limits", () => {
  assert.equal(frameForRadius(14), 28);
  assert.equal(frameForRadius(28), 56);
  assert.equal(frameForRadius(2), 8);
  assert.equal(frameForRadius(900), 1024);
});

test("next free sheet id", () => {
  assert.equal(nextSheetId([]), 1);
  assert.equal(nextSheetId([{ id: 1 }, { id: 3 }]), 2);
});

test("sheet problems: ids, duplicates, assets", () => {
  const paths = ["assets/ship-1.png", "assets/a.bmp"];
  assert.deepEqual(sheetProblems([{ id: 1, asset: "assets/ship-1.png" }], paths), []);
  const msgs = (s) => sheetProblems(s, paths).map((p) => p.message);
  assert.match(msgs([{ id: 0, asset: "assets/ship-1.png" }])[0], /1 to 65535/);
  assert.match(msgs([{ id: "1; evil = true", asset: "assets/ship-1.png" }])[0], /1 to 65535/);
  assert.match(msgs([{ id: 1.5, asset: "assets/ship-1.png" }])[0], /1 to 65535/);
  assert.match(msgs([{ id: 1, asset: "assets/ship-1.png" }, { id: 1, asset: "assets/ship-1.png" }])[0], /used twice/);
  assert.match(msgs([{ id: 2, asset: "assets/a.bmp" }])[0], /PNG under assets/);
  assert.match(msgs([{ id: 2, asset: "sounds/x.png" }])[0], /PNG under assets/);
  assert.match(msgs([{ id: 2, asset: "assets/gone.png" }])[0], /not in the pack/);
});

test("buildPack writes a sheet into the manifest and refuses a bad one", async () => {
  const meta = { pack_id: "test.ship", version: "1.0.0", name: "Ship", description: "A ship.", authors: [] };
  const sheet = png(360, 144, () => [0, 200, 200, 255]);
  const ok = await buildPack({ meta, files: [{ path: "assets/ship-7.png", data: sheet }], sheets: [{ id: 7, asset: "assets/ship-7.png" }] });
  assert.ok(ok.ok, JSON.stringify(ok.problems));
  assert.match(ok.manifest, /\[\[ship_sheet\]\]\nid = 7\nasset = "assets\/ship-7.png"/);
  const bad = await buildPack({ meta, files: [], sheets: [{ id: 7, asset: "assets/ship-7.png" }] });
  assert.deepEqual(bad.problems.map((p) => p.code), ["bad_ship_sheet"]);
});

test("the manifest writer only ever sees checked ids", () => {
  assert.doesNotThrow(() => writeManifest({ pack_id: "a", version: "1.0.0", name: "a", description: "a" }, [], [{ id: 1, asset: "assets/a.png" }]));
});

// A stock-sized sheet is drawn only as a skin (ship-visual 0.4.1, "Drawing a skin"): the pack names
// the ships that may wear it, and its frames pass the skin pixel rules.
import { skinProblem, SHIPS } from "../../static/create/ships.js";
import { ship, sheet as labSheet, HULLS } from "../../static/create/lab/procgen.js";

/** A 360×144 sheet whose every frame is a filled square of `side` pixels at (x, y) in the frame. */
function squares(side, x = Math.floor((36 - side) / 2), y = x) {
  const s = { width: 360, height: 144, data: new Uint8ClampedArray(360 * 144 * 4) };
  for (let f = 0; f < 40; f++)
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) s.data[((Math.floor(f / 10) * 36 + y + j) * 360 + (f % 10) * 36 + x + i) * 4 + 3] = 255;
  return s;
}

test("skin_ships goes into the manifest, and a bad list is refused", async () => {
  assert.equal(SHIPS.length, 8);
  const m = writeManifest({ pack_id: "ships.a", version: "1.0.0", name: "A", description: "d", authors: [] }, [],
    [{ id: 1, asset: "assets/ship-1.png", skin_ships: [0] }, { id: 2, asset: "assets/ship-2.png" }]);
  assert.match(m, /\[\[ship_sheet\]\]\nid = 1\nasset = "assets\/ship-1\.png"\nskin_ships = \[0\]\n\n\[\[ship_sheet\]\]\nid = 2\nasset = "assets\/ship-2\.png"\n\n/);
  const paths = ["assets/ship-1.png"];
  assert.deepEqual(sheetProblems([{ id: 1, asset: "assets/ship-1.png", skin_ships: [7, 3] }], paths), []);
  for (const bad of [[], [8], [-1], [1.5], [2, 2], "0", null])
    assert.match(sheetProblems([{ id: 1, asset: "assets/ship-1.png", skin_ships: bad }], paths)[0]?.message ?? "", /skin_ships/, JSON.stringify(bad));
  const r = await buildPack({ meta: { pack_id: "ships.a", version: "1.0.0", name: "A", description: "d", authors: [] },
    files: [{ path: "assets/ship-1.png", data: png(360, 144, () => [0, 200, 200, 255]) }], sheets: [{ id: 1, asset: "assets/ship-1.png", skin_ships: [5] }] });
  assert.equal(r.ok, true);
  assert.match(r.manifest, /skin_ships = \[5\]/);
});

test("the skin pixel rules: stock size, 200 solid pixels a frame, centred within 5 pixels", () => {
  assert.equal(skinProblem(squares(15)), null, "225 pixels, centred");
  assert.match(skinProblem(squares(14)), /196 solid pixels/);
  assert.equal(skinProblem(squares(15, 13, 10)), null, "centre 2.5 pixels up: within 5");
  assert.match(skinProblem(squares(15, 10, 0)), /off centre/);
  assert.match(skinProblem({ width: 560, height: 224, data: new Uint8ClampedArray(560 * 224 * 4) }), /360×144/);
});

test("Ship Lab ships are valid skins: their frames turn about the centre of their solid pixels", () => {
  for (const hull of Object.keys(HULLS))
    for (let i = 0; i < 150; i++) {
      const seed = i * 7919 + 1;
      const problem = skinProblem(labSheet(ship(seed, { hull })));
      assert.equal(problem, null, `${hull} seed ${seed}: ${problem}`);
    }
  // Seed 118's frames were 5.01 pixels off centre when they turned about its box's centre.
  assert.equal(skinProblem(labSheet(ship(118))), null);
});
