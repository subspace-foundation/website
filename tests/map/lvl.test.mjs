// The map editor's .lvl reading and writing, and download names. Run: node --test 'tests/map/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { Lvl } from "../../static/map/lvl.js";
import { Bmp, LvlFile } from "../../static/map/tiles.js";
import { mapName, MAX_MAP_NAME } from "../../static/map/names.js";

const { N } = Lvl;
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function someGrid() {
  const g = new Uint8Array(N * N);
  g[0] = 1; g[N - 1] = 19; g[(N - 1) * N] = 162; g[N * N - 1] = 220; g[512 * N + 512] = 170;
  for (let x = 100; x < 140; x++) g[300 * N + x] = 5;
  return g;
}
// an 8-bit 304 x 160 tileset with a palette ramp and a pattern, written by the editor's own BMP writer
function sheet() {
  const width = 304, height = 160, pixels = new Uint8Array(width * height);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7 + (i >> 9)) & 255;
  const palette = Array.from({ length: 256 }, (_, i) => [i, 255 - i, (i * 3) & 255]);
  return { width, height, palette, pixels };
}
// an eLVL block: "elvl", its total size, a reserved word, then one ATTR chunk
function elvl() {
  const data = ascii("NAME=test map");
  const chunk = new Uint8Array(8 + ((data.length + 3) & ~3));
  chunk.set(ascii("ATTR"), 0); new DataView(chunk.buffer).setUint32(4, data.length, true); chunk.set(data, 8);
  const out = new Uint8Array(12 + chunk.length);
  out.set(ascii("elvl"), 0); new DataView(out.buffer).setUint32(4, out.length, true); out.set(chunk, 12);
  return out;
}

test("a map with no prefix reads back tile for tile", () => {
  const g = someGrid();
  const bytes = Lvl.serialize(g, null);
  assert.equal(bytes.length, 45 * 4);
  const m = Lvl.parse(bytes);
  assert.deepEqual(m.grid, g);
  assert.equal(m.prefix, null);
  assert.equal(m.count, 45);
});

test("tiles are written as x | y << 12 | tile << 24, row by row", () => {
  const g = new Uint8Array(N * N);
  g[3 * N + 2] = 9; g[1 * N + 1023] = 1;
  const dv = new DataView(Lvl.serialize(g, null).buffer);
  assert.equal(dv.getUint32(0, true), (1023 | (1 << 12) | (1 << 24)) >>> 0);
  assert.equal(dv.getUint32(4, true), (2 | (3 << 12) | (9 << 24)) >>> 0);
});

test("an eLVL-only prefix is kept byte for byte", () => {
  const g = someGrid(), pre = elvl();
  const m = Lvl.parse(Lvl.serialize(g, pre));
  assert.deepEqual(m.prefix, pre);
  assert.deepEqual(m.grid, g);
  assert.deepEqual(Lvl.serialize(m.grid, m.prefix), Lvl.serialize(g, pre));
});

test("a tileset (with eLVL data inside) is kept byte for byte and still reads as a tileset", () => {
  const bmp = Bmp.write(sheet()), g = someGrid();
  const file = LvlFile.join(bmp, elvl(), Lvl.serialize(g, null));
  const m = Lvl.parse(file);
  assert.deepEqual(m.grid, g);
  assert.deepEqual(Lvl.serialize(m.grid, m.prefix), file, "download = the file opened, when nothing changed");
  const split = LvlFile.split(file);
  assert.deepEqual(split.elvl, elvl());
  const back = LvlFile.tileset(file);
  assert.equal(back.width, 304); assert.equal(back.height, 160);
  assert.deepEqual(back.pixels, sheet().pixels);
});

test("a tile written twice counts once; out-of-range positions are ignored", () => {
  const b = new Uint8Array(12), dv = new DataView(b.buffer);
  dv.setUint32(0, (5 | (5 << 12) | (1 << 24)) >>> 0, true);
  dv.setUint32(4, (5 | (5 << 12) | (2 << 24)) >>> 0, true);
  dv.setUint32(8, (2000 | (5 << 12) | (3 << 24)) >>> 0, true);
  const m = Lvl.parse(b);
  assert.equal(m.count, 1);
  assert.equal(m.grid[5 * N + 5], 2);
});

test("download names: safe characters, at most the game's length, never empty", () => {
  assert.equal(mapName("Ice Caves.lvl"), "Ice-Caves");
  assert.equal(mapName("C:\\maps\\pub.LVL"), "pub");
  assert.equal(mapName("a-very-long-map-name.lvl").length, MAX_MAP_NAME);
  assert.equal(mapName("../../etc"), "etc");
  assert.equal(mapName(""), "map");
  assert.equal(mapName("....lvl"), "map");
  assert.ok((mapName("x".repeat(40)) + ".lvl").length + 1 <= 16, "fits the 16-byte map name with its end");
});
