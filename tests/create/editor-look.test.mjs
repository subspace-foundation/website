// The design editor page itself, mounted on the test DOM (dom.mjs) with the page template's ids:
// a Layers row's look badge and the inspector's list of look problems, kept in step as the design
// changes, including through an inspector edit, which doesn't redraw the inspector (#604).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { page, installDocument, El, tick } from "./dom.mjs";
import { png } from "./png.mjs";
import { createEditorPage } from "../../static/create/editor-page.js";
import { writeDesign, DESIGN_PATH } from "../../static/create/design.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

// What the page needs of a browser beyond dom.mjs, put back afterwards.
const GLOBALS = ["getComputedStyle", "requestAnimationFrame", "devicePixelRatio", "addEventListener", "removeEventListener"];
const saved = Object.fromEntries(GLOBALS.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
const PROTO = ["classList", "style", "dataset"];
let undoDocument = () => {};

before(() => {
  // The page toggles classes and sets a swatch's colour: on dom.mjs's elements, here only.
  Object.defineProperty(El.prototype, "classList", { configurable: true, get() {
    const words = () => this.className.split(/\s+/).filter(Boolean);
    const put = (w) => { this.className = [...new Set(w)].join(" "); };
    return {
      add: (...c) => put([...words(), ...c]),
      remove: (...c) => put(words().filter((w) => !c.includes(w))),
      toggle: (c, on = !words().includes(c)) => { put(on ? [...words(), c] : words().filter((w) => w !== c)); return on; },
      contains: (c) => words().includes(c),
    };
  } });
  Object.defineProperty(El.prototype, "style", { configurable: true, get() { return (this._style ??= {}); } });
  Object.defineProperty(El.prototype, "dataset", { configurable: true, get() { return (this._dataset ??= {}); } });
  Object.assign(globalThis, {
    getComputedStyle: () => ({ getPropertyValue: () => "" }), requestAnimationFrame: () => 0, devicePixelRatio: 1,
    addEventListener() {}, removeEventListener() {},
  });
});

after(() => {
  undoDocument();
  for (const k of PROTO) delete El.prototype[k];
  for (const [k, d] of Object.entries(saved)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
});

/** The editor page on a fresh test page holding every id of templates/create2.html. */
function mount() {
  const tpl = readFileSync(new URL("../../templates/create2.html", import.meta.url), "utf8");
  const tags = {};
  for (const m of tpl.matchAll(/<([a-z]+)\b[^>]*\bid="([a-z0-9-]+)"/g)) tags[m[2]] = m[1];
  const { $, el, body } = page(Object.keys(tags), tags);
  undoDocument();
  undoDocument = installDocument(body);
  const designer = el("div", { class: "c2-designer" });
  Object.assign(globalThis.document, {
    addEventListener() {}, removeEventListener() {}, getElementById: (id) => $(id), createElement: (tag) => el(tag),
    querySelector: (sel) => (sel === ".c2-designer" ? designer : null),
  });
  // A 2D context that takes every call and draws nothing.
  const none = new Proxy(function () {}, { get: (t, k) => (k === "measureText" ? () => ({ width: 8 }) : none), apply: () => undefined, set: () => true });
  Object.assign($("e-canvas"), { getContext: () => none, width: 1280, height: 720 });
  const store = { put: async () => {}, get: async () => null, list: async () => [] };
  return { $, page: createEditorPage({ $, el, store, onBack() {}, onSaved() {} }) };
}

/** Opens `design` with `files` beside it and the look's `[[variant]]` rows, and `recipe`'s steps if one is named. */
async function open(editor, design, files = [], variant = undefined, recipe = null) {
  const all = [{ path: DESIGN_PATH, data: new TextEncoder().encode(writeDesign({ ...BLANK_DESIGN, ...design })) }, ...files];
  const report = { meta: { name: "T", version: "0.1.0", api_version: 2, pack_id: "t" }, files: all, ...(variant ? { look: { variant } } : {}) };
  await editor.open({ report, files: all, packId: "t", recipe });
}

/** Until the page's save after an edit (500 ms later) has run, so none outlives its test. */
async function settled($) {
  for (let i = 0; i < 100 && /Saving/.test($("e-saved").textContent); i++) await new Promise((r) => setTimeout(r, 50));
  for (let i = 0; i < 5; i++) await tick();
}

const rowOf =($, id) => $("e-layers").all().find((e) => e.tagName === "LI" && e.all().some((x) => x.className === "c2-lid" && x.textContent === id));
const badgeOf = ($, id) => rowOf($, id)?.all().find((e) => e.className === "c2-lwarn") ?? null;
const listText = ($) => $("e-look-reasons")?.all().filter((e) => e.tagName === "LI").map((li) => li.textContent) ?? null;

const IMG = png(4, 4, () => [255, 255, 255, 255]);
// A variant set whose default variant hasn't the file a binding names: a look problem.
const SKIN = [{ set: "skin", id: "red", name: "Red", dir: "assets/skin/red" }];
const BROKEN = "Image: skin's default variant (assets/skin/red) has no flag.png now, so this draws assets/skin/red/flag.png.";

test("a row with look problems is described by them, and its element's inspector lists them", async () => {
  const { $, page: ed } = mount();
  await open(ed, { elements: [{ id: "hp", kind: "text", layer: "hud", x: 0, y: 0, text: "hi", opts: { color: { look: "color", default: "#FFFFFF" } } }] });
  const btn = rowOf($, "hp").all().find((e) => e.className === "c2-lname");
  assert.equal(btn.textContent, "hpText · always", "the button's name is the element, not its problems");
  const reasons = $(btn.getAttribute("aria-describedby"));
  assert.equal(reasons.hidden, true);
  assert.equal(reasons.textContent, "Can't take its look value: draws the default. Colour: The look has no setting color now, so this draws its default.");
  assert.equal(listText($), null, "nothing selected yet");
  btn.click();
  assert.deepEqual(listText($), ["Colour: The look has no setting color now, so this draws its default."]);
});

test("the inspector's list follows an Image pick, which doesn't redraw the inspector", async (t) => {
  const { $, page: ed } = mount();
  t.after(() => settled($)); // the pick's save, even when an assertion fails first
  await open(ed, { elements: [{ id: "pic", kind: "image", layer: "hud", x: 0, y: 0, asset: { set: "skin", file: "flag.png", default: "assets/skin/red/flag.png" } }] },
    [{ path: "assets/a.png", data: IMG }, { path: "assets/skin/red/other.png", data: IMG }], SKIN);
  rowOf($, "pic").all().find((e) => e.className === "c2-lname").click();
  assert.deepEqual(listText($), [BROKEN]);
  const pick = $("e-f-asset");
  pick.value = "assets/a.png";
  await pick.fire("change");
  assert.equal(badgeOf($, "pic"), null, "a plain image mends it");
  assert.equal($("e-look-reasons"), null, "and the list goes with the badge");
  assert.equal($("e-f-asset"), pick, "the inspector wasn't redrawn: its select is the same one");
});

test("a pick that mends one of two look problems leaves the other listed", async (t) => {
  const { $, page: ed } = mount();
  t.after(() => settled($));
  await open(ed, { elements: [{ id: "pic", kind: "image", layer: "hud", x: 0, y: 0,
    asset: { set: "skin", file: "flag.png", default: "assets/skin/red/flag.png" }, opts: { tint: { look: "glow", default: "#FFFFFF" } } }] },
    [{ path: "assets/a.png", data: IMG }, { path: "assets/skin/red/other.png", data: IMG }], SKIN);
  rowOf($, "pic").all().find((e) => e.className === "c2-lname").click();
  const TINT = "Tint: The look has no setting glow now, so this draws its default.";
  assert.deepEqual(listText($), [TINT, BROKEN]);
  const pick = $("e-f-asset");
  pick.value = "assets/a.png";
  await pick.fire("change");
  assert.equal($("e-f-asset"), pick, "no redraw");
  assert.ok(badgeOf($, "pic"), "still a problem");
  assert.deepEqual(listText($), [TINT], "only the one left");
});

test("a click or tap on a row's badge selects its element, as it did inside the button", async () => {
  const { $, page: ed } = mount();
  await open(ed, { elements: [
    { id: "a", kind: "text", layer: "hud", x: 0, y: 0, text: "a" },
    { id: "hp", kind: "text", layer: "hud", x: 0, y: 0, text: "hi", opts: { color: { look: "color", default: "#FFFFFF" } } },
  ] });
  rowOf($, "a").all().find((e) => e.className === "c2-lname").click();
  assert.equal($("e-id").value, "a");
  badgeOf($, "hp").click();
  await tick();
  assert.equal($("e-id").value, "hp", "selected");
  assert.match(rowOf($, "hp").className, /\bsel\b/);
  assert.ok(listText($), "and its problems listed");
});

// A recipe's files follow the design from the recipe's own listener, after the page has drawn the
// change (an Undo takes its file away, a Redo puts it back): Layers is drawn again with them, so a
// badge that depends on one of them is right at once, not at the next change.
test("a Layers badge follows the files a recipe takes away and puts back", async (t) => {
  const { $, page: ed } = mount();
  t.after(() => settled($));
  // A variant set whose default variant is the pack's assets folder itself, and an image of it
  // that takes the HUD timer recipe's round digits from it (drawing a.png while there are none).
  await open(ed, { elements: [{ id: "pic", kind: "image", layer: "hud", x: 0, y: 0,
    asset: { set: "base", file: "timer-digits-round.png", default: "assets/a.png" } }] },
    [{ path: "assets/a.png", data: IMG }], [{ set: "base", id: "plain", name: "Plain", dir: "assets" }], "hud-timer");
  const host = $("e-recipe");
  const button = (text) => host.all().find((x) => x.tagName === "BUTTON" && x.textContent.trim() === text);
  const style = (text) => host.all().find((x) => x.className === "c2-rstyle" && x.textContent === text);
  const assets = () => $("e-assets").all().filter((e) => e.tagName === "LI").map((e) => e.textContent.split(".png")[0]);
  await settled($);
  assert.match(badgeOf($, "pic")?.textContent ?? "", /look value/, "no round digits yet");
  await button("Next").click();
  await button("Next").click();
  await style("Round").click();
  await settled($);
  assert.equal(badgeOf($, "pic"), null, "the recipe made them");
  $("e-undo").fire("click");
  await settled($);
  assert.ok(!assets().includes("timer-digits-round"), "Undo took the recipe back, and its digits went");
  assert.match(badgeOf($, "pic")?.textContent ?? "", /look value/, "so the badge is back");
  $("e-redo").fire("click");
  await settled($);
  assert.ok(assets().includes("timer-digits-round"), "Redo brought the digits back");
  assert.equal(badgeOf($, "pic"), null, "and the badge went");
});
