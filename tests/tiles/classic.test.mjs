// Node tests for the Classic community tilesets' build tool (tools/classic_tilesets.mjs), on a tiny
// synthetic classic sheet made here: the real sheets are kept outside this repository.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as T from "../../static/tiles/tilegen.js";
import { Bmp } from "../../static/map/tiles.js";
import * as C from "../../tools/classic_tilesets.mjs";
import { CLASSIC, POLICY, readIndex, classicBuilt, shortCredit, sourceLine, readLegacy } from "../../static/tiles/classic.js";
import { writeFixture } from "./classic-fixture.mjs";
import { artHash } from "../../static/map/tilesets.js";

const { n: N, e: E, s: S, w: W } = T.B, TS = T.TS;

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "classic-")), { bmp, noise, spec } = writeFixture(dir);
  return { dir, bmp, noise, spec, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const tileOfSheet = (rgba, t) => { const o = new Uint8Array(TS * TS * 4), sx = ((t - 1) % 19) * TS, sy = Math.floor((t - 1) / 19) * TS; for (let y = 0; y < TS; y++) o.set(rgba.subarray(((sy + y) * T.SHEET_W + sx) * 4, ((sy + y) * T.SHEET_W + sx + TS) * 4), y * TS * 4); return o; };

test("classic: a sheet is a 304x160 8-bit tileset whose layout follows the rules and says where every tile came from", () => {
  const f = fixture();
  try {
    const { files, report } = C.buildCollection(f.dir, f.spec);
    assert.deepEqual(Object.keys(files).sort(), ["fixture.bmp", "fixture.json", "index.json"]);
    const img = Bmp.read(files["fixture.bmp"]);
    assert.equal(img.width, 304); assert.equal(img.height, 160); assert.equal(files["fixture.bmp"][28], 8);
    const lay = JSON.parse(files["fixture.json"]);
    assert.deepEqual(T.checkLayout(lay), []);
    assert.equal(lay.collection, CLASSIC.label);
    assert.ok(!("licence" in lay), "never CC0");
    assert.equal(lay.classic.tiles.length, 161 + 29);
    const by = Object.fromEntries(lay.classic.tiles.map((x) => [x.tile, x]));
    for (const sl of T.SLOTS) assert.ok(["moved", "derived", "placeholder"].includes(by[sl.t].from), `tile ${sl.t}`);
    for (const sl of T.SLOTS.filter((x) => x.band === "damage")) assert.equal(by[sl.t].from, "placeholder");
    // the fold of set 1 is moved from the box at column 4: its corner from source tile 4
    assert.deepEqual(by[1], { tile: 1, from: "moved", source: "Fixture0001.bmp", sourceTile: 4 });
    assert.equal(by[T.tileOf(0, 255 & ~T.B.nw)].from, "derived");
    assert.equal(report[0].joins > 100, true);
    assert.deepEqual(lay.classic.styles[0].box, [3, 0]);
    // every set has every mask, and a piece moved from the source is the source tile
    const src = C.readSheet(f.bmp), out = C.readSheet(files["fixture.bmp"]);
    for (const x of lay.classic.tiles.filter((x) => x.from === "moved")) assert.deepEqual(tileOfSheet(out, x.tile), tileOfSheet(src, x.sourceTile), `tile ${x.tile}`);
    // no wall slot is see-through where the source wasn't
    const idx = JSON.parse(files["index.json"]);
    const sources = [{ file: "Fixture0001.bmp", year: "2003", text: "Fixture Zone" }];
    assert.deepEqual(readIndex(idx), [{ id: "fixture", name: "Fixture", bmp: "/create/tiles/classic/fixture.bmp", layout: "/create/tiles/classic/fixture.json", sets: ["Style 0", "Style 1", "Style 2"], sources, credit: shortCredit(sources) }]);
    // the text the source carries is in the credit, not the sheet
    assert.equal(lay.credit, `Classic community tileset (sheet 0001, 2003, marked "Fixture Zone"; creator unknown). Rights unverified, no licence granted. Credit, corrections, removal: ${POLICY}.`);
    assert.deepEqual(lay.classic.sources[0].textTiles, [{ tiles: [96, 96], text: "Fixture Zone" }]);
    assert.equal(lay.notice, CLASSIC.notice);
  } finally { f.done(); }
});

test("classic: inside corners are cut from the style's own rims, so they join its edges", () => {
  const f = fixture();
  try {
    const st = C.styleFrom(C.readSheet(f.bmp), f.spec.sheets[0].styles[0]);
    const inNW = C.piece(st, 255 & ~T.B.nw), full = st.card.get(15).px, left = st.card.get(N | E | S).px, top = st.card.get(E | S | W).px;
    assert.equal(inNW.from, "derived");
    // away from the cut corner it is the middle piece; in it, the edge pieces' rims
    assert.deepEqual(inNW.px.subarray((15 * TS + 15) * 4, (15 * TS + 16) * 4), full.subarray((15 * TS + 15) * 4, (15 * TS + 16) * 4));
    // the mitre: the half of the corner against the top takes the rim running down from the piece above
    // (a left edge: its side to the left is open), the half against the left the rim running in from the
    // piece to the left (a top edge), so on the tile's own top row and left column each continues its
    // neighbour across that edge
    assert.deepEqual(inNW.px.subarray((1 * TS + 2) * 4, (1 * TS + 3) * 4), left.subarray((1 * TS + 2) * 4, (1 * TS + 3) * 4));
    assert.deepEqual(inNW.px.subarray((2 * TS + 1) * 4, (2 * TS + 2) * 4), top.subarray((2 * TS + 1) * 4, (2 * TS + 2) * 4));
    assert.deepEqual(inNW.px.subarray((0 * TS + 1) * 4, (0 * TS + 2) * 4), left.subarray((0 * TS + 1) * 4, (0 * TS + 2) * 4));
    assert.deepEqual(inNW.px.subarray((1 * TS + 0) * 4, (1 * TS + 1) * 4), top.subarray((1 * TS + 0) * 4, (1 * TS + 1) * 4));
  } finally { f.done(); }
});

test("classic: a thin bar's inside corners take the bars' rims, not the box's: no stray bracket at a turn or tee", () => {
  const dir = mkdtempSync(join(tmpdir(), "classic-"));
  try {
    const { bmp, spec } = writeFixture(dir, { tintBars: [0] });
    const st = C.styleFrom(C.readSheet(bmp), spec.sheets[0].styles[0], { plain: false });
    const hbar = st.card.get(E | W).px, vbar = st.card.get(N | S).px, bottom = st.card.get(N | E | W).px;
    const px = (p, x, y) => [...p.subarray((y * TS + x) * 4, (y * TS + x) * 4 + 3)];
    const r = st.rim;
    assert.ok(r >= 3, `rim ${r}`);
    // a turn of a thin bar, east and south (its south-east corner open): in that corner, the half against
    // the right edge carries the east bar's bottom rim, the half against the bottom the south bar's right
    // rim, so each continues its bar across the edge and they turn on the diagonal
    const turn = C.piece(st, E | S), at = (dx, dy) => [TS - 1 - dx, TS - 1 - dy];
    assert.equal(turn.from, "derived");
    assert.deepEqual(px(turn.px, ...at(1, 2)), px(hbar, ...at(1, 2)));
    assert.deepEqual(px(turn.px, ...at(2, 1)), px(vbar, ...at(2, 1)));
    assert.deepEqual(px(turn.px, ...at(2, 0)), px(vbar, ...at(2, 0)));
    assert.deepEqual(px(turn.px, ...at(0, 2)), px(hbar, ...at(0, 2)));
    // a tee (east, south, west): both of its inside corners from the bars
    const tee = C.piece(st, E | S | W);
    assert.deepEqual(px(tee.px, TS - 2, TS - 3), px(hbar, TS - 2, TS - 3));
    assert.deepEqual(px(tee.px, 1, TS - 3), px(hbar, 1, TS - 3));
    assert.deepEqual(px(tee.px, 2, TS - 2), px(vbar, 2, TS - 2));
    // an inside corner of a block (its neighbours are block edges) still takes the box's edges
    const inner = C.piece(st, 255 & ~T.B.se);
    assert.deepEqual(px(inner.px, ...at(1, 2)), px(bottom, ...at(1, 2)));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("classic: a style with no single or bar gets one from quarters of its box", () => {
  const f = fixture();
  try {
    const s = { ...f.spec.sheets[0].styles[0], single: null, hbar: null };
    const st = C.styleFrom(C.readSheet(f.bmp), s);
    assert.equal(st.card.get(0).from, "derived");
    assert.equal(st.card.get(E | W).from, "derived");
    assert.equal(st.card.get(N | S).from, "moved");
    // the single's top-left quarter is the box's top-left corner piece's
    assert.deepEqual(st.card.get(0).px.subarray(0, 4), st.card.get(E | S).px.subarray(0, 4));
  } finally { f.done(); }
});

test("classic: only the listed tiles and the specials are read: other art in a source sheet (text) never reaches a sheet", () => {
  const f = fixture();
  try {
    const out = C.readSheet(C.buildCollection(f.dir, f.spec).files["fixture.bmp"]);
    for (let t = 1; t <= 190; t++) assert.notDeepEqual(tileOfSheet(out, t), f.noise, `tile ${t}`);
  } finally { f.done(); }
});

test("classic: a missing, changed or ambiguous source sheet stops the build; so do more broken joins than recorded", () => {
  const f = fixture();
  try {
    assert.throws(() => C.buildCollection(f.dir, { sources: f.spec.sources, sheets: [{ ...f.spec.sheets[0], specials: "Nope.bmp" }] }), /no source sheet Nope.bmp/);
    const changed = structuredClone(f.spec); changed.sources["Fixture0001.bmp"].sha256 = "0".repeat(64);
    assert.throws(() => C.buildCollection(f.dir, changed), /is not the sheet classic-styles.json names/);
    mkdirSync(join(f.dir, "2014")); writeFileSync(join(f.dir, "2014", "Fixture0001.bmp"), new Uint8Array([1, 2, 3]));
    assert.throws(() => C.buildCollection(f.dir, f.spec), /two different Fixture0001.bmp/);
    rmSync(join(f.dir, "2014"), { recursive: true });
    // the count is recorded: a sheet may not go over it
    // over the 40 stress maps (website#359): the fixture's sheet, every style's 47 pieces from its own
    // edges, breaks none
    const good = C.buildCollection(f.dir, f.spec).report[0].broken;
    assert.equal(good, 0);
    assert.doesNotThrow(() => C.buildCollection(f.dir, { sources: f.spec.sources, sheets: [{ ...f.spec.sheets[0], maxBrokenJoins: good }] }));
    // a style read from the wrong place (half one box, half the next) breaks more joins
    const style = (x) => ({ ...f.spec.sheets[0].styles[0], id: `x${x}`, box: [x, 0], vbar: [x + 3, 0], hbar: [x, 3], single: [x + 3, 3] });
    const bad = { sources: f.spec.sources, sheets: [{ ...f.spec.sheets[0], maxBrokenJoins: good, styles: [style(5), style(9), style(1)] }] };
    assert.throws(() => C.buildCollection(f.dir, bad), new RegExp(`joins break over 40 maps, more than ${good}`));
  } finally { f.done(); }
});

test("classic: the style list names each source by file name only, with its SHA-256, and has the eight sheets of three styles, each style on one sheet and every limit 0 (website#366)", () => {
  const spec = JSON.parse(readFileSync(C.STYLES_FILE, "utf-8"));
  assert.deepEqual(spec.sheets.map((s) => s.id), ["classic-metals-a", "classic-metals-b", "coloured-pyramids", "greys", "plates", "blues-a", "classic-metals-c", "classic-extras"]);
  const homes = spec.sheets.flatMap((s) => s.styles.map((st) => `${st.source}@${st.box}`));
  assert.equal(new Set(homes).size, 24, "24 styles, each on one sheet");
  for (const s of spec.sheets) {
    assert.equal(s.styles.length, 3);
    assert.equal(s.maxBrokenJoins, 0);
    assert.notEqual(s.specials, "File0467.bmp", "0467's specials row carries text");
    for (const st of s.styles) {
      assert.match(st.source, /^File\d{4}\.bmp$/);
      assert.ok(spec.sources[st.source], st.source);
      for (const k of ["box", "vbar", "hbar", "single"]) if (st[k] !== null) assert.ok(st[k].every((v) => Number.isInteger(v) && v >= 0 && v < 19));
    }
    assert.equal(new Set(s.styles.map((st) => st.id)).size, 3);
    assert.equal((spec.sources[s.specials].text || []).filter((x) => x.tiles[1] >= 162).length, 0, `${s.id}: specials with text`);
  }
  for (const [file, src] of Object.entries(spec.sources)) {
    assert.match(file, /^File\d{4}\.bmp$/);
    assert.match(src.sha256, /^[0-9a-f]{64}$/);
    assert.ok(["2003", "2014"].includes(src.year));
    for (const t of src.text) { assert.ok(t.text); assert.ok(t.tiles[0] >= 1 && t.tiles[1] <= 190); }
  }
  // File0467's zone name goes into Plates' credit
  // File0467 carries two pieces of text: "Trench" (row 4, columns 10-12) and "Trench Wars" (row 9, columns 9-15)
  assert.deepEqual(spec.sources["File0467.bmp"].text, [{ tiles: [87, 89], text: "Trench" }, { tiles: [181, 187], text: "Trench Wars" }]);
  // no style reads a tile its source lists as text, and no sheet takes its specials (162-190) from a sheet with text there
  const tileAt = ([x, y]) => y * 19 + x + 1, inText = (file, t) => (spec.sources[file].text || []).some(({ tiles: [a, b] }) => t >= a && t <= b);
  for (const sheet of spec.sheets) {
    for (const st of sheet.styles) {
      const a = C.arrangement(st), read = [];
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) read.push([a.box[0] + dx, a.box[1] + dy]);
      if (a.vbar) for (let k = 0; k < 3; k++) read.push([a.vbar[0], a.vbar[1] + k]);
      if (a.hbar) for (let k = 0; k < 3; k++) read.push([a.hbar[0] + k, a.hbar[1]]);
      if (a.single) read.push(a.single);
      for (const p of read) assert.ok(!inText(st.source, tileAt(p)), `${sheet.id} ${st.id} reads tile ${tileAt(p)} of ${st.source}, which is text`);
    }
    for (let t = 162; t <= 190; t++) assert.ok(!inText(sheet.specials, t), `${sheet.id}'s specials include text tile ${t} of ${sheet.specials}`);
  }
});

test("classic: the pickers' index reader keeps only well-formed sheets; pages say whether the build has them", () => {
  assert.deepEqual(readIndex(null), []);
  assert.deepEqual(readIndex({ sheets: [{ id: "../x", name: "Bad", sets: [] }, { id: "ok", name: "Ok", sets: ["A", 3] }] }),
    [{ id: "ok", name: "Ok", bmp: "/create/tiles/classic/ok.bmp", layout: "/create/tiles/classic/ok.json", sets: ["A"], sources: [], credit: null }]);
  assert.equal(classicBuilt({ dataset: { classic: "1" } }), true);
  assert.equal(classicBuilt({ dataset: { classic: "" } }), false);
  assert.equal(CLASSIC.label, "Classic community tilesets (rights unverified)");
  assert.doesNotMatch(CLASSIC.label + CLASSIC.notice, /\b(is|are) CC0\b/);
  assert.match(CLASSIC.notice, /grants no licence to them: they are not open source, not CC0/);
  assert.ok(CLASSIC.notice.endsWith(POLICY));
  const two = [{ file: "File0139.bmp", year: "2003" }, { file: "File0009.bmp", year: "2003" }];
  assert.equal(shortCredit(two), `Classic community tileset (sheet 0139, 2003 and sheet 0009, 2003; creator unknown). Rights unverified, no licence granted. Credit, corrections, removal: ${POLICY}.`);
  assert.equal(sourceLine({ sources: [{ file: "File0467.bmp", year: "2014", text: "Trench Wars" }, { file: "File0009.bmp", year: "2003" }] }), 'File0467 (2014), marked "Trench Wars", File0009 (2003)');
});

test("classic: the map editor knows a map that carries a Classic community sheet when it opens it", async () => {
  const { choiceFor } = await import("../../static/map/tilesets.js");
  const f = fixture();
  try {
    const bmp = C.buildCollection(f.dir, f.spec).files["fixture.bmp"];
    assert.equal(choiceFor(bmp, { foundry: null, handoff: null, "classic:fixture": { bmp } }), "classic:fixture");
    assert.equal(choiceFor(bmp, { foundry: null, handoff: null }), "own");
  } finally { f.done(); }
});

// ---- the plain inside piece for box-style styles (#300) ----------------------------------------------
function studFixture() {
  const dir = mkdtempSync(join(tmpdir(), "classic-")), { bmp, spec } = writeFixture(dir, { studs: [0, 2] });
  return { dir, bmp, spec, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const colours = (px) => new Set(Array.from({ length: px.length / 4 }, (_, i) => (px[i * 4] << 16) | (px[i * 4 + 1] << 8) | px[i * 4 + 2]));
const lumAt = (px, x, y) => { const i = (y * TS + x) * 4; return 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]; };

test("classic: a box-style style (a stud in every box piece) is told apart from a plain one", () => {
  const f = studFixture();
  try {
    const src = C.readSheet(f.bmp);
    const box = [0, 1, 2, 3].map((i) => C.styleFrom(src, { box: [3 + 4 * i, 0] }, { plain: false }));
    assert.deepEqual(box.map((s) => s.boxStyle), [true, false, true, false]);
    const plain = C.readSheet(writeFixture(mkdtempSync(join(tmpdir(), "classic-"))).bmp);
    assert.deepEqual([0, 1, 2, 3].map((i) => C.styleFrom(plain, { box: [3 + 4 * i, 0] }).boxStyle), [false, false, false, false], "the generated pieces are plain");
  } finally { f.done(); }
});

test("classic: every box-style style gets a plain inside piece in its field colour, its box middle the inside variant (website#332: a fill is flat)", () => {
  const f = studFixture();
  try {
    const src = C.readSheet(f.bmp), { files } = C.buildCollection(f.dir, f.spec);
    const lay = JSON.parse(files["fixture.json"]), by = Object.fromEntries(lay.classic.tiles.map((x) => [x.tile, x]));
    // both box-style styles take the plain piece, whatever the join check says of it
    assert.deepEqual(lay.classic.styles.map((s) => s.inside), ["plain", "as drawn", "plain"]);
    const { rgba } = C.composeSheet(f.spec.sheets[0], { "Fixture0001.bmp": src }, [false, true, true]);
    for (const i of [2]) {
      const inside = tileOfSheet(rgba, T.tileOf(i, 255)), own = new Set();
      for (const t of [1, 2, 3, 20, 21, 22, 39, 40, 41, 4, 23, 42, 58, 59, 60].map((k) => k + 4 * i + 2)) for (const c of colours(tileOfSheet(src, t))) own.add(c);
      for (const c of colours(inside)) { assert.ok(own.has(c), `set ${i}: colour ${c.toString(16)} is the style's own`); assert.ok(((c >> 16) + ((c >> 8) & 255) + (c & 255)) >= 24, "never black"); }
      assert.ok(C.motifSpread(inside) < 2, "no motif");
      for (let k = 0; k < TS; k++) {
        assert.ok(Math.abs(lumAt(inside, 0, k) - lumAt(inside, TS - 1, k)) <= 14, "joins itself left to right");
        assert.ok(Math.abs(lumAt(inside, k, 0) - lumAt(inside, k, TS - 1)) <= 14, "joins itself top to bottom");
      }
      assert.equal(by[T.tileOf(i, 255)].from, "derived");
      const v = T.VARIANTS.find((t) => T.variantOf(t).set === i), mid = 1 * 19 + 3 + 4 * i + 1 + 1;
      assert.deepEqual(by[v], { tile: v, from: "moved", source: "Fixture0001.bmp", sourceTile: mid }, "the box middle, moved to the inside variant");
      assert.ok(tileOfSheet(rgba, v).every((x, k) => x === tileOfSheet(src, mid)[k]));
      assert.deepEqual(lay.sets[i].pieces["255"], [...Array(12).fill(T.tileOf(i, 255)), v]);
      // calm: the top edge is the plain inside piece beyond its rim, so the two meet with no step
      const top = tileOfSheet(rgba, T.tileOf(i, E | S | W | T.B.se | T.B.sw));
      for (let y = 6; y < TS; y++) for (let x = 0; x < TS; x++) assert.equal(lumAt(top, x, y), lumAt(inside, x, y), `set ${i} top edge at ${x},${y}`);
    }
    // set 0 takes the plain piece in the built layout too; the plain style keeps the middle as drawn
    assert.equal(by[T.tileOf(0, 255)].from, "derived");
    for (const i of [1]) {
      const mid = 1 * 19 + 3 + 4 * i + 1 + 1;
      assert.deepEqual(by[T.tileOf(i, 255)], { tile: T.tileOf(i, 255), from: "moved", source: "Fixture0001.bmp", sourceTile: mid }, `set ${i} keeps its middle`);
      assert.equal(typeof lay.sets[i].pieces["255"], "number");
      assert.equal(by[T.VARIANTS.find((t) => T.variantOf(t).set === i)].from, "placeholder");
    }
  } finally { f.done(); }
});

test("classic: a box-style style takes the plain inside piece even where it breaks more joins than its box middle (website#332)", () => {
  // big bright studs that reach the rims: style 2's plain piece breaks more joins than its box middle,
  // where the tool used to keep the busy middle
  const dir = mkdtempSync(join(tmpdir(), "classic-"));
  try {
    const { bmp, spec } = writeFixture(dir, { studs: [0, 2], stud: { a: 5, b: 16, amp: 100 } });
    const src = { "Fixture0001.bmp": C.readSheet(bmp) }, sheet = spec.sheets[0];
    const middle = C.joinStress(C.composeSheet(sheet, src, [false, false, false]).rgba).byStyle;
    const plain = C.joinStress(C.composeSheet(sheet, src).rgba).byStyle;
    assert.ok(plain[2] > middle[2], `the fixture: plain breaks ${plain[2]} of style 2's joins, its box middle ${middle[2]}`);
    const { files } = C.buildCollection(dir, { ...spec, sheets: [{ ...sheet, maxBrokenJoins: undefined }] });
    const lay = JSON.parse(files["fixture.json"]);
    assert.equal(lay.classic.styles[2].inside, "plain");
    assert.equal(lay.sets[2].pieces["255"][0], T.tileOf(2, 255));
    assert.equal(lay.classic.tiles.find((x) => x.tile === T.tileOf(2, 255)).from, "derived", "the inside piece is the derived plain one");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("classic: the join check counts each style's broken joins; composeSheet can still keep a box middle when told to", () => {
  const f = studFixture();
  try {
    const src = { "Fixture0001.bmp": C.readSheet(f.bmp) }, sheet = f.spec.sheets[0];
    const kept = C.composeSheet(sheet, src, [false, false, false]);
    assert.deepEqual(kept.insides, ["box middle", "as drawn", "box middle"]);
    const jc = C.joinCheck(kept.rgba, 1);
    assert.equal(jc.byStyle.reduce((a, b) => a + b), jc.broken);
    const all = C.joinCheck(C.composeSheet(sheet, src).rgba, 1);
    // told per style, it keeps the box middle where asked (the tool itself no longer asks, website#332)
    const keep = all.byStyle.map((n, i) => n <= jc.byStyle[i]);
    const built = C.composeSheet(sheet, src, keep);
    assert.deepEqual(built.insides, kept.insides.map((k, i) => (k === "as drawn" ? k : keep[i] ? "plain" : "box middle")));
    // and when told to keep it, it does, with the box middle as its inside piece
    assert.deepEqual(C.composeSheet(sheet, src, [false, true, true]).insides, ["box middle", "as drawn", "plain"]);
  } finally { f.done(); }
});

test("classic: the plain inside piece repeats every 16 px and only ever uses the field and speck colours", () => {
  const px = C.plainInside([60, 50, 40], [66, 56, 46]);
  assert.deepEqual([...colours(px)].sort(), [(60 << 16) | (50 << 8) | 40, (66 << 16) | (56 << 8) | 46].sort());
  for (let y = 0; y < TS; y++) for (let x = 0; x < 8; x++) assert.equal(lumAt(px, x, y), lumAt(px, x + 8, (y + 8) % TS));
  assert.equal(colours(C.plainInside([60, 50, 40], null)).size, 1);
});

test("classic: built with --legacy, the index carries where each style of an old four-style sheet went, found by source and box; a lost style stops the build (website#359, #366)", () => {
  const f = fixture(), old = join(f.dir, "old");
  try {
    // the old collection: one sheet of four styles (its art any picture: only its fingerprint is kept);
    // two of its styles share an id, as "orange" does on two real sheets
    mkdirSync(old);
    writeFileSync(join(old, "index.json"), JSON.stringify({ sheets: [{ id: "fixture", name: "Fixture", sets: ["Style 0", "Style 1", "Style 2", "Style 3"] }] }));
    writeFileSync(join(old, "fixture.bmp"), f.bmp);
    const box = (i) => [3 + 4 * i, 0], ids = ["s0", "same", "s2", "same"];
    writeFileSync(join(old, "fixture.json"), JSON.stringify({ sets: ids.map((id, i) => ({ id: `${id}-${i}` })),
      classic: { styles: ids.map((id, i) => ({ set: id, source: "Fixture0001.bmp", box: box(i) })) } }));
    // the new collection: styles 0-2 on one sheet, style 3 on a second (filled out with two styles the
    // first sheet already lists); ids as the new style list gives them, style 1 and style 3 both "same"
    const style = (i, id) => ({ id, name: `Style ${i}`, source: "Fixture0001.bmp", box: box(i) });
    const first = { ...f.spec.sheets[0], styles: [style(0, "s0"), style(1, "same"), style(2, "s2")] };
    const second = { id: "fixture-2", name: "Fixture 2", specials: "Fixture0001.bmp", styles: [style(3, "same"), style(2, "x2"), style(0, "x0")] };
    const spec = { sources: f.spec.sources, sheets: [first, second] };
    const legacyIdx = JSON.parse(C.buildCollection(f.dir, spec, { legacyDir: old }).files["index.json"]);
    assert.deepEqual(legacyIdx.legacy, [{ hash: artHash(f.bmp), name: "Fixture (four sets)", sets: [
      { sheet: "fixture", set: 0, name: "Style 0" }, { sheet: "fixture", set: 1, name: "Style 1" },
      { sheet: "fixture", set: 2, name: "Style 2" }, { sheet: "fixture-2", set: 0, name: "Style 3" }] }], "style 1 and style 3 share an id; each is found where its box went");
    assert.equal(readLegacy(legacyIdx).length, 1, "the map editor reads it");
    assert.equal(JSON.parse(C.buildCollection(f.dir, spec).files["index.json"]).legacy, undefined, "none without --legacy");
    // style 3 in no new sheet: the build stops
    assert.throws(() => C.buildCollection(f.dir, { ...spec, sheets: [first] }, { legacyDir: old }), /style same \(Fixture0001.bmp, box 15,0\) is in no new sheet/);
  } finally { f.done(); }
});
