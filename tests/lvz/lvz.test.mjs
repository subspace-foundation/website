// node --test tests/lvz   (no packages needed; zlib is node's CompressionStream)
// Ported from the Dare zone's tests/js/lvz.test.js. Dare's read the stock match.lvz, which carries the
// classic game's art (ASSET_POLICY.md); these read an .lvz built here, section by section with node's
// own zlib, so the reader is checked against bytes it didn't write. The LVZ Toolkit sample test, which
// ran only where that kit was on disk, is not carried.
import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { Lvz } from "../../static/lvz/lvz.js";

const enc = new TextEncoder();
const u32 = (v) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, v, true); return b; };
const cat = (...parts) => { const n = parts.reduce((s, p) => s + p.length, 0), out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

/** A 24-bit BMP of w x h, every pixel rgb. */
function bmp(w, h, [r, g, b]) {
  const stride = (w * 3 + 3) & ~3, out = new Uint8Array(54 + stride * h), dv = new DataView(out.buffer);
  out[0] = 0x42; out[1] = 0x4d; dv.setUint32(2, out.length, true); dv.setUint32(10, 54, true);
  dv.setUint32(14, 40, true); dv.setInt32(18, w, true); dv.setInt32(22, h, true); dv.setUint16(26, 1, true); dv.setUint16(28, 24, true);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set([b, g, r], 54 + y * stride + x * 3);
  return out;
}
/** One section: "CONT", unpacked size, file time, packed size, a NUL-ended name, zlib data. */
const section = (name, time, data) => { const z = new Uint8Array(deflateSync(data)); return cat(enc.encode("CONT"), u32(data.length), u32(time), u32(z.length), enc.encode(name), new Uint8Array([0]), z); };

// The object section: four objects, three images. The first object's ten bytes are those of the
// first object in Dare's stock-file test, with its image byte 0x8a made 0x01 (this file has 3 images).
const FIRST = [0x90, 0x1f, 0x02, 0xf1, 0x00, 0x00, 0x01, 0x02, 0x00, 0x50];
function objectSection() {
  const objs = [FIRST];
  const o = (idw, xw, yw, image, layer, tw) => [idw & 255, idw >> 8, xw & 255, xw >> 8, yw & 255, yw >> 8, image, layer, tw & 255, tw >> 8];
  objs.push(o((7 << 1) | 1, 8000, 9000, 2, 0, 0)); // a map object at 8000, 9000
  objs.push(o(12 << 1, (40 << 4) | 1, ((-20 & 0xfff) << 4) | 1, 0, 6, (1 << 12) | 30)); // screen C+40, C-20; enter zone, 3 s
  objs.push(o(2500 << 1, 0, 0, 1, 7, 5 << 12)); // a game mode's object
  const img = (cols, rows, time, file) => cat(new Uint8Array([cols, 0, rows, 0, time & 255, time >> 8]), enc.encode(file), new Uint8Array([0]));
  return cat(enc.encode("CLV2"), u32(objs.length), u32(3), new Uint8Array(objs.flat()),
    img(1, 1, 0, "dot.bmp"), img(13, 1, 1300, "numbers.bmp"), img(2, 2, 100, "spin.bmp"));
}
const FILES = [["dot.bmp", bmp(2, 2, [255, 0, 0])], ["numbers.bmp", bmp(26, 4, [0, 200, 0])], ["spin.bmp", bmp(8, 8, [10, 20, 30])]];
const sample = cat(enc.encode("CONT"), u32(FILES.length + 1),
  ...FILES.map(([n, d], i) => section(n, 0x5f000000 + i, d)), section("", 0, objectSection()));

test("reads an .lvz: files, a CLV2 object section, images", async () => {
  const lvz = await Lvz.read(sample);
  assert.equal(lvz.version, "CLV2");
  assert.equal(lvz.files.length, 3);
  assert.equal(lvz.objects.length, 4);
  assert.equal(lvz.images.length, 3);
  assert.deepEqual(lvz.warnings, []);
  assert.equal(lvz.files[0].name, "dot.bmp");
  const data = await Lvz.fileData(lvz.files[0]);
  assert.equal(data.length, 54 + 8 * 2);
  assert.equal(data[0], 0x42);
  const nums = lvz.images.find((i) => i.file === "numbers.bmp");
  assert.deepEqual([nums.cols, nums.rows, nums.time], [13, 1, 1300]);
  // first object: 10 bytes 90 1f 02 f1 00 00 01 02 00 50
  const o = lvz.objects[0];
  assert.equal(o.map, false);
  assert.equal(o.id, 0x1f90 >> 1);
  assert.equal(o.xRef, 2); assert.equal(o.x, -240); // 0xf102: ref B, offset 0xf10 = -240
  assert.equal(o.yRef, 0); assert.equal(o.y, 0);
  assert.equal(o.image, 1); assert.equal(o.layer, 2);
  assert.equal(o.mode, 5); assert.equal(o.time, 0);
  const s = lvz.objects[2];
  assert.deepEqual([s.xRef, s.x, s.yRef, s.y, s.mode, s.time, s.layer], [1, 40, 1, -20, 1, 30, 6]);
  const m = lvz.objects[1];
  assert.deepEqual([m.map, m.id, m.x, m.y, m.image], [true, 7, 8000, 9000, 2]);
});

test("an .lvz read and written unchanged is byte for byte the same", async () => {
  const lvz = await Lvz.read(sample);
  assert.deepEqual(await Lvz.write(lvz), sample);
  // even after its files were looked at
  for (const f of lvz.files) await Lvz.fileData(f);
  assert.deepEqual(await Lvz.write(lvz), sample);
});

test("object sections re-serialise to the same bytes", async () => {
  const sec = Lvz.sections(sample).find((s) => s.name === "" && s.time === 0);
  const data = new Uint8Array(await new Response(new Blob([sec.packed]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  const parsed = Lvz.parseObjects(data);
  assert.deepEqual(Lvz.objectBytes(parsed), data);
});

test("edits survive a write and read; untouched files keep their bytes", async () => {
  const lvz = await Lvz.read(sample);
  lvz.objects[0].x = -100; lvz.objects[0].xRef = 1; lvz.objects[0].time = 55; lvz.objects[0].mode = 2;
  lvz.objects.push(Lvz.newObject({ map: true, id: 9, x: 8000, y: 9000, image: 2, layer: 0 }));
  Lvz.putFile(lvz, "new.bmp", new Uint8Array([0x42, 0x4d, 1, 2, 3]));
  Lvz.putFile(lvz, "DOT.BMP", new Uint8Array([9, 9])); // replaces dot.bmp (any case)
  const written = await Lvz.write(lvz), back = await Lvz.read(written);
  assert.equal(back.files.length, 4);
  assert.deepEqual(await Lvz.fileData(back.files[0]), new Uint8Array([9, 9]));
  assert.deepEqual(await Lvz.fileData(back.files.at(-1)), new Uint8Array([0x42, 0x4d, 1, 2, 3]));
  assert.deepEqual(await Lvz.fileData(back.files[1]), FILES[1][1]);
  // an untouched file's section is the same packed bytes
  const before = Lvz.sections(sample).find((s) => s.name === "numbers.bmp"), after = Lvz.sections(written).find((s) => s.name === "numbers.bmp");
  assert.deepEqual(after.packed, before.packed);
  const o = back.objects[0];
  assert.deepEqual([o.xRef, o.x, o.time, o.mode], [1, -100, 55, 2]);
  const m = back.objects.at(-1);
  assert.deepEqual([m.map, m.id, m.x, m.y, m.image, m.layer], [true, 9, 8000, 9000, 2, 0]);
});

test("values outside the format's ranges are clamped, not wrapped", () => {
  const lvz = Lvz.blank();
  lvz.images.push({ file: "a.png", cols: 1, rows: 1, time: 100 });
  lvz.objects.push(Lvz.newObject({ map: false, x: 5000, y: -5000, time: 99999, id: 40000 }));
  const back = Lvz.parseObjects(Lvz.objectBytes(lvz));
  assert.deepEqual([back.objects[0].x, back.objects[0].y, back.objects[0].time], [2047, -2048, 4095]);
  assert.equal(back.objects[0].id, 40000 & 0x7fff);
});

test("CLV1 screen words are read the way Continuum places them, and saved as CLV2", async () => {
  // Trench Wars' entermsg.lvz banner (oss-core's measured case): x word 0x4CF4, y word 0x0064
  const d = new Uint8Array(12 + 10 + 7 + 12), dv = new DataView(d.buffer);
  d.set(enc.encode("CLV1"), 0); dv.setUint32(4, 1, true); dv.setUint32(8, 1, true);
  dv.setUint16(12, 0, true); dv.setUint16(14, 0x4cf4, true); dv.setUint16(16, 0x0064, true); d[18] = 0; d[19] = 6;
  dv.setUint16(20, (2 << 12) | 90, true);
  dv.setInt16(22, 1, true); dv.setInt16(24, 1, true); dv.setInt16(26, 0, true); d.set(enc.encode("entermsg.jpg"), 28);
  const sec = Lvz.parseObjects(d), o = sec.objects[0];
  assert.equal(sec.version, "CLV1");
  // centred 960 box: bottom-right corner = centre + 480; offset -780 -> centre - 300
  assert.deepEqual([o.xRef, o.x, o.yRef, o.y], [1, -300, 0, 100]);
  assert.equal(1888 / 2 + o.x, 644); // where Continuum drew it at 1888 wide
  assert.deepEqual([o.mode, o.time, o.layer], [2, 90, 6]);
  const again = Lvz.parseObjects(Lvz.objectBytes({ version: "CLV1", objects: sec.objects, images: sec.images }));
  assert.equal(again.version, "CLV2");
  assert.deepEqual([again.objects[0].xRef, again.objects[0].x], [1, -300]);
  // bottom-right and top-left words
  dv.setUint16(14, 0xfff6, true); dv.setUint16(16, 0x0010, true);
  const b = Lvz.parseObjects(d).objects[0];
  assert.deepEqual([b.xRef, b.x, b.yRef, b.y], [2, -10, 0, 16]);
  // a CLV1 section with only map objects stays CLV1
  const maps = { version: "CLV1", images: [], objects: [Lvz.newObject({ x: 6752, y: 3728 })] };
  assert.equal(Lvz.parseObjects(Lvz.objectBytes(maps)).version, "CLV1");
});

test("damaged files are refused with a message", async () => {
  await assert.rejects(Lvz.read(new Uint8Array([1, 2, 3])), /not an .lvz/);
  await assert.rejects(Lvz.read(sample.slice(0, 60)), /section/);
  assert.throws(() => Lvz.parseObjects(enc.encode("CLV9\0\0\0\0\0\0\0\0")), /unknown object section/);
  assert.throws(() => Lvz.parseObjects(enc.encode("CLV2\x05\0\0\0\0\0\0\0")), /object count/);
});

test("images: removing one drops its objects and renumbers the rest", () => {
  const lvz = Lvz.blank();
  lvz.images.push({ file: "a" }, { file: "b" }, { file: "c" });
  lvz.objects.push(Lvz.newObject({ image: 0 }), Lvz.newObject({ image: 1 }), Lvz.newObject({ image: 2 }));
  Lvz.removeImage(lvz, 1);
  assert.deepEqual(lvz.images.map((i) => i.file), ["a", "c"]);
  assert.deepEqual(lvz.objects.map((o) => o.image), [0, 1]);
});

test(".ini projects: read, write and read again", () => {
  const ini = [
    "; test", "OutFile=t.lvz", "File=a.bmp", "File=gone.wa2", "", "[objectimages]", "IMAGE0=a.bmp", "IMAGE5=anim.bmp,4,2,200",
    "[mapobjects]", "8192,8192,IMAGE5,AfterTiles,ServerControlled,500,1", "0,0,IMAGE0,BelowAll",
    "[screenobjects]", "C-146,29,IMAGE0,AfterChat,EnterZone,3000", "r-23,b10,IMAGE5,TopMost,EnterArena,0,12",
  ].join("\r\n");
  const { lvz, outFile, missing, errors } = Lvz.fromIni(ini, new Map([["a.bmp", new Uint8Array([1])]]));
  assert.deepEqual(errors, []);
  assert.equal(outFile, "t.lvz");
  assert.deepEqual(missing, ["gone.wa2"]);
  assert.deepEqual(lvz.files.map((f) => f.name), ["a.bmp"]);
  assert.deepEqual(lvz.images, [{ file: "a.bmp", cols: 1, rows: 1, time: 100 }, { file: "anim.bmp", cols: 4, rows: 2, time: 200 }]);
  const [m1, m2, s1, s2] = lvz.objects;
  assert.deepEqual([m1.map, m1.x, m1.y, m1.image, m1.layer, m1.mode, m1.time, m1.id], [true, 8192, 8192, 1, 2, 5, 50, 1]);
  assert.deepEqual([m2.layer, m2.mode, m2.time, m2.id], [0, 0, 0, 0]);
  assert.deepEqual([s1.map, s1.xRef, s1.x, s1.yRef, s1.y, s1.mode, s1.time], [false, 1, -146, 0, 29, 1, 300]);
  assert.deepEqual([s2.xRef, s2.x, s2.yRef, s2.y, s2.id], [8, -23, 2, 10, 12]);
  const text = Lvz.toIni(lvz, "t.lvz");
  const again = Lvz.fromIni(text, new Map([["a.bmp", new Uint8Array([1])]]));
  assert.deepEqual(again.errors, []);
  assert.deepEqual(again.lvz.objects, lvz.objects);
  assert.deepEqual(again.lvz.images, lvz.images);
  assert.match(text, /^C-146,29,IMAGE0,AfterChat,EnterZone,3000,0\r$/m);
});

test(".ini mistakes are reported with their line", () => {
  const { errors } = Lvz.fromIni("[objectimages]\nIMAGE0=a.bmp\n[mapobjects]\n1,2,IMAGE9\nC5,2,IMAGE0\n1,2,IMAGE0,Sideways\n0,0,IMAGE0,TopMost,Kill,90000\n[nope]\nx=1\n");
  assert.match(errors.join("\n"), /line 4: IMAGE9 isn't in/);
  assert.match(errors.join("\n"), /line 5: map objects take plain/);
  assert.match(errors.join("\n"), /line 6: unknown layer Sideways/);
  assert.match(errors.join("\n"), /line 7: display time 90000/);
  assert.match(errors.join("\n"), /line 9: unknown section \[nope\]/);
});

test("an .ini with its images and a missing one; the .lvz built from it reads back", async () => {
  // In place of the LVZ Toolkit sample: a project naming files that come with it and one that doesn't.
  const files = new Map(FILES.map(([n, d]) => [n, d]));
  const ini = ["OutFile=demo.lvz", "File=dot.bmp", "File=numbers.bmp", "File=spin.bmp", "File=tune.wa2",
    "[objectimages]", "IMAGE0=dot.bmp", "IMAGE1=numbers.bmp,13,1,1300", "IMAGE2=spin.bmp,2,2,100",
    "[screenobjects]", "C40,C-20,IMAGE0,AfterChat,EnterZone,30,12", "B-240,0,IMAGE1,AfterTiles,ServerControlled,0,4040",
    "[mapobjects]", "8000,9000,IMAGE2,BelowAll,ShowAlways,0,7"].join("\n");
  const { lvz, errors, missing } = Lvz.fromIni(ini, files);
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, ["tune.wa2"]);
  assert.equal(lvz.files.length, 3);
  assert.equal(lvz.images.length, 3);
  const back = await Lvz.read(await Lvz.write(lvz));
  assert.deepEqual(back.images, lvz.images);
  assert.deepEqual(back.objects.map((o) => [o.map, o.xRef, o.x, o.yRef, o.y, o.image, o.id]),
    lvz.objects.map((o) => [o.map, o.xRef, o.x, o.yRef, o.y, o.image, o.id]));
  const bm = Lvz.decodeBmp(files.get("numbers.bmp"));
  assert.deepEqual([bm.width, bm.height], [26, 4]);
});

test("BMP images: palette and 24-bit, black is see-through", () => {
  const w = 2, h = 1, b = new Uint8Array(54 + 8), dv = new DataView(b.buffer);
  b[0] = 0x42; b[1] = 0x4d; dv.setUint32(10, 54, true); dv.setUint32(14, 40, true); dv.setInt32(18, w, true); dv.setInt32(22, h, true); dv.setUint16(28, 24, true);
  b.set([0, 0, 0, 10, 20, 30], 54); // black, then rgb(30,20,10)
  const im = Lvz.decodeBmp(b);
  assert.deepEqual([...im.rgba], [0, 0, 0, 0, 30, 20, 10, 255]);
  assert.throws(() => Lvz.decodeBmp(new Uint8Array(10)), /not a BMP/);
});

test("safe names for files inside an .lvz", () => {
  assert.equal(Lvz.safeName("C:\\pics\\my logo (1).png"), "my_logo_1_.png");
  assert.equal(Lvz.safeName("../../etc/passwd"), "passwd");
  assert.equal(Lvz.safeName("..."), "image.png");
});

test("ids 2000-2999 are kept for game modes: new objects never get one", () => {
  const lvz = Lvz.blank();
  assert.equal(Lvz.nextId(lvz), 1);
  lvz.objects.push(Lvz.newObject({ id: 5 }), Lvz.newObject({ id: 2500 }));
  assert.equal(Lvz.nextId(lvz), 6); // the game mode's 2500 doesn't count
  lvz.objects.push(Lvz.newObject({ id: 1999 }));
  assert.equal(Lvz.nextId(lvz), 3000);
  assert.ok(Lvz.isReserved(2000) && Lvz.isReserved(2999) && !Lvz.isReserved(1999) && !Lvz.isReserved(3000));
  lvz.objects.push(Lvz.newObject({ id: 32767 }));
  assert.equal(Lvz.nextId(lvz), 1); // full at the top: the lowest free id outside the range
});

test("keyedBmp makes a picture LVZ-ready like the stock art: see-through to pure black, dark tones lifted off black", () => {
  // 3 x 2: see-through, a black hull pixel, white / half see-through, mid grey, red
  const px = [[0, 0, 0, 0], [0, 0, 0, 255], [255, 255, 255, 255], [200, 200, 200, 100], [128, 128, 128, 255], [255, 0, 0, 255]];
  const rgba = new Uint8ClampedArray(px.flat());
  const out = Lvz.keyedBmp(rgba, 3, 2);
  assert.equal(out.length, 54 + 12 * 2); // 9 bytes a row padded to 12
  const back = Lvz.decodeBmp(out);
  assert.equal(back.width, 3); assert.equal(back.height, 2);
  const at = (i) => Array.from(back.rgba.slice(i * 4, i * 4 + 4));
  assert.deepEqual(at(0), [0, 0, 0, 0]);          // see-through stays see-through
  assert.deepEqual(at(1), [10, 10, 10, 255]);     // a black hull is lifted, so LVZ draws it
  assert.deepEqual(at(2), [255, 255, 255, 255]);
  assert.deepEqual(at(3), [0, 0, 0, 0]);          // under half: see-through
  assert.deepEqual(at(4), [133, 133, 133, 255]);
  assert.deepEqual(at(5), [255, 10, 10, 255]);
  for (let i = 0; i < 6; i++) if (at(i)[3]) assert.ok(at(i)[0] | at(i)[1] | at(i)[2], `pixel ${i} must not be pure black`);
});

// ---- limits: a small file must not be able to take the tab's memory (website#457 review) ----------

test("a zlib bomb is refused: unpacking stops at the section's declared size", async () => {
  const bomb = new Uint8Array(deflateSync(new Uint8Array(64 * 1024 * 1024))); // 64 MB of zeros, packed small
  assert.ok(bomb.length < 128 * 1024);
  // as the object section: reading refuses it
  const asObjects = cat(enc.encode("CONT"), u32(1), enc.encode("CONT"), u32(1000), u32(0), u32(bomb.length), new Uint8Array([0]), bomb);
  await assert.rejects(Lvz.read(asObjects), /couldn't be unpacked/);
  // as a file (an image): reading is lazy, and the file's bytes are refused when asked for
  const asFile = cat(enc.encode("CONT"), u32(1), enc.encode("CONT"), u32(1000), u32(1), u32(bomb.length), enc.encode("big.bmp"), new Uint8Array([0]), bomb);
  const lvz = await Lvz.read(asFile);
  await assert.rejects(Lvz.fileData(lvz.files[0]), /big\.bmp couldn't be unpacked/);
  // a stream one byte longer than it says is refused too; the exact size is taken
  const z = (n) => new Uint8Array(deflateSync(new Uint8Array(n).fill(7)));
  const one = (decl, data) => cat(enc.encode("CONT"), u32(1), enc.encode("CONT"), u32(decl), u32(1), u32(data.length), enc.encode("a.bin"), new Uint8Array([0]), data);
  await assert.rejects(Lvz.fileData((await Lvz.read(one(99, z(100)))).files[0]), /couldn't be unpacked/);
  assert.equal((await Lvz.fileData((await Lvz.read(one(100, z(100)))).files[0])).length, 100);
});

test("the sections' declared sizes may not come to more than 64 MB, and one section not more than 16 MB", async () => {
  const sec = (size) => cat(enc.encode("CONT"), u32(size), u32(1), u32(1), enc.encode("f"), new Uint8Array([0]), new Uint8Array([0]));
  const many = (n, size) => cat(enc.encode("CONT"), u32(n), ...Array.from({ length: n }, () => sec(size)));
  assert.equal(Lvz.MAX_TOTAL_BYTES, 64 * 1024 * 1024);
  assert.equal(Lvz.sections(many(4, 16 * 1024 * 1024)).length, 4); // exactly 64 MB: taken
  assert.throws(() => Lvz.sections(many(5, 16 * 1024 * 1024)), /64 MB/);
  assert.throws(() => Lvz.sections(many(1, 16 * 1024 * 1024 + 1)), /sizes are wrong/);
});

test("an .lvz over 16 MB is refused before its sections are read", async () => {
  assert.equal(Lvz.MAX_INPUT_BYTES, 16 * 1024 * 1024);
  const big = new Uint8Array(Lvz.MAX_INPUT_BYTES + 1);
  big.set(enc.encode("CONT"), 0);
  await assert.rejects(Lvz.read(big), /16 MB or smaller/);
});

test("huge object and image counts are refused, not looped over", () => {
  const head = (nObj, nImg) => cat(enc.encode("CLV2"), u32(nObj), u32(nImg), new Uint8Array(20));
  assert.throws(() => Lvz.parseObjects(head(0xffffffff, 0)), /object count/);
  assert.throws(() => Lvz.parseObjects(head(0, 0xffffffff)), /image count/);
  assert.throws(() => Lvz.parseObjects(head(2, 1)), /image count/); // 2 objects fill the 20 bytes; no room for an image
  assert.equal(Lvz.parseObjects(head(2, 0)).objects.length, 2);
});

test("a BMP header can't claim more pixels than it may decode to", () => {
  const hdr = (w, h) => { const b = new Uint8Array(54), dv = new DataView(b.buffer); b[0] = 0x42; b[1] = 0x4d; dv.setUint32(10, 54, true); dv.setUint32(14, 40, true); dv.setInt32(18, w, true); dv.setInt32(22, h, true); dv.setUint16(28, 24, true); return b; };
  assert.throws(() => Lvz.decodeBmp(hdr(8192, 8192)), /bad BMP size/); // 54 bytes claiming 268 MB of pixels
  assert.throws(() => Lvz.decodeBmp(hdr(4097, 4096)), /bad BMP size/);
  assert.equal(Lvz.decodeBmp(hdr(64, 64)).width, 64);
});

test("the bomb is never expanded whole: reading stops a chunk or so past the declared size", async () => {
  // Counts what the decompressor hands on. Reading the whole output first (as Response.arrayBuffer
  // did) would count all 64 MB before the size could be compared.
  const Real = globalThis.DecompressionStream;
  let seen = 0;
  globalThis.DecompressionStream = class {
    constructor(f) {
      const d = new Real(f);
      this.writable = d.writable;
      this.readable = d.readable.pipeThrough(new TransformStream({ transform(c, ctl) { seen += c.length; ctl.enqueue(c); } }));
    }
  };
  try {
    const bomb = new Uint8Array(deflateSync(new Uint8Array(64 * 1024 * 1024)));
    const asFile = cat(enc.encode("CONT"), u32(1), enc.encode("CONT"), u32(1000), u32(1), u32(bomb.length), enc.encode("big.bmp"), new Uint8Array([0]), bomb);
    await assert.rejects(Lvz.fileData((await Lvz.read(asFile)).files[0]), /couldn't be unpacked/);
    assert.ok(seen > 1000 && seen < 4 * 1024 * 1024, `unpacked ${seen} bytes`);
  } finally { globalThis.DecompressionStream = Real; }
});
