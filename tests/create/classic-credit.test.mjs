// A pack that holds a sheet of the Classic community tilesets carries that sheet's credit and a licence
// that can't claim the tiles (website#263). Run with: node --test tests/create/

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLASSIC_LICENCE, classicFields, classicHeld, fieldProblems, writeManifest } from "../../static/create/manifest.js";
import { sha256Hex } from "../../static/create/core.js";
import { readToml } from "../../static/create/toml.js";
import { readIndex, shortCredit } from "../../static/tiles/classic.js";
import * as C from "../../tools/classic_tilesets.mjs";
import { writeFixture } from "../tiles/classic-fixture.mjs";

// the collection the build copies in: one fixture sheet, as tools/classic_tilesets.mjs makes it
const dir = mkdtempSync(join(tmpdir(), "classic-credit-"));
const { spec } = writeFixture(dir);
const { files } = C.buildCollection(dir, spec);
after(() => rmSync(dir, { recursive: true, force: true }));
const sheet = readIndex(JSON.parse(files["index.json"]))[0];
const CREDIT = shortCredit(sheet.sources);

const meta = {
  pack_id: "fixture.walls", version: "1.0.0", name: "Fixture Walls",
  description: "Walls from the classic tilesets, laid out for a duel pit.",
  authors: ["The maintainer"], license: "MIT",
};

test("the licence a pack holding classic tiles gets claims none of them", () => {
  assert.equal([...CLASSIC_LICENCE].length, 64, "it fits the licence field");
  assert.match(CLASSIC_LICENCE, /rights unverified, no licence granted/);
  assert.doesNotMatch(CLASSIC_LICENCE, /\bCC0\b|\bMIT\b|\bGPL|unlicen[cs]ed|public domain/i);
  assert.deepEqual(fieldProblems({ ...meta, license: CLASSIC_LICENCE }).filter((p) => p.where === "license"), []);
});

test("a pack holding the fixture sheet is credited and its licence says so", async () => {
  const sha256 = await sha256Hex(files["fixture.bmp"]);
  const held = classicHeld([{ ...sheet, sha256 }], [{ path: "assets/walls.bmp", sha256 }]);
  assert.deepEqual(held.map((s) => s.id), ["fixture"], "the pack's file is the sheet's art");
  const out = classicFields(meta, [CREDIT]);
  assert.equal(out.license, CLASSIC_LICENCE, "the manifest can't claim the tiles");
  assert.ok(out.description.endsWith(CREDIT), `the credit goes in whole: ${out.description}`);
  assert.ok(out.description.startsWith("Walls from the classic tilesets"), out.description);
  assert.ok([...out.description].length <= 280, `${[...out.description].length} characters`);
  assert.deepEqual(fieldProblems(out), []);
  const toml = writeManifest(out, [["assets/walls.bmp", sha256]]);
  const back = readToml(toml);
  assert.equal(back.ok, true, back.message);
  assert.equal(back.value.license, CLASSIC_LICENCE, "manifest.toml can't claim the tiles");
  assert.ok(back.value.description.endsWith(CREDIT), "the credit is in manifest.toml");
  assert.deepEqual(back.value.files, { "assets/walls.bmp": sha256 });
  // the pack's own words give up the room the credit needs; the credit is never cut
  assert.ok(!out.description.includes("duel pit"), out.description);
});

test("a pack holding no classic sheet is left as its maker wrote it", () => {
  assert.equal(classicFields(meta, []), meta);
  assert.equal(classicFields(meta, [""]), meta);
  assert.equal(classicFields(meta, undefined), meta);
  assert.deepEqual(classicHeld([{ ...sheet, sha256: "a".repeat(64) }], [{ path: "assets/walls.bmp", sha256: "b".repeat(64) }]), []);
  assert.deepEqual(classicHeld([{ ...sheet, sha256: null }], [{ path: "assets/walls.bmp", sha256: "a".repeat(64) }]), [],
    "a sheet with no hash of its own is never matched");
  assert.deepEqual(classicHeld([], []), []);
});

test("sheets are credited in the collection's order, and a sheet held twice says it once", async () => {
  const second = { ...sheet, id: "other", name: "Other", sources: [{ file: "Other0002.bmp", year: "2014" }] };
  const sha = await sha256Hex(files["fixture.bmp"]);
  const held = classicHeld([{ ...sheet, sha256: sha }, { ...second, sha256: sha }], [{ path: "assets/a.bmp", sha256: sha }, { path: "assets/b.bmp", sha256: sha }]);
  assert.deepEqual(held.map((s) => s.id), ["fixture", "other"]);
  const credits = [CREDIT, shortCredit(second.sources)];
  const out = classicFields(meta, [...credits, ...credits]);
  assert.equal(out.description.match(/Classic community tileset/g).length, 2, "one credit each, none repeated");
  assert.ok([...out.description].length > 280, "two credits don't fit one description");
  assert.ok(fieldProblems(out).some((p) => p.where === "description" && p.code === "bad_length"),
    "the spec's own check names it rather than the credit being cut");
});

test("a long description gives up its words before the credit loses any", () => {
  const long = { ...meta, description: "A very long description of the pack. ".repeat(6) };
  const out = classicFields(long, [CREDIT]);
  assert.ok(out.description.endsWith(CREDIT));
  assert.ok([...out.description].length <= 280);
  assert.deepEqual(fieldProblems(out), []);
  assert.equal(out.pack_id, long.pack_id);
  assert.equal(out.authors, long.authors);
  assert.notEqual(out, long, "a new object: the maker's fields are untouched");
  assert.equal(long.description, "A very long description of the pack. ".repeat(6));
});