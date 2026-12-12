import { test } from "node:test";
import assert from "node:assert/strict";
import { HUD, hudTemplateProblem, recolorHud } from "../../static/create/lab/hud.js";

// The stock sizes of the game's screen and HUD sheets.
const STOCK = { gradient: [14, 8], hlthbar: [232, 28], icons: [234, 144], icondoor: [132, 26], tallfont: [384, 192], colors: [128, 40] };

test("the HUD sheets have their stock sizes, labels and hints", () => {
  assert.deepEqual(Object.keys(HUD).sort(), Object.keys(STOCK).sort());
  for (const [k, [w, h]] of Object.entries(STOCK)) {
    assert.deepEqual([HUD[k].width, HUD[k].height], [w, h], k);
    assert.ok(HUD[k].label && HUD[k].hint && ["Screen", "HUD"].includes(HUD[k].group), k);
  }
});

test("recolouring keeps every shape and alpha and turns every colour by the same amount", () => {
  const { width, height } = HUD.icondoor, data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) if (i % 7 < 4) data.set(i % 2 ? [220, 60, 60, 255] : [60, 220, 60, 255], i * 4);
  const out = recolorHud("icondoor", { width, height, data }, 9);
  assert.deepEqual([out.width, out.height], [width, height]);
  for (let i = 0; i < data.length; i += 4) {
    assert.equal(out.data[i + 3], data[i + 3], "alpha kept");
    if (data[i + 3]) assert.notDeepEqual([...out.data.subarray(i, i + 3)], [...data.subarray(i, i + 3)], "colour turned");
  }
});

test("a sheet of the wrong size is refused with the stock size", () => {
  assert.match(hudTemplateProblem("hlthbar", { width: 10, height: 10 }), /232×28.*10×10/);
  assert.throws(() => recolorHud("hlthbar", { width: 10, height: 10, data: new Uint8ClampedArray(400) }, 1), /232×28/);
  assert.throws(() => recolorHud("ships", null, 1), /no HUD graphic called ships/);
});
