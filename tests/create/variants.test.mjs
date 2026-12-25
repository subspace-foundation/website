// Tests for the Look tab's variants panel (static/create/variants-page.js, website#557): its pure
// parts, and the panel on the DOM stand-in, drawn by the Look tab. Run: node --test 'tests/create/*.test.mjs'
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { El, page, installDocument, tick } from "./dom.mjs";
import { png } from "./png.mjs";
import { createLookView } from "../../static/create/look-page.js";
import {
  variantFolder, filesUnder, foldersOf, setRows, setsOf, freeId, variantFiles, changesText, newVariant,
  newSet, renameSet, renameId, moveInSet, variantOf, limitsText, assetVariantWords, ownFiles, lostFallbacks,
  fileProblem, copyProblem,
} from "../../static/create/variants-page.js";
import { loadLook, LIMITS } from "../../static/create/look.js";
import { savedSet } from "../../static/create/editor-page.js";
import { stageFrame } from "../../static/create/stage.js";

// layout-picker.js and the panel mark elements through classList.
if (!Object.getOwnPropertyDescriptor(El.prototype, "classList")) {
  Object.defineProperty(El.prototype, "classList", {
    get() {
      const e = this;
      const list = () => e.className.split(/\s+/).filter(Boolean);
      return {
        add: (...c) => { e.className = [...new Set([...list(), ...c])].join(" "); },
        remove: (...c) => { e.className = list().filter((x) => !c.includes(x)).join(" "); },
        toggle: (c, on) => { const has = list().includes(c); if (on ?? !has) { if (!has) e.className = [...list(), c].join(" "); } else e.className = list().filter((x) => x !== c).join(" "); },
        contains: (c) => list().includes(c),
      };
    },
  });
}

const bytes = (...b) => new Uint8Array(b);
/** A real 2 × 2 PNG, shade n: what the panel's checks take as an image. */
const img = (n = 1) => png(2, 2, () => [n, n, n, 255]);
const f = (path, ...b) => ({ path, data: bytes(...b) });
const SKY = [
  { set: "sky", id: "blue", name: "Blue", dir: "assets/sky/blue", preview: "assets/sky/blue/p.png" },
  { set: "hud", id: "neon", name: "Neon", dir: "assets/hud/neon" },
  { set: "sky", id: "red", name: "Red", dir: "assets/sky/red" },
];
const FILES = [
  f("assets/sky/blue/stars.png", 1), f("assets/sky/blue/p.png", 2), f("assets/sky/blue/moon.png", 3),
  f("assets/sky/red/stars.png", 9), f("assets/sky/red/p.png", 2), f("assets/sky/red/comet.png", 4),
  f("assets/hud/neon/frame.png", 5), f("scripts/main.lua", 6),
];

// ---- the pure parts ---------------------------------------------------------------------------

test("a variant's folder, its files and the pack's folders", () => {
  assert.equal(variantFolder("sky", "red"), "assets/sky/red");
  assert.deepEqual(filesUnder("assets/sky/red", FILES).map((x) => x.path), ["assets/sky/red/stars.png", "assets/sky/red/p.png", "assets/sky/red/comet.png"]);
  assert.deepEqual(filesUnder("assets/sky/re", FILES), [], "a folder, not a prefix of a name");
  assert.deepEqual(filesUnder("", FILES), []);
  assert.deepEqual(filesUnder(7, FILES), []);
  assert.deepEqual(foldersOf([f("a/b/c.png"), f("a/d.png"), f("e.png")]), ["a", "a/b"]);
});

test("sets in the order their first variants come, and a set's rows with their places", () => {
  assert.deepEqual(setsOf(SKY), ["sky", "hud"]);
  assert.deepEqual(setsOf([{ set: 3 }, null, { set: "a" }]), ["a"]);
  assert.deepEqual(setRows(SKY, "sky").map((x) => x.i), [0, 2]);
  assert.equal(freeId("red", SKY, "sky"), "red-2");
  assert.equal(freeId("red", SKY, "hud"), "red", "another set's id is free");
  assert.equal(freeId("new", [...SKY, { set: "sky", id: "new" }, { set: "sky", id: "new-2" }], "sky"), "new-3");
});

test("a variant's files against its default's: changed, a copy, only its own, or the default's", () => {
  const list = variantFiles(SKY[2], SKY[0], FILES);
  assert.deepEqual(list.map((x) => [x.name, x.status]), [["comet.png", "only"], ["moon.png", "default"], ["p.png", "same"], ["stars.png", "changed"]]);
  assert.equal(list[1].path, "assets/sky/red/moon.png", "where its own would go");
  assert.equal(list[1].defPath, "assets/sky/blue/moon.png");
  assert.equal(list[0].defPath, null);
  const def = variantFiles(SKY[0], null, FILES);
  assert.deepEqual(def.map((x) => [x.name, x.status]), [["moon.png", "own"], ["p.png", "own"], ["stars.png", "own"]]);
  assert.deepEqual(variantFiles(SKY[0], SKY[0], FILES).map((x) => x.status), ["own", "own", "own"], "the default against itself");
  assert.equal(changesText(list), "Changes 2 files; 1 copy of the default's");
  assert.equal(changesText([{ status: "same" }, { status: "same" }]), "Changes none yet: 2 copies of the default's");
  assert.equal(changesText([{ status: "default" }]), "Changes none: every file is the default's");
  assert.equal(changesText([{ status: "changed" }]), "Changes 1 file");
});

test("a new variant is a copy of the default's folder, under assets/<set>/<id>, its preview copied too", () => {
  const made = newVariant(SKY, "sky", FILES);
  assert.deepEqual(made.row, { set: "sky", id: "new", name: "New variant", dir: "assets/sky/new", preview: "assets/sky/new/p.png" });
  assert.deepEqual(made.copies.map((x) => x.path), ["assets/sky/new/stars.png", "assets/sky/new/p.png", "assets/sky/new/moon.png"]);
  assert.equal(made.copies[0].data, FILES[0].data, "the very bytes");
  // An id taken in the set, and a folder the pack already has, are both skipped.
  const taken = newVariant([...SKY, { set: "sky", id: "new", name: "N", dir: "x" }], "sky", [...FILES, f("assets/sky/new-2/z.png")]);
  assert.equal(taken.row.id, "new-2-x");
  assert.equal(taken.row.dir, "assets/sky/new-2-x");
  // A preview outside the default's folder isn't the new one's.
  const outside = newVariant([{ ...SKY[0], preview: "assets/other.png" }], "sky", FILES);
  assert.equal("preview" in outside.row, false);
  assert.equal(newVariant(SKY, "sky", FILES.filter((x) => !x.path.startsWith("assets/sky/blue/"))), null, "a default with no files");
  assert.equal(newVariant(SKY, "nope", FILES), null);
  // A set of sounds kept in sounds/ is copied there: an Ogg may not go under assets/.
  const hum = newVariant([{ set: "hum", id: "default", name: "Hum", dir: "sounds/hum/default" }], "hum", [f("sounds/hum/default/loop.ogg", 1)]);
  assert.equal(hum.row.dir, "sounds/hum/new");
  assert.deepEqual(hum.copies.map((x) => x.path), ["sounds/hum/new/loop.ogg"]);
  assert.equal(variantFolder("hum", "a", "sounds"), "sounds/hum/a");
});

test("a new set's default is a folder of the author's files under assets/<set>/default", () => {
  const picked = [{ name: "Big Banner.PNG", data: bytes(1) }, { name: "edge.png", data: bytes(2) }];
  const made = newSet(SKY, "banner", picked, FILES);
  assert.deepEqual(made.row, { set: "banner", id: "default", name: "Default", dir: "assets/banner/default" });
  assert.deepEqual(made.files.map((x) => x.path), ["assets/banner/default/big-banner.png", "assets/banner/default/edge.png"]);
  assert.match(newSet(SKY, "Banner", picked, FILES).problem, /isn't a set name/);
  assert.match(newSet(SKY, "sky", picked, FILES).problem, /already has a set called sky/);
  assert.match(newSet(SKY, "banner", [], FILES).problem, /Pick the default's files/);
  assert.match(newSet(SKY, "banner", picked, [f("assets/banner/default/x.png")]).problem, /already has a folder assets\/banner\/default/);
  assert.match(newSet(SKY, "banner", [{ name: "a.png", data: bytes() }, { name: "A.png", data: bytes() }], FILES).problem, /would both be/);
  assert.match(newSet(SKY, "banner", [{ name: "x".repeat(130), data: bytes() }], FILES).problem, /unsafe|path/i);
  const eight = Array.from({ length: LIMITS.sets }, (_, n) => ({ set: `s${n}`, id: "a", name: "A", dir: "d" }));
  assert.match(newSet(eight, "banner", picked, FILES).problem, /at most 8 sets/);
});

test("renaming a set renames its variants and the variant settings that pick from it", () => {
  const v = structuredClone(SKY);
  const s = [{ key: "a", type: "variant", from: "sky" }, { key: "b", type: "choice", from: "sky" }, { key: "c", type: "variant", from: "hud" }];
  renameSet(v, s, "sky", "night");
  assert.deepEqual(v.map((r) => r.set), ["night", "hud", "night"]);
  assert.deepEqual(s.map((r) => r.from), ["night", "sky", "hud"], "only a variant setting's from");
});

test("renaming a variant's id renames it in the settings that name it", () => {
  const s = [
    { key: "a", type: "variant", from: "sky", default: "red" },
    { key: "b", type: "variant", from: "sky", per_team: 2, default: ["blue", "red"] },
    { key: "c", type: "variant", from: "hud", default: "red" },
    { key: "d", type: "bool", show_if: { key: "a", equals: "red" } },
    { key: "e", type: "bool", show_if: { key: "c", equals: "red" } },
    { key: "f", type: "choice", from: "sky", default: "red" },
    null,
  ];
  assert.equal(renameId(s, "sky", "red", "crimson"), true);
  assert.equal(s[0].default, "crimson");
  assert.deepEqual(s[1].default, ["blue", "crimson"]);
  assert.equal(s[2].default, "red", "another set's");
  assert.deepEqual(s[3].show_if, { key: "a", equals: "crimson" });
  assert.deepEqual(s[4].show_if, { key: "c", equals: "red" });
  assert.equal(s[5].default, "red", "not a variant setting");
  assert.equal(renameId(s, "sky", "nope", "x"), false);
});

test("a variant's id changed in the panel carries to the settings, unless the set still has it", async () => {
  const setting = [{ key: "sky", type: "variant", name: "Sky", from: "sky", default: "red" }];
  const p = panel({ setting });
  await p.$("l-2-vedit").click();
  await p.change("l-2-vid", "crimson");
  assert.equal(p.session.look[0].default, "crimson");
  assert.match(p.$("l-vdone").textContent, /The settings that named red now name crimson\./);
  const twice = panel({ setting: structuredClone(setting), variant: [...SKY, { set: "sky", id: "red", name: "Red 2", dir: "assets/sky/red" }] });
  await twice.$("l-3-vedit").click();
  await twice.change("l-3-vid", "other");
  assert.equal(twice.calls.settings.length, 0, "another red is left: the setting keeps naming it");
});

test("moving a variant within its set skips the other sets' rows", () => {
  const v = structuredClone(SKY);
  assert.equal(moveInSet(v, 2, -1), true);
  assert.deepEqual(v.map((r) => r.id), ["red", "neon", "blue"]);
  assert.equal(moveInSet(v, 0, -1), false, "the first has none before it");
  assert.equal(moveInSet(v, 1, 1), false, "hud has one");
  assert.equal(moveInSet(v, 0, 1), true);
  assert.deepEqual(v.map((r) => r.id), ["blue", "neon", "red"]);
});

test("a file's variant is the deepest folder that holds it", () => {
  const rows = [...SKY, { set: "sky", id: "deep", name: "D", dir: "assets/sky/red/deep" }];
  assert.deepEqual(variantOf("assets/sky/red/deep/x.png", rows), { v: rows[3], isDefault: false });
  assert.deepEqual(variantOf("assets/sky/red/x.png", rows), { v: rows[2], isDefault: false });
  assert.deepEqual(variantOf("assets/sky/blue/x.png", rows), { v: rows[0], isDefault: true });
  assert.equal(variantOf("assets/sky/x.png", rows), null);
  assert.equal(variantOf("assets/sky/x.png", [{ set: "a", dir: 4 }]), null);
});

test("the Assets list says whose file each is, from whatever the manifest's variant was", () => {
  assert.equal(assetVariantWords("assets/sky/red/stars.png", SKY), " · variant red of set sky");
  assert.equal(assetVariantWords("assets/sky/blue/stars.png", SKY), " · the default of set sky");
  assert.equal(assetVariantWords("assets/hud/neon/frame.png", SKY), " · the default of set hud");
  assert.equal(assetVariantWords("scripts/main.lua", SKY), "");
  assert.equal(assetVariantWords("assets/sky/red/stars.png", { set: "sky" }), "", "not a list");
  assert.equal(assetVariantWords("assets/sky/red/stars.png", undefined), "");
  assert.equal(assetVariantWords("assets/sky/red/stars.png", [null, 3, { set: "sky", dir: 7 }, SKY[2]]), " · the default of set sky", "only readable rows count");
});

test("a save writes the panel's variants and the tab's settings only once changed", () => {
  const set = { name: "A" };
  assert.deepEqual(savedSet({ set, variant: null, look: null }), { name: "A" }, "the manifest's own are kept as written");
  assert.deepEqual(savedSet({ set, variant: [SKY[0]], look: null }), { name: "A", variant: [SKY[0]] });
  assert.deepEqual(savedSet({ set, variant: [], look: [] }), { name: "A", variant: [], setting: [] }, "none left: written as none");
  assert.deepEqual(savedSet({ set, variant: null, look: [{ key: "k" }] }), { name: "A", setting: [{ key: "k" }] });
});

test("Use the stage takes the live client's frame only when it runs this pack", async () => {
  const live = { started: true, frame: async () => new Uint8Array([1]) };
  const at = { mode: "live", livePack: "a.b", packId: "a.b" };
  assert.deepEqual(await stageFrame(live, at), { png: new Uint8Array([1]) });
  assert.equal((await stageFrame(live, { ...at, mode: "sketch" })).problem, "Turn on the live client first: in the Design tab, set the stage to Live client. Its frame is the preview.");
  assert.match((await stageFrame({ ...live, started: false }, at)).problem, /^Turn on the live client first/);
  assert.match((await stageFrame(null, at)).problem, /^Turn on the live client first/);
  assert.equal((await stageFrame(live, { ...at, livePack: "c.d" })).problem, "The client is running c.d, not this pack: reload the page to run this one.");
  assert.match((await stageFrame({ ...live, frame: async () => null }, at)).problem, /^The client showed no frame to save yet/);
});

test("a variant's own files leave out another variant's folder inside its own", () => {
  const rows = [{ set: "sky", id: "a", dir: "assets/sky" }, { set: "sky", id: "red", dir: "assets/sky/red" }];
  const files = [f("assets/sky/stars.png", 1), f("assets/sky/red/stars.png", 2), f("assets/sky/red/x/deep.png", 3)];
  assert.deepEqual(ownFiles(rows[0], rows, files).map((x) => x.path), ["assets/sky/stars.png"]);
  assert.deepEqual(ownFiles(rows[1], rows, files).map((x) => x.path), ["assets/sky/red/stars.png", "assets/sky/red/x/deep.png"]);
  assert.deepEqual(ownFiles({ dir: 3 }, rows, files), []);
  assert.deepEqual(variantFiles(rows[0], null, files, rows).map((x) => x.name), ["stars.png"]);
  assert.deepEqual(variantFiles(rows[1], rows[0], files, rows).map((x) => [x.name, x.status]), [["stars.png", "changed"], ["x/deep.png", "only"]]);
  const made = newVariant(rows, "sky", files);
  assert.deepEqual(made.copies.map((x) => x.path), ["assets/sky/new/stars.png"], "red's folder isn't copied into the new one");
});

test("a new default warns of the files the others took from the old one", () => {
  const rows = [
    { set: "sky", id: "blue", name: "Blue", dir: "assets/sky/blue" },
    { set: "sky", id: "red", name: "Red", dir: "assets/sky/red" },
    { set: "sky", id: "green", name: "Green", dir: "assets/sky/green" },
  ];
  const files = [f("assets/sky/blue/a.png"), f("assets/sky/blue/b.png"), f("assets/sky/red/a.png"), f("assets/sky/green/a.png")];
  assert.deepEqual(lostFallbacks(rows[0], rows[1], rows, rows, files), [{ name: "b.png", by: ["Green"] }]);
  assert.deepEqual(lostFallbacks(rows[0], rows[1], rows, rows, [...files, f("assets/sky/red/b.png")]), []);
  assert.deepEqual(lostFallbacks(rows[0], null, rows, rows, files), [{ name: "b.png", by: ["Red", "Green"] }]);
});

test("the limits line warns as a limit nears", () => {
  assert.deepEqual(limitsText(SKY), { text: "3 variants of 128, 2 sets of 8; at most 16 in a set.", warn: false });
  const fourteen = Array.from({ length: 14 }, (_, n) => ({ set: "sky", id: `v${n}` }));
  assert.deepEqual(limitsText(fourteen), { text: "14 variants of 128, 1 set of 8; at most 16 in a set. sky has 14.", warn: true });
  assert.equal(limitsText(fourteen.slice(1)).warn, false);
  const seven = Array.from({ length: 7 }, (_, n) => ({ set: `s${n}`, id: "a" }));
  assert.equal(limitsText(seven).warn, true);
  assert.equal(limitsText(seven.slice(1)).warn, false);
  const many = Array.from({ length: 112 }, (_, n) => ({ set: `s${n % 8}`, id: `v${n}` }));
  assert.equal(limitsText(many).warn, true);
});

// ---- the panel --------------------------------------------------------------------------------

let undo = () => {};
after(() => undo());

/** The Look tab on a pack with `variant` rows and `files`; the panel's calls are recorded. */
function panel({ variant = SKY, files = FILES, setting = null, stage = { problem: "No stage." }, saved = (list) => list } = {}) {
  undo();
  const { $, el, body } = page(["l-view"]);
  undo = installDocument(body);
  const session = { report: { look: { setting, variant } }, files: [...files], look: null, variant: null };
  const calls = { variants: [], settings: [], put: [], drop: [] };
  const view = createLookView({
    $, el, session: () => session,
    onChange: (rows) => { session.look = rows; calls.settings.push(rows); },
    onVariants: (rows) => { session.variant = rows; calls.variants.push(structuredClone(rows)); },
    putFiles: (list) => {
      calls.put.push(list);
      const paths = new Set(list.map((x) => x.path));
      session.files = [...session.files.filter((x) => !paths.has(x.path)), ...list];
    },
    dropFiles: (paths) => { calls.drop.push(paths); session.files = session.files.filter((x) => !paths.includes(x.path)); },
    captureStage: async () => (typeof stage === "function" ? stage() : stage),
    packFiles: async () => saved(session.files),
  });
  view.open();
  view.render();
  const rows = () => session.variant ?? variant;
  const button = (text) => $("l-view").all().find((e) => e.tagName === "BUTTON" && e.textContent === text);
  const buttons = (text) => $("l-view").all().filter((e) => e.tagName === "BUTTON" && e.textContent === text);
  // A field's change redraws once focus has moved on (look-page's redrawSoon), so after a tick.
  const change = async (id, v) => { const e = $(id); e.value = v; await e.fire("change"); await tick(); };
  const pickFiles = async (id, list) => {
    const e = $(id);
    e.files = list.map((x) => ({ name: x.name, arrayBuffer: async () => x.data.buffer.slice(x.data.byteOffset, x.data.byteOffset + x.data.length) }));
    await e.fire("change");
    await tick();
  };
  return { $, session, calls, view, rows, button, buttons, change, pickFiles, text: () => $("l-view").textContent };
}

test("the panel lists each set's variants, its default first, with what each changes", () => {
  const p = panel();
  const t = p.text();
  assert.deepEqual(p.$("l-view").all().filter((e) => e.tagName === "H3").map((e) => e.textContent), ["sky", "hud"]);
  assert.match(t, /Blueassets\/sky\/blueThe default: 3 filesDefault/);
  assert.match(t, /Red.*Changes 2 files; 1 copy of the default's/s);
  assert.match(t, /3 variants of 128, 2 sets of 8; at most 16 in a set\./);
  assert.match(t, /Once a variant is changed here, manifest\.toml's \[\[variant\]\] tables are written afresh/);
  assert.equal(p.$("l-0-vup").disabled, true, "the default has none before it");
  assert.equal(p.$("l-2-vup").getAttribute("aria-label"), "Make Red the default");
  assert.equal(p.$("l-0-vdown").disabled, false);
  assert.equal(p.$("l-2-vdown").disabled, true);
  assert.equal(p.calls.variants.length, 0, "nothing changed by drawing");
});

test("adding a variant copies the default's folder, puts it after the set's last and opens it", async () => {
  const p = panel();
  await p.$("l-vadd-0").fire("click");
  assert.deepEqual(p.calls.put[0].map((x) => x.path), ["assets/sky/new/stars.png", "assets/sky/new/p.png", "assets/sky/new/moon.png"]);
  assert.deepEqual(p.rows().map((r) => r.id), ["blue", "neon", "red", "new"]);
  assert.equal(p.rows()[3].preview, "assets/sky/new/p.png");
  assert.equal(p.calls.variants.length, 1);
  assert.equal(El.focused?.id, "l-3-vname", "its name, to give it one");
  assert.match(p.$("l-vdone").textContent, /Added assets\/sky\/new, a copy of the default's 3 files/);
  // Said after the set it was done in, not at the end of the column.
  const col = p.$("l-vdone").parent.children;
  const at = (x) => col.indexOf(x);
  const sections = col.filter((e) => e.tagName === "SECTION");
  assert.equal(at(p.$("l-vdone")), at(sections[0]) + 1);
  assert.ok(at(p.$("l-vdone")) < at(sections[1]));
  assert.match(p.text(), /New variant.*Changes none yet: 3 copies of the default's/s);
  assert.equal(loadLook(null, p.rows(), p.session.files.map((x) => x.path)).problems.length, 0, "the new rows are valid");
  // The message is said once: the next drawing hasn't it.
  p.view.render();
  assert.equal(p.$("l-vdone"), null);
});

test("a variant added to a set that isn't the last goes after that set's last, not at the end", async () => {
  const p = panel();
  await p.$("l-vadd-1").fire("click");
  assert.deepEqual(p.rows().map((r) => `${r.set}/${r.id}`), ["sky/blue", "hud/neon", "hud/new", "sky/red"]);
  assert.equal(El.focused?.id, "l-2-vname");
});

test("a set's Add a variant is off at 16 and when its default has no files", () => {
  const full = Array.from({ length: 16 }, (_, n) => ({ set: "sky", id: `v${n}`, name: `V${n}`, dir: "assets/sky/blue" }));
  let p = panel({ variant: full });
  assert.equal(p.$("l-vadd-0").disabled, true);
  assert.match(p.text(), /A set has at most 16 variants\./);
  p = panel({ files: FILES.filter((x) => !x.path.startsWith("assets/sky/blue/")) });
  assert.equal(p.$("l-vadd-0").disabled, true);
  assert.match(p.text(), /The default's folder has no files to copy\./);
});

test("a variant's fields are edited in place, and look.js's problem shows on its field", async () => {
  const p = panel();
  await p.$("l-2-vedit").click();
  assert.equal(p.$("l-2-vedit").getAttribute("aria-expanded"), "true");
  // Not redrawn at once: Tab or a click goes where it was going, and the redraw follows.
  const field = p.$("l-2-vname");
  field.value = "Red giant";
  await field.fire("change");
  assert.equal(p.$("l-2-vname"), field, "the same field until focus has moved on");
  assert.equal(p.rows()[2].name, "Red giant", "but the edit is in");
  await tick();
  assert.notEqual(p.$("l-2-vname"), field, "then drawn again");
  await p.change("l-2-vdescription", "Warm.");
  assert.equal(p.rows()[2].description, "Warm.");
  await p.change("l-2-vdescription", "");
  assert.equal("description" in p.rows()[2], false, "an empty description is none");
  await p.change("l-2-vid", "  Bad!  ");
  assert.equal(p.rows()[2].id, "Bad!", "trimmed");
  assert.equal(p.$("l-2-vid").getAttribute("aria-invalid"), "true");
  assert.match(p.$("l-2-vid-hint").textContent, /variant 3 id "Bad!" is not valid/);
  assert.match(p.$("l-vmsg").textContent, /the game loads the pack without its variants; it's marked on the variant below\. The pack still saves\./);
  assert.match(p.$("l-2-vname-hint").textContent, /What the Look page calls it/, "the others keep their help");
  await p.change("l-2-vid", "red");
  assert.equal(p.$("l-2-vid").getAttribute("aria-invalid"), "false");
  await p.change("l-2-vdir", "assets/hud/neon");
  assert.equal(p.rows()[2].dir, "assets/hud/neon");
  await p.change("l-2-vpreview", "");
  assert.equal("preview" in p.rows()[2], false);
  await p.change("l-2-vpreview", "assets/sky/blue/p.png");
  assert.equal(p.rows()[2].preview, "assets/sky/blue/p.png");
  assert.equal(p.calls.variants.length, 8);
});

test("a copy can go back to the default's, but not a folder's last file; its preview follows", async () => {
  const p = panel();
  await p.$("l-2-vedit").click();
  // comet (only), moon (default), p (same), stars (changed)
  assert.equal(p.$("l-2-vfile-0"), null, "only its own: nothing to go back to");
  assert.equal(p.$("l-2-vrep-0"), null, "nor a default's to replace");
  await p.$("l-0-vedit").click();
  assert.equal(p.$("l-0-vrep-0"), null, "the default's own: its Add files replaces one by name");
  assert.equal(p.$("l-0-vfile-0"), null);
  await p.$("l-2-vedit").click();
  await p.$("l-2-vfile-2").click();
  assert.deepEqual(p.calls.drop, [["assets/sky/red/p.png"]]);
  assert.match(p.$("l-vdone").textContent, /p\.png is now the default's/);
  await p.$("l-2-vfile-3").click();
  assert.deepEqual(p.calls.drop[1], ["assets/sky/red/stars.png"]);
  // Only comet.png is left, and nothing can go back.
  const one = panel({ variant: [SKY[0], { ...SKY[2], preview: "assets/sky/red/p.png" }], files: [FILES[0], FILES[1], f("assets/sky/red/p.png", 7)] });
  await one.$("l-1-vedit").click();
  assert.equal(one.$("l-1-vfile-0").disabled, true, "its last file");
  const two = panel({ variant: [SKY[0], { ...SKY[2], preview: "assets/sky/red/p.png" }], files: [FILES[0], FILES[1], f("assets/sky/red/p.png", 7), f("assets/sky/red/stars.png", 8)] });
  await two.$("l-1-vedit").click();
  await two.$("l-1-vfile-0").click(); // p.png, its preview
  assert.equal(two.rows()[1].preview, "assets/sky/blue/p.png", "the default's, a file of the pack");
  assert.equal(loadLook(null, two.rows(), two.session.files.map((x) => x.path)).problems.length, 0);
});

test("a file is replaced under its name, and files are added to a folder under safe names", async () => {
  const p = panel();
  await p.$("l-2-vedit").click();
  const moon = img(8);
  await p.pickFiles("l-2-vrep-1", [{ name: "My Moon.png", data: moon }]);
  assert.deepEqual(p.calls.put[0].map((x) => [x.path, [...x.data]]), [["assets/sky/red/moon.png", [...moon]]]);
  assert.match(p.$("l-vdone").textContent, /Replaced moon\.png in Red with My Moon\.png\./);
  assert.equal(p.$("l-2-vedit").getAttribute("aria-expanded"), "true", "its editor stays open");
  await p.pickFiles("l-2-vaddf", [{ name: "Tail Fin.PNG", data: img() }]);
  assert.deepEqual(p.calls.put[1].map((x) => x.path), ["assets/sky/red/tail-fin.png"]);
  assert.match(p.$("l-vdone").textContent, /Added 1 file to assets\/sky\/red: the other variants of the set fall back to the default's, not these\./);
});

test("a preview is picked from a PNG, or saved from the stage's frame", async () => {
  const frame = img(80);
  const p = panel({ stage: { png: frame } });
  await p.$("l-2-vedit").click();
  await p.pickFiles("l-2-vpickpic", [{ name: "shot.jpg", data: bytes(1) }]);
  assert.match(p.$("l-vdone").textContent, /shot\.jpg isn't a PNG/);
  assert.equal(p.calls.put.length, 0);
  await p.pickFiles("l-2-vpickpic", [{ name: "Shot.PNG", data: img(2) }]);
  assert.deepEqual(p.calls.put[0].map((x) => x.path), ["assets/sky/red/preview.png"]);
  assert.equal(p.rows()[2].preview, "assets/sky/red/preview.png");
  await p.$("l-2-vshot").click();
  await tick();
  assert.deepEqual([...p.calls.put[1][0].data], [...frame]);
  assert.match(p.$("l-vdone").textContent, /Saved the stage's frame as assets\/sky\/red\/preview\.png\./);
  const off = panel({ stage: { problem: "Switch the stage to the live client first." } });
  await off.$("l-2-vedit").click();
  await off.$("l-2-vshot").click();
  await tick();
  assert.equal(off.$("l-vdone").textContent, "Switch the stage to the live client first.");
  assert.match(off.$("l-vdone").className, /err/);
  assert.equal(off.calls.put.length, 0);
});

test("a variant moves within its set, so another becomes the default", async () => {
  const p = panel();
  await p.$("l-2-vup").click();
  assert.deepEqual(p.rows().map((r) => r.id), ["red", "neon", "blue"]);
  assert.match(p.text(), /Red.*Default/s);
  await p.$("l-0-vdown").click();
  assert.deepEqual(p.rows().map((r) => r.id), ["blue", "neon", "red"]);
});

test("a removed variant can be put back; its files stay", async () => {
  const p = panel();
  await p.$("l-2-vremove").click();
  assert.deepEqual(p.rows().map((r) => r.id), ["blue", "neon"]);
  assert.equal(p.calls.drop.length, 0);
  assert.match(p.text(), /Removed Red; its files stay in the pack\./);
  assert.equal(El.focused?.id, "l-vputback");
  await p.$("l-vputback").click();
  assert.deepEqual(p.rows().map((r) => r.id), ["blue", "neon", "red"]);
  // One from the middle goes back to its place, closed if it was open.
  await p.$("l-1-vedit").click();
  await p.$("l-1-vremove").click();
  await p.$("l-vputback").click();
  assert.deepEqual(p.rows().map((r) => r.id), ["blue", "neon", "red"]);
  assert.equal(p.$("l-1-vedit").getAttribute("aria-expanded"), "false");
  // The last of all: the pack then has none, and look.js reads none.
  const one = panel({ variant: [SKY[1]] });
  await one.$("l-0-vremove").click();
  assert.deepEqual(one.rows(), []);
  assert.match(one.text(), /No variants yet\./);
  assert.doesNotMatch(one.text(), /variant must list/);
});

test("renaming a set renames it in the settings too; a bad name is said", async () => {
  const setting = [{ key: "sky", type: "variant", name: "Sky", from: "sky" }];
  const p = panel({ setting });
  await p.$("l-vren-0").click();
  assert.equal(p.$("l-vset-0").value, "sky", "it starts as the set's name");
  await p.change("l-vset-0", "Night");
  await p.$("l-vrenok-0").click();
  assert.match(p.text(), /Use lowercase letters, digits or "_"/);
  assert.equal(p.$("l-vset-0").value, "Night", "what was typed stays, to correct");
  assert.equal(p.calls.variants.length, 0);
  p.$("l-vset-0").value = "hud";
  await p.$("l-vrenok-0").click();
  assert.match(p.text(), /already has a set called hud/);
  p.$("l-vset-0").value = "night";
  await p.$("l-vrenok-0").click();
  assert.deepEqual(p.rows().map((r) => r.set), ["night", "hud", "night"]);
  assert.equal(p.session.look[0].from, "night");
  assert.equal(p.calls.settings.length, 1);
  assert.match(p.$("l-vdone").textContent, /Renamed set sky to night, and the settings that pick from it\. Its folders keep their names\./);
  assert.equal(El.focused?.id, "l-vren-0");
});

test("renaming a set no setting picks from leaves the settings as written, readable or not", async () => {
  for (const setting of [[{ key: "k", type: "bool", name: "K" }], "x", null]) {
    const p = panel({ setting });
    await p.$("l-vren-0").click();
    p.$("l-vset-0").value = "night";
    await p.$("l-vrenok-0").click();
    assert.equal(p.rows()[0].set, "night");
    assert.equal(p.session.look, null, `settings ${JSON.stringify(setting)} untouched`);
    assert.equal(p.$("l-vdone").textContent, "Renamed set sky to night. Its folders keep their names.");
  }
});

test("moving or removing a default whose folder the others needed is warned of", async () => {
  const variant = [
    { set: "sky", id: "blue", name: "Blue", dir: "assets/sky/blue" },
    { set: "sky", id: "red", name: "Red", dir: "assets/sky/red" },
    { set: "sky", id: "green", name: "Green", dir: "assets/sky/green" },
  ];
  const files = [f("assets/sky/blue/a.png", 1), f("assets/sky/blue/b.png", 2), f("assets/sky/red/a.png", 3), f("assets/sky/green/a.png", 4)];
  let p = panel({ variant, files });
  await p.$("l-1-vup").click();
  assert.deepEqual(p.rows().map((r) => r.id), ["red", "blue", "green"]);
  assert.equal(p.$("l-vdone").textContent, "Red is the set's default now, but its folder lacks what the others took from Blue: b.png (Green). Add those files to Red, or put the default back.");
  assert.match(p.$("l-vdone").className, /err/);
  p = panel({ variant, files });
  await p.$("l-0-vremove").click();
  assert.match(p.$("l-vdone").textContent, /lacks what the others took from Blue: b\.png \(Green\)/);
  // A new default with every file: said, not warned.
  p = panel({ variant, files: [...files, f("assets/sky/red/b.png", 5)] });
  await p.$("l-0-vdown").click();
  assert.equal(p.$("l-vdone").textContent, "Red is the set's default now: the others fall back to its files.");
  assert.doesNotMatch(p.$("l-vdone").className, /err/);
});

test("a preview isn't saved in a folder that can't hold a PNG", async () => {
  const p = panel({ variant: [{ set: "sky", id: "a", name: "A", dir: "sounds/sky" }], files: [f("sounds/sky/x.wav", 1)], stage: { png: img() } });
  await p.$("l-0-vedit").click();
  await p.$("l-0-vshot").click();
  await tick();
  assert.match(p.$("l-vdone").textContent, /^A preview can't go in sounds\/sky: sounds\/sky\/preview\.png has a file type packs may not contain\./);
  assert.equal(p.calls.put.length, 0);
  assert.equal("preview" in p.rows()[0], false);
});

test("Replace and Add a variant put no file the pack format refuses", async () => {
  // Red's folder moved to sounds/: its default's stars.png can't be replaced there.
  const variant = [{ set: "sky", id: "blue", name: "Blue", dir: "assets/sky/blue" }, { set: "sky", id: "red", name: "Red", dir: "sounds" }];
  const files = [f("assets/sky/blue/stars.png", 1), f("sounds/beep.wav", 2)];
  const p = panel({ variant, files });
  await p.$("l-1-vedit").click();
  await p.pickFiles("l-1-vrep-1", [{ name: "stars.png", data: img(9) }]);
  assert.equal(p.calls.put.length, 0);
  assert.equal(p.$("l-vdone").textContent, "sounds/stars.png has a file type packs may not contain. Choose a folder under assets/ for this variant.");
  assert.match(p.$("l-vdone").className, /err/);
  // A default kept in scripts/: its copy would be a script under assets/, which packs refuse.
  const q = panel({ variant: [{ set: "code", id: "a", name: "A", dir: "scripts/lib" }], files: [f("scripts/lib/x.lua", 1)] });
  await q.$("l-vadd-0").fire("click");
  assert.equal(q.calls.put.length, 0);
  assert.equal(q.rows().length, 1, "no row without its files");
  assert.equal(q.$("l-vdone").textContent, "assets/code/new/x.lua has a file type packs may not contain. The default's files can't be copied there: keep the set's art under assets/ and its sounds under sounds/.");
});

test("Add files refuses names that come out as one path, and the pack still saves", async () => {
  for (const [a, b, path] of [["A.png", "a.png", "assets/sky/red/a.png"], ["my moon.png", "my-moon.png", "assets/sky/red/my-moon.png"], ["bg-日.png", "bg-月.png", "assets/sky/red/bg-.png"]]) {
    const p = panel();
    await p.$("l-2-vedit").click();
    await p.pickFiles("l-2-vaddf", [{ name: a, data: img(1) }, { name: b, data: img(2) }]);
    assert.equal(p.calls.put.length, 0, `${a} and ${b}`);
    assert.equal(p.$("l-vdone").textContent, `Two of the files would both be ${path}. Rename one and pick them again.`);
    assert.match(p.$("l-vdone").className, /err/);
    assert.equal(new Set(p.session.files.map((x) => x.path)).size, p.session.files.length, "no path twice");
  }
});

test("Replace and Add files take only an image or sound of the type its name says", async () => {
  const p = panel();
  await p.$("l-2-vedit").click();
  await p.pickFiles("l-2-vrep-1", [{ name: "moon.png", data: bytes(1, 2, 3) }]);
  assert.equal(p.calls.put.length, 0);
  assert.equal(p.$("l-vdone").textContent, "sky/red/moon.png isn't a PNG or BMP image.");
  await p.pickFiles("l-2-vaddf", [{ name: "hum.wav", data: bytes(1, 2, 3) }]);
  assert.equal(p.calls.put.length, 0);
  assert.match(p.$("l-vdone").textContent, /^assets\/sky\/red\/hum\.wav: /);
  assert.deepEqual(fileProblem("assets/x/a.txt", bytes(1)), null, "a file of another kind: its path only");
  const bmp = Uint8Array.from([66, 77, ...new Array(16).fill(0), 2, 0, 0, 0, 2, 0, 0, 0, 1, 0, 24, 0]);
  assert.equal(fileProblem("assets/x/a.png", bmp), "assets/x/a.png is named .png, but this is a BMP image: pick a PNG.");
  assert.equal(fileProblem("assets/x/a.png", img()), null);
});

test("a set of sounds only keeps its default, and its variants, under sounds/", () => {
  const made = newSet([], "hum", [{ name: "loop.ogg", data: bytes(1) }, { name: "Hit.WAV", data: bytes(2) }], []);
  assert.equal(made.row.dir, "sounds/hum/default");
  assert.deepEqual(made.files.map((x) => x.path), ["sounds/hum/default/loop.ogg", "sounds/hum/default/hit.wav"]);
  assert.equal(newSet([], "mix", [{ name: "a.png", data: bytes(1) }, { name: "b.wav", data: bytes(2) }], []).row.dir, "assets/mix/default");
});

test("a copy that would break the pack's limits is refused before anything is put", async () => {
  const many = Array.from({ length: 250 }, (_, n) => f(`assets/x/${n}.png`, 1));
  const zipped = async () => 0;
  assert.match(await copyProblem({ files: many, copies: many.slice(0, 6), zipped }), /would make the pack 257 files, counting manifest\.toml; a pack holds at most 256\./);
  assert.equal(await copyProblem({ files: many, copies: many.slice(0, 5), zipped }), "");
  const big = [{ path: "assets/b.png", data: new Uint8Array(9 * 1048576) }];
  assert.equal(await copyProblem({ files: big, copies: big, zipped }), "A copy would make the pack unpack to 18.0 MiB; packs unpack to at most 16 MiB.");
  const seen = [];
  const at = (n) => async (list) => { seen.push(list.map((x) => x.path)); return n; };
  assert.equal(await copyProblem({ files: [f("a.png", 1)], copies: [f("b.png", 2)], zipped: at(4194305) }), "A copy would make the pack about 4.0 MiB zipped; packs are at most 4 MiB.");
  assert.deepEqual(seen[0], ["a.png", "b.png"], "the zip is measured on the pack with the copies");
  assert.equal(await copyProblem({ files: [], copies: [], zipped: at(4194304 - 4096) }), "", "with manifest.toml's own 4 KiB");
  // The real zip: random bytes don't compress, so 5 MiB of them zip to more than 4 MiB.
  const noise = new Uint8Array(5 * 1048576);
  for (let i = 0; i < noise.length; i += 65536) crypto.getRandomValues(noise.subarray(i, i + 65536));
  assert.match(await copyProblem({ files: [{ path: "assets/n.bmp", data: noise }], copies: [] }), /zipped; packs are at most 4 MiB\.$/);
  assert.equal(await copyProblem({ files: [{ path: "assets/z.bmp", data: new Uint8Array(5 * 1048576) }], copies: [] }), "", "zeros zip small");
  // In the panel: a full pack refuses Add a variant, with no files and no row.
  const full = panel({ files: [...FILES, ...Array.from({ length: 246 }, (_, n) => f(`assets/z/${n}.png`, 1))] });
  await full.$("l-vadd-0").fire("click");
  assert.equal(full.calls.put.length, 0);
  assert.equal(full.rows().length, 3);
  assert.match(full.$("l-vdone").textContent, /a pack holds at most 256\./);
});

test("the limits count the pack as a save writes it: design.lua and the editor's scripts too", async () => {
  // 245 files in the session: a copy of the default's 3 makes 248, plus manifest.toml 249. With the
  // save's 8 more (design.lua among them) it is 257.
  const extra = Array.from({ length: 245 - FILES.length }, (_, n) => f(`assets/z/${n}.png`, 1));
  const ok = panel({ files: [...FILES, ...extra] });
  await ok.$("l-vadd-0").fire("click");
  assert.equal(ok.calls.put.length, 1, "without the save's own files it fits");
  const saved = (list) => [...list, ...Array.from({ length: 8 }, (_, n) => f(`scripts/s${n}.lua`, 1))];
  const over = panel({ files: [...FILES, ...extra], saved });
  await over.$("l-vadd-0").fire("click");
  assert.equal(over.calls.put.length, 0);
  assert.match(over.$("l-vdone").textContent, /would make the pack 257 files/);
});

test("Add a variant says a pack it couldn't measure, and adds nothing to a set changed meanwhile", async () => {
  const failing = panel({ saved: () => { throw new Error("The designer's runtime didn't load (503)"); } });
  await failing.$("l-vadd-0").fire("click");
  assert.equal(failing.calls.put.length, 0);
  assert.equal(failing.$("l-vdone").textContent, "The pack couldn't be measured for the copy: The designer's runtime didn't load (503)");
  // One of the default's files is replaced while the pack is measured: the copy would be stale.
  let p;
  p = panel({ saved: (list) => { const k = p.session.files.findIndex((x) => x.path.startsWith("assets/sky/blue/")); p.session.files[k] = { ...p.session.files[k], data: img(7) }; return list; } });
  await p.$("l-vadd-0").fire("click");
  assert.equal(p.calls.put.length, 0);
  assert.equal(p.$("l-vdone").textContent, "The set changed while the copy was measured: press Add a variant again.");
  // A variant of the set is removed while the pack is measured.
  let q;
  q = panel({ saved: (list) => { q.$("l-2-vremove").click(); return list; } });
  await q.$("l-vadd-0").fire("click");
  assert.equal(q.calls.put.length, 0);
  assert.equal(q.$("l-vdone").textContent, "The set changed while the copy was measured: press Add a variant again.");
  assert.deepEqual(setRows(q.rows(), "sky").map(({ row }) => row.id), ["blue"]);
});

test("the limits count manifest.toml's bytes too: a line for each file", async () => {
  const files = [{ path: "assets/a.png", data: new Uint8Array(16777216 - 4096 - 92 - 1) }];
  assert.equal(await copyProblem({ files, copies: [], zipped: async () => 0 }), "");
  files[0].data = new Uint8Array(16777216 - 4096 - 92 + 1);
  assert.match(await copyProblem({ files, copies: [], zipped: async () => 0 }), /unpack to 16\.0 MiB/);
  assert.match(await copyProblem({ files: [], copies: [], zipped: async () => 4194304 - 4095 }), /zipped/);
});

test("a second click on Add a variant while the pack is measured adds nothing more", async () => {
  const p = panel();
  const a = p.$("l-vadd-0").fire("click");
  const b = p.$("l-vadd-0").fire("click");
  await Promise.all([a, b]);
  assert.equal(p.calls.put.length, 1);
  assert.deepEqual(setRows(p.rows(), "sky").map(({ row }) => row.id), ["blue", "red", "new"]);
});

test("keyboard focus stays on the variant after a move or Use the default's", async () => {
  const p = panel();
  await p.$("l-2-vup").click();
  assert.equal(El.focused?.id, "l-0-vdown", "Red is the default: its ↑ is off, so its ↓");
  await p.$("l-0-vdown").click();
  assert.equal(El.focused?.id, "l-2-vup", "back in the last place: its ↓ is off, so its ↑");
  await p.$("l-2-vedit").click();
  await p.$("l-2-vfile-2").click(); // p.png, a copy: now the default's
  assert.equal(El.focused?.id, "l-2-vrep-2", "its Replace, where Use the default's was");
});

test("a removed variant whose set is renamed comes back under the new name", async () => {
  const p = panel();
  await p.$("l-2-vremove").click();
  await p.$("l-vren-0").click();
  p.$("l-vset-0").value = "night";
  await p.$("l-vrenok-0").click();
  await p.$("l-vputback").click();
  assert.deepEqual(p.rows().map((r) => `${r.set}/${r.id}`), ["night/blue", "hud/neon", "night/red"]);
});

test("a capture that throws is said, not lost", async () => {
  const q = panel({ stage: () => { throw new Error("no canvas"); } });
  await q.$("l-2-vedit").click();
  await q.$("l-2-vshot").click();
  await tick();
  assert.equal(q.$("l-vdone").textContent, "The stage's frame couldn't be read: try again while it runs.");
  assert.equal(q.calls.put.length, 0);
});

test("an id renamed onto one the set has leaves the settings naming the old one", async () => {
  const setting = [{ key: "sky", type: "variant", name: "Sky", from: "sky", default: "red" }];
  const p = panel({ setting });
  await p.$("l-2-vedit").click();
  await p.change("l-2-vid", "blue");
  assert.equal(p.calls.settings.length, 0);
  assert.match(p.$("l-2-vid-hint").textContent, /blue/, "look.js says it's taken");
});

test("a new set is added from the author's files, and is refused without them", async () => {
  const p = panel();
  await p.$("l-addset").click();
  assert.equal(El.focused?.id, "l-newset");
  p.$("l-newset").value = "Banner";
  await p.pickFiles("l-newset-pick", [{ name: "x.png", data: img() }]);
  await p.$("l-newset-ok").click();
  assert.match(p.$("l-newset-hint").textContent, /"Banner" isn't a set name/);
  assert.equal(p.$("l-newset").value, "Banner", "the name typed stays, to correct");
  assert.equal(p.$("l-newset-files").textContent, "1 file: x.png", "and the files picked");
  await p.$("l-newset-no").click();
  await p.$("l-addset").click();
  assert.equal(p.$("l-newset").value, "", "Cancel forgets them");
  assert.equal(p.$("l-newset-files").textContent, "No files picked.");
  p.$("l-newset").value = "banner";
  await p.$("l-newset-ok").click();
  assert.match(p.text(), /Pick the default's files/);
  await p.pickFiles("l-newset-pick", [{ name: "Wide.png", data: img(1) }, { name: "edge.png", data: img(2) }]);
  assert.equal(p.$("l-newset-files").textContent, "2 files: Wide.png, edge.png");
  await p.$("l-newset-ok").click();
  assert.deepEqual(p.rows().at(-1), { set: "banner", id: "default", name: "Default", dir: "assets/banner/default" });
  assert.deepEqual(p.calls.put[0].map((x) => x.path), ["assets/banner/default/wide.png", "assets/banner/default/edge.png"]);
  assert.match(p.$("l-vdone").textContent, /Added set banner: its default is assets\/banner\/default, with 2 files\./);
  assert.equal(El.focused?.id, "l-vadd-3", "the new set's Add a variant");
  assert.equal(loadLook(null, p.rows(), p.session.files.map((x) => x.path)).problems.length, 0);
  await p.$("l-addset").click();
  assert.equal(p.$("l-newset").value, "", "the next set starts empty");
  assert.equal(p.$("l-newset-files").textContent, "No files picked.");
});

test("Add a set is off at 8 sets", () => {
  const eight = Array.from({ length: 8 }, (_, n) => ({ set: `s${n}`, id: "a", name: "A", dir: "assets/hud/neon" }));
  const p = panel({ variant: eight });
  assert.equal(p.$("l-addset").disabled, true);
  assert.match(p.text(), /A pack has at most 8 sets\./);
  assert.equal(p.$("l-vlimits").getAttribute("data-kind"), "warn");
});

test("a manifest whose variant isn't a list of tables is said, and can start again", async () => {
  const p = panel({ variant: { set: "sky" } });
  assert.match(p.text(), /variant isn't a list of tables/);
  await p.$("l-vrestart").click();
  assert.deepEqual(p.session.variant, []);
  assert.match(p.text(), /No variants yet\./);
});

test("a preview put again is decoded again, not drawn from the old picture", async () => {
  const was = globalThis.createImageBitmap;
  const decoded = [];
  const closed = [];
  globalThis.createImageBitmap = async (blob) => { decoded.push(blob); const b = { width: 16, height: 9, close() { closed.push(b); } }; return b; };
  try {
    const p = panel({ stage: { png: img(5) } });
    await tick();
    const before = decoded.length;
    await p.$("l-0-vedit").click();
    await p.$("l-0-vshot").click(); // puts assets/sky/blue/preview.png, and makes it the preview
    await tick();
    await p.$("l-0-vshot").click(); // the same path again
    await tick();
    assert.equal(decoded.length - before, 2, "decoded once for each put");
    assert.ok(closed.length >= 1, "the old picture is let go");
  } finally {
    if (was === undefined) delete globalThis.createImageBitmap; else globalThis.createImageBitmap = was;
  }
});
