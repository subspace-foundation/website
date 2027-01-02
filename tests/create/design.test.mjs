// Tests for the pack designer's file format: scripts/designer/design.lua, a data-only Lua table.
// Run: node --test tests/create/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readDesign, writeDesign, designerFiles, designLines, luaValue, DESIGN_FORMAT, RUNTIME_VERSION, MAIN_LUA_STUB } from "../../static/create/design.js";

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

test("a hand-written design the editor and the runtime can't walk is a read problem, with its line", () => {
  const read = (body) => readDesign(`return {\n  format = 1,\n${body}\n}`);
  const cases = [
    // [what's written, its line, what's said]
    ["  elements = { a = { id = 'a', kind = 'text' } },", 3, /^elements should be a list of tables, \{ \{ \.\.\. \}, \{ \.\.\. \} \}, not a table of named fields\.$/],
    ["  rules = 'none',", 3, /^rules should be a list of tables, \{ \{ \.\.\. \}, \{ \.\.\. \} \}\.$/],
    ["  counters = 4,", 3, /^counters should be a list of tables/],
    ["  elements = {\n    { id = 'a', kind = 'text' },\n    3,\n  },", 5, /^elements\[2\] is not a table, but each entry of elements should be a table, \{ \.\.\. \}\.$/],
    ["  rules = {\n    { id = 'r', when = 'load' },\n    nil,\n    { id = 's', when = 'load' },\n  },", 5, /^rules\[2\] is nil, but each entry of rules should be a table/],
    ["  counters = { 'k' },", 3, /^counters\[1\] is not a table/],
    ["  rules = {\n    { id = 'r', when = 'load',\n      actions = { a = { act = 'hide' } } },\n  },", 5, /^rules\[1\]\.actions should be a list of tables, .*not a table of named fields\.$/],
    ["  rules = {\n    { id = 'r', when = 'load', actions = {\n      { act = 'hide' },\n      'show',\n    } },\n  },", 6, /^rules\[1\]\.actions\[2\] is not a table/],
    ["  elements = {\n    { id = 'a', kind = 'text',\n      states = { hot = { opts = {} } } },\n  },", 5, /^elements\[1\]\.states should be a list of tables, .*not a table of named fields\.$/],
    ["  elements = { { id = 'a', kind = 'text', states = { 5 } } },", 3, /^elements\[1\]\.states\[1\] is not a table/],
    ["  elements = {\n    { id = 'f', kind = 'feed',\n      feed = 'kills' },\n  },", 5, /^elements\[1\]\.feed should be a table, \{ line = \{ \.\.\. \} \}\.$/],
    ["  elements = {\n    { id = 'f', kind = 'feed', feed = {\n      line = { text = 'x' } } },\n  },", 5, /^elements\[1\]\.feed\.line should be a list of tables, .*not a table of named fields\.$/],
    ["  elements = { { id = 'f', kind = 'feed', feed = { line = { { text = 'a' }, true } } } },", 3, /^elements\[1\]\.feed\.line\[2\] is not a table/],
    ["  keys = { F1 = true },", 3, /^keys should be a list of key names, \{ 'F1', 'F2' \}, not a table of named fields\.$/],
    ["  keys = 'F1',", 3, /^keys should be a list of key names, \{ 'F1', 'F2' \}\.$/],
    ["  keys = {\n    'F1',\n    2,\n  },", 5, /^keys\[2\] is not a key name, but each entry of keys should be one, like 'F1'\.$/],
    ["  keys = { 'F1', nil, 'F2' },", 3, /^keys\[2\] is nil, but each entry of keys should be one/],
    // What the runtime looks each entry up by.
    ["  elements = {\n    { id = 'a', kind = 'text' },\n    { kind = 'text' },\n  },", 5, /^elements\[2\] has no id, but each element needs one, like id = 'title'\.$/],
    ["  elements = { {} },", 3, /^elements\[1\] has no id/],
    ["  rules = {\n    { id = 'r', actions = {} },\n  },", 4, /^rules\[1\] has no when, but each rule needs one, like when = 'load'\.$/],
    ["  rules = { {} },", 3, /^rules\[1\] has no when/],
    ["  counters = {\n    { start = 60 },\n  },", 4, /^counters\[1\] has no id, but each counter needs one, like id = 'timer'\.$/],
    ["  counters = { {} },", 3, /^counters\[1\] has no id/],
  ];
  for (const [body, line, said] of cases) {
    const r = read(body);
    assert.equal(r.ok, false, body);
    assert.equal(r.line, line, body);
    assert.match(r.message, said, body);
  }
  // The first problem, in the order elements, rules, counters.
  assert.match(read("  counters = 1,\n  rules = 2,\n  elements = 3,").message, /^elements/);
  assert.match(read("  counters = 1,\n  rules = 2,").message, /^rules/);
  assert.match(read("  keys = 1,\n  counters = 2,").message, /^counters/);
  assert.equal(read("  keys = { 'F1', 'F5' },").ok, true);
  assert.equal(read("  keys = {},").ok, true);
  // The runtime looks an entry up by any id or moment but nil.
  assert.equal(read("  counters = { { id = 0 } },\n  rules = { { when = '' } },").ok, true);
});

test("an empty table where a table is wanted reads as one, and writes back as {}", () => {
  const r = readDesign(`return {
  format = 1,
  elements = { { id = 'f', kind = 'feed', feed = {}, states = { {} } } },
  rules = { { id = 'r', when = 'load', actions = { {} } } },
  counters = {},
}`);
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.design.elements, [{ id: "f", kind: "feed", feed: {}, states: [{}] }]);
  assert.deepEqual(r.design.rules[0].actions, [{}]);
  assert.deepEqual(r.design.counters, []);
  const back = readDesign(writeDesign(r.design));
  assert.equal(back.ok, true, back.message);
  assert.deepEqual(back.design, r.design);
  // A design with none of the lists, as a hand-written one may be, reads as it is.
  assert.deepEqual(readDesign("return { format = 1 }").design, { format: 1 });
});

test("what the runtime reads as none reads as none: false for a list or a feed, and nils at a list's end", () => {
  const r = readDesign(`return {
  format = 1,
  elements = {
    { id = 'a', kind = 'text', states = false },
    { id = 'f', kind = 'feed', feed = false },
    { id = 'g', kind = 'feed', feed = { max = 3, line = false } },
    { id = 'h', kind = 'feed', feed = { line = { { text = 'x' }, nil } } },
    nil,
    nil,
  },
  rules = { { id = 'r', when = 'load', actions = false }, { id = 's', when = 'load', actions = { { act = 'hide', target = 'a' }, nil } } },
  counters = false,
  keys = { 'F1', nil },
}`);
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(r.design.elements, [
    { id: "a", kind: "text" },
    { id: "f", kind: "feed" },
    { id: "g", kind: "feed", feed: { max: 3 } },
    { id: "h", kind: "feed", feed: { line: [{ text: "x" }] } },
  ]);
  assert.deepEqual(r.design.rules, [{ id: "r", when: "load" }, { id: "s", when: "load", actions: [{ act: "hide", target: "a" }] }]);
  assert.equal("counters" in r.design, false);
  assert.deepEqual(r.design.keys, ["F1"]);
  assert.deepEqual(readDesign("return { format = 1, elements = false, rules = false, keys = false }").design, { format: 1 });
  // What it writes back means the same to the runtime, and reads back as it is.
  const back = readDesign(writeDesign(r.design));
  assert.equal(back.ok, true, back.message);
  assert.deepEqual(back.design, r.design);
  // false is none only where the runtime takes it so: an entry that's false isn't a table.
  assert.match(readDesign("return { format = 1, rules = { false } }").message, /^rules\[1\] is not a table/);
  assert.match(readDesign("return { format = 1, keys = { false } }").message, /^keys\[1\] is not a key name/);
});

test("a design the editor writes, with states, a feed's line and actions, reads back exactly", () => {
  const d = {
    format: 1, runtime: "1.12.0",
    elements: [
      { id: "t", kind: "text", anchor: "top-left", x: 0, y: 0, opts: { color: "#ffffff" }, text: "{game.clock:clock}",
        states: [{ test: { counter: "k", op: ">", value: 1 }, opts: { color: "#ff0000" } }] },
      { id: "f", kind: "feed", anchor: "top-right", x: 0, y: 0, opts: { color: "#ffffff" }, feed: { max: 4, line: [{ text: "{event.killer.name}" }, { text: " > " }] } },
    ],
    counters: [{ id: "k", start: 0 }],
    rules: [{ id: "r", when: "load", actions: [{ act: "show", target: "t", vars: { a: "x" } }, { act: "set", target: "t", field: "text", value: "y" }] }],
  };
  const back = readDesign(writeDesign(d));
  assert.equal(back.ok, true, back.message);
  assert.deepEqual(back.design, d);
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

test("designLines: writeDesign's lines, each with where in the design its value starts", () => {
  const lines = designLines(FULL);
  assert.equal(lines.map((l) => l.text).join("\n") + "\n", writeDesign(FULL));
  assert.equal(lines.at(-1).text, "}");
  assert.equal(lines.at(-1).end, true);
  assert.equal(lines.find((l) => l.text === "return {").path, null);
  const at = (re) => lines.find((l) => re.test(l.text));
  assert.deepEqual(at(/^ {2}format = /).path, ["format"]);
  assert.deepEqual(at(/id = 'title'/).path, ["elements", 1, "id"]);
  const open = lines.findIndex((l) => l.text === "    {");
  assert.deepEqual(lines[open].path, ["elements", 0]);
  const close = lines.findIndex((l, i) => i > open && l.text === "    },");
  assert.deepEqual([lines[close].path, lines[close].end], [["elements", 0], true]);
});

test("luaValue writes a plain value as design.lua does", () => {
  assert.equal(luaValue("it's"), "'it\\'s'");
  assert.equal(luaValue(1.5), "1.5");
  assert.equal(luaValue(true), "true");
  assert.equal(luaValue({ color: "#ffffff", alpha: 0.5 }), "{ alpha = 0.5, color = '#ffffff' }");
  assert.equal(luaValue([1, 2]), "{ 1, 2 }");
});
