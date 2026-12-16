import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import Icons from "../../static/armory/armory-icons.js";

const map = Icons.gridOf("icons");
const { w, h, cols } = map;
const cell = (x, y) => y / h * cols + x / w;
const source = fs.readFileSync(new URL("../../static/armory/armory-kit.js", import.meta.url), "utf8");

// The committed base set omits HUD sheets. Model both empty slots with green
// shades either side of the old cutoff, an inset frame pixel and a blank margin.
const frame = [80, 80, 80], picture = [240, 160, 0], edit = [255, 0, 255];
class ImageData {
  constructor(width, height) { this.data = new Uint8ClampedArray(width * height * 4); }
}
function original(i) {
  const d = new ImageData(w, h);
  const row = [frame, [0, 1, 0], [4, 20, 4], frame, [0, 90, 0], [0, 50, 0]];
  if (i !== 48 && i !== 50) row[4] = picture;
  row.forEach((rgb, k) => d.data.set([...rgb, 255], k * 4));
  return d;
}

// Minimal canvas for opaque and transparent layer pixels.
class Canvas {
  setAttribute(key, value) { this[key] = Number(value); }
  getContext() { return this; }
  getImageData() { return { data: this.data.slice() }; }
  putImageData(d) { this.data = d.data; }
  drawImage(src, x, y) {
    this.data ??= new ImageData(this.width, this.height).data;
    for (let a = 0; a < src.data.length; a += 4) {
      if (src.data[a + 3]) this.data.set(src.data.subarray(a, a + 4), a + 4 * (y * this.width + x));
    }
  }
}

function editor(pick, layer) {
  const output = new Map(), sheet = new Canvas();
  sheet.width = w;
  sheet.drawImage = (src) => Canvas.prototype.drawImage.call(sheet, src, 0, 0);
  sheet.clearRect = (x, y) => {
    sheet.data = new ImageData(w, h).data;
    output.set(cell(x, y), sheet.data);
  };
  sheet.fillRect = () => { for (let a = 3; a < sheet.data.length; a += 4) sheet.data[a] = 255; };
  const state = { map, pick, layer, sheet, changed: new Set(),
    original: { getContext: () => ({ getImageData: (x, y) => original(cell(x, y)) }) } };
  const ctx = { window: { addEventListener() {} }, document: { addEventListener() {}, createElement: () => new Canvas() },
    ImageData, state, setInterval: () => 0, matchMedia: () => ({ addEventListener() {} }) };
  vm.runInNewContext(source.replace("window.ArmoryKit = (() => {", `window.ArmoryKit = (() => {
    window.start = () => {
      ced = state;
      refreshKeyed = renderCells = cellNote = () => {};
      buildLayers();
      return { recolourTarget, putPicture };
    };`), ctx);
  return { ...ctx.window.start(), output };
}

for (const [pick, template, size] of [[0, 48, 39], [30, 50, 10]]) {
  for (const layer of ["frame", "background", "contents"]) {
    test(`template ${template}: recolouring ${layer} changes only its visible pixels`, () => {
      const { recolourTarget, output } = editor(pick, layer);
      recolourTarget((d) => {
        for (let a = 0; a < d.data.length; a += 4) if (d.data[a + 3]) d.data.set(edit, a);
        return d;
      });
      assert.equal(output.size, layer === "contents" ? 1 : size);
      assert.ok(output.has(pick));
      for (const [i, data] of output) {
        const expected = original(i).data;
        for (let a = 3; a < expected.length; a += 4) expected[a] = 255;
        const pixels = layer === "frame" ? [0, 3] : layer === "contents" ? [4] : i === template ? [1, 2, 4, 5] : [1, 2, 5];
        for (const k of pixels) expected.set(edit, k * 4);
        assert.deepEqual(data, expected, `cell ${i}`);
      }
    });
  }
  test(`template ${template}: replacing the picture preserves the inset frame`, () => {
    const { putPicture, output } = editor(pick, "contents");
    const img = new ImageData(5, 1);
    for (let k = 0; k < 5; k++) img.data.set([...edit, 255], k * 4);
    putPicture({ ...img, width: 5, height: 1 });
    assert.deepEqual([...output.get(pick).slice(12, 15)], frame);
  });
}
