// The Skins tab's model (static/create/skins-page.js) and what a save writes for skins: the
// [[ship_sheet]] rows, cosmetic as the author chose, the zone's settings and grant lines, a skin's problems, the
// cosmetic pack start, and the manifest rewritten with the pack's other sheets kept.
// Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  newSkin, skinRow, sheetsToWrite, otherSheetsOf, leftOut, isCosmetic, notCosmetic, skinProblems, shipsWords, skinsConfig, grantLines, starterArt, skinChecks,
  sheetPath, rollPath, isSkinFile, NAME_MAX, skinList, writtenSkins,
} from "../../static/create/skins-page.js";
import { skinsSet, skinsSave, savedSet } from "../../static/create/editor-page.js";
import { startingDesign, makeNewPack } from "../../static/create/new-design.js";
import { rewriteManifest, rewriteProblem, BLANK_DESIGN } from "../../static/create/open.js";
import { writeDesign, readDesign } from "../../static/create/design.js";
import { readToml } from "../../static/create/toml.js";
import { artFromRows, artRows, blank, rollOf, sheetOf } from "../../static/create/skin-art.js";
import { skinProblem } from "../../static/create/ships.js";

const skin = (over = {}) => ({ id: 1, name: "Ember", ships: [0], roll: "made", access: "free", ...over });

test("a new skin takes the next sheet id free among the design's skins and the manifest's sheets, and the simple hull", () => {
  const s = newSkin(BLANK_DESIGN);
  assert.deepEqual({ ...s, art: undefined }, { id: 1, name: "Skin 1", ships: [0], roll: "made", access: "free", art: undefined });
  assert.deepEqual(artFromRows(s.art).data, starterArt().data);
  assert.equal(newSkin({ skins: [skin({ id: 1 }), skin({ id: 3 })] }, [{ id: 2 }, { id: "x" }]).id, 4);
  assert.equal(newSkin({ skins: [skin({ id: 2 })] }, []).id, 1);
});

test("the simple hull to start from passes the skin rules, level and rolled", () => {
  const c = skinChecks(starterArt());
  assert.equal(c.sheet, null);
  assert.equal(c.roll, null);
  assert.equal(c.cut, null);
  assert.equal(skinProblem(sheetOf(starterArt())), null);
});

test("a skin's [[ship_sheet]] row: its sheet, its roll image only when one is written, its ships in order", () => {
  assert.deepEqual(skinRow(skin({ id: 7, ships: [3, 0] })), { id: 7, name: "Ember", asset: "assets/skins/skin7.png", skin_ships: [0, 3] });
  assert.deepEqual(skinRow(skin({ id: 7 }), { roll: true }).roll_asset, "assets/skins/skin7-roll.png");
  // A name the spec doesn't allow is left out (the name is optional), so the sheet is still drawn.
  assert.equal("name" in skinRow(skin({ name: "" })), false);
  assert.equal("name" in skinRow(skin({ name: "x".repeat(33) })), false);
  assert.equal(skinRow(skin({ name: "é".repeat(32) })).name, "é".repeat(32));
  assert.equal(sheetPath(2), "assets/skins/skin2.png");
  assert.equal(rollPath(2), "assets/skins/skin2-roll.png");
  assert.ok(isSkinFile("assets/skins/skin12.png") && isSkinFile("assets/skins/skin12-roll.png"));
  assert.ok(!isSkinFile("assets/skins/ember.png") && !isSkinFile("assets/skins/skin1.png.bak") && !isSkinFile("assets/other/skin1.png"));
});

test("a save writes the manifest's other sheets as they are, then each skin's; nothing without a skins list", () => {
  const manifest = [{ id: 1, asset: "assets/hull.png", frame_width: 96, frame_height: 96 }, { id: 2, asset: "assets/old.png", skin_ships: [0] }];
  const design = { skins: [skin({ id: 2, name: "New" }), skin({ id: 3, ships: [1] })] };
  assert.deepEqual(sheetsToWrite(design, manifest, (id) => id === 3), [
    manifest[0],
    { id: 2, name: "New", asset: "assets/skins/skin2.png", skin_ships: [0] },
    { id: 3, name: "Ember", asset: "assets/skins/skin3.png", roll_asset: "assets/skins/skin3-roll.png", skin_ships: [1] },
  ]);
  assert.equal(sheetsToWrite(BLANK_DESIGN, manifest), null, "a design that never had skins leaves them as written");
  assert.deepEqual(sheetsToWrite({ skins: [] }, undefined), [], "the last skin removed: none written");
  assert.deepEqual(savedSet({ set: { name: "A" } }, { cosmetic: true }), { name: "A", cosmetic: true });
});

test("a sheet at a skin's path that no skin has (a skin removed, the pack reopened) isn't kept; a skin for no ship keeps its files but no row", () => {
  // The pack as last saved: skins 1 and 2 written by the tab, and a sheet of the author's own.
  const manifest = [
    { id: 1, name: "Old", asset: "assets/skins/skin1.png", skin_ships: [0] },
    { id: 2, name: "Kept", asset: "assets/skins/skin2.png", skin_ships: [0] },
    { id: 9, asset: "assets/hull.png" },
  ];
  const design = { skins: [skin({ id: 2, name: "Kept" }), skin({ id: 3, ships: [] })] };
  assert.deepEqual(sheetsToWrite(design, manifest).map((s) => s.id), [9, 2], "skin 1 is gone with its file; skin 3 has no ship");
  assert.deepEqual(otherSheetsOf(design, manifest), [manifest[2]]);
  // A kept sheet of the author's keeps its row, less a roll image at one of the tab's paths (which a save drops).
  assert.deepEqual(otherSheetsOf(design, [{ id: 9, asset: "assets/hull.png", roll_asset: "assets/skins/skin9-roll.png" }]), [{ id: 9, asset: "assets/hull.png" }]);
  // What a save leaves out, named: the rows at the tab's paths for no skin, and loose files there.
  const pack = ["assets/skins/skin1.png", "assets/skins/skin2.png", "assets/skins/skin3.png", "assets/skins/skin9-roll.png", "assets/hull.png"].map((path) => ({ path }));
  assert.deepEqual(leftOut(design, manifest, pack), [
    "sheet 1 (assets/skins/skin1.png): not a skin here",
    "assets/skins/skin9-roll.png: not a skin here",
  ]);
  assert.deepEqual(leftOut(BLANK_DESIGN, manifest, pack), [], "no skins list: the save leaves them as they are");
  assert.equal(skinsConfig("p", "1.0.0", design.skins).includes("Skin3"), false, "nor in the zone's settings");
  assert.deepEqual(grantLines([skin({ access: "earned", ships: [] })]), []);
});

test("a save's files and rows together: the tab's old files replaced, rows naming exactly the roll images written", () => {
  const f = (path) => ({ path, data: new Uint8Array([1]) });
  const pack = [f("scripts/main.lua"), f("assets/skins/skin1.png"), f("assets/skins/skin1-roll.png"), f("assets/skins/skin5.png")];
  const design = { skins: [skin({ id: 1 }), skin({ id: 2 })] };
  const { files, set } = skinsSave(design, pack, [f("assets/skins/skin1.png"), f("assets/skins/skin2.png"), f("assets/skins/skin2-roll.png")], {});
  assert.deepEqual(files.map((x) => x.path), ["scripts/main.lua", "assets/skins/skin1.png", "assets/skins/skin2.png", "assets/skins/skin2-roll.png"]);
  assert.deepEqual(set.ship_sheet.map((r) => [r.id, r.roll_asset ?? null]), [[1, null], [2, "assets/skins/skin2-roll.png"]]);
  const none = skinsSave(BLANK_DESIGN, pack, [], {});
  assert.equal(none.files, pack, "no skins list: the pack's files as they are");
  assert.deepEqual(none.set, {});
});

test("the page opens the Skins tab with each design it opens: a pack, and design.lua once it reads again", async () => {
  const src = await readFile(new URL("../../static/create/editor-page.js", import.meta.url), "utf8");
  const body = (name) => {
    const at = src.indexOf(`function ${name}(`);
    assert.ok(at >= 0, name);
    return src.slice(at, src.indexOf("\n  }\n", at));
  };
  assert.match(body("openDesignIn"), /makeEditor\(design, scripts\);\s*skinsReady = skinsView\.open\(\);/);
  assert.match(body("open"), /openDesignIn\(opened\.design, opened\.scripts\)/);
  const fixed = src.slice(src.indexOf("onFixed:"), src.indexOf("onBrokenText:"));
  assert.match(fixed, /openDesignIn\(design, ed\.scripts\)/);
  assert.equal(src.split("makeEditor(").length - 1, 2, "made only there (and defined): nothing makes an editor without the tab");
});

test("a nil or a number in the skins list is no skin, and nothing reading the list trips on it", () => {
  const design = { skins: [null, skin({ id: 1 }), 7] };
  assert.deepEqual(skinList(design).map((s) => s.id), [1]);
  assert.deepEqual(writtenSkins(design).map((s) => s.id), [1]);
  assert.deepEqual(sheetsToWrite(design, []).map((r) => r.id), [1]);
  assert.deepEqual(leftOut(design, [], [{ path: "assets/skins/skin1.png" }, { path: "assets/skins/skin4.png" }]), ["assets/skins/skin4.png: not a skin here"]);
});

test("a keyed table for skins is no list: no skins written, none left out, and the pack's files as they are", () => {
  const design = { skins: { a: skin({ id: 1 }) } };
  assert.deepEqual(skinList(design), []);
  assert.deepEqual(writtenSkins(design), []);
  assert.equal(sheetsToWrite(design, []), null);
  assert.deepEqual(otherSheetsOf(design, [{ id: 1, asset: "assets/hull.png" }]), [{ id: 1, asset: "assets/hull.png" }]);
  assert.deepEqual(leftOut(design, [], [{ path: "assets/skins/skin1.png" }]), []);
  assert.equal(newSkin(design).id, 1);
  const pack = [{ path: "assets/skins/skin1.png", data: new Uint8Array([1]) }];
  assert.equal(skinsSave(design, pack, [], {}).files, pack);
});

test("cosmetic is the author's choice: a skin never makes a pack cosmetic by itself", () => {
  const manifest = { ship_sheet: [] };
  assert.equal("cosmetic" in skinsSet({ skins: [skin()] }, manifest, () => false), false, "no choice made: left as written");
  assert.equal(skinsSet({ cosmetic: true, skins: [skin()] }, manifest, () => false).cosmetic, true);
  assert.equal(skinsSet({ cosmetic: false, skins: [skin()] }, manifest, () => false).cosmetic, false);
  assert.deepEqual(skinsSet({ ...BLANK_DESIGN, cosmetic: true }, {}, () => false), { cosmetic: true }, "no skins list: only the choice");
  assert.deepEqual(skinsSet(BLANK_DESIGN, {}, () => false), {});
  assert.equal(isCosmetic({}, { cosmetic: true }), true, "the manifest's, until the author chooses");
  assert.equal(isCosmetic({ cosmetic: false }, { cosmetic: true }), false);
  assert.equal(isCosmetic({}, {}), false);
  assert.equal(notCosmetic(BLANK_DESIGN), "");
  assert.equal(notCosmetic({ elements: [{}, {}], rules: [{}], counters: [] }), "2 elements, 1 rule");
});

test("a skin's problems: its name, ships, squad and sheet id", () => {
  assert.deepEqual(skinProblems(skin()), []);
  const f = (over, all) => skinProblems(skin(over), all).map((p) => `${p.field}: ${p.message}`);
  assert.deepEqual(f({ name: "" }), [`name: A skin's name is 1 to ${NAME_MAX} characters.`]);
  assert.deepEqual(f({ name: "x".repeat(33) }), [`name: A skin's name is 1 to ${NAME_MAX} characters.`]);
  // Counted in characters for the pack; but the zone's settings are read as Latin-1, so plain ASCII there.
  assert.deepEqual(f({ name: "é".repeat(33) }), [`name: A skin's name is 1 to ${NAME_MAX} characters.`]);
  assert.deepEqual(f({ name: "Émbre" }), ["name: Use plain letters, digits and punctuation (ASCII) for the zone's settings: the server reads global.conf as Latin-1, so other letters come out garbled."]);
  assert.deepEqual(f({ access: "squad", squad: "Équipe" }), ["squad: Use plain letters, digits and punctuation (ASCII) for the zone's settings: the server reads global.conf as Latin-1, so other letters come out garbled."]);
  assert.equal(skinRow(skin({ name: "é".repeat(32) })).name, "é".repeat(32), "the pack's row still has it");
  // Ships as design.lua may have them by hand: each 0 to 7, once; the row writes the valid ones once.
  assert.deepEqual(f({ ships: [0, 0] }), ["ships: Each ship is 0 (Warbird) to 7 (Shark), named once: design.lua has others."]);
  assert.deepEqual(f({ ships: [8] }), ["ships: Each ship is 0 (Warbird) to 7 (Shark), named once: design.lua has others."]);
  assert.deepEqual(skinRow(skin({ ships: [3, 0, 3, 9, 1.5] })).skin_ships, [0, 3]);
  // The settings and what's written use the same ships: 8 distinct but one out of range isn't "all".
  assert.equal(skinsConfig("p", "1.0.0", [skin({ ships: [0, 1, 2, 3, 4, 5, 6, 9] })]).split("\n")[3], "Skin1 = Warbird Javelin Spider Leviathan Terrier Weasel Lancaster, Ember");
  assert.equal(skinsConfig("p", "1.0.0", [skin({ ships: [8] })]).includes("Skin1"), false, "none valid: not written");
  assert.deepEqual(sheetsToWrite({ skins: [skin({ ships: [8] })] }, []), []);
  assert.deepEqual(f({ name: " Ember" }), ["name: A skin's name doesn't start or end with a space: the zone's settings would drop it."]);
  assert.deepEqual(f({ name: "Em;ber" }), ['name: A skin\'s name has no ";": in the zone\'s settings, it starts a comment.']);
  assert.deepEqual(f({ name: "Ember, the gold" }), [], "a comma is fine: the settings split at the first one");
  assert.deepEqual(f({ ships: [] }), ["ships: Pick at least one ship that may wear it."]);
  assert.deepEqual(f({ access: "squad" }), ["squad: Name the squad whose members may wear it."]);
  assert.deepEqual(f({ access: "squad", squad: "Van=guard" }), ['squad: A squad name for the settings has no ";", "=", ":", "[" or "]".']);
  assert.deepEqual(f({ access: "squad", squad: "Vanguard" }), []);
  assert.deepEqual(f({ id: 0 }), ["id: A skin's sheet id is a whole number from 1 to 65535."]);
  assert.deepEqual(f({}, [skin(), skin()]), ["id: Sheet id 1 is used twice."]);
});

test("the zone's settings name the pack, each skin's ships and name, and who may wear it", () => {
  const skins = [
    skin({ id: 1, name: "Ember", ships: [0] }),
    skin({ id: 2, name: "Gold, the best", ships: [1, 0], access: "staff" }),
    skin({ id: 3, name: "Squad", ships: [0, 1, 2, 3, 4, 5, 6, 7], access: "squad", squad: " Vanguard " }),
    skin({ id: 4, name: "Reward", ships: [7], access: "earned" }),
    skin({ id: 5, name: "Also", ships: [2], access: "squad", squad: "Vanguard" }),
  ];
  assert.equal(skinsConfig("myzone.skins", "1.2.0", skins), [
    "; The pack must be offered too: in [Packs], Optional = myzone.skins 1.2.0",
    "[Skins]",
    "Pack = myzone.skins",
    "Skin1 = Warbird, Ember",
    "Skin2 = Warbird Javelin, Gold, the best",
    "Skin3 = all, Squad",
    "Skin4 = Shark, Reward",
    "Skin5 = Spider, Also",
    "Free = 1",
    "Staff = 2",
    "",
    "[SkinSquads]",
    "Vanguard = 3 5",
    "",
  ].join("\n"));
  assert.deepEqual(grantLines(skins), ["?grant skin <player>:4"]);
  assert.equal(skinsConfig("p", "1.0.0", [skin({ access: "earned" })]).includes("Free"), false, "no empty lists");
  assert.equal(shipsWords([5, 1, 1]), "Javelin Weasel");
});

test("a cosmetic pack starts with one skin for the Warbird; a blank design with none", () => {
  const d = startingDesign("cosmetic");
  assert.equal(d.cosmetic, true);
  assert.equal(d.skins.length, 1);
  assert.deepEqual(d.skins[0].ships, [0]);
  assert.equal(startingDesign(null), BLANK_DESIGN);
  assert.equal(BLANK_DESIGN.skins, undefined, "the blank design isn't changed");
});

test("Make the pack: a cosmetic start opens on the Skins tab with its files copied, so it saves at once", async () => {
  const runtimeText = await readFile(new URL("../../static/create/designer/runtime.lua", import.meta.url), "utf8");
  const fields = { pack_id: "me.looks", version: "0.1.0", name: "Looks", description: "Made.", authors: [] };
  const made = await makeNewPack({ fields, kind: "cosmetic", runtimeText });
  assert.equal(made.report.ok, true);
  assert.equal(made.report.manifest.api_version, 2);
  assert.deepEqual(Object.keys(made.editor).sort(), ["files", "packId", "recipe", "report", "tab"]);
  assert.equal(made.editor.tab, "skins");
  assert.equal(made.editor.packId, "me.looks");
  assert.notEqual(made.editor.files, made.report.files, "a copy: the editor counts the pack changed and saves it");
  assert.deepEqual(made.editor.files, made.report.files);
  const design = readDesign(new TextDecoder().decode(made.report.files.find((f) => f.path === "scripts/designer/design.lua").data)).design;
  assert.equal(design.cosmetic, true);
  assert.deepEqual(design.skins.map((s) => [s.id, s.ships]), [[1, [0]]]);
  // A blank design: the files as opened (nothing to save yet) and no tab; a recipe is passed on.
  const blank = await makeNewPack({ fields, runtimeText, recipe: "timer" });
  assert.equal(blank.editor.files, blank.report.files);
  assert.equal("tab" in blank.editor, false);
  assert.equal(blank.editor.recipe, "timer");
  await assert.rejects(makeNewPack({ fields: { ...fields, version: "1" }, runtimeText }), /version/i);
});

test("the start page makes a new pack with makeNewPack, passing the form's kind and recipe", async () => {
  const src = await readFile(new URL("../../static/create/start.js", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("async function newDesign("), src.indexOf("\n}\n", src.indexOf("async function newDesign(")));
  assert.match(fn, /makeNewPack\(\{ fields, kind: pendingKind, recipe: pendingRecipe, runtimeText: await runtime\(\) \}\)/);
  assert.match(fn, /bytes: made\.zip/);
  assert.match(fn, /openEditor\(made\.editor\)/);
  assert.match(src, /useForm\(null, "cosmetic"\)/, "the cosmetic button sets the kind");
});

test("the skins, their art included, go through design.lua and back", () => {
  const d = { ...BLANK_DESIGN, skins: [{ ...skin({ access: "squad", squad: "Vanguard" }), art: artRows(starterArt()) }] };
  const back = readDesign(writeDesign(d));
  assert.equal(back.ok, true);
  assert.deepEqual(back.design.skins, d.skins);
});

test("the manifest rewritten with the skins' sheets: old [[ship_sheet]] tables go, the rest stays, and it reads back", () => {
  const text = [
    'pack_id = "p"', 'version = "0.1.0"', "api_version = 2", 'name = "P"', 'description = "d"', 'authors = ["a"]',
    "", "# a comment the rewrite keeps", "[[ship_sheet]]", "id = 1", 'asset = "assets/hull.png"', "# inside the table: goes with it",
    "", "[[ship_sheet]]", "id = 2", 'asset = "assets/skins/skin2.png"', "skin_ships = [0]", "", "[files]", '"x" = "y"', "",
  ].join("\n");
  const manifest = readToml(text).value;
  const design = { cosmetic: true, skins: [skin({ id: 2, name: "Gold" })] };
  const set = skinsSet(design, manifest, () => true);
  const hashes = [["assets/hull.png", "a".repeat(64)], ["assets/skins/skin2-roll.png", "b".repeat(64)], ["assets/skins/skin2.png", "c".repeat(64)]];
  const out = rewriteManifest(text, set, hashes);
  assert.equal(rewriteProblem(text, set, hashes, out), "");
  const read = readToml(out).value;
  assert.equal(read.cosmetic, true);
  assert.deepEqual(read.ship_sheet, [
    { id: 1, asset: "assets/hull.png" },
    { id: 2, name: "Gold", asset: "assets/skins/skin2.png", roll_asset: "assets/skins/skin2-roll.png", skin_ships: [0] },
  ]);
  assert.match(out, /# a comment the rewrite keeps/);
  assert.doesNotMatch(out, /inside the table/);
  assert.equal(out.match(/\[\[ship_sheet\]\]/g).length, 2);
});

test("checks for art that breaks the rules: the sheet's reason, the roll's, and the pixels cut off", () => {
  const art = blank();
  art.data.set([255, 255, 255, 255], 0);
  const c = skinChecks(art);
  assert.match(c.sheet, /^Frame 0 has 1 solid pixels; a skin needs at least 200 in every frame\.$/);
  assert.equal(c.roll.bad.length, 400);
  assert.equal(c.rollImg, null, "a roll that fails isn't written");
  assert.equal(c.cut, "1 solid pixel is outside the circle, so the corners are cut off as the ship turns.");
  assert.equal(skinChecks(starterArt(), { roll: "none" }).roll, null);
  assert.equal(skinChecks(starterArt(), { roll: "none" }).rollImg, null);
  assert.match(skinChecks(starterArt(), { roll: "imported" }).roll.message, /No roll image imported yet/);
  const mine = rollOf(starterArt());
  assert.equal(skinChecks(starterArt(), { roll: "imported", imported: mine }).rollImg, mine);
});
