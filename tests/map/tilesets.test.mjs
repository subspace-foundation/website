// The map editor's tilesets and wall sets (no browser): version 2 layouts read by neighbour mask, the
// Foundry tiles by default, what Download keeps, and the hand-off from the Tileset tool.
//   node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Autotile } from "../../static/map/autotile.js";
import { Bmp, LvlFile } from "../../static/map/tiles.js";
import { Elvl } from "../../static/map/elvl.js";
import * as Labels from "../../static/map/labels.js";
import { wallSets, tilesetBmp, sameArt, prefixFor, choiceFor, readHandoff, FOUNDRY, HANDOFF_KEY } from "../../static/map/tilesets.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const theme = (id) => ({
  bmp: new Uint8Array(readFileSync(join(ROOT, "static", "tiles", "themes", `${id}.bmp`))),
  json: readFileSync(join(ROOT, "static", "tiles", "themes", `${id}.json`), "utf8"),
});
const foundry = theme("foundry"), ruins = theme("ruins");
const N = 1024, { B } = Autotile;
const MASKS = [...new Set(Array.from({ length: 256 }, (_, m) => Autotile.canon(m)))].sort((a, b) => a - b);

test("the Foundry files are where the editor fetches them", () => {
  assert.equal(FOUNDRY.bmp, "/static/tiles/themes/foundry.bmp");
  assert.equal(FOUNDRY.layout, "/static/tiles/themes/foundry.json");
  assert.ok(tilesetBmp(foundry.bmp));
  assert.equal(HANDOFF_KEY, "subspace.tileset.handoff");
});

test("canonical masks: 47 of them, a diagonal kept only between two walled sides", () => {
  assert.equal(MASKS.length, 47);
  assert.equal(Autotile.canon(B.ne), 0);
  assert.equal(Autotile.canon(B.n | B.e | B.ne), B.n | B.e | B.ne);
  assert.equal(Autotile.canon(B.n | B.ne), B.n);
});

test("a version 2 layout gives one wall set per set, with its pieces by mask", () => {
  const { sets, errors } = wallSets(foundry.json);
  assert.deepEqual(errors, []);
  assert.deepEqual(sets.map((s) => s.name), ["Foundry: Steel plate", "Foundry: Green lit", "Foundry: Hazard", "Foundry: Concrete"]);
  for (const s of sets) {
    assert.equal(Object.keys(s.pieces).length, 47);
    assert.deepEqual(Autotile.check(s), []);
    assert.equal(s.version, 2);
  }
  // the folded layout: each set a block 4 wide, its single tile at the block's row 4, column 4
  assert.equal(sets[0].roles.lone, 3 * 19 + 4, "roles come from the plainest mask of each");
  assert.equal(sets[1].roles.lone, 3 * 19 + 8);
});

// a grid with a wall at (500, 500) and the neighbours a mask names
function around(mask, t = 1) {
  const g = new Uint8Array(N * N), at = (dx, dy) => { g[(500 + dy) * N + 500 + dx] = t; };
  at(0, 0);
  for (const [bit, dx, dy] of [[B.n, 0, -1], [B.e, 1, 0], [B.s, 0, 1], [B.w, -1, 0], [B.ne, 1, -1], [B.se, 1, 1], [B.sw, -1, 1], [B.nw, -1, -1]])
    if (mask & bit) at(dx, dy);
  return g;
}

test("every one of the 47 kinds of wall cell gets its own piece, mask first", () => {
  const [steel] = wallSets(foundry.json).sets;
  for (const m of MASKS) {
    const want = steel.pieces[m], got = Autotile.pieceAt(steel, around(m), 500, 500);
    assert.ok(Array.isArray(want) ? want.includes(got) : got === want, `mask ${m}: ${got}`);
  }
  // a cross with two open diagonals is its own piece, not the plain cross
  const two = B.n | B.e | B.s | B.w | B.ne | B.sw;
  assert.notEqual(Autotile.pieceAt(steel, around(two), 500, 500), Autotile.pieceAt(steel, around(15), 500, 500));
  // doors count as wall when walls join
  const g = around(0); g[499 * N + 500] = 162;
  assert.equal(Autotile.pieceAt(steel, g, 500, 500), steel.pieces[B.n]);
});

test("a partial set falls back to its roles", () => {
  const spec = { format: "subspace-tile-layout", version: 2, sets: [{ id: "few", pieces: { "0": 3, "15": 4, "255": [5, 5, 6] } }] };
  const { sets: [few], errors } = wallSets(spec);
  assert.deepEqual(errors, []);
  assert.equal(Autotile.pieceAt(few, around(B.n | B.e | B.s | B.w), 500, 500), 4);
  assert.equal(Autotile.pieceAt(few, around(B.n | B.s), 500, 500), 3, "no bar: the set's fallback");
  const inside = Autotile.pieceAt(few, around(255), 500, 500);
  assert.ok([5, 6].includes(inside), "variants");
  assert.equal(Autotile.pieceAt(few, around(255 & ~B.ne), 500, 500), 5, "an inside corner falls back to fill's first");
});

test("broken version 2 sets are refused with a reason", () => {
  const bad = (pieces) => wallSets({ format: "subspace-tile-layout", version: 2, sets: [{ id: "a", pieces }] }).errors.join();
  assert.match(bad({ "16": 1 }), /not a canonical mask/);
  assert.match(bad({ "0": 170 }), /not wall tiles/);
  assert.match(wallSets({ format: "subspace-tile-layout", version: 2, sets: [{ id: "a", pieces: { "0": 1 } }, { id: "b", pieces: { "0": 1 } }] }).errors.join(), /also in another set/);
  assert.match(wallSets("{").errors.join(), /not JSON/);
});

test("tidy over a random map gives every wall the piece its neighbours call for, and is stable", () => {
  const sets = wallSets(foundry.json).sets, [steel] = sets;
  Autotile.clear(); sets.forEach((s) => Autotile.register(s));
  const g = new Uint8Array(N * N);
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let y = 300; y < 340; y++) for (let x = 300; x < 360; x++) if (rnd() < 0.5) g[y * N + x] = rnd() < 0.03 ? 162 : 1;
  Autotile.tidy(g, steel);

  let walls = 0;
  for (let y = 300; y < 340; y++) for (let x = 300; x < 360; x++) {
    const t = g[y * N + x];
    if (!Autotile.isPlainWall(t)) continue;
    walls++;
    assert.ok([steel.pieces[Autotile.canon(Autotile.maskAt(g, x, y))]].flat().includes(t), `${x},${y}`);
  }
  assert.ok(walls > 500);
  assert.equal(Autotile.tidy(g, steel).length, 0, "a second tidy changes nothing");
  // walls drawn next to them re-join in the set their tiles belong to
  const changes = Autotile.tidyCells(g, steel, [299 * N + 320]);
  assert.ok(Array.isArray(changes));
  Autotile.clear();
});

test("the same picture is the same art, however the BMP was written", () => {
  const img = Bmp.read(foundry.bmp), copy = Bmp.write(img);
  assert.ok(sameArt(foundry.bmp, copy));
  assert.ok(!sameArt(foundry.bmp, ruins.bmp));
  assert.ok(!sameArt(foundry.bmp, null));
  assert.equal(tilesetBmp(new Uint8Array([1, 2, 3])), null);
});

const labelled = () => Labels.prefixWith(null, [Labels.create("base", 10, 10)], ruins.bmp); // a map with its own (Ruins) tileset and a region

test("Download puts the Foundry tiles in the map and keeps its eLVL data", () => {
  const map = labelled();
  const out = prefixFor(map, "foundry", foundry.bmp), parts = LvlFile.split(out);
  assert.ok(sameArt(parts.bmp, foundry.bmp), "the Foundry tiles");
  assert.equal(Elvl.regions(out).length, 1, "the region kept");
  assert.ok(sameArt(LvlFile.split(prefixFor(null, "foundry", foundry.bmp)).bmp, foundry.bmp), "a map with no tileset gets them too");
  assert.equal(prefixFor(map, "own"), map, "its own: unchanged");
});

test("Classic adds no tileset, only the classic tiles round eLVL data that needs them", () => {
  const classic = ruins.bmp; // stands in for the classic tiles (third-party, never in the repo)
  assert.equal(prefixFor(null, "classic", classic), null);
  const plain = LvlFile.join(foundry.bmp, null, new Uint8Array(0));
  assert.equal(prefixFor(plain, "classic", classic), null, "a map's own tileset taken out");
  const out = prefixFor(Labels.prefixWith(null, [Labels.create("base", 1, 1)], foundry.bmp), "classic", classic);
  assert.ok(sameArt(LvlFile.split(out).bmp, classic));
  assert.equal(Elvl.regions(out).length, 1);
});

test("labels are kept on the Foundry tiles when the map has none of its own", () => {
  const p = Labels.prefixWith(prefixFor(null, "foundry", foundry.bmp), [Labels.create("base", 5, 5)], foundry.bmp);
  assert.ok(sameArt(LvlFile.split(p).bmp, foundry.bmp));
  assert.equal(Elvl.regions(p).length, 1);
});

test("an opened map shows its own tileset, unless that is the Foundry or handed-off art", () => {
  const arts = { foundry: { bmp: foundry.bmp }, handoff: null };
  assert.equal(choiceFor(null, arts), "foundry");
  assert.equal(choiceFor(null, { foundry: null, handoff: null }), "classic");
  assert.equal(choiceFor(ruins.bmp, arts), "own");
  assert.equal(choiceFor(LvlFile.join(foundry.bmp, null, new Uint8Array(0)), arts), "foundry");
  assert.equal(choiceFor(ruins.bmp, { ...arts, handoff: { bmp: ruins.bmp } }), "handoff");
  assert.equal(choiceFor(null, { ...arts, handoff: { bmp: ruins.bmp } }), "handoff");
});

test("the hand-off from the Tileset tool is read, or refused in plain words", () => {
  const good = JSON.stringify({ name: "My caves", bmp: Buffer.from(ruins.bmp).toString("base64"), layout: JSON.parse(ruins.json) });
  const h = readHandoff(good);
  assert.ok(h.ok);
  assert.equal(h.name, "My caves");
  assert.equal(h.sets.length, 4);
  assert.ok(sameArt(h.bmp, ruins.bmp));
  assert.match(readHandoff(null).error, /No tileset was handed over/);
  assert.match(readHandoff("{nope").error, /couldn't be read/);
  assert.match(readHandoff(JSON.stringify({ bmp: "AAAA" })).error, /isn't a 304 × 160 tileset/);
  const noLayout = readHandoff(JSON.stringify({ bmp: Buffer.from(ruins.bmp).toString("base64") }));
  assert.ok(noLayout.ok); assert.equal(noLayout.sets.length, 0); assert.equal(noLayout.name, "Your tileset");
});
