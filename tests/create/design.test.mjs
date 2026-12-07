// Tests for the pack designer's file format: scripts/designer/design.lua, a data-only Lua table.
// Run: node --test tests/create/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readDesign, writeDesign, designerFiles, DESIGN_FORMAT, RUNTIME_VERSION, MAIN_LUA_STUB } from "../../static/create/design.js";

const FULL = {
  format: DESIGN_FORMAT,
  runtime: RUNTIME_VERSION,
  elements: [
    { id: "banner", kind: "group", layer: "hud", anchor: "top", x: 0, y: 120, visible: "shown", life: 2.6, fade: 0.45 },
    { id: "title", kind: "text", layer: "hud", parent: "banner", text: "{streak.title}",
      opts: { color: "#ffc94d", scale: 2.4, font: "assets/fonts/display.png", pulse: { rate: 1.5, scale: 1.08 }, from: { scale: 0.4, alpha: 0 }, ease: 0.25 } },
    { id: "glow", kind: "image", layer: "hud", parent: "banner", asset: "assets/img/glow.png", w: 300, h: 80, opts: { blend: "add", tint: "#ffc94d", alpha: 0.5, src: [0, 0, 64, 64] } },
    { id: "ring", kind: "image", layer: "world", follow: "me", asset: "assets/img/ring.png", x: -24, y: -24, opts: { spin: -1.6 } },
    { id: "bar", kind: "rect", layer: "hud", anchor: "bottom-right", x: -10, y: -10, w: 100, h: 20, opts: { fill: true } },
    { id: "edge", kind: "line", layer: "under", x: 0, y: 0, x2: 10, y2: -5.5, opts: { width: 2 } },
    { id: "note", kind: "text", layer: "hud", anchor: "left", text: 'say "hi"\nthen \\ go', visible: "always" },
  ],
  counters: [{ id: "round", from: 120, step: -1, every: 1, stop_at: 0, remember: false }],
  rules: [
    { id: "r1", when: "streak", cond: { streak_at_least: 2 },
      actions: [
        { act: "show", target: "banner", mode: "replace" },
        { act: "sound", asset: "sounds/streak.wav", volume: 0.8, pitch: 1, place: "none" },
        { act: "music", asset: false, fade: 3 },
      ] },
  ],
  keys: ["F9", "F10"],
};

test("writeDesign then readDesign gives back the same design", () => {
  const src = writeDesign(FULL);
  assert.match(src, /^-- /);
  assert.match(src, /\nreturn \{\n/);
  const back = readDesign(src);
  assert.equal(back.ok, true, back.message);
  assert.deepEqual(back.design, FULL);
});

test("writeDesign is stable: same design, same text, and keys in schema order", () => {
  const a = writeDesign(FULL);
  const shuffled = JSON.parse(JSON.stringify(FULL));
  shuffled.elements[0] = Object.fromEntries(Object.entries(shuffled.elements[0]).reverse());
  assert.equal(writeDesign(shuffled), a);
  const i = a.indexOf("id = 'banner'"), j = a.indexOf("kind = 'group'"), k = a.indexOf("layer = 'hud'");
  assert.ok(i < j && j < k);
});

test("comments and both string forms are read", () => {
  const src = `-- made by hand
--[[ a long
comment ]]
return {
  format = 1, runtime = "1.0.0", -- trailing
  elements = { { id = [[x]], kind = "text", text = 'a\\'b', ["layer"] = "hud" } },
  counters = {}, rules = {},
}`;
  const r = readDesign(src);
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.design.elements[0], { id: "x", kind: "text", text: "a'b", layer: "hud" });
});

test("code is refused with its line", () => {
  const r = readDesign("return {\n  format = 1,\n  x = foo(),\n}");
  assert.equal(r.ok, false);
  assert.equal(r.line, 3);
  assert.match(r.message, /only plain values/);
});

test("a missing return is refused on line 1", () => {
  const r = readDesign("{ format = 1 }");
  assert.equal(r.ok, false);
  assert.equal(r.line, 1);
});

test("unbalanced braces are refused at the end", () => {
  const r = readDesign("return {\n  format = 1,\n  elements = {\n");
  assert.equal(r.ok, false);
  assert.equal(r.line, 4);
});

test("a newer format is refused in plain words", () => {
  const r = readDesign("return { format = 2, elements = {}, counters = {}, rules = {} }");
  assert.equal(r.ok, false);
  assert.match(r.message, /newer pack creator/);
});

test("negative, fractional and exponent numbers; nil drops the key", () => {
  const r = readDesign("return { format = 1, a = -1.5, b = 2e3, c = nil, d = 0x10 }");
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.design, { format: 1, a: -1.5, b: 2000, d: 16 });
});

test("designerFiles gives the two designer files and a main.lua stub", () => {
  const runtime = "-- runtime";
  const files = designerFiles(FULL, runtime);
  const paths = files.map((f) => f.path);
  assert.deepEqual(paths, ["scripts/designer/design.lua", "scripts/designer/runtime.lua", "scripts/main.lua"]);
  const dec = new TextDecoder();
  assert.equal(dec.decode(files[1].data), runtime);
  assert.equal(dec.decode(files[2].data), MAIN_LUA_STUB);
  assert.match(MAIN_LUA_STUB, /require\('designer\.runtime'\)\.load\('designer\.design'\)\s+-- designer/);
  assert.match(MAIN_LUA_STUB, /design\.install\(\)\s+-- designer/);
});

test("designerFiles keeps an existing main.lua", () => {
  const files = designerFiles(FULL, "-- runtime", "print('mine')\n");
  assert.equal(files.length, 2);
});
