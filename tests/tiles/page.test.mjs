// The Tileset tool's files (static/tiles/tileset-file.js): a downloaded .bm2 and a .lvl with the
// tileset put in read back; the hand-off reads in the map editor; words and the preview arena.
//   node --test tests/tiles/
import { test } from "node:test";
import assert from "node:assert/strict";
import { THEMES, SHEET_W, SHEET_H, MASKS, tileOf, tileWhat, VARIANTS } from "../../static/tiles/tilegen.js";
import { build, checks, intoLvl, handoffText, HANDOFF_KEY, fromWords, previewMap, slug, FLAG, SAFE, DOOR_H, PREVIEW_W, PREVIEW_H } from "../../static/tiles/tileset-file.js";
import { Bmp, LvlFile } from "../../static/map/tiles.js";
import { Lvl } from "../../static/map/lvl.js";
import { readHandoff, HANDOFF_KEY as MAP_KEY, sameArt, tilesetBmp } from "../../static/map/tilesets.js";

const made = build(THEMES.ruins.sets, "Ruins");

test("the downloaded .bm2 reads back as the same 8-bit tileset", () => {
  // Crimson works has under 255 colours, so its 8-bit file is exact (others are quantized, one
  // colour to one colour, so pieces still join)
  const made = build(THEMES["crimson-works"].sets, "Crimson works"), b = Bmp.read(made.bmp);
  assert.equal(b.width, SHEET_W);
  assert.equal(b.height, SHEET_H);
  assert.equal(made.bmp[28] | (made.bmp[29] << 8), 8, "8 bits a pixel");
  assert.deepEqual(Array.from(b.pixels), Array.from(made.img.pixels));
  // every pixel's colour is the sheet's (at most 255 colours, so the 8-bit file is exact)
  for (let i = 0; i < b.pixels.length; i++) {
    const p = b.pixels[i];
    const want = made.rgba[i * 4] + made.rgba[i * 4 + 1] + made.rgba[i * 4 + 2] ? [made.rgba[i * 4], made.rgba[i * 4 + 1], made.rgba[i * 4 + 2]] : [0, 0, 0];
    assert.deepEqual([b.palette[p * 3], b.palette[p * 3 + 1], b.palette[p * 3 + 2]], want, `pixel ${i}`);
  }
  // the map editor takes it as a tileset
  assert.ok(tilesetBmp(made.bmp));
});

test("every check passes for each built-in theme", () => {
  for (const [id, t] of Object.entries(THEMES)) {
    for (const c of checks(build(t.sets, t.name))) assert.ok(c.ok, `${id}: ${c.label} ${c.value}`);
  }
});

test("the check notices black in a wall", () => {
  const bad = build(THEMES.foundry.sets);
  const img = Bmp.read(bad.bmp);
  img.pixels[0] = 0; // top-left pixel of tile 1
  const c = checks({ ...bad, bmp: Bmp.write(img) }).find((x) => x.id === "black");
  assert.equal(c.ok, false);
  assert.match(c.value, /tile 1\b/);
});

test("a .lvl with the tileset put in keeps its eLVL data and tiles byte for byte", () => {
  const grid = new Uint8Array(Lvl.N * Lvl.N);
  grid[500 * Lvl.N + 500] = 1; grid[500 * Lvl.N + 501] = 170; grid[10] = 141;
  const old = LvlFile.split(Lvl.serialize(grid, null));
  for (const [name, before] of [
    ["no tileset", Lvl.serialize(grid, null)],
    ["another tileset", LvlFile.join(build(THEMES.station.sets).bmp, null, old.tiles)],
    ["a tileset and eLVL", LvlFile.join(build(THEMES.station.sets).bmp, eLvlBlock(), old.tiles)],
    ["eLVL only", LvlFile.join(null, eLvlBlock(), old.tiles)],
  ]) {
    const was = LvlFile.split(before), out = intoLvl(before, made.bmp), now = LvlFile.split(out);
    assert.ok(sameArt(now.bmp, made.bmp), `${name}: the new tileset`);
    assert.deepEqual(now.tiles, was.tiles, `${name}: tiles`);
    assert.deepEqual(now.elvl, was.elvl, `${name}: eLVL`);
    const p = Lvl.parse(out);
    assert.deepEqual(p.grid, Lvl.parse(before).grid, `${name}: the map reads back the same`);
    assert.ok(tilesetBmp(out), `${name}: the editor reads the tileset`);
  }
});

function eLvlBlock() {
  // an eLVL header (8 bytes) and one unknown chunk, enough to be kept as is
  const b = new Uint8Array(8 + 8 + 4);
  b.set([0x65, 0x6c, 0x76, 0x6c], 0);
  new DataView(b.buffer).setUint32(4, b.length, true);
  b.set([0x54, 0x45, 0x53, 0x54], 12); // "TEST"
  new DataView(b.buffer).setUint32(16, 0, true);
  return b;
}

test("the hand-off reads in the map editor with three wall sets", () => {
  assert.equal(HANDOFF_KEY, MAP_KEY);
  const h = readHandoff(handoffText("Ruins", made.bmp, made.layout));
  assert.equal(h.ok, true, h.error);
  assert.equal(h.name, "Ruins");
  assert.equal(h.sets.length, 4);
  assert.deepEqual(h.errors, []);
  assert.ok(sameArt(h.bmp, made.bmp));
});

test("words pick a material and an accent; unknown words change nothing", () => {
  const old = THEMES.foundry.sets[0];
  const r = fromWords("rusty bronze plates with red lights", old);
  assert.deepEqual(r.matched, ["rust", "red"]);
  assert.equal(r.set.material, "plate");
  assert.deepEqual(r.set.accent, [255, 70, 60]);
  assert.equal(r.set.seed, old.seed, "keeps the seed");
  const ice = fromWords("Frozen ICE caves", old);
  assert.equal(ice.set.material, "crystal");
  const none = fromWords("lovely", old);
  assert.deepEqual(none.matched, []);
  assert.deepEqual(none.set, old);
  // a picture's surface is dropped when words take over
  assert.equal(fromWords("stone", { ...old, surface: [[1]] }).set.surface, undefined);
});

test("the preview arena has caves, a base with doors and a flag, a maze and a safe zone", () => {
  const a = previewMap(1, made.layout), b = previewMap(1, made.layout), c = previewMap(2, made.layout);
  assert.equal(a.w, PREVIEW_W); assert.equal(a.h, PREVIEW_H);
  assert.deepEqual(a.tiles, b.tiles, "the same seed draws the same arena");
  assert.notDeepEqual(a.tiles, c.tiles);
  const has = (set) => a.tiles.some((t) => t >= 1 && t <= 161 && tileWhat(t) && tileWhat(t).set === set);
  assert.ok(has(0), "set 1 caves"); assert.ok(has(1), "set 2 base"); assert.ok(has(2), "set 3 maze"); assert.ok(has(3), "set 4 pillar block");
  assert.ok(a.tiles.some((t) => VARIANTS.includes(t)), "inside variants");
  for (const t of [FLAG, SAFE, DOOR_H]) assert.ok(a.tiles.includes(t), `tile ${t}`);
  // the maze is thin walls: its pieces include line ends and plain bars, not only block pieces
  assert.ok(a.tiles.includes(tileOf(2, 0b0101)) || a.tiles.includes(tileOf(2, 0b1010)), "a bar in the maze");
  assert.ok(MASKS.length === 47);
});

test("file names come from the tileset's name", () => {
  assert.equal(slug("Crimson works"), "crimson-works");
  assert.equal(slug("  !! "), "tileset");
});
