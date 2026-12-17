// Tile Studio's data (static/tiles/studio-data.js): roles kept inside the tileset file, version 2
// layouts as packs, and the lists the Open menu shows. Run: node --test tests/tiles
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Bmp, LvlFile, TileLayout } from "../../static/map/tiles.js";
import { tilesetBmp } from "../../static/map/tilesets.js";
import { ROLES_CHUNK, TILESET_MAX, withRoles, rolesOf, sheetOf, packsOfV2, readRoles, tilesetsOf, stockGroups, THEME_SHEETS, copyName } from "../../static/tiles/studio-data.js";

const ROOT = new URL("../../static/tiles/", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT));
const standard = TileLayout.parse(read("tile-layout.json").toString("utf8")).layout;
const sheet = () => Bmp.read(read("themes/foundry.bmp"));
const u32 = (b, p) => new DataView(b.buffer, b.byteOffset).getUint32(p, true);

test("a tileset keeps its roles in its own file, as an eLVL block the BMP's length covers", () => {
  const bmp = Bmp.write(sheet()), roles = TileLayout.toJson(standard);
  const file = withRoles(bmp, roles);
  assert.equal(u32(file, 2), file.length, "the BMP's own length is the whole file, so it is one tileset, not a map");
  const at = u32(file, 6);
  assert.equal(at, 49720, "the block starts 4-byte aligned after the pixels");
  assert.equal(String.fromCharCode(...file.subarray(at, at + 4)), "elvl");
  assert.equal(String.fromCharCode(...file.subarray(at + 12, at + 16)), ROLES_CHUNK);
  assert.ok(file.length <= TILESET_MAX, `${file.length} bytes`);
  // the roles come back as the same layout
  const back = TileLayout.parse(rolesOf(file)).layout;
  assert.deepEqual(back.packs, standard.packs);
  // the picture is the same, to this site's readers and to the map editor
  assert.deepEqual(Bmp.read(file).pixels, sheet().pixels);
  assert.deepEqual(sheetOf(file).pixels, sheet().pixels);
  assert.ok(tilesetBmp(file), "the map editor takes it as a tileset");
  assert.deepEqual(LvlFile.split(file).bmp.subarray(14, bmp.length), bmp.subarray(14), "split gives the bare BMP back (its header's lengths aside)");
});

test("saving again replaces the roles rather than adding a second block", () => {
  const once = withRoles(Bmp.write(sheet()), TileLayout.toJson(standard));
  const other = TileLayout.toJson(Object.assign({}, standard, { name: "Other" }));
  const twice = withRoles(once, other);
  assert.equal(TileLayout.parse(rolesOf(twice)).layout.name, "Other");
  const { elvl } = LvlFile.split(twice);
  assert.equal(u32(elvl, 4), elvl.length, "one block");
  assert.equal(8 + 12 + JSON.stringify(JSON.parse(other)).length + 3 >= elvl.length, true, "holding one chunk");
  assert.equal(u32(twice, 2), twice.length);
});

test("a tileset with no roles is the plain BMP, and reads as having none", () => {
  const bmp = Bmp.write(sheet());
  assert.deepEqual(withRoles(bmp, null), bmp);
  assert.equal(rolesOf(bmp), null);
  assert.equal(rolesOf(new Uint8Array(4)), null);
  // a map's eLVL block with other chunks has no roles
  const elvl = new Uint8Array(32); elvl.set([0x65, 0x6c, 0x76, 0x6c]); new DataView(elvl.buffer).setUint32(4, 32, true);
  elvl.set([0x41, 0x54, 0x54, 0x52], 12); new DataView(elvl.buffer).setUint32(16, 12, true);
  assert.equal(rolesOf(LvlFile.join(bmp, elvl, new Uint8Array([1, 2, 3, 4]))), null);
});

test("roles are kept compact, so a full layout fits the Armory's 64 KiB", () => {
  const pretty = TileLayout.toJson(standard);
  const file = withRoles(Bmp.write(sheet()), pretty);
  assert.ok(rolesOf(file).length < pretty.length);
  assert.ok(!rolesOf(file).includes("\n"));
});

test("a map with no tileset of its own can't be opened as one, in plain words", () => {
  assert.throws(() => sheetOf(new Uint8Array([1, 2, 3, 4]), "duel.lvl"), /duel\.lvl uses the game's classic tiles/);
  const lvl = LvlFile.join(Bmp.write(sheet()), null, new Uint8Array([1, 0, 0, 1]));
  assert.deepEqual(sheetOf(lvl).pixels, sheet().pixels);
});

test("every built-in theme's sets become full packs, with interiors, calm edges and inside corners", () => {
  for (const [id] of THEME_SHEETS) {
    const spec = JSON.parse(read(`themes/${id}.json`).toString("utf8"));
    const { layout, errors } = packsOfV2(spec, standard);
    assert.deepEqual(errors, [], id);
    assert.deepEqual(layout.warnings, [], id);
    assert.equal(layout.packs.length, spec.sets.length, id);
    for (const [i, p] of layout.packs.entries()) {
      assert.equal(p.id, spec.sets[i].id);
      assert.equal(p.tiles.size, 16, `${id}/${p.id}`);
      assert.equal(p.interior, spec.sets[i].pieces["255"][0] ?? spec.sets[i].pieces["255"]);
      assert.equal(p.calm.size, 4); assert.equal(p.inner.size, 4);
    }
    // a role's piece is the set's piece for those neighbours (N=1 E=2 S=4 W=8)
    const s0 = spec.sets[0].pieces, first = (v) => (Array.isArray(v) ? v[0] : v);
    assert.equal(layout.packs[0].tiles.get("h-mid"), first(s0["10"]));
    assert.equal(layout.packs[0].tiles.get("single"), first(s0["0"]));
    assert.equal(layout.packs[0].calm.get("ESW"), first(s0[String(2 | 4 | 8 | 32 | 64)]));
    assert.equal(layout.packs[0].inner.get("NE"), first(s0[String(255 - 16)]));
    // "New pack here" still works: the standard template comes along
    assert.ok(layout.template);
  }
});

test("readRoles takes either version; packsOfV2 refuses anything else", () => {
  assert.equal(readRoles(TileLayout.toJson(standard), standard).layout.packs.length, 6);
  assert.equal(readRoles(read("themes/ruins.json").toString("utf8"), standard).layout.packs.length, 3);
  assert.ok(readRoles("{nope", standard).errors[0].startsWith("not JSON"));
  assert.deepEqual(packsOfV2({ version: 1 }, standard).errors, ["not a version 2 layout"]);
  assert.deepEqual(packsOfV2("{", standard).errors, ["not JSON"]);
});

test("a v2 tile used by two masks goes to one role only", () => {
  const spec = { format: "subspace-tile-layout", version: 2, sets: [{ id: "a", name: "A", pieces: { 0: 5, 10: 5, 5: 6, 255: 7 } }] };
  const { layout, errors } = packsOfV2(spec, standard);
  assert.deepEqual(errors, []);
  assert.equal(layout.packs[0].tiles.get("single"), 5);
  assert.equal(layout.packs[0].tiles.has("h-mid"), false);
  assert.equal(layout.packs[0].tiles.get("v-mid"), 6);
  assert.equal(layout.packs[0].interior, 7);
});

test("the Armory listing's tilesets, newest first; others left out", () => {
  const r = { ok: true, data: { items: [
    { id: "a", kind: "tileset", name: "Old", updated_at: 1 },
    { id: "b", kind: "map", name: "A map", updated_at: 5 },
    { id: "c", kind: "tileset", name: "New", updated_at: 9 },
    { id: 4, kind: "tileset", name: "Bad id" },
    { id: "d", kind: "tileset" },
  ] } };
  assert.deepEqual(tilesetsOf(r).map((t) => t.id), ["c", "a"]);
  assert.deepEqual(tilesetsOf({ ok: false, status: 401 }), []);
});

test("the Open menu's stock sheets: the classic tiles and themes, then the Classic community sheets when built", () => {
  const plain = stockGroups([]);
  assert.equal(plain.length, 1);
  assert.equal(plain[0].items[0][0], "std:");
  assert.deepEqual(plain[0].items.slice(1).map(([v]) => v), THEME_SHEETS.map(([id]) => "theme:" + id));
  for (const [id] of THEME_SHEETS) assert.ok(fs.existsSync(new URL(`themes/${id}.bmp`, ROOT)), id);
  const withClassic = stockGroups([{ id: "c-0009", name: "Sheet 9" }]);
  assert.equal(withClassic.length, 2);
  assert.match(withClassic[1].label, /rights unverified/);
  assert.deepEqual(withClassic[1].items, [["classic:c-0009", "Sheet 9"]]);
});

test("a copy's name stays within the Armory's 48 characters", () => {
  assert.equal(copyName("Steel"), "Steel copy");
  assert.ok(copyName("x".repeat(60)).length <= 48);
});
