// A ship skin's pixels (static/create/skin-art.js): turning the art into the 40-frame sheet and the
// roll image, the skin rules on every frame, recolouring, fitting a picture, the PNG writer and
// reader, and the art as design data. Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { crc32 } from "../../static/create/zip.js";
import { skinProblem } from "../../static/create/ships.js";
import {
  ART, ROLL_STEPS, blank, turned, sheetOf, frameOf, banked, rollOf, rollBlock, rollWords, rollProblem, outsideCircle,
  artColours, pickedCount, recoloured, fitPicture, filled, hex, fromHex, encodePng, decodePng, artRows, artFromRows,
} from "../../static/create/skin-art.js";
import { png } from "./png.mjs";

const at = (img, x, y) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
const solid = (img) => { let n = 0; for (let i = 3; i < img.data.length; i += 4) if (img.data[i] >= 128) n++; return n; };
const same = (a, b) => a.width === b.width && a.height === b.height && a.data.every((v, i) => v === b.data[i]);

// A ship of the page's own drawing: a hull and wings, red on the left half and blue on the right.
function hull() {
  const art = blank();
  for (let y = 0; y < ART; y++)
    for (let x = 0; x < ART; x++) {
      const dx = x + 0.5 - 18, dy = y + 0.5 - 18;
      if ((dx / 6) ** 2 + (dy / 14) ** 2 <= 1 || (Math.abs(dy - 6) < 3 && Math.abs(dx) < 14))
        art.data.set(x < 18 ? [200, 40, 40, 255] : [40, 40, 200, 255], (y * ART + x) * 4);
    }
  return art;
}

test("the sheet is the art turned 9 degrees further clockwise in each frame, frame 0 the art itself", () => {
  const art = hull();
  const sheet = sheetOf(art);
  assert.equal(sheet.width, 360);
  assert.equal(sheet.height, 144);
  assert.ok(same(frameOf(sheet, 0), art), "frame 0 is the art");
  // Frame 10 is a quarter turn clockwise: the nose (top middle) points right, exactly.
  assert.ok(same(frameOf(sheet, 10), turned(art, 90)));
  assert.deepEqual(at(art, 17, 5), at(frameOf(sheet, 10), 30, 17), "the nose at the top goes to the right");
  assert.deepEqual(at(frameOf(sheet, 20), 35 - 17, 35 - 5), at(art, 17, 5), "a half turn");
  // Frame n sits at column n mod 10, row n div 10.
  assert.ok(same(frameOf(sheet, 23), turned(art, 23 * 9)));
  assert.equal(skinProblem(sheet), null, "a whole hull passes the skin rules");
});

test("a bank squashes the art across its wings and shades the low wing darker", () => {
  const art = hull();
  const left = banked(art, -5), right = banked(art, 5);
  // cos 45° of the wing's span: the wing tips come in towards the middle.
  const span = (img) => { let lo = ART, hi = -1; for (let x = 0; x < ART; x++) if (img.data[((24 * ART) + x) * 4 + 3] >= 128) { lo = Math.min(lo, x); hi = Math.max(hi, x); } return hi - lo + 1; };
  assert.equal(span(art), 28);
  assert.ok(span(left) <= Math.ceil(28 * Math.cos(Math.PI / 4)) + 1 && span(left) >= Math.floor(28 * Math.cos(Math.PI / 4)) - 1);
  // Rolled left, the left wing (red) goes down, darker; the right one (blue) lighter.
  const red = at(left, 13, 24), blue = at(left, 22, 24);
  assert.ok(red[0] < 200 && red[3] === 255, `the low wing is darker: ${red}`);
  assert.ok(blue[2] >= 200, `the high wing isn't darker: ${blue}`);
  // Rolled right, the other way round.
  assert.ok(at(right, 22, 24)[2] < 200 && at(right, 13, 24)[0] >= 200);
  assert.ok(same(banked(art, 0), art), "level is the art");
});

test("the roll image holds the 10 banks top to bottom, left 45° first, each laid out as the sheet", () => {
  const art = hull();
  const roll = rollOf(art);
  assert.equal(roll.width, 360);
  assert.equal(roll.height, 1440);
  assert.deepEqual(ROLL_STEPS, [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5]);
  // The spec's block numbers: r + 5 when negative, r + 4 when positive.
  assert.deepEqual([-5, -1, 1, 5].map(rollBlock), [0, 4, 5, 9]);
  assert.deepEqual([0, 4, 5, 9].map(rollWords), ["left 45°", "left 9°", "right 9°", "right 45°"]);
  assert.ok(same(frameOf(roll, 0, rollBlock(-5)), banked(art, -5)), "block 0, heading 0: rolled left 45°");
  assert.ok(same(frameOf(roll, 7, rollBlock(2)), turned(banked(art, 2), 63)), "heading 7 rolled right 18°");
  assert.equal(rollProblem(roll), null, "all 400 frames pass");
});

test("the roll checks name each frame that breaks the skin rules, and the first one's reason", () => {
  // A thin ship passes level (it's wide) but not squashed: banked at 45° it falls under 200 pixels.
  const art = blank();
  for (let y = 4; y < 32; y++) for (let x = 7; x < 29; x++) if (y < 14 || Math.abs(x - 18) < 3) art.data.set([255, 255, 255, 255], (y * ART + x) * 4);
  assert.ok(solid(art) >= 200);
  assert.equal(skinProblem(sheetOf(art)), null);
  const p = rollProblem(rollOf(art));
  assert.ok(p && p.bad.length > 0 && p.bad.length < 400, `some frames fail: ${p?.bad.length}`);
  const blocks = new Set(p.bad.map((b) => b.block));
  assert.ok(blocks.has(0) && blocks.has(9), "the steepest banks fail");
  assert.ok(!blocks.has(4) && !blocks.has(5), "the gentlest (9°) pass");
  assert.match(p.message, /^Frame \d+ rolled (left|right) \d+°(?: has \d+ solid pixels; a skin needs at least 200 in every frame|'s ship is [\d.]+ pixels off centre; a skin's must be within 5)\.$/);
  assert.match(rollProblem(blank(360, 144)).message, /is 360×1440: 10 blocks of 40 frames of 36×36\. This one is 360×144\./);
});

test("the art's pixels beyond the circle it turns in are counted", () => {
  const art = blank();
  art.data.set([9, 9, 9, 255], 0); // the corner
  art.data.set([9, 9, 9, 255], (18 * ART + 18) * 4); // the middle
  art.data.set([9, 9, 9, 100], (ART - 1) * 4); // another corner, not solid
  assert.equal(outsideCircle(art), 1);
});

test("the art's colours, most used first, near ones counted together; a part picked by colour", () => {
  const art = blank();
  for (let i = 0; i < 30; i++) art.data.set([200, 40, 40, 255], i * 4);
  for (let i = 30; i < 40; i++) art.data.set([210, 45, 40, 255], i * 4);
  for (let i = 40; i < 90; i++) art.data.set([40, 40, 200, 255], i * 4);
  art.data.set([0, 255, 0, 60], 95 * 4); // not solid: not a colour of the art
  assert.deepEqual(artColours(art), [{ colour: "#2828c8", count: 50 }, { colour: "#c82828", count: 40 }]);
  assert.deepEqual(artColours(art, { tolerance: 0 }).map((c) => c.colour), ["#2828c8", "#c82828", "#d22d28"]);
  assert.equal(pickedCount(art, "#c82828", 24), 40);
  assert.equal(pickedCount(art, "#c82828", 0), 30);
  assert.equal(hex([1, 2, 255]), "#0102ff");
  assert.deepEqual(fromHex("#0102FF"), [1, 2, 255]);
  assert.equal(fromHex("red"), null);
});

test("recolouring a part makes it the new colour with its shading kept, and leaves the rest", () => {
  const art = blank();
  art.data.set([200, 40, 40, 255], 0); // the part's colour
  art.data.set([100, 20, 20, 255], 4); // its shadow: half as light
  art.data.set([40, 40, 200, 255], 8); // another part
  art.data.set([200, 40, 40, 90], 12); // the part's colour, half clear: recoloured, alpha kept
  const out = recoloured(art, "#c82828", "#00c800", 120);
  assert.deepEqual(at(out, 0, 0), [0, 200, 0, 255]);
  const shadow = at(out, 1, 0);
  assert.ok(shadow[0] === 0 && shadow[2] === 0 && Math.abs(shadow[1] - 100) <= 1 && shadow[3] === 255, `${shadow}`);
  assert.deepEqual(at(out, 2, 0), [40, 40, 200, 255], "another colour isn't touched");
  assert.deepEqual(at(out, 3, 0), [0, 200, 0, 90]);
  assert.deepEqual(at(recoloured(art, "#c82828", "#00c800", 0), 1, 0), [100, 20, 20, 255], "out of tolerance, kept");
  assert.deepEqual(at(art, 0, 0), [200, 40, 40, 255], "the art itself is left as it was");
});

test("a picture is centred on its solid part and fitted inside the circle; pure black is clear when it has no alpha", () => {
  const pic = blank(200, 100);
  for (let y = 20; y < 80; y++) for (let x = 120; x < 140; x++) pic.data.set([255, 255, 0, 255], (y * 200 + x) * 4);
  const { art, scale } = fitPicture(pic);
  assert.ok(scale > 0.5 && scale < 0.6, `a 20×60 block in a 36 circle: ${scale}`);
  assert.equal(outsideCircle(art), 0, "nothing is cut off as it turns");
  let sx = 0, sy = 0, n = 0;
  for (let y = 0; y < ART; y++) for (let x = 0; x < ART; x++) if (art.data[(y * ART + x) * 4 + 3] >= 128) { n++; sx += x + 0.5; sy += y + 0.5; }
  assert.ok(Math.abs(sx / n - 18) < 0.6 && Math.abs(sy / n - 18) < 0.6, "centred");
  assert.ok(n > 300);
  // No alpha at all: the black background is clear, as the game draws it.
  const opaque = blank(40, 40);
  for (let i = 0; i < opaque.data.length; i += 4) opaque.data.set([0, 0, 0, 255], i);
  for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) opaque.data.set([255, 255, 255, 255], (y * 40 + x) * 4);
  const fitted = fitPicture(opaque);
  assert.equal(at(fitted.art, 0, 0)[3], 0);
  assert.deepEqual(at(fitted.art, 18, 18), [255, 255, 255, 255]);
  assert.match(fitPicture(blank(10, 10)).problem, /nothing solid in it/);
});

test("fill floods the pixels of one colour touching the one picked", () => {
  const art = blank();
  for (let x = 0; x < ART; x++) art.data.set([255, 255, 255, 255], (10 * ART + x) * 4); // a wall across
  const out = filled(art, 0, 0, [255, 0, 0, 255]);
  assert.deepEqual(at(out, 35, 9), [255, 0, 0, 255], "the clear part above the wall");
  assert.deepEqual(at(out, 0, 11)[3], 0, "below the wall isn't reached");
  assert.deepEqual(at(out, 5, 10), [255, 255, 255, 255]);
  assert.ok(same(filled(out, 0, 0, [255, 0, 0, 255]), out), "filling with the same colour changes nothing");
});

test("PNG: what the page writes reads back exactly, and so do the other filters of RGB and RGBA PNGs", async () => {
  const sheet = sheetOf(hull());
  const bytes = await encodePng(sheet);
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(same(await decodePng(bytes), sheet));
  // The fixture writer's PNG (filter 0).
  const fixture = png(5, 3, (x, y) => [x * 40, y * 80, 7, 255 - x]);
  const read = await decodePng(fixture);
  assert.deepEqual(at(read, 4, 2), [160, 160, 7, 251]);
  // Each row a different filter, 1 to 4, as other tools write them; and an RGB one.
  const w = 4, h = 4, bpp = 4;
  const pixels = Array.from({ length: h }, (_, y) => Array.from({ length: w * bpp }, (_, i) => (y * 37 + i * 11) & 255));
  const filteredRow = (y, f) => pixels[y].map((v, x) => {
    const a = x >= bpp ? pixels[y][x - bpp] : 0, b = y ? pixels[y - 1][x] : 0, c = x >= bpp && y ? pixels[y - 1][x - bpp] : 0;
    const p = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : (() => { const e = a + b - c, pa = Math.abs(e - a), pb = Math.abs(e - b), pc = Math.abs(e - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; })();
    return (v - p) & 255;
  });
  const raw = Uint8Array.from([1, 2, 3, 4].flatMap((f, y) => [f, ...filteredRow(y, f)]));
  const chunk = (type, body) => {
    const out = new Uint8Array(12 + body.length), v = new DataView(out.buffer);
    v.setUint32(0, body.length); out.set(new TextEncoder().encode(type), 4); out.set(body, 8);
    v.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
    return out;
  };
  const ihdr = (type) => { const b = new Uint8Array(13), v = new DataView(b.buffer); v.setUint32(0, w); v.setUint32(4, h); b.set([8, type, 0, 0, 0], 8); return b; };
  const file = (type, data) => Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...chunk("IHDR", ihdr(type)), ...chunk("IDAT", deflateSync(data)), ...chunk("IEND", new Uint8Array())]);
  const img = await decodePng(file(6, raw));
  for (let y = 0; y < h; y++) assert.deepEqual([...img.data.subarray(y * w * 4, (y + 1) * w * 4)], pixels[y], `row ${y}, filter ${y + 1}`);
  const rgb = await decodePng(file(2, Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2])));
  assert.deepEqual(at(rgb, 1, 0), [4, 5, 6, 255]);
  // Kinds it leaves to the browser: a palette PNG, and not a PNG at all.
  assert.equal(await decodePng(file(3, new Uint8Array(20))), null);
  assert.equal(await decodePng(new Uint8Array([1, 2, 3])), null);
});

test("the art as design data: 36 rows of base64, read back exactly; anything else isn't art", () => {
  const art = hull();
  const rows = artRows(art);
  assert.equal(rows.length, 36);
  assert.ok(rows.every((r) => r.length === 192 && /^[A-Za-z0-9+/]+=*$/.test(r)));
  assert.ok(same(artFromRows(rows), art));
  assert.equal(artFromRows(rows.slice(1)), null);
  assert.equal(artFromRows([...rows.slice(1), "AAAA"]), null, "a row of the wrong length");
  assert.equal(artFromRows([...rows.slice(1), "!!"]), null, "not base64");
  assert.equal(artFromRows("rows"), null);
});
