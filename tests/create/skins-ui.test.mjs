// The Skins tab's wiring on the small DOM stand-in (dom.mjs), with the design editor: drawing (one
// undo step a stroke, in the editor's one undo), mirror, fill, pick, recolouring, importing a
// picture and a roll image, the skin's fields and the zone's settings, adding and removing skins,
// and the files a save writes. Run with: node --test tests/create/

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { page, installDocument, tick, El } from "./dom.mjs";
import { createSkinsView, newSkin, sheetPath, rollPath, starterArt, skinChecks } from "../../static/create/skins-page.js";
import { createTrySkin, NO_HOOK, cantRun } from "../../static/create/try-skin.js";
import { Editor } from "../../static/create/editor.js";
import { BLANK_DESIGN } from "../../static/create/open.js";
import { artRows, artFromRows, blank, decodePng, encodePng, frameOf, rollOf, sheetOf, turned, ART } from "../../static/create/skin-art.js";
import { png } from "./png.mjs";

let undo = () => {};
after(() => undo());

const pixel = (art, x, y) => [...art.data.subarray((y * ART + x) * 4, (y * ART + x) * 4 + 4)];
const rowsOf = (ed, i = 0) => ed.design.skins[i].art;

function setup({ design = { ...BLANK_DESIGN, skins: [newSkin(BLANK_DESIGN)] }, files = [], manifest = {} } = {}) {
  const { $, el, body } = page(["s-view"]);
  undo = installDocument(body);
  const ed = new Editor(structuredClone(design));
  const session = { packId: "myzone.skins", version: "0.2.0", files, report: { manifest } };
  let arts = 0, checked = 0;
  // The real checks, counted.
  const check = (...a) => { checked++; return skinChecks(...a); };
  const view = createSkinsView({ host: $("s-view"), el, ed: () => ed, session: () => session, onArt: () => { arts++; }, check });
  ed.onChange(() => view.render());
  return { $, body, ed, view, session, arts: () => arts, checked: () => checked };
}

test("a stroke is one undo step in the design editor's undo; mirror draws both halves", async () => {
  const { ed, view } = setup();
  await view.open();
  view.setTool("pen", "#ff0000");
  view.beginStroke();
  view.strokeTo(2, 1);
  view.strokeTo(6, 1); // joined: 3, 4 and 5 too
  assert.deepEqual(rowsOf(ed), artRows(starterArt()), "the design changes once, when the stroke ends");
  view.endStroke();
  for (let x = 2; x <= 6; x++) assert.deepEqual(pixel(view.art(), x, 1), [255, 0, 0, 255], `pixel ${x}`);
  assert.deepEqual(pixel(artFromRows(rowsOf(ed)), 4, 1), [255, 0, 0, 255], "the design holds the art");
  ed.undo();
  assert.deepEqual(pixel(view.art(), 4, 1), [0, 0, 0, 0], "the whole stroke goes at once");
  ed.redo();
  assert.deepEqual(pixel(view.art(), 4, 1), [255, 0, 0, 255]);
  view.setMirror(true);
  view.setTool("erase");
  view.apply(4, 1);
  assert.deepEqual(pixel(view.art(), 4, 1)[3], 0);
  view.setTool("pen", "#00ff00");
  view.apply(0, 0);
  assert.deepEqual(pixel(view.art(), 35, 0), [0, 255, 0, 255], "mirrored to the other side");
});

test("a stroke doesn't check the sheet and roll frames at each pixel, only once it ends", async () => {
  const { ed, view, checked } = setup();
  await view.open();
  view.setTool("erase");
  view.beginStroke();
  const before = checked();
  view.strokeTo(0, 18);
  view.strokeTo(35, 18); // 36 pixels, through the hull
  assert.equal(checked(), before, "no check while the stroke is drawn");
  assert.equal(pixel(view.art(), 18, 18)[3], 0, "the art shows the stroke as it's drawn");
  assert.equal(pixel(artFromRows(ed.design.skins[0].art), 18, 18)[3], 255, "the design is untouched until the stroke ends");
  view.endStroke();
  assert.equal(checked(), before + 1, "one check, once it ends");
  assert.equal(pixel(view.art(), 18, 18)[3], 0);
  assert.equal(pixel(artFromRows(ed.design.skins[0].art), 18, 18)[3], 0, "the design has the stroke once it ends");
});

// The art's pointer handlers, as a browser calls them, with the canvas 36 pixels across at (0, 0).
function pointer($, type, pointerId, x, y) {
  const c = $("s-art");
  c.getBoundingClientRect = () => ({ left: 0, top: 0, width: 36, height: 36 });
  for (const f of c.listeners[type] ?? []) f({ type, pointerId, clientX: x + 0.5, clientY: y + 0.5 });
}

test("one pointer draws at a time: a second finger or a palm neither draws nor ends the stroke", async () => {
  const { $, ed, view } = setup();
  await view.open();
  view.setTool("pen", "#ff0000");
  pointer($, "pointerdown", 1, 2, 2);
  pointer($, "pointerdown", 2, 30, 30);
  pointer($, "pointermove", 2, 30, 31);
  pointer($, "pointermove", 1, 5, 2);
  pointer($, "pointerup", 2, 30, 31);
  assert.equal(pixel(artFromRows(ed.design.skins[0].art), 3, 2)[3], 0, "still open: the other pointer lifting doesn't end it");
  pointer($, "pointerup", 1, 5, 2);
  const art = artFromRows(ed.design.skins[0].art);
  for (let x = 2; x <= 5; x++) assert.deepEqual(pixel(art, x, 2), [255, 0, 0, 255], `pixel ${x}`);
  assert.equal(pixel(art, 30, 30)[3], 0);
  // A line joined from the other pointer's (30, 31) to (5, 2) would cross (10, 8), outside the hull.
  assert.equal(pixel(art, 10, 8)[3], 0, "no line joined across to the other pointer");
  ed.undo();
  assert.equal(pixel(view.art(), 3, 2)[3], 0, "one undo step");
});

test("an undo in the middle of a drag drops the stroke, and nothing is written over the undo", async () => {
  const { $, ed, view } = setup();
  await view.open();
  await $("s-name").type("Ember");
  view.setTool("pen", "#ff0000");
  pointer($, "pointerdown", 1, 2, 2);
  pointer($, "pointermove", 1, 6, 2);
  ed.undo(); // Ctrl+Z with the button held
  assert.equal(ed.design.skins[0].name, "Skin 1");
  assert.equal(pixel(view.art(), 4, 2)[3], 0, "the art as the design has it");
  pointer($, "pointerup", 1, 6, 2); // on the new canvas: no stroke to end
  assert.equal(ed.design.skins[0].name, "Skin 1");
  assert.equal(pixel(artFromRows(ed.design.skins[0].art), 4, 2)[3], 0);
  assert.equal(ed.canRedo, true, "the undo stands");
  // And an undo that takes away the last skin mid-drag doesn't throw.
  const two = setup({ design: { ...BLANK_DESIGN, skins: [] } });
  await two.view.open();
  two.$("s-add").click();
  two.view.setTool("pen", "#ff0000");
  pointer(two.$, "pointerdown", 1, 2, 2);
  two.ed.undo();
  assert.deepEqual(two.ed.design.skins, []);
  assert.doesNotThrow(() => two.view.endStroke());
});

test("fill floods a colour, pick takes one and goes back to the pen, and changes reach the checks", async () => {
  const { $, ed, view } = setup();
  await view.open();
  view.setTool("fill", "#0000ff");
  view.apply(0, 0);
  assert.deepEqual(pixel(view.art(), 35, 35), [0, 0, 255, 255], "the clear background, all of it");
  assert.match($("s-checks").textContent, /off centre|solid pixels|pass/);
  view.setTool("pick");
  view.apply(18, 20);
  const colour = $("s-colour").value;
  assert.equal(colour, "#d2d7e1", "the hull's colour");
  assert.equal($("s-tool-pen").getAttribute("aria-pressed"), "true");
  assert.ok(ed.canUndo);
});

test("the checks pass for the simple hull, and name the rule a blank skin breaks; the art cut off is a note", async () => {
  const { $, view, ed } = setup();
  await view.open();
  assert.match($("s-checks").textContent, /All 40 frames pass/);
  assert.match($("s-checks").textContent, /Roll frames made from the art: all 400 pass/);
  $("s-clear").click();
  await tick();
  assert.match($("s-checks").textContent, /Frame 0 has 0 solid pixels; a skin needs at least 200 in every frame\./);
  assert.match($("s-checks").textContent, /400 of 400 roll frames fail/);
  assert.match($("s-checks").textContent, /the game draws this skin level/);
  assert.equal($("s-row-1").textContent.includes("Needs a fix"), true);
  ed.undo();
  view.setTool("pen", "#ffffff");
  view.apply(0, 0);
  assert.match($("s-checks").textContent, /1 solid pixel is outside the circle/);
});

test("recolouring a part: the art's colours as swatches, then the part made the new colour", async () => {
  const { $, view, ed } = setup();
  await view.open();
  const swatches = $("s-view").all().filter((e) => e.className === "c2-swatch");
  assert.deepEqual(swatches.map((s) => s.getAttribute("aria-label")), ["#d2d7e1, 196 pixels", "#5a6478, 80 pixels", "#96c8ff, 36 pixels"]);
  assert.equal($("s-recolour").disabled, true, "nothing picked yet");
  await swatches[0].fire("click");
  assert.equal($("s-recolour").textContent, "Recolour 196 pixels");
  $("s-to").value = "#ff8000";
  await $("s-to").fire("input");
  await $("s-recolour").fire("click");
  assert.deepEqual(pixel(view.art(), 18, 20), [255, 128, 0, 255]);
  assert.equal($("s-view").all().filter((e) => e.className === "c2-swatch")[0].getAttribute("aria-label"), "#ff8000, 196 pixels");
  ed.undo();
  assert.deepEqual(pixel(view.art(), 18, 20), [210, 215, 225, 255]);
});

test("importing a picture fits it into the art; one that isn't a picture is said", async () => {
  const { $, view } = setup();
  await view.open();
  const picture = png(100, 50, (x, y) => (x > 40 && x < 60 ? [255, 255, 0, 255] : [0, 0, 0, 0]));
  await view.importPicture({ name: "ship.png", arrayBuffer: async () => picture.buffer.slice(picture.byteOffset, picture.byteOffset + picture.byteLength) });
  assert.deepEqual(pixel(view.art(), 18, 18), [255, 255, 0, 255]);
  assert.equal(pixel(view.art(), 2, 18)[3], 0);
  await view.importPicture({ name: "notes.txt", arrayBuffer: async () => new TextEncoder().encode("hello").buffer });
  assert.equal($("s-msg").textContent, "notes.txt isn't a picture this browser can read.");
});

test("an import goes to the skin it was chosen for, even if another is picked while it reads", async () => {
  const two = { ...BLANK_DESIGN, skins: [newSkin(BLANK_DESIGN), { ...newSkin(BLANK_DESIGN), id: 2, name: "Skin 2" }] };
  const { ed, view } = setup({ design: two });
  await view.open();
  view.select(1);
  const picture = png(100, 50, (x, y) => (x > 40 && x < 60 ? [255, 255, 0, 255] : [0, 0, 0, 0]));
  let release;
  const gate = new Promise((r) => { release = r; });
  const reading = view.importPicture({ name: "ship.png", arrayBuffer: async () => { await gate; return picture.buffer.slice(picture.byteOffset, picture.byteOffset + picture.byteLength); } });
  view.select(2);
  release();
  await reading;
  assert.deepEqual(pixel(artFromRows(ed.design.skins[0].art), 18, 18), [255, 255, 0, 255], "skin 1 has it");
  assert.deepEqual(ed.design.skins[1].art, artRows(starterArt()), "skin 2 as it was");
  // A roll image for a skin removed while it reads is dropped, without an error.
  let release2;
  const gate2 = new Promise((r) => { release2 = r; });
  const good = await encodePng(rollOf(starterArt()));
  const rolling = view.importRoll({ name: "roll.png", arrayBuffer: async () => { await gate2; return good.buffer.slice(good.byteOffset, good.byteOffset + good.byteLength); } });
  view.remove(2);
  release2();
  await rolling;
  assert.deepEqual(ed.design.skins.map((x) => [x.id, x.roll]), [[1, "made"]]);
});

test("opening a pack while a stroke is open drops the stroke", async () => {
  const { ed, view, session } = setup();
  await view.open();
  view.setTool("pen", "#ff0000");
  view.beginStroke();
  view.strokeTo(2, 2);
  // Another pack in place of this one (as opening a pack does): its skin 1 has no art in its design, so
  // its sheet is read, and the pointer lifts while it is.
  const other = blank();
  for (let y = 2; y < 34; y++) for (let x = 6; x < 30; x++) other.data.set([0, 200, 0, 255], (y * ART + x) * 4);
  delete ed.design.skins[0].art;
  session.files = [{ path: sheetPath(1), data: await encodePng(sheetOf(other)) }];
  const opening = view.open();
  assert.doesNotThrow(() => view.endStroke());
  await opening;
  assert.deepEqual(pixel(view.art(), 18, 18), [0, 200, 0, 255], "the new pack's art");
  assert.equal(ed.design.skins[0].art, undefined);
  assert.equal(ed.canUndo, false, "nothing written");
});

test("the skin's name, ships and who may wear it change the design (typing is one undo step) and the zone's settings", async () => {
  const { $, ed, view } = setup();
  await view.open();
  await $("s-name").type("E");
  await $("s-name").type("Em");
  await $("s-name").type("Ember");
  assert.equal(ed.design.skins[0].name, "Ember");
  $("s-ship-1").checked = true;
  await $("s-ship-1").fire("change");
  assert.deepEqual(ed.design.skins[0].ships, [0, 1]);
  $("s-access").value = "squad";
  await $("s-access").fire("change");
  assert.match($("s-squad-msg").textContent, /Name the squad/);
  await $("s-squad").type("Vanguard");
  assert.equal($("s-config").value, [
    "; The pack must be offered too: in [Packs], Optional = myzone.skins 0.2.0", "[Skins]", "Pack = myzone.skins",
    "Skin1 = Warbird Javelin, Ember", "", "[SkinSquads]", "Vanguard = 1", ""].join("\n"));
  $("s-access").value = "earned";
  await $("s-access").fire("change");
  assert.equal(ed.design.skins[0].squad, undefined, "the squad goes with the squad choice");
  assert.equal($("s-grants").textContent, "?grant skin <player>:1");
  // Back through earned, the squad typed, squad, the ship: then the name, typed, in one step.
  for (let i = 0; i < 4; i++) ed.undo();
  assert.equal(ed.design.skins[0].name, "Ember");
  assert.deepEqual(ed.design.skins[0].ships, [0]);
  ed.undo();
  assert.equal(ed.design.skins[0].name, "Skin 1", "the name typed is one step");
  assert.equal(ed.canUndo, false);
  await $("s-name").type(";");
  assert.match($("s-name-msg").textContent, /has no ";"/);
});

test("adding and removing skins; an undo puts a removed skin back with its art", async () => {
  const { $, ed, view } = setup({ manifest: { ship_sheet: [{ id: 2, asset: "assets/hull.png" }] } });
  await view.open();
  $("s-add").click();
  assert.deepEqual(ed.design.skins.map((s) => s.id), [1, 3], "sheet 2 is the manifest's");
  assert.equal(view.selected(), 3);
  assert.match($("s-view").textContent, /Also in manifest\.toml: sheet 2\. They're kept as written/);
  view.setTool("pen", "#ff00ff");
  view.apply(1, 1);
  $("s-remove").click();
  assert.deepEqual(ed.design.skins.map((s) => s.id), [1]);
  ed.undo();
  assert.deepEqual(ed.design.skins.map((s) => s.id), [1, 3]);
  assert.deepEqual(pixel(artFromRows(ed.design.skins[1].art), 1, 1), [255, 0, 255, 255]);
  view.select(3);
  assert.deepEqual(pixel(view.art(), 1, 1), [255, 0, 255, 255]);
});

test("a save writes each skin's sheet and its roll image, as the art makes them; none when it's off or breaks the rules", async () => {
  const { ed, view } = setup({ design: { ...BLANK_DESIGN, skins: [newSkin(BLANK_DESIGN), { ...newSkin({ skins: [{ id: 1 }] }), roll: "none" }] } });
  await view.open();
  const files = await view.files();
  assert.deepEqual(files.map((f) => f.path), [sheetPath(1), rollPath(1), sheetPath(2)]);
  const sheet = await decodePng(files[0].data);
  assert.deepEqual(sheet.data, sheetOf(starterArt()).data);
  assert.deepEqual((await decodePng(files[1].data)).data, rollOf(starterArt()).data);
  assert.equal(view.rollOk(1), true);
  assert.equal(view.rollOk(2), false);
  // Art too thin to roll: the sheet still, the roll image not.
  const thin = blank();
  for (let y = 4; y < 32; y++) for (let x = 7; x < 29; x++) if (y < 14 || Math.abs(x - 18) < 3) thin.data.set([255, 255, 255, 255], (y * ART + x) * 4);
  ed.change((d) => { d.skins[0].art = artRows(thin); });
  view.render();
  assert.deepEqual((await view.files()).map((f) => f.path), [sheetPath(1), sheetPath(2)]);
  assert.equal(view.rollOk(1), false);
});

test("a skin with no art in its design takes it from its sheet's frame 0, and an undo goes back to it", async () => {
  const art = starterArt();
  art.data.set([255, 0, 0, 255], 0);
  const sheetBytes = await encodePng(sheetOf(art));
  const design = { ...BLANK_DESIGN, skins: [{ id: 1, name: "Old", ships: [0], roll: "made", access: "free" }] };
  const { ed, view } = setup({ design, files: [{ path: sheetPath(1), data: sheetBytes }] });
  await view.open();
  assert.deepEqual(pixel(view.art(), 0, 0), [255, 0, 0, 255]);
  view.setTool("pen", "#00ff00");
  view.apply(0, 0);
  assert.deepEqual(pixel(view.art(), 0, 0), [0, 255, 0, 255]);
  assert.ok(Array.isArray(ed.design.skins[0].art), "drawn: the art is in the design now");
  ed.undo();
  assert.equal(ed.design.skins[0].art, undefined);
  view.render();
  assert.deepEqual(pixel(view.art(), 0, 0), [255, 0, 0, 255], "back to the sheet's art");
});

test("choosing a roll mode checks the roll frames it makes at once, not the last mode's", async () => {
  const thin = blank();
  for (let y = 4; y < 32; y++) for (let x = 7; x < 29; x++) if (y < 14 || Math.abs(x - 18) < 3) thin.data.set([255, 255, 255, 255], (y * ART + x) * 4);
  const design = { ...BLANK_DESIGN, skins: [{ ...newSkin(BLANK_DESIGN), roll: "none", art: artRows(thin) }] };
  const { $, ed, view } = setup({ design });
  await view.open();
  assert.match($("s-checks").textContent, /No roll frames/);
  $("s-roll-made").checked = true;
  await $("s-roll-made").fire("change");
  assert.equal(ed.design.skins[0].roll, "made");
  assert.match($("s-checks").textContent, /of 400 roll frames fail/);
  // My own roll image: no file picker opened, and the checks say there's none yet.
  let picked = 0;
  $("s-rollfile").click = () => { picked++; };
  await $("s-roll-imported").fire("change");
  assert.equal(ed.design.skins[0].roll, "imported");
  assert.equal(picked, 0);
  assert.match($("s-checks").textContent, /No roll image imported yet/);
});

test("an undo that changes only the roll mode checks the mode it goes back to", async () => {
  const thin = blank();
  for (let y = 4; y < 32; y++) for (let x = 7; x < 29; x++) if (y < 14 || Math.abs(x - 18) < 3) thin.data.set([255, 255, 255, 255], (y * ART + x) * 4);
  const { $, ed, view } = setup({ design: { ...BLANK_DESIGN, skins: [{ ...newSkin(BLANK_DESIGN), art: artRows(thin) }] } });
  await view.open();
  assert.match($("s-checks").textContent, /of 400 roll frames fail/);
  $("s-roll-none").checked = true;
  await $("s-roll-none").fire("change");
  assert.match($("s-checks").textContent, /No roll frames/);
  ed.undo();
  assert.equal(ed.design.skins[0].roll, "made");
  assert.match($("s-checks").textContent, /of 400 roll frames fail/);
  ed.redo();
  assert.match($("s-checks").textContent, /No roll frames/);
});

test("with no roll image to show, the viewer draws the frame level and says so", async () => {
  const { $, view } = setup({ design: { ...BLANK_DESIGN, skins: [{ ...newSkin(BLANK_DESIGN), roll: "imported" }] } });
  await view.open();
  $("s-rollview").value = "9";
  await $("s-rollview").fire("change");
  assert.equal($("s-frame-label").textContent, "Frame 0 (0°), level: no roll image to show");
});

test("a sheet at a skin's path that isn't a skin here is named, with what a save does to it", async () => {
  const { $, view } = setup({ manifest: { ship_sheet: [{ id: 4, asset: "assets/skins/skin4.png", skin_ships: [0] }, { id: 9, asset: "assets/hull.png" }] } });
  await view.open();
  assert.equal($("s-dropped").textContent, "A save leaves out, under assets/skins/ (which belongs to this tab): sheet 4 (assets/skins/skin4.png): not a skin here. To keep one, undo its removal, or move it (and its row) elsewhere.");
  assert.match($("s-view").textContent, /Also in manifest\.toml: sheet 9\./);
});

test("a skin with no ship picked: its row is named as left out, with picking a ship as the way to keep it", async () => {
  const design = { ...BLANK_DESIGN, skins: [{ ...newSkin(BLANK_DESIGN), ships: [] }] };
  const { $, view } = setup({ design, manifest: { ship_sheet: [{ id: 1, asset: "assets/skins/skin1.png", skin_ships: [0] }] } });
  await view.open();
  assert.equal($("s-dropped").textContent, "A save leaves out, under assets/skins/ (which belongs to this tab): sheet 1 (assets/skins/skin1.png): its skin has no ship (0 to 7) picked (its art is kept). To keep one, pick a ship for its skin, undo its removal, or move it (and its row) elsewhere.");
});

test("a skin with every ship unticked keeps its imported roll image: written, and read back when the pack reopens", async () => {
  const { $, ed, view, session } = setup();
  await view.open();
  const good = await encodePng(rollOf(starterArt()));
  await view.importRoll({ name: "roll.png", arrayBuffer: async () => good.buffer.slice(good.byteOffset, good.byteOffset + good.byteLength) });
  $("s-ship-0").checked = false;
  await $("s-ship-0").fire("change");
  assert.deepEqual(ed.design.skins[0].ships, []);
  const files = await view.files();
  assert.deepEqual(files.map((f) => f.path), [sheetPath(1), rollPath(1)], "the sheet and the imported roll image are still written");
  assert.deepEqual((await decodePng(files[1].data)).data, rollOf(starterArt()).data);
  // Reopened from what the save wrote, with a ship picked again: the roll image is there.
  session.files = files;
  await view.open();
  $("s-ship-0").checked = true;
  await $("s-ship-0").fire("change");
  assert.equal(view.rollOk(1), true, "the imported roll image came back");
  assert.deepEqual((await decodePng((await view.files())[1].data)).data, rollOf(starterArt()).data);
});

test("a sheet kept as it was (it didn't read) is kept for a skin with no ship too", async () => {
  const junk = new Uint8Array([1, 2, 3]);
  const design = { ...BLANK_DESIGN, skins: [{ ...newSkin(BLANK_DESIGN), art: undefined, ships: [] }] };
  const { view } = setup({ design, files: [{ path: sheetPath(1), data: junk }] });
  await view.open();
  assert.deepEqual((await view.files()).map((f) => [f.path, f.data]), [[sheetPath(1), junk]]);
});

test("design.lua's skins as a keyed table is no list: the tab shows no skins and says why; adding one makes a list", async () => {
  const design = { ...BLANK_DESIGN, skins: { a: { id: 1, name: "Hand", ships: [0] } } };
  const { $, ed, view } = setup({ design });
  await view.open();
  assert.equal(view.selected(), null);
  assert.deepEqual(await view.files(), []);
  assert.match($("s-none").textContent, /design\.lua's skins isn't a list/);
  await $("s-add").fire("click");
  assert.equal(Array.isArray(ed.design.skins), true);
  assert.deepEqual(ed.design.skins.map((s) => s.id), [1]);
  assert.equal($("s-none"), null);
});

test("design.lua repaired: the tab reads the design that opens, so the save keeps its sheets and roll images", async () => {
  // The pack as saved: skin 1's art only in its sheet, and an imported roll image.
  const art = turned(starterArt(), 0);
  const sheet = await encodePng(sheetOf(art)), roll = await encodePng(rollOf(art));
  const files = [{ path: sheetPath(1), data: sheet }, { path: rollPath(1), data: roll }];
  const skin = { ...newSkin(BLANK_DESIGN), art: undefined, roll: "imported" };
  const { el, body, $ } = page(["s-view"]);
  undo();
  undo = installDocument(body);
  const session = { packId: "p", version: "1.0.0", files, report: { manifest: {} } };
  // design.lua didn't read: the editor holds a blank design while Files & Lua shows the text.
  let ed = new Editor(structuredClone(BLANK_DESIGN));
  const view = createSkinsView({ host: $("s-view"), el, ed: () => ed, session: () => session });
  await view.open();
  // Fixed: the design opens with the skin. Without reading it again, the save has no art for it.
  ed = new Editor(structuredClone({ ...BLANK_DESIGN, skins: [skin] }));
  assert.deepEqual((await view.files()).map((f) => f.path), [], "read before the fix, the tab has nothing of skin 1");
  await view.open();
  assert.deepEqual((await view.files()).map((f) => f.path), [sheetPath(1), rollPath(1)], "read again, both are written");
});

test("Copy says it copied", async () => {
  const { $, view } = setup();
  await view.open();
  let copied = null;
  const had = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { value: { clipboard: { writeText: async (t) => { copied = t; } } }, configurable: true });
  try {
    await $("s-copy").fire("click");
    assert.equal(copied, $("s-config").value);
    assert.equal($("s-copy").textContent, "Copied");
  } finally { if (had) Object.defineProperty(globalThis, "navigator", had); else delete globalThis.navigator; }
});

test("the keyboard draws on the art: arrows move the pixel, Space draws it, one undo step", async () => {
  const { $, ed, view } = setup();
  await view.open();
  view.setTool("pen", "#ff0000");
  const key = (k, shiftKey = false) => { for (const f of $("s-art").listeners.keydown) f({ key: k, shiftKey, preventDefault() {} }); };
  key("ArrowUp", true); key("ArrowUp", true); key("ArrowUp", true); key("ArrowUp", true); key("ArrowLeft");
  assert.equal($("s-cursor").textContent, "Pixel 18, 3");
  key(" ");
  assert.deepEqual(pixel(view.art(), 17, 2), [255, 0, 0, 255]);
  assert.equal($("s-view").all().filter((e) => e.className === "c2-swatch").at(-1).getAttribute("aria-label"), "#ff0000, 1 pixel");
  key("ArrowUp", true);
  assert.equal($("s-cursor").textContent, "Pixel 18, 1", "kept inside the art");
  ed.undo();
  assert.equal(pixel(view.art(), 17, 2)[3], 0);
});

test("the frame slider pauses the preview and its button says Play", async () => {
  const { $, view } = setup();
  await view.open();
  $("s-frame").value = "3";
  await $("s-frame").fire("input");
  assert.equal($("s-play").textContent, "Play");
  assert.equal($("s-frame-label").textContent, "Frame 3 (27°), level");
});

test("the cosmetic choice: ticked for a cosmetic start, a warning when the design also plays, and undoable", async () => {
  const { $, ed, view } = setup({ design: { ...BLANK_DESIGN, cosmetic: true, skins: [newSkin(BLANK_DESIGN)] } });
  await view.open();
  assert.equal($("s-cosmetic").checked, true);
  assert.match($("s-cosmetic-msg").textContent, /Players can turn it off/);
  ed.change((d) => { d.rules = [{ id: "r1" }]; });
  assert.match($("s-cosmetic-msg").textContent, /also has 1 rule on the Design and When tabs/);
  $("s-cosmetic").checked = false;
  await $("s-cosmetic").fire("change");
  assert.equal(ed.design.cosmetic, false);
  assert.match($("s-cosmetic-msg").textContent, /^Not cosmetic/);
  ed.undo();
  assert.equal(ed.design.cosmetic, true);
});

test("a save's files come from the design it's given, not an edit made while they're encoded", async () => {
  const { ed, view } = setup();
  await view.open();
  const snapshot = ed.design;
  view.setTool("pen", "#ff0000");
  view.apply(0, 0); // after the save took its design
  const out = await view.files(snapshot);
  assert.deepEqual(frameOf(await decodePng(out[0].data), 0).data, starterArt().data);
  assert.deepEqual(pixel(frameOf(await decodePng((await view.files())[0].data), 0), 0, 0), [255, 0, 0, 255]);
});

test("a sheet this page can't read as a skin is kept as it is, until the art is started again", async () => {
  const odd = png(40, 40, () => [1, 2, 3, 255]);
  const design = { ...BLANK_DESIGN, skins: [{ id: 1, name: "Odd", ships: [0], roll: "made", access: "free" }] };
  const { $, ed, view } = setup({ design, files: [{ path: sheetPath(1), data: odd }, { path: rollPath(1), data: new Uint8Array([9]) }] });
  await view.open();
  assert.match($("s-view").textContent, /isn't a 360×144 sheet this page can read, so it's kept as it is/);
  const kept = await view.files();
  assert.deepEqual(kept.map((f) => f.data), [odd, new Uint8Array([9])]);
  $("s-view").all().find((e) => e.textContent === "Start the art again").click();
  assert.deepEqual((await view.files()).map((f) => f.path), [sheetPath(1), rollPath(1)]);
  assert.notEqual((await view.files())[0].data, odd);
  ed.undo();
  view.render();
  assert.deepEqual((await view.files()).map((f) => f.data), [odd, new Uint8Array([9])], "undone: the kept sheet again");
});

test("an imported roll image is checked and written when it passes; the viewer shows its frames", async () => {
  const { $, ed, view, arts } = setup();
  await view.open();
  const good = await encodePng(rollOf(starterArt()));
  await view.importRoll({ name: "roll.png", arrayBuffer: async () => good.buffer.slice(good.byteOffset, good.byteOffset + good.byteLength) });
  assert.equal(ed.design.skins[0].roll, "imported");
  assert.match($("s-checks").textContent, /Roll frames imported: all 400 pass/);
  assert.deepEqual((await decodePng((await view.files())[1].data)).data, rollOf(starterArt()).data);
  // Another import when it's already the imported one: no design change, but a save.
  const before = arts();
  const bad = await encodePng(blank(360, 1440));
  await view.importRoll({ name: "bad.png", arrayBuffer: async () => bad.buffer.slice(bad.byteOffset, bad.byteOffset + bad.byteLength) });
  assert.equal(arts(), before + 1);
  assert.match($("s-checks").textContent, /400 of 400 roll frames fail/);
  assert.deepEqual((await view.files()).map((f) => f.path), [sheetPath(1)], "a roll that fails isn't written");
  // The viewer's roll choice: with the failing import not used, the bank is drawn level, and says so;
  // made from the art, a frame of the bank.
  $("s-rollview").value = "9";
  await $("s-rollview").fire("change");
  $("s-frame").value = "10";
  await $("s-frame").fire("input");
  assert.equal($("s-frame-label").textContent, "Frame 10 (90°), level: no roll image to show");
  $("s-roll-made").checked = true;
  await $("s-roll-made").fire("change");
  assert.equal($("s-frame-label").textContent, "Frame 10 (90°), rolled right 45°");
});

test("reopened, the imported roll image is read from the pack", async () => {
  const roll = rollOf(turned(starterArt(), 0));
  const design = { ...BLANK_DESIGN, skins: [{ ...newSkin(BLANK_DESIGN), roll: "imported" }] };
  const { view } = setup({ design, files: [{ path: rollPath(1), data: await encodePng(roll) }] });
  await view.open();
  assert.equal(view.rollOk(1), true);
  const out = await view.files();
  assert.deepEqual((await decodePng(out[1].data)).data, roll.data);
  assert.deepEqual(frameOf(await decodePng(out[0].data), 0).data, starterArt().data);
});

// "Try on the stage" (website#606), with the tried skins (try-skin.js) and a stand-in send.
function withStage({ design, how = "sent" } = {}) {
  const sent = [];
  const { $, el, body } = page(["s-view"]);
  undo = installDocument(body);
  const ed = new Editor(structuredClone(design));
  const session = { packId: "myzone.skins", version: "0.2.0", files: [], report: { manifest: {} } };
  let why = null; // the page's blocked(): why no skin can be tried
  const t = createTrySkin({ packId: () => session.packId, skins: () => ed.design.skins, blocked: () => why,
    send: (json) => { sent.push(JSON.stringify(json)); return how; } });
  const stage = {
    parts: t.parts,
    get tried() { return t.tried; },
    get usable() { return t.usable; },
    text: () => t.text(),
    tryOn: (part, skin, ship) => t.tryOn(part, skin, ship),
    takeOff: () => t.takeOff(),
  };
  const view = createSkinsView({ host: $("s-view"), el, ed: () => ed, session: () => session, stage });
  ed.onChange(() => view.render());
  return { $, ed, view, sent, t, block: (w) => { why = w; view.stageChanged(); } };
}

test("try on the stage: your ship or the other one, as a ship the skin lists; Take skins off", async () => {
  const skin = { ...newSkin(BLANK_DESIGN), ships: [1, 5] };
  const { $, ed, view, sent } = withStage({ design: { ...BLANK_DESIGN, skins: [skin] } });
  await view.open();
  const opts = (id) => $(id).children.map((o) => [o.value, o.textContent]);
  assert.deepEqual(opts("s-try-part"), [["me", "Your ship"], ["other", "The other ship"]]);
  assert.deepEqual(opts("s-try-ship"), [["1", "Javelin"], ["5", "Weasel"]], "only the ships it lists");
  assert.equal($("s-try-off").disabled, true, "nothing tried yet");
  assert.equal($("s-try-status").textContent, "");
  await $("s-try").fire("click");
  await tick();
  assert.deepEqual(sent, [`{"me":{"ship":1,"sheet":${skin.id}}}`], "your ship, as the first ship it lists");
  assert.equal($("s-try-status").textContent, `Your ship: ${skin.name} on the Javelin.`);
  assert.equal($("s-try-off").disabled, false);
  $("s-try-part").value = "other";
  await $("s-try-part").fire("change");
  $("s-try-ship").value = "5";
  await $("s-try-ship").fire("change");
  await $("s-try").fire("click");
  await tick();
  assert.equal(sent.at(-1), `{"me":{"ship":1,"sheet":${skin.id}},"other":{"ship":5,"sheet":${skin.id}}}`);
  $("s-try-ship").value = "1";
  await $("s-try-ship").fire("change");
  // The Javelin unticked: the ship list and choice follow, and the tried Javelin is said to be drawn stock.
  ed.change((d) => { d.skins[0].ships = [5]; });
  assert.deepEqual(opts("s-try-ship"), [["5", "Weasel"]]);
  assert.match($("s-try-status").textContent, /on the Javelin, which it no longer lists, so the Javelin is drawn stock/);
  $("s-try-part").value = "me";
  await $("s-try-part").fire("change");
  await $("s-try").fire("click");
  await tick();
  assert.equal(sent.at(-1), `{"me":{"ship":5,"sheet":${skin.id}},"other":{"ship":5,"sheet":${skin.id}}}`, "a try sends a ship it lists now");
  await $("s-try-off").fire("click");
  await tick();
  assert.equal(sent.at(-1), "{}");
  assert.equal($("s-try-off").disabled, true);
  assert.equal($("s-try-status").textContent, "");
});

test("try on the stage: a skin with no ship can't be tried; a client without try_skin is said; no stage, no block", async () => {
  const skin = { ...newSkin(BLANK_DESIGN), ships: [] };
  const { $, view, sent } = withStage({ design: { ...BLANK_DESIGN, skins: [skin] }, how: "unsupported" });
  await view.open();
  assert.equal($("s-try").disabled, true);
  assert.equal($("s-try-ship").children.length, 0);
  assert.match($("s-try-status").textContent, /^To try this skin, pick a ship that may wear it/);
  assert.deepEqual(sent, []);
  const other = withStage({ design: { ...BLANK_DESIGN, skins: [newSkin(BLANK_DESIGN)] }, how: "unsupported" });
  await other.view.open();
  await other.$("s-try").fire("click");
  await tick();
  assert.match(other.$("s-try-status").textContent, /can't try skins: it has no try_skin/);
  other.view.stageChanged();
  assert.match(other.$("s-try-status").textContent, /no try_skin/, "the line is kept as the stage has it");
  const { $: $none, view: plain } = setup();
  await plain.open();
  assert.equal($none("s-try"), null, "without a stage, the tab has no try block");
});

test("try on the stage with a client that has no try_skin: the controls are off and the note shows at once; a click records nothing", async () => {
  const skin = { ...newSkin(BLANK_DESIGN), ships: [0, 1] };
  const { $, view, sent, t, block } = withStage({ design: { ...BLANK_DESIGN, skins: [skin] } });
  await view.open();
  assert.equal($("s-try").disabled, false, "before the client loads, trying is on");
  block(NO_HOOK); // the client loaded without try_skin: the page calls stageChanged
  for (const id of ["s-try", "s-try-off", "s-try-part", "s-try-ship"]) assert.equal($(id).disabled, true, id);
  assert.equal($("s-try-status").textContent, NO_HOOK, "said before any click");
  await $("s-try").fire("click"); // a click that gets through anyway
  await tick();
  assert.deepEqual(t.tried, { me: null, other: null }, "nothing recorded");
  assert.deepEqual(sent, [], "nothing sent");
  assert.equal($("s-try-off").disabled, true);
  view.render();
  assert.equal($("s-try").disabled, true, "still off after the tab is drawn again");
  assert.equal($("s-try-status").textContent, NO_HOOK);
  block(cantRun("This browser has no WebAssembly."));
  assert.match($("s-try-status").textContent, /^The live client can't run here, so skins can't be tried on it\. This browser has no WebAssembly\./, "why the client can't run, not a button to press");
  block(null);
  assert.equal($("s-try").disabled, false, "a client with the hook turns them on");
});

test("try on the stage: one status element for the tab's life, and Take skins off hands the focus to Try", async () => {
  const skin = { ...newSkin(BLANK_DESIGN), ships: [0] };
  const { $, view } = withStage({ design: { ...BLANK_DESIGN, skins: [skin] } });
  await view.open();
  const status = $("s-try-status");
  await $("s-try").fire("click");
  await tick();
  assert.equal($("s-try-status"), status, "the same element, its text changed");
  assert.match(status.textContent, /^Your ship: /);
  view.render();
  assert.equal($("s-try-status"), status);
  $("s-try-off").focus();
  await $("s-try-off").fire("click");
  await tick();
  assert.equal($("s-try-off").disabled, true);
  assert.equal(El.focused, $("s-try"), "the focus goes to Try, not to the button that turned itself off");
});
