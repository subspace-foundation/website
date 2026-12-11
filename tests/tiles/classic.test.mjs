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
import { CLASSIC, POLICY, readIndex, classicBuilt, shortCredit, sourceLine } from "../../static/tiles/classic.js";
import { writeFixture } from "./classic-fixture.mjs";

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
    assert.deepEqual(readIndex(idx), [{ id: "fixture", name: "Fixture", bmp: "/create/tiles/classic/fixture.bmp", layout: "/create/tiles/classic/fixture.json", sets: ["Style 0", "Style 1", "Style 2", "Style 3"], sources, credit: shortCredit(sources) }]);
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
    assert.deepEqual(inNW.px.subarray((0 * TS + 1) * 4, (0 * TS + 2) * 4), top.subarray((0 * TS + 1) * 4, (0 * TS + 2) * 4));
    assert.deepEqual(inNW.px.subarray((1 * TS + 0) * 4, (1 * TS + 1) * 4), left.subarray((1 * TS + 0) * 4, (1 * TS + 1) * 4));
  } finally { f.done(); }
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
    const good = C.buildCollection(f.dir, f.spec).report[0].broken;
    assert.doesNotThrow(() => C.buildCollection(f.dir, { sources: f.spec.sources, sheets: [{ ...f.spec.sheets[0], maxBrokenJoins: good }] }));
    // a style read from the wrong place (half one box, half the next) breaks more joins
    const style = (x) => ({ ...f.spec.sheets[0].styles[0], id: `x${x}`, box: [x, 0], vbar: [x + 3, 0], hbar: [x, 3], single: [x + 3, 3] });
    const bad = { sources: f.spec.sources, sheets: [{ ...f.spec.sheets[0], maxBrokenJoins: good, styles: [style(5), style(9), style(13), style(1)] }] };
    assert.throws(() => C.buildCollection(f.dir, bad), new RegExp(`joins break, more than ${good}`));
  } finally { f.done(); }
});

test("classic: the style list names each source by file name only, with its SHA-256, and has the six first sheets", () => {
  const spec = JSON.parse(readFileSync(C.STYLES_FILE, "utf-8"));
  assert.deepEqual(spec.sheets.map((s) => s.id), ["classic-metals-a", "classic-metals-b", "coloured-pyramids", "greys", "plates", "blues-a"]);
  for (const s of spec.sheets) {
    assert.equal(s.styles.length, 4);
    assert.ok(Number.isInteger(s.maxBrokenJoins));
    assert.notEqual(s.specials, "File0467.bmp", "0467's specials row carries text");
    for (const st of s.styles) {
      assert.match(st.source, /^File\d{4}\.bmp$/);
      assert.ok(spec.sources[st.source], st.source);
      for (const k of ["box", "vbar", "hbar", "single"]) if (st[k] !== null) assert.ok(st[k].every((v) => Number.isInteger(v) && v >= 0 && v < 19));
    }
    assert.equal(new Set(s.styles.map((st) => st.id)).size, 4);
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
