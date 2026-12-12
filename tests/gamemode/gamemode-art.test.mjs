import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ART_DIR, artFiles, encodeBmp, GLYPH_CHARS, BANNERS, TEAMS } from "../../tools/make-gamemode-art.mjs";
import { ITEMS, BASE, url, lvzImage } from "../../static/gamemode-art/index.js";

const files = artFiles();

/** An 8-bit BMP's size, palette and pixel indexes (top row first). */
function readBmp(b) {
  assert.equal(b.toString("latin1", 0, 2), "BM");
  assert.equal(b.readUInt32LE(2), b.length);
  assert.equal(b.readUInt32LE(14), 40, "BITMAPINFOHEADER");
  assert.equal(b.readUInt16LE(28), 8, "8 bits a pixel");
  assert.equal(b.readUInt32LE(30), 0, "uncompressed");
  const w = b.readInt32LE(18), h = b.readInt32LE(22), off = b.readUInt32LE(10), row = (w + 3) & ~3;
  const pal = [...Array(256)].map((_, i) => [b[56 + i * 4], b[55 + i * 4], b[54 + i * 4]]);
  const px = [];
  for (let y = 0; y < h; y++) px.push([...b.subarray(off + (h - 1 - y) * row, off + (h - 1 - y) * row + w)]);
  return { w, h, pal, px };
}

test("the committed art is exactly what the tool writes", () => {
  const committed = readdirSync(ART_DIR).filter((f) => f !== "README.md").sort();
  assert.deepEqual(committed, Object.keys(files).sort());
  for (const [name, bytes] of Object.entries(files)) {
    assert.ok(readFileSync(join(ART_DIR, name)).equals(Buffer.from(bytes)), `${name} differs: run node tools/make-gamemode-art.mjs`);
  }
});

test("the index lists every image, at its size, with what it is", () => {
  const bmps = Object.keys(files).filter((f) => f.endsWith(".bmp")).sort();
  assert.deepEqual(ITEMS.map((i) => i.file).sort(), bmps);
  assert.equal(ITEMS.length, 22 + 3 + BANNERS.length + 2 * TEAMS.length + 1);
  for (const it of ITEMS) {
    const { w, h } = readBmp(Buffer.from(files[it.file]));
    assert.deepEqual([it.w, it.h], [w, h], it.file);
    assert.ok(["digit", "countdown", "banner", "icon", "object"].includes(it.kind), it.file);
    assert.ok(["screen", "map", "both"].includes(it.use), it.file);
    assert.ok(it.label, it.file);
    if (it.frames) assert.equal(it.frames * it.frameW, it.w, `${it.file}: frames side by side`);
  }
  const digits = ITEMS.filter((i) => i.kind === "digit");
  for (const [font, w, h] of [["s", 16, 24], ["l", 32, 48]]) {
    assert.deepEqual(digits.filter((d) => d.font === font).map((d) => d.glyph).join(""), "0123456789:");
    assert.ok(digits.filter((d) => d.font === font).every((d) => d.w === w && d.h === h));
  }
  assert.deepEqual(ITEMS.filter((i) => i.kind === "icon").map((i) => i.team), [0, 0, 1, 1, 2, 2, 3, 3]);
  const beacon = ITEMS.find((i) => i.kind === "object");
  assert.deepEqual([beacon.file, beacon.use, beacon.frames, beacon.frameW, beacon.h, beacon.frameMs], ["escort-beacon.bmp", "map", 20, 64, 64, 100], "square frames, turning");
});

test("pure black is the see-through colour, and only the background is black", () => {
  for (const it of ITEMS) {
    const { pal, px, w, h } = readBmp(Buffer.from(files[it.file]));
    assert.deepEqual(pal[0], [0, 0, 0], it.file);
    const used = new Set(px.flat());
    for (const i of used) if (i) assert.ok(Math.max(...pal[i]) > 0, `${it.file}: palette ${i} is black`);
    assert.ok(used.size > 8, `${it.file}: drawn smooth, in many shades`);
    const corners = [px[0][0], px[0][w - 1], px[h - 1][0], px[h - 1][w - 1]];
    assert.deepEqual(corners, [0, 0, 0, 0], `${it.file}: on black`);
  }
});

test("every frame of a countdown or the beacon holds a drawing, and every glyph a banner needs is drawn", () => {
  for (const it of ITEMS.filter((i) => i.frames)) {
    const { px } = readBmp(Buffer.from(files[it.file]));
    for (let f = 0; f < it.frames; f++) {
      assert.ok(px.some((r) => r.slice(f * it.frameW, (f + 1) * it.frameW).some((v) => v)), `${it.file} frame ${f}`);
    }
  }
  for (const [, words] of BANNERS) for (const ch of words) assert.ok(GLYPH_CHARS.includes(ch), ch);
});

test("an image's address and its LVZ definition", () => {
  const ten = ITEMS.find((i) => i.file === "countdown-10.bmp"), flag = ITEMS.find((i) => i.file === "flag-red.bmp");
  assert.equal(url(ten), `${BASE}countdown-10.bmp`);
  assert.equal(BASE, "/static/gamemode-art/");
  assert.deepEqual(lvzImage(ten), { file: "countdown-10.bmp", cols: 11, rows: 1, time: 1100 });
  assert.deepEqual(lvzImage(flag), { file: "flag-red.bmp", cols: 1, rows: 1, time: 0 });
});

test("the BMP writer: rows padded to four bytes, bottom up, black kept as entry 0", () => {
  const px = new Float64Array(3 * 2 * 3);
  px.set([200, 10, 10], 0); // top left red
  px.set([10, 10, 200], (1 * 3 + 2) * 3); // bottom right blue
  const { w, h, pal, px: idx } = readBmp(encodeBmp({ w: 3, h: 2, px }));
  assert.deepEqual([w, h], [3, 2]);
  assert.deepEqual(pal[idx[0][0]], [200, 10, 10]);
  assert.deepEqual(pal[idx[1][2]], [10, 10, 200]);
  assert.deepEqual([idx[0][1], idx[0][2], idx[1][0], idx[1][1]], [0, 0, 0, 0]);
});
