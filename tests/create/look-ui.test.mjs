// The Look tab's wiring on the small DOM stand-in (dom.mjs): adding, editing, retyping, moving and
// removing settings, problems on their fields, the room, and the defaults drawn with the owner's
// Look editor's controls. Run with: node --test tests/create/

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { El, page, installDocument, tick } from "./dom.mjs";
import { createLookView, newSetting, retype, freeKey, rangeValue, settingOf, defaultShown, cloneRows, TYPE_WORDS } from "../../static/create/look-page.js";
import { loadLook, settingsToml, TYPES, PLAYER_TYPES, TEAM_TYPES } from "../../static/create/look.js";
import { readToml, TomlFloat } from "../../static/create/toml.js";

// layout-picker.js marks a card without a picture through classList.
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

let undo = () => {};
after(() => undo());

// Types into an input. (El's own type() is hidden on an input whose `type` is set, as lookControl's are.)
const typeIn = async (e, text) => { e.value = text; await e.fire("input"); };

const VARIANTS = [
  { set: "sky", id: "blue", name: "Blue", dir: "assets/sky/blue" },
  { set: "sky", id: "red", name: "Red", dir: "assets/sky/red" },
];
const FILES = [{ path: "assets/sky/blue/a.png", data: new Uint8Array([1]) }, { path: "assets/sky/red/a.png", data: new Uint8Array([1]) }];

/** The Look tab on a pack whose manifest has `setting` (and the sky variants unless `variant` says otherwise). */
function tab(setting = null, { variant = VARIANTS, files = FILES } = {}) {
  undo();
  const { $, el, body } = page(["l-view"]);
  undo = installDocument(body);
  const session = { report: { look: { setting, variant } }, files, look: null };
  const changes = [];
  const view = createLookView({ $, el, session: () => session, onChange: (rows) => { session.look = rows; changes.push(rows); } });
  view.open();
  view.render();
  const rows = () => session.look ?? setting ?? [];
  const id = (x) => $(x);
  const hint = (i, f) => $(`l-${i}-${f}-hint`).textContent;
  const add = async (type) => { $("l-addtype").value = type; await $("l-add").click(); };
  const pick = async (x, v) => { const s = $(x); s.value = v; await s.fire("change"); };
  return { $, body, session, view, changes, rows, id, hint, add, pick };
}

test("a setting of each type can be added, and each one starts valid", async () => {
  const t = tab();
  assert.match(t.$("l-view").textContent, /No settings yet/);
  assert.equal(t.$("l-sets-note").textContent, "Once a setting is changed here, manifest.toml's [[setting]] tables are written afresh, so comments inside them aren't kept. The rest of the manifest stays as written.");
  for (const type of TYPES) await t.add(type);
  const rows = t.rows();
  assert.equal(rows.length, TYPES.length);
  assert.deepEqual(rows.map((r) => r.key), TYPES, "each keyed by its type");
  assert.deepEqual(rows.map((r) => r.name), TYPES.map((x) => TYPE_WORDS[x]));
  assert.deepEqual(loadLook(rows, VARIANTS, FILES.map((f) => f.path)).problems, []);
  // And as the manifest will have them.
  const back = readToml(settingsToml(rows), { floats: true }).value.setting;
  assert.deepEqual(loadLook(back, VARIANTS, FILES.map((f) => f.path)).problems, []);
  assert.equal(t.$("l-tablemsg").textContent, "");
  assert.match(t.$("l-room").textContent, /^Room in the arena's settings: 10 settings of 32, \d+ of 5248 bytes at most\.$/);
  assert.equal(t.changes.length, TYPES.length, "each add is saved");
});

test("a variant setting is offered only when the pack has variants", async () => {
  const t = tab(null, { variant: null, files: [] });
  const opt = t.$("l-addtype").children.find((o) => o.value === "variant");
  assert.equal(opt.disabled, true);
  assert.equal(opt.textContent, "Variant (the pack has no variants)");
  assert.match(t.$("l-view").textContent, /No variants yet\. Add a set/);
  const t2 = tab();
  assert.ok(!t2.$("l-addtype").children.find((o) => o.value === "variant").disabled);
  assert.match(t2.$("l-view").textContent, /2 variants of 128, 1 set of 8/);
});

test("player and per_team are offered only where the spec allows, and a hand-written one can be cleared", async () => {
  for (const type of TYPES) {
    const t = tab([newSetting(type, [], ["sky"])]);
    assert.equal(!!t.$("l-0-player"), PLAYER_TYPES.includes(type), `player on ${type}`);
    assert.equal(!!t.$("l-0-per_team"), TEAM_TYPES.includes(type), `per_team on ${type}`);
  }
  const t = tab([{ key: "t", type: "text", name: "T", default: "", player: true }]);
  assert.equal(t.hint(0, "player"), "setting 1 player may be true only on a color, bool, scale or volume setting.");
  t.$("l-0-player").checked = false;
  await t.$("l-0-player").fire("change");
  assert.equal("player" in t.rows()[0], false);
  assert.equal(t.hint(0, "player"), "");
});

test("one per team turns the default into a value per team, and back", async () => {
  const t = tab([{ key: "c", type: "color", name: "C", default: "#FF0000" }]);
  await t.pick("l-0-per_team", "3");
  assert.deepEqual(t.rows()[0].default, ["#FF0000", "#FF0000", "#FF0000"]);
  assert.equal(t.rows()[0].per_team, 3);
  assert.equal(t.$("l-0-default-t2").value, "#FF0000", "a control per team");
  await typeIn(t.$("l-0-default-t1"), "#00ff00");
  assert.deepEqual(t.rows()[0].default, ["#FF0000", "#00ff00", "#FF0000"]);
  await t.pick("l-0-per_team", "");
  assert.equal(t.rows()[0].default, "#FF0000");
  assert.equal("per_team" in t.rows()[0], false);
  assert.deepEqual(loadLook(t.rows(), null, []).problems, []);
});

test("a problem shows on its field, and the tab says the game loads the pack without its settings", async () => {
  const t = tab([{ key: "s", type: "scale", name: "S" }]);
  await typeIn(t.$("l-0-max"), "3");
  assert.equal(t.hint(0, "max"), "setting 1 max is not valid for a scale setting.");
  assert.equal(t.$("l-0-max").getAttribute("aria-invalid"), "true");
  assert.match(t.$("l-tablemsg").textContent, /the game loads the pack without its look settings/);
  assert.match(t.$("l-room").textContent, /0 of 5248 bytes at most \(a setting with a problem in its range isn't counted\)\.$/);
  assert.match(t.$("l-view").textContent, /Fix the setting's type or range first/);
  await typeIn(t.$("l-0-max"), "1.5");
  assert.equal(t.hint(0, "max"), "");
  assert.ok(t.rows()[0].max instanceof TomlFloat, "a decimal is kept a float");
  assert.equal(t.$("l-tablemsg").textContent, "");
  await typeIn(t.$("l-0-max"), "");
  assert.equal("max" in t.rows()[0], false, "an emptied field is unset");
});

test("a new key is carried into the settings shown only while this one has a value, once the field is left", async () => {
  const t = tab([
    { key: "on", type: "bool", name: "On" },
    { key: "size", type: "scale", name: "Size", show_if: { key: "on", equals: true } },
  ]);
  for (const k of ["o", "", "l", "li", "lit"]) await typeIn(t.$("l-0-key"), k);
  assert.deepEqual(t.rows()[1].show_if, { key: "on", equals: true }, "not while it's typed");
  const saves = t.changes.length;
  await t.$("l-0-key").fire("change");
  assert.deepEqual(t.rows()[1].show_if, { key: "lit", equals: true });
  assert.equal(t.changes.length, saves + 1, "and saved");
  assert.deepEqual(loadLook(t.rows(), null, []).problems, []);
  assert.equal(t.$("l-0-legend").textContent, "OnOn or offlook.lit");
  await typeIn(t.$("l-0-key"), "Bad key");
  assert.equal(t.hint(0, "key"), 'setting 1 key "Bad key" is not valid: use lowercase letters, digits or "_", starting with a letter (at most 24).');
});

test("show_if picks another setting and one of its values", async () => {
  const t = tab([
    { key: "mode", type: "choice", name: "Mode", choices: [{ id: "a", name: "A" }, { id: "b", name: "B" }] },
    { key: "n", type: "volume", name: "N" },
    { key: "teams", type: "bool", name: "Teams", per_team: 2 },
  ]);
  const keys = t.$("l-1-show_if").children.map((o) => o.value);
  assert.deepEqual(keys, ["", "mode"], "not itself, nor a per_team setting, nor a volume");
  await t.pick("l-1-show_if", "mode");
  assert.deepEqual(t.rows()[1].show_if, { key: "mode", equals: "a" }, "the other's default first");
  await t.pick("l-1-equals", JSON.stringify("b"));
  assert.deepEqual(t.rows()[1].show_if, { key: "mode", equals: "b" });
  assert.deepEqual(loadLook(t.rows(), null, []).problems, []);
  await t.pick("l-1-show_if", "");
  assert.equal("show_if" in t.rows()[1], false);
});

test("a new type drops the old type's range and default, keeps what the setting is", async () => {
  const row = { key: "c", type: "color", name: "C", group: "G", help: "H", palette: ["#FF0000"], default: "#FF0000", player: true, per_team: 2, future: 1 };
  assert.deepEqual(retype(row, "int"), { key: "c", type: "int", name: "C", group: "G", help: "H", per_team: 2, future: 1, default: [0, 0] });
  assert.deepEqual(retype(row, "volume"), { key: "c", type: "volume", name: "C", group: "G", help: "H", player: true, future: 1 });
  assert.deepEqual(retype(row, "variant", ["sky"]), { key: "c", type: "variant", name: "C", group: "G", help: "H", future: 1, from: "sky" });
  const t = tab([row]);
  await t.pick("l-0-type", "choice");
  assert.deepEqual(t.rows()[0], { key: "c", type: "choice", name: "C", group: "G", help: "H", future: 1, choices: [{ id: "one", name: "One" }, { id: "two", name: "Two" }] });
  assert.deepEqual(loadLook(t.rows(), null, []).problems, []);
});

test("choices are added, renamed, moved and removed; the first is the default", async () => {
  const t = tab([newSetting("choice", [])]);
  await t.$("l-view").labelled("Add a choice")?.click?.() ?? t.$("l-view").all().find((e) => e.textContent === "Add a choice").click();
  assert.deepEqual(t.rows()[0].choices.map((c) => c.id), ["one", "two", "choice_3"]);
  await typeIn(t.$("l-view").labelled("Choice 3 name"), "Third");
  assert.equal(t.rows()[0].choices[2].name, "Third");
  await t.$("l-0-choice-2-up").click();
  assert.deepEqual(t.rows()[0].choices.map((c) => c.id), ["one", "choice_3", "two"]);
  await t.$("l-view").labelled("Remove choice 1").click();
  assert.deepEqual(t.rows()[0].choices.map((c) => c.id), ["choice_3", "two"]);
  assert.equal(settingOf(t.rows()[0], null, []).default, "choice_3");
  await typeIn(t.$("l-view").labelled("Choice 1 id"), "Bad Id");
  assert.equal(t.hint(0, "choices"), "setting 1 choices is not valid for a choice setting.");
});

test("a palette limits the colour; the default picks from its swatches", async () => {
  const t = tab([{ key: "c", type: "color", name: "C", default: "#00FF00" }]);
  t.$("l-0-palette").checked = true;
  await t.$("l-0-palette").fire("change");
  assert.deepEqual(t.rows()[0].palette, ["#00FF00"]);
  await t.$("l-view").all().find((e) => e.textContent === "Add a colour").click();
  await typeIn(t.$("l-0-pal-1"), "#0000ff");
  assert.deepEqual(t.rows()[0].palette, ["#00FF00", "#0000ff"]);
  const swatches = t.$("l-view").all().filter((e) => e.className === "lk-swatch");
  assert.deepEqual(swatches.map((s) => s.value), ["#00FF00", "#0000FF"], "the default's swatches follow the palette");
  await typeIn(t.$("l-0-pal-1"), "#00FF00");
  assert.equal(t.hint(0, "palette"), "setting 1 palette is not valid for a color setting.", "no repeats");
  for (const n of [2, 1]) await t.$("l-view").labelled(`Remove colour ${n}`).click();
  assert.equal("palette" in t.rows()[0], false, "no colours left: any colour");
  assert.equal(t.$("l-0-palette").checked, false);
});

test("tokens and the text's room go into the default's control", async () => {
  const t = tab([{ key: "b", type: "text", name: "B", default: "" }]);
  t.$("l-0-tokens").checked = true;
  await t.$("l-0-tokens").fire("change");
  assert.deepEqual(t.rows()[0].tokens, ["team"]);
  t.$("l-0-tokens-score").checked = true;
  await t.$("l-0-tokens-score").fire("change");
  assert.deepEqual(t.rows()[0].tokens, ["team", "score"], "in the spec's order, each kept");
  t.$("l-0-tokens-score").checked = false;
  await t.$("l-0-tokens-score").fire("change");
  assert.ok(t.$("l-view").labelled("Add {team} to B"), "a token chip on the default");
  await typeIn(t.$("l-0-max"), "4");
  await typeIn(t.$("l-0-default"), "{team} wins");
  assert.equal(t.hint(0, "default"), "setting 1 default is not a valid value for it.");
  await typeIn(t.$("l-0-max"), "");
  assert.equal(t.hint(0, "default"), "");
});

test("a default that isn't a number is held, and said", async () => {
  const t = tab([{ key: "n", type: "int", name: "N", default: 5 }]);
  await typeIn(t.$("l-0-default"), "five");
  assert.equal(t.hint(0, "default"), "Type a number.");
  assert.equal(t.rows()[0].default, 5, "the last good default stays");
  await typeIn(t.$("l-0-default"), "7");
  assert.equal(t.hint(0, "default"), "");
  assert.equal(t.rows()[0].default, 7);
});

test("a variant setting's default is picked from the set's cards", async () => {
  const t = tab([{ key: "sky", type: "variant", name: "Sky", from: "sky" }]);
  const radios = t.$("l-view").all().filter((e) => e.tagName === "INPUT" && e.type === "radio");
  assert.deepEqual(radios.map((r) => r.value), ["blue", "red"]);
  assert.equal(radios[0].checked, true, "the set's first is the default");
  radios[1].checked = true;
  await radios[1].fire("change");
  assert.equal(t.rows()[0].default, "red");
});

test("previews are drawn into canvases from the pack's files, never shown through an image URL", async () => {
  // /create/* has the CSP img-src 'self': a blob: or data: image would not load there.
  const made = [];
  const decoded = [];
  const was = { url: URL.createObjectURL, bitmap: globalThis.createImageBitmap };
  URL.createObjectURL = (b) => { made.push(b); return "blob:x"; };
  globalThis.createImageBitmap = async (blob) => { decoded.push(blob); return { width: 1280, height: 720, close() {} }; };
  try {
    const pics = [{ path: "assets/sky/blue/p.png", data: new Uint8Array([7]) }];
    const variant = [{ ...VARIANTS[0], preview: "assets/sky/blue/p.png" }, VARIANTS[1]];
    const t = tab([{ key: "sky", type: "variant", name: "Sky", from: "sky" }], { variant, files: [...FILES, ...pics] });
    const all = t.$("l-view").all();
    assert.equal(all.filter((e) => e.tagName === "IMG").length, 0, "no <img> at all");
    const canvases = all.filter((e) => e.tagName === "CANVAS");
    // One in the variants column, one on the default's card for blue; red has no preview.
    assert.equal(canvases.length, 2);
    assert.equal(canvases[0].className, "c2-lkvpic");
    assert.equal(canvases[1].parent.className, "hl-pic");
    assert.deepEqual([canvases[1].width, canvases[1].height], [320, 180]);
    const drawn = [];
    for (const c of canvases) c.getContext = () => ({ drawImage: (...a) => drawn.push(a.slice(1)) });
    await tick();
    assert.equal(decoded.length, 1, "each file decoded once");
    assert.deepEqual(drawn, [[0, 0, 1280, 720, 0, 0, 320, 180], [0, 0, 1280, 720, 0, 0, 320, 180]]);
    assert.equal(made.length, 0, "no object URL made");
  } finally {
    URL.createObjectURL = was.url;
    if (was.bitmap === undefined) delete globalThis.createImageBitmap; else globalThis.createImageBitmap = was.bitmap;
  }
  // And none in the source: the Look tab and the controls it borrows make no image URL.
  for (const f of ["../../static/create/look-page.js", "../../static/look-editor.js", "../../static/layout-picker.js"]) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), "utf8"), /createObjectURL|["'`]blob:|["'`]data:image/, f);
  }
});

test("the creator page links a rule for every class the borrowed Look controls draw", () => {
  // The default's controls come from the owner's Look editor; their rules must reach /create/2/,
  // not only the owner page's own stylesheet.
  const root = new URL("../../", import.meta.url);
  const sheet = (href, seen = new Set()) => {
    if (seen.has(href)) return "";
    seen.add(href);
    const css = readFileSync(new URL(href.replace(/^\//, ""), root), "utf8");
    return css + [...css.matchAll(/@import url\("([^"]+)"\)/g)].map((m) => sheet(m[1], seen)).join("\n");
  };
  const html = readFileSync(new URL("templates/create2.html", root), "utf8");
  const css = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => sheet(m[1])).join("\n");
  assert.doesNotMatch(html, /owner-settings\.css/, "not the owner page's whole sheet");
  const t = tab([
    { key: "sky", type: "variant", name: "Sky", from: "sky" },
    { key: "mode", type: "choice", name: "Mode", choices: [{ id: "a", name: "A" }, { id: "b", name: "B" }] },
    { key: "c", type: "color", name: "C", palette: ["#FF0000", "#00FF00"], default: "#FF0000", per_team: 2 },
    { key: "at", type: "anchor", name: "At", default: { anchor: "tl" } },
    { key: "s", type: "scale", name: "S" }, { key: "v", type: "volume", name: "V" }, { key: "b", type: "bool", name: "B" },
    { key: "t", type: "text", name: "T", default: "", tokens: ["team"] },
  ]);
  const used = new Set();
  for (const e of t.$("l-view").all()) {
    if (!e.className || !e.parent) continue;
    let p = e; let inDefault = false;
    while (p) { if (p.className === "c2-lkdefault") { inDefault = true; break; } p = p.parent; }
    if (inDefault) for (const c of e.className.split(/\s+/)) if (/^(hl|lk)-/.test(c)) used.add(c);
  }
  for (const c of ["hl-grid", "hl-card", "hl-pic", "hl-body", "hl-dot", "lk-cards"]) used.add(c);
  // A class with a rule somewhere on the site must have it here too (some, like lk-cell, are only
  // hooks, styled through their parent).
  const ruleFor = (c, text) => new RegExp(`\\.${c}(?![\\w-])`).test(text);
  const site = ["static/owner-settings.css", "static/look-editor.css", "static/layout-picker.css"].map((f) => readFileSync(new URL(f, root), "utf8")).join("\n");
  const styled = [...used].filter((c) => ruleFor(c, site));
  assert.ok(styled.includes("hl-card") && styled.includes("lk-cards"), "the cards are among them");
  assert.deepEqual(styled.filter((c) => !ruleFor(c, css)), []);
  // The Look cards' own size reaches them here too: no rule of theirs waits on a .lk ancestor,
  // which this page doesn't draw around the default.
  assert.match(css, /\.lk-cards\.hl-grid \{/);
  assert.doesNotMatch(css, /\.lk\s+\.lk-cards/);
});

test("a preview that isn't 16:9 is cropped to fill its canvas", async () => {
  const was = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async () => ({ width: 400, height: 400, close() {} });
  try {
    const variant = [{ ...VARIANTS[0], preview: "assets/sky/blue/p.png" }];
    const t = tab(null, { variant, files: [...FILES, { path: "assets/sky/blue/p.png", data: new Uint8Array([1]) }] });
    const c = t.$("l-view").all().find((e) => e.tagName === "CANVAS");
    const drawn = [];
    c.getContext = () => ({ drawImage: (...a) => drawn.push(a.slice(1)) });
    await tick();
    assert.deepEqual(drawn, [[0, 87.5, 400, 225, 0, 0, 320, 180]]);
  } finally {
    if (was === undefined) delete globalThis.createImageBitmap; else globalThis.createImageBitmap = was;
  }
});

test("settings move within their group and can be removed and put back", async () => {
  const t = tab([
    { key: "a", type: "bool", name: "A", group: "One" },
    { key: "b", type: "bool", name: "B", group: "Two" },
    { key: "c", type: "bool", name: "C", group: "One" },
  ]);
  assert.deepEqual(t.$("l-view").all().filter((e) => e.className === "c2-lkgname" && e.parent?.className === "c2-lkgroup").map((e) => e.textContent), ["One", "Two"]);
  assert.equal(t.$("l-0-down").disabled, false);
  assert.equal(t.$("l-2-down").disabled, true, "last of its group");
  await t.$("l-0-down").click();
  assert.deepEqual(t.rows().map((r) => r.key), ["c", "b", "a"], "swapped with the next of its group");
  await t.$("l-1-remove").click();
  assert.deepEqual(t.rows().map((r) => r.key), ["c", "a"]);
  assert.match(t.$("l-view").textContent, /Removed B\./);
  await t.$("l-view").all().find((e) => e.textContent === "Put it back").click();
  assert.deepEqual(t.rows().map((r) => r.key), ["c", "b", "a"]);
});

test("a key typed through another setting's key leaves that setting's dependants alone", async () => {
  const t = tab([
    { key: "a", type: "bool", name: "A" },
    { key: "show", type: "bool", name: "Show" },
    { key: "c", type: "bool", name: "C", show_if: { key: "show", equals: true } },
    { key: "d", type: "bool", name: "D", show_if: { key: "a", equals: true } },
  ]);
  for (const k of ["s", "sh", "sho", "show", "show_", "show_shadow"]) await typeIn(t.$("l-0-key"), k);
  await t.$("l-0-key").fire("change");
  assert.deepEqual(t.rows()[2].show_if, { key: "show", equals: true });
  assert.deepEqual(t.rows()[3].show_if, { key: "show_shadow", equals: true });
  // Left on another setting's key, then on one of its own: carried once, from the key before,
  // never pointing at the other setting on the way.
  const via = tab([
    { key: "a", type: "bool", name: "A" },
    { key: "b", type: "bool", name: "B" },
    { key: "c", type: "bool", name: "C", show_if: { key: "a", equals: true } },
  ]);
  await typeIn(via.$("l-0-key"), "b");
  await via.$("l-0-key").fire("change");
  await tick();
  assert.deepEqual(via.rows()[2].show_if, { key: "a", equals: true }, "not carried onto B's key");
  await typeIn(via.$("l-0-key"), "z");
  await via.$("l-0-key").fire("change");
  assert.deepEqual(via.rows()[2].show_if, { key: "z", equals: true });
  // A key two settings shared before the edit isn't carried: which one was meant can't be told.
  const twin = tab([
    { key: "x", type: "bool", name: "X1" },
    { key: "x", type: "bool", name: "X2" },
    { key: "c", type: "bool", name: "C", show_if: { key: "x", equals: true } },
  ]);
  await typeIn(twin.$("l-0-key"), "y");
  await twin.$("l-0-key").fire("change");
  assert.deepEqual(twin.rows()[2].show_if, { key: "x", equals: true });
});

test("a redraw a field's change asks for waits for a press to end, so its click isn't lost", async () => {
  const hub = new EventTarget();
  const was = ["addEventListener", "removeEventListener"].map((k) => [k, globalThis[k]]);
  globalThis.addEventListener = hub.addEventListener.bind(hub);
  globalThis.removeEventListener = hub.removeEventListener.bind(hub);
  try {
    const t = tab([{ key: "a", type: "bool", name: "A" }, { key: "b", type: "bool", name: "B" }]);
    const groups = () => t.$("l-view").all().filter((e) => e.className === "c2-lkgname" && e.parent?.className === "c2-lkgroup").map((e) => e.textContent);
    await typeIn(t.$("l-1-group"), "Extra");
    const add = t.$("l-add");
    hub.dispatchEvent(new Event("pointerdown"));
    await t.$("l-1-group").fire("change");
    await tick();
    assert.deepEqual(groups(), ["Look"], "not redrawn while pressed");
    assert.equal(t.$("l-add"), add, "what was pressed is still there");
    hub.dispatchEvent(new Event("pointerup"));
    await tick();
    assert.deepEqual(groups(), ["Extra", "Other"]);
    // A press the browser cancels (a touch that turns into a scroll) lets it redraw too.
    await typeIn(t.$("l-1-group"), "More");
    hub.dispatchEvent(new Event("pointerdown"));
    await t.$("l-1-group").fire("change");
    hub.dispatchEvent(new Event("pointercancel"));
    await tick();
    assert.deepEqual(groups(), ["More", "Other"]);
  } finally {
    for (const [k, v] of was) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; }
  }
});

test("a group typed in regroups the cards once the field is left", async () => {
  const t = tab([{ key: "a", type: "bool", name: "A" }, { key: "b", type: "bool", name: "B" }]);
  await typeIn(t.$("l-1-group"), "Extra");
  assert.equal(t.rows()[1].group, "Extra");
  await t.$("l-1-group").fire("change");
  await tick();
  assert.deepEqual(t.$("l-view").all().filter((e) => e.className === "c2-lkgname" && e.parent?.className === "c2-lkgroup").map((e) => e.textContent), ["Extra", "Other"]);
  await typeIn(t.$("l-1-group"), "");
  assert.equal("group" in t.rows()[1], false);
});

test("a manifest whose setting isn't a list of tables is said, and can be started again", async () => {
  const t = tab([1, 2]);
  assert.match(t.$("l-view").textContent, /setting isn't a list of tables/);
  assert.equal(t.$("l-add"), null);
  await t.$("l-view").all().find((e) => e.textContent === "Start again with no settings").click();
  assert.deepEqual(t.rows(), []);
  assert.ok(t.$("l-add"));
});

test("a variant problem is said in the variants column", () => {
  const t = tab(null, { files: [FILES[0]] });
  assert.match(t.$("l-view").textContent, /variant 2 dir "assets\/sky\/red" is not a folder of the pack\. With this problem the game loads the pack without its variants; it's marked on the variant below\. The pack still saves\./);
});

test("the ⓘ opens a field's help, with how older clients draw it for the default", async () => {
  const t = tab([{ key: "b", type: "bool", name: "B" }]);
  await t.$("l-0-default-info").click();
  assert.equal(t.$("l-0-default-info").getAttribute("aria-expanded"), "true");
  assert.match(t.$("l-view").textContent, /Clients that don't read looks, and Continuum, always draw the pack with its defaults\./);
  await t.$("l-0-default-info").click();
  assert.doesNotMatch(t.$("l-view").textContent, /Continuum/);
});

test("helpers: free keys, range values, defaults per team, floats kept in copies", () => {
  assert.equal(freeKey("color", [{ key: "color" }, { key: "color_2" }]), "color_3");
  assert.equal(freeKey("9 Lives!", []), "lives_");
  assert.equal(freeKey("k".repeat(30), [{ key: "k".repeat(24) }]), `${"k".repeat(22)}_2`);
  assert.equal(rangeValue("", "int"), undefined);
  assert.equal(rangeValue(" 4 ", "int"), 4);
  assert.equal(rangeValue("1.0", "int"), "1.0", "left as typed, for the check to name");
  assert.ok(rangeValue("1.0", "number") instanceof TomlFloat);
  assert.equal(rangeValue("2", "scale"), 2);
  assert.equal(rangeValue("x", "number"), "x");
  assert.equal(rangeValue("9007199254740991", "int"), 9007199254740991);
  assert.equal(rangeValue("1234567890123456789012", "int"), "1234567890123456789012", "past a double's whole numbers: kept as typed");
  assert.equal(rangeValue("-9007199254740993", "number"), "-9007199254740993");
  const s = settingOf({ key: "c", type: "color", name: "C", per_team: 2, default: "#FF0000" }, null, []);
  assert.deepEqual(defaultShown({ default: "#FF0000" }, s), ["#FF0000", "#FF0000"]);
  assert.deepEqual(defaultShown({}, settingOf({ key: "v", type: "volume", name: "V" }, null, [])), 100);
  assert.equal(settingOf({ key: "s", type: "scale", name: "S", max: 9 }, null, []), null);
  const copy = cloneRows([{ min: new TomlFloat(1) }]);
  assert.ok(copy[0].min instanceof TomlFloat);
});

test("a hand-written per_team out of range is shown as it is, and named", () => {
  const t = tab([{ key: "c", type: "color", name: "C", per_team: 9, default: "#FF0000" }]);
  assert.equal(t.$("l-0-per_team").value, "?");
  assert.equal(t.$("l-0-per_team").children.at(-1).textContent, "9 (not 1 to 8)");
  assert.equal(t.hint(0, "per_team"), "setting 1 per_team must be a whole number from 1 to 8, on a color, bool, int or number setting.");
});

test("a new choice takes an id no other choice has", async () => {
  const t = tab([{ key: "c", type: "choice", name: "C", choices: [{ id: "choice_2", name: "Two" }] }]);
  await t.$("l-view").all().find((e) => e.textContent === "Add a choice").click();
  assert.deepEqual(t.rows()[0].choices.map((c) => c.id), ["choice_2", "choice_3"]);
});

test("at 32 settings no more can be added; past it the tab says why the game leaves them out", () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({ key: `s${i}`, type: "bool", name: `S${i}` }));
  const t = tab(many(32));
  assert.equal(t.$("l-add").disabled, true);
  assert.match(t.$("l-view").textContent, /A pack has at most 32 settings\./);
  assert.equal(t.$("l-room").getAttribute("data-kind"), "warn");
  assert.equal(t.$("l-tablemsg").textContent, "");
  const over = tab(many(33));
  assert.equal(over.$("l-tablemsg").textContent, "setting must list 1 to 32 settings. With this problem the game loads the pack without its look settings. The pack still saves.");
  const t2 = tab(many(27));
  assert.equal(t2.$("l-add").disabled, false);
  assert.equal(t2.$("l-room").getAttribute("data-kind"), "");
});

test("the Player settings recipe starts from the settings, and the rows it puts in are the tab's own", async () => {
  undo();
  const { $, el, body } = page(["l-view"]);
  undo = installDocument(body);
  const theirs = [{ key: "show_feed", type: "bool", name: "Feed", default: true }];
  const session = { report: { look: { setting: theirs, variant: null } }, files: FILES, look: null };
  let started = 0;
  const view = createLookView({ $, el, session: () => session, onChange: (rows) => { session.look = rows; }, onPlayerSettings: () => started++ });
  view.open();
  view.render();
  const button = $("l-view").all().find((e) => e.tagName === "BUTTON" && e.textContent === "Let players change HUD parts");
  await button.click();
  assert.equal(started, 1);
  assert.deepEqual(view.tables().settings, theirs);
  const made = { key: "show_timer", type: "bool", name: "Show timer", default: true, player: true };
  assert.equal(view.changeSettings({ add: [made] }), true);
  made.name = "changed after";
  assert.deepEqual(session.look.map((r) => [r.key, r.name]), [["show_feed", "Feed"], ["show_timer", "Show timer"]], "saved as the tab's own change, as a copy");
  view.render();
  assert.match($("l-view").textContent, /Show timer/, "and drawn with the rest");
  view.changeSettings({ add: [{ ...theirs[0], name: "Feed again" }] });
  assert.deepEqual(session.look.map((r) => [r.key, r.name]), [["show_feed", "Feed again"], ["show_timer", "Show timer"]], "a row with its key is replaced in place");
  view.changeSettings({ drop: ["show_timer"] });
  assert.deepEqual(session.look.map((r) => r.key), ["show_feed"]);
  // While another recipe's steps are open, it waits, and says why.
  let busy = "Finish the recipe open beside the stage first.";
  const waiting = createLookView({ $, el, session: () => session, onChange() {}, onPlayerSettings: () => started++, playerSettingsBusy: () => busy });
  waiting.open();
  waiting.render();
  const held = $("l-view").all().find((e) => e.tagName === "BUTTON" && e.textContent === "Let players change HUD parts");
  assert.equal(held.disabled, true);
  assert.match($("l-view").textContent, /Finish the recipe open beside the stage first\./);
  await held.click();
  assert.equal(started, 1, "not started while another is open");
  busy = null;
  waiting.render();
  await $("l-view").all().find((e) => e.tagName === "BUTTON" && e.textContent === "Let players change HUD parts").click();
  assert.equal(started, 2);
  // Without the hook (another page), there's no button.
  const t = tab();
  assert.ok(!t.$("l-view").all().some((e) => e.textContent === "Let players change HUD parts"));
});

test("a manifest whose settings can't be read takes no recipe rows", () => {
  const t = tab("not a list");
  assert.equal(t.view.tables().settings, null);
  assert.equal(t.view.changeSettings({ add: [{ key: "k", type: "bool", name: "K", default: true }] }), false);
  assert.deepEqual(t.changes, []);
});
