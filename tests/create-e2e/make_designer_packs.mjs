// Makes packs from pack-designer designs (the creator's design writer plus the shipped runtime),
// for oss-pack to run headless:
//   node tests/create-e2e/make_designer_packs.mjs <out-dir>
// writes <out-dir>/<name>.zip for each design below and prints {name: file count} as JSON.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { buildPack } from "../../static/create/core.js";
import { designerFiles, withPack, DESIGN_FORMAT, RUNTIME_VERSION, MAIN_LUA_STUB, DESIGN_PATH } from "../../static/create/design.js";
import { addDesignOnTop, ON_TOP_LINES } from "../../static/create/open.js";
import { Editor } from "../../static/create/editor.js";
import { turnIntoLua } from "../../static/create/files-page.js";
import { fieldByKey, PIVOTS, COMES_IN } from "../../static/create/help.js";
import { sliceGrid } from "../../static/create/assets.js";
import { BURSTS, newRule, newAction, ruleProblems } from "../../static/create/rules.js";
import { png } from "../create/png.mjs";
import { glowImage, dotImage, GLOW_PATH, DOT_PATH } from "../../static/create/name-effects-page.js";
import { encodePng } from "../../static/create/skin-art.js";
import { openPack, packBytes } from "../../static/create/open.js";
import { loadLook } from "../../static/create/look.js";
import { bindTo, bindShown, bindVariant, variantFiles } from "../../static/create/bind.js";

const out = process.argv[2];
if (!out) { console.error("usage: make_designer_packs.mjs <out-dir>"); process.exit(2); }
const enc = new TextEncoder();
const runtime = await readFile(new URL("../../static/create/designer/runtime.lua", import.meta.url), "utf8");

const meta = (id) => ({
  pack_id: `e2e.designer-${id}`, version: "1.0.0", name: `Designer ${id}`, api_version: 2,
  description: `A pack-designer test pack (${id}).`, authors: ["Open SubSpace contributors"], license: "MIT", homepage: "",
});
const design = (parts) => ({ format: DESIGN_FORMAT, runtime: RUNTIME_VERSION, elements: [], counters: [], rules: [], ...parts });

// main.lua for packs whose own Lua drives the design: the two designer lines, then the author's
// hooks, which call the design's hooks themselves (an author's hook replaces the design's).
const authorMain = (body) => `${MAIN_LUA_STUB}
local t = 0
local done = {}
local function at(s, fn) if t >= s and not done[s] then done[s] = true; fn() end end

function on_tick(dt)
  design.on_tick(dt)
  t = t + dt
${body}
end
`;

// oss-pack's trace shows only a text's color and align, so this hook prints each frame's texts
// with the alpha and ease the runtime gave them: `texts: "First" {alpha = 0, ease = 0.5}, ...`.
const OPTS_PRINTER = `
function on_draw_hud(ui)
  local seen = {}
  local spy = setmetatable({ text = function(x, y, s, o)
    local parts = {}
    for _, k in ipairs({ 'alpha', 'ease' }) do
      if o and o[k] ~= nil then parts[#parts + 1] = k .. ' = ' .. tostring(o[k]) end
    end
    seen[#seen + 1] = string.format('%q {%s}', s, table.concat(parts, ', '))
    return ui.text(x, y, s, o)
  end }, { __index = ui })
  design.on_draw_hud(spy)
  print('texts: ' .. table.concat(seen, ', '))
end
`;

// For text effects (runtime 1.5.0): prints each frame's texts, one line each (oss-pack cuts a long
// print), with where they are and the colour, key, blend and from the runtime gave them,
// `fx: "Text"@x,y{color=...,key=...,blend=...,from=x,y}`, then `count: <text calls> keyed <keyed ones>`
// to end the frame. With `detail` false, only the count.
const effectsPrinter = (detail) => `
function on_draw_hud(ui)
  local seen, n, keyed, base, baseKeyed, rects = {}, 0, 0, 0, 0, 0
  local spy = setmetatable({ rect = function(...) rects = rects + 1; return ui.rect(...) end,
  text = function(x, y, s, o)
    n = n + 1
    if o and o.key then keyed = keyed + 1 end
    -- The texts themselves (their black outlines left out), and how many kept a key.
    if not (o and o.color == '#000000') then
      base = base + 1
      if o and o.key then baseKeyed = baseKeyed + 1 end
    end
    ${detail ? `local from = o and o.from and (tostring(o.from.x) .. ',' .. tostring(o.from.y)) or 'nil'
    seen[#seen + 1] = string.format('%q@%s,%s{color=%s,key=%s,blend=%s,from=%s}', s, tostring(x), tostring(y),
      tostring(o and o.color), tostring(o and o.key), tostring(o and o.blend), from)` : ""}
    return ui.text(x, y, s, o)
  end }, { __index = ui })
  design.on_draw_hud(spy)
  ${detail ? "for _, s in ipairs(seen) do print('fx: ' .. s) end" : ""}
  print('count: ' .. n .. ' keyed ' .. keyed .. ' texts ' .. base .. ' keyed ' .. baseKeyed .. ' rects ' .. rects)
end
`;

// Long ids written by hand: their copies' keys must stay inside the client's 64 bytes, and apart.
// (A pack of their own: the effects pack is near the lines oss-pack prints a frame.)
function longKeysDesign() {
  const ed = new Editor({ format: DESIGN_FORMAT, runtime: "1.1.0", elements: [], counters: [], rules: [] });
  const add = (text, y, id, k, v) => {
    const made = ed.add("text", "hud");
    for (const [f, x] of [["anchor", "top-left"], ["x", 100], ["y", y], ["text", text], [k, v]]) ed.set(made, f, x);
    ed.design.elements.find((e) => e.id === made).id = id;
  };
  add("Long", 100, "a_very_long_hand_written_element_id_for_the_victory_banner_text", "outline", { color: "#000000", width: 1 });
  // 32 two-byte letters (64 bytes): a copy's cut at byte 55 would fall inside the 28th, so it steps back to 54.
  add("Wide", 200, "é".repeat(32), "shadow", { color: "#000000", dx: 1, dy: 1 });
  // Three-byte letters (21, 63 bytes): the cut steps back to 54, after the 18th. Four-byte ones
  // (16, 64 bytes): back to 52, after the 13th.
  add("Euro", 300, "€".repeat(21), "shadow", { color: "#000000", dx: 1, dy: 1 });
  add("Face", 400, "😀".repeat(16), "shadow", { color: "#000000", dx: 1, dy: 1 });
  return ed.design;
}

// Text effects set the inspector's way, through the editor: an outline with a shadow (and the
// text's own glow and from, which the copies must not take or must follow), a shadow on a text at
// scale 2, a shake with an outline, and a plain text that draws once, as before.
function effectsDesign() {
  const ed = new Editor({ format: DESIGN_FORMAT, runtime: "1.1.0", elements: [], counters: [], rules: [] });
  const add = (text, x, y) => {
    const id = ed.add("text", "hud");
    for (const [k, v] of [["anchor", "top-left"], ["x", x], ["y", y], ["text", text]]) ed.set(id, k, v);
    return id;
  };
  const o = add("Outlined", 100, 100);
  ed.set(o, "outline", { color: "#102030", width: 2 });
  ed.set(o, "shadow", { color: "#000000", dx: 4, dy: 4 });
  ed.set(o, "opts.blend", "add");
  ed.set(o, "opts.from", { x: 50, y: 60, alpha: 0 });
  ed.set(o, "opts.ease", 0.5);
  const s = add("Shadowed", 100, 200);
  ed.set(s, "shadow", { color: "#00000099", dx: 3, dy: -4 });
  ed.set(s, "opts.scale", 2);
  const k = add("Shaken", 100, 300);
  ed.set(k, "shake", { amp: 5, rate: 7 });
  ed.set(k, "outline", { color: "#ff0000", width: 1 });
  add("Plain", 100, 400);
  // A shadow right under its text (the inspector refuses it; a hand-written design may have it)
  // would be a draw no one sees, so none is made.
  ed.set(add("Flat", 100, 500), "shadow", { color: "#000000", dx: 0, dy: 0 });
  if (ed.design.runtime !== RUNTIME_VERSION) throw new Error("effects should move the design to this runtime");
  return ed.design;
}

const TIERS = ["double", "triple", "quad", "penta", "hexa", "septa", "octa", "nona", "deca"];

const PACKS = {
  siblings: {
    design: design({
      runtime: "1.3.0",
      elements: [
        { id: "tiers", kind: "group", layer: "hud", one_at_a_time: true },
        { id: "first", kind: "text", parent: "tiers", text: "First", fade: 0.5 },
        { id: "second", kind: "text", parent: "tiers", text: "Second" },
        { id: "ordinary", kind: "group", layer: "hud" },
        { id: "left", kind: "text", parent: "ordinary", text: "Left", visible: "shown" },
        { id: "right", kind: "text", parent: "ordinary", text: "Right", visible: "shown" },
      ],
    }),
    main: authorMain(`  at(0.2, function() design.show('first'); design.show('left') end)
  at(0.8, function() design.show('second'); design.show('right') end)`) + OPTS_PRINTER,
  },
  // Anchors, layers and tokens: drawn from the design alone, with the stub main.lua.
  hud: {
    design: design({
      elements: [
        { id: "score", kind: "text", layer: "hud", anchor: "top", x: 0, y: 0, text: "K {me.kills}" },
        { id: "bar", kind: "rect", layer: "hud", anchor: "bottom-right", x: 0, y: 0, w: 100, h: 20, opts: { fill: true, color: "#40c0ff" } },
        { id: "box", kind: "panel", layer: "hud", anchor: "center", x: 0, y: 0, w: 200, h: 100, title: "Hello" },
        { id: "ship", kind: "text", layer: "hud", anchor: "top-left", x: 10, y: 30, text: "ship {me.ship} at {me.x}" },
        { id: "ring", kind: "rect", layer: "world", follow: "me", x: -24, y: -24, w: 48, h: 48 },
        { id: "mark", kind: "line", layer: "under", x: 0, y: 0, x2: 100, y2: 50 },
        { id: "hidden", kind: "text", layer: "hud", anchor: "top-left", x: 0, y: 0, text: "never", visible: "shown" },
      ],
    }),
  },
  // Moments, rules, counters and streaks, fired from the author's own Lua.
  moments: {
    design: design({
      elements: [
        { id: "kills", kind: "text", layer: "hud", anchor: "top-left", x: 4, y: 4, text: "K {me.kills} S {me.streak} D {me.deaths}" },
        { id: "banner", kind: "text", layer: "hud", anchor: "top", x: 0, y: 120, text: "{streak.title}", visible: "shown", life: 1, fade: 0.2 },
        { id: "clock", kind: "text", layer: "hud", anchor: "top-right", x: -4, y: 4, text: "{counter.round:clock}",
          states: [{ test: { counter: "round", below: 2 }, opts: { color: "#ff4040" } }] },
        { id: "over", kind: "text", layer: "hud", anchor: "center", x: 0, y: 0, text: "TIME {vars.who}", visible: "shown" },
        { id: "meter", kind: "rect", layer: "hud", anchor: "bottom-left", x: 0, y: 0, w: 50, h: 10, opts: { fill: true } },
      ],
      counters: [{ id: "round", from: 3, step: -1, every: 1, stop_at: 0 }],
      rules: [
        { id: "go", when: "load", actions: [{ act: "start", counter: "round" }] },
        { id: "streak", when: "streak", cond: { streak_at_least: 2 }, actions: [
          { act: "show", target: "banner" }, { act: "sound", asset: "sounds/streak.wav", volume: 0.5 }] },
        { id: "end", when: "counter.round.end", actions: [{ act: "show", target: "over", vars: { who: "up" } }] },
        { id: "ended", when: "death", cond: { streak_at_least: 2 }, actions: [{ act: "sound", asset: "sounds/ended.wav" }] },
        { id: "hi", when: "chat.arena", cond: { contains: "gg" }, actions: [{ act: "sound", asset: "sounds/gg.wav" }] },
      ],
    }),
    main: authorMain(`  at(0.5, function() design.fire('kill', { killer = { pid = 0 }, killed = { pid = 1 } }) end)
  at(0.6, function() design.fire('kill', { killer = { pid = 0 }, killed = { pid = 2 } }) end)
  at(0.7, function() print('counter ' .. design.counter('round')) end)
  at(1.0, function() design.fire('kill', { killer = { pid = 1 }, killed = { pid = 0 } }) end)
  at(1.1, function() design.on_chat({ kind = 'arena', from = 'Rival', text = 'GG all' }) end)
  at(1.2, function() design.set('meter', 'opts.fill', false) end)`),
    sounds: ["sounds/streak.wav", "sounds/gg.wav", "sounds/ended.wav"],
  },
  // A rule that would play 20 sounds a second: the runtime keeps to the client's 8 a second.
  caps: {
    design: design({ rules: [{ id: "spam", when: "every.0.05", actions: [{ act: "sound", asset: "sounds/gg.wav" }] }] }),
    sounds: ["sounds/gg.wav"],
  },
  // Sounds and bursts at the nearest flag the client draws (runtime 1.4.0). oss-pack draws no flags,
  // so the author's Lua stands in for the client's list: two flags, then none. It prints where each
  // sound is placed, which oss-pack's trace doesn't show.
  flag: {
    design: design({ rules: [{ id: "at", when: "every.0.5", actions: [
      { act: "sound", asset: "sounds/gg.wav", place: "flag" },
      { act: "burst", spec: { count: 3, speed: [10, 20], life: [0.2, 0.3], color: "#ffd060", at: "flag" } }] }] }),
    main: `local flagsNow = { { id = 1, x = 9000, y = 9000 }, { id = 2, x = 8200, y = 8300 } }
oss.flags = function() return flagsNow end
local play = oss.sound
oss.sound = function(asset, o) print('sound at ' .. tostring(o.x) .. ',' .. tostring(o.y)); return play(asset, o) end
` + authorMain("  at(0.8, function() flagsNow = {} end)"),
    sounds: ["sounds/gg.wav"],
  },
  // A Lua pack of someone else's with a design added on top: both draw.
  ontop: {
    files: addDesignOnTop(
      [{ path: "scripts/main.lua", data: enc.encode("function on_draw_hud(ui)\n  ui.text(10, 700, 'own hud', {})\nend\n") }],
      runtime,
      design({ elements: [{ id: "added", kind: "text", layer: "hud", anchor: "top", x: 0, y: 40, text: "added" }] }),
    ),
  },
  // Made with the design editor.
  editor: {
    design: editorDesign(),
    images: {
      "assets/digits.png": png(128, 96, () => [255, 255, 255, 255]),
      "assets/sheet.png": png(64, 16, (x) => [x * 4, 128, 255, 255]),
    },
  },
  // Rules made with the When tab's own operations, every burst look among them, so the client
  // accepts what the When tab writes.
  when: {
    design: whenDesign(),
    main: authorMain(`  at(0.3, function() design.fire('kill', { killer = { pid = 0 }, killed = { pid = 1 } }) end)
  at(0.4, function() design.fire('kill', { killer = { pid = 0 }, killed = { pid = 2 } }) end)
  at(0.8, function() design.on_chat({ kind = 'arena', from = 'Zone', text = 'Round over: team 1 wins' }) end)`),
    sounds: ["sounds/streak.wav"],
  },
  // Bursts at an element that isn't drawn wait for it, but only a second's worth and 8 at most,
  // and never past the client's 8 bursts a second when it's drawn.
  waiting: {
    design: design({
      elements: [{ id: "late", kind: "text", layer: "hud", anchor: "center", x: 0, y: 0, text: "late", visible: "shown" }],
      rules: [{ id: "spam", when: "every.0.05", actions: [{ act: "burst", spec: { count: 4, at: "element:late" } }] }],
    }),
    main: authorMain(`  at(1.5, function() design.show('late') end)`),
  },
  // Counter Add and Set (neither starts nor stops it), the running and range tests, and an Add
  // that reaches the stop value ending the counter.
  counters: {
    design: design({
      elements: [{ id: "c", kind: "text", layer: "hud", anchor: "top-left", x: 4, y: 4, text: "C {counter.c}" }],
      counters: [{ id: "c", from: 0, step: 1, every: 100, stop_at: 5 }],
      rules: [
        { id: "a", when: "add2", actions: [{ act: "add", counter: "c", value: 2 }] },
        { id: "b", when: "set4", actions: [{ act: "set", counter: "c", value: 4 }] },
        { id: "c", when: "add1", actions: [{ act: "add", counter: "c", value: 1 }] },
        { id: "go", when: "go", actions: [{ act: "start", counter: "c" }] },
        { id: "stopped", when: "probe", cond: { counter: "c", running: false }, actions: [{ act: "sound", asset: "sounds/stopped.wav" }] },
        { id: "running", when: "probe", cond: { counter: "c", running: true }, actions: [{ act: "sound", asset: "sounds/running.wav" }] },
        { id: "between", when: "probe", cond: { counter: "c", above: 1, below: 3 }, actions: [{ act: "sound", asset: "sounds/between.wav" }] },
        { id: "end", when: "counter.c.end", actions: [{ act: "sound", asset: "sounds/end.wav" }] },
      ],
    }),
    main: authorMain(`  at(0.2, function() design.fire('add2', {}) end)
  at(0.3, function() design.fire('probe', {}) end)
  at(0.4, function() design.fire('set4', {}) end)
  at(0.5, function() design.fire('probe', {}) end)
  at(0.6, function() design.fire('add1', {}) end)
  at(0.7, function() design.fire('go', {}) end)
  at(0.8, function() design.fire('probe', {}) end)`),
    sounds: ["sounds/stopped.wav", "sounds/running.wav", "sounds/between.wav", "sounds/end.wav"],
  },
  // Multi Kill made in the When tab: one "in a row" rule per tier, no counters (website#344).
  multikill: {
    design: multiKillDesign(),
    main: authorMain([0.2, 0.4, 0.6, 0.8, 1.0, 4.5, 4.7].map((s, k) =>
      `  at(${s}, function() design.fire('kill', { killer = { pid = 0 }, killed = { pid = ${k + 1} } }) end)`).join("\n")),
    sounds: TIERS.map((t) => `sounds/${t}.wav`),
  },
  // A chain's edges (website#367), on a clock that steps exactly 0.125 s a tick, so gaps are
  // exact: a gap of exactly S continues the chain, one just over restarts it, and my death
  // restarts my kill chain however soon the next kill comes. The shown element's vars are filled
  // from the event, never from each other.
  edges: {
    design: design({
      elements: [{ id: "fill", kind: "text", layer: "hud", anchor: "top-left", x: 4, y: 4, visible: "shown", life: 1000,
        text: "[{vars.a}{vars.c}{vars.d}{vars.e}{vars.f}{vars.g}|{vars.b}|{vars.n}]" }],
      rules: [
        ...[1, 2, 3].map((n) => ({ id: `c${n}`, when: "kill.mine", within: 0.5, cond: { chain_is: n },
          actions: [{ act: "sound", asset: `sounds/c${n}.wav` }] })),
        { id: "show", when: "kill.mine", within: 0.5, cond: { chain_is: 2 },
          actions: [{ act: "show", target: "fill", vars: { a: "{vars.b}", b: "B", c: "{vars.b}", d: "{vars.b}", e: "{vars.b}", f: "{vars.b}", g: "{vars.b}", n: "{chain}" } }] },
      ],
    }),
    main: `${MAIN_LUA_STUB}
local tick = 0
local function kill(k) design.fire('kill', { killer = { pid = 0 }, killed = { pid = k } }) end
local function die() design.fire('kill', { killer = { pid = 9 }, killed = { pid = 0 } }) end
local plan = { [1] = function() kill(1) end, [5] = function() kill(2) end, [10] = function() kill(3) end,
  [11] = die, [12] = function() kill(4) end, [13] = function() kill(5) end }

function on_tick(dt)
  tick = tick + 1
  design.on_tick(0.125)
  if plan[tick] then plan[tick]() end
end
`,
    sounds: ["sounds/c1.wav", "sounds/c2.wav", "sounds/c3.wav"],
  },
  // Entering an arena ends my kill chains (website#646), as my death does, but not my deaths in
  // a row. Kills 2 and 3 are 1 tick apart either side of the change; the deaths' gap is 5 ticks.
  arena_chains: {
    design: design({
      elements: [],
      rules: [
        ...[1, 2, 3].map((n) => ({ id: `c${n}`, when: "kill.mine", within: 0.5, cond: { chain_is: n },
          actions: [{ act: "sound", asset: `sounds/c${n}.wav` }] })),
        ...[1, 2, 3].map((n) => ({ id: `d${n}`, when: "death", within: 2, cond: { chain_is: n },
          actions: [{ act: "sound", asset: `sounds/d${n}.wav` }] })),
      ],
    }),
    main: `${MAIN_LUA_STUB}
local tick = 0
local function kill(k) design.fire('kill', { killer = { pid = 0 }, killed = { pid = k } }) end
local function die() design.fire('kill', { killer = { pid = 9 }, killed = { pid = 0 } }) end
local function arena() print('arena change'); design.on_arena_leave(); design.on_arena_enter('Next') end
local plan = { [1] = die, [2] = die, [3] = function() kill(1) end, [4] = function() kill(2) end,
  [5] = arena, [6] = function() kill(3) end, [7] = die }

function on_tick(dt)
  tick = tick + 1
  design.on_tick(0.125)
  if plan[tick] then plan[tick]() end
end
`,
    sounds: ["sounds/c1.wav", "sounds/c2.wav", "sounds/c3.wav", "sounds/d1.wav", "sounds/d2.wav", "sounds/d3.wav"],
  },
  // Outline, shadow and shake, drawn with ordinary text calls beneath the text.
  effects: {
    design: effectsDesign(),
    main: authorMain("") + effectsPrinter(true),
  },
  // 27 outlined texts take 27 × 9 = 243 of the 250 keys: all fit, as long as each text's room is
  // counted against only the elements still after it.
  effects_keys: {
    design: design({
      elements: Array.from({ length: 27 }, (_, i) => ({
        id: `t${i}`, kind: "text", layer: "hud", anchor: "top-left", x: 10, y: i * 10,
        text: "near", outline: { color: "#000000", width: 1 },
      })),
    }),
    main: authorMain("") + effectsPrinter(false),
  },
  // 400 outlined texts, then 10 rects: far past the client's 1000 calls and 256 keyed shapes a
  // hook if every outline were drawn. Every text and rect is still drawn and the first 250 keep
  // their keys; the keys run out first, so those texts' copies are left out, and the later
  // (keyless) texts get theirs only while the calls leave room for everything after them.
  effects_long_keys: {
    design: longKeysDesign(),
    main: authorMain("") + effectsPrinter(true),
  },
  effects_budget: {
    design: design({
      elements: [
        ...Array.from({ length: 400 }, (_, i) => ({
          id: `t${i}`, kind: "text", layer: "hud", anchor: "top-left", x: i % 1000, y: Math.floor(i / 10),
          text: "many", outline: { color: "#000000", width: 1 },
        })),
        ...Array.from({ length: 10 }, (_, i) => ({
          id: `r${i}`, kind: "rect", layer: "hud", anchor: "top-left", x: i * 10, y: 500, w: 4, h: 4,
        })),
      ],
    }),
    main: authorMain("") + effectsPrinter(false),
  },
  // A big design stays inside the client's per-hook limits.
  budget: {
    design: design({
      elements: Array.from({ length: 1200 }, (_, i) => ({
        id: `e${i}`, kind: "rect", layer: "hud", anchor: "top-left", x: i % 1000, y: Math.floor(i / 10), w: 2, h: 2,
      })),
    }),
  },
};

// A design made with the When tab's operations: rules, actions and a counter.
function whenDesign() {
  const ed = new Editor(design({}));
  const banner = ed.add("text", "hud");
  ed.set(banner, "visible", "shown");
  ed.set(banner, "anchor", "top");
  ed.set(banner, "y", 120);
  ed.set(banner, "life", 2);
  const score = ed.add("text", "hud");
  ed.set(score, "text", "S {me.streak}");
  const clock = ed.addCounter("round");
  ed.setCounter(clock, "from", 3);
  ed.addRule(newRule("load", ed.design));
  ed.addAction(0, newAction("start", ed.design));
  const r = ed.addRule(newRule("streak", ed.design));
  ed.addAction(r, newAction("show", ed.design));
  ed.addAction(r, newAction("set", ed.design));
  ed.setAction(r, 1, "target", score);
  ed.setAction(r, 1, "value", "{streak.title}!");
  for (const look of Object.keys(BURSTS)) {
    ed.addAction(r, newAction("burst", ed.design));
    const j = ed.rules[r].actions.length - 1;
    ed.setAction(r, j, "spec", { ...BURSTS[look].spec, at: look === "ring" ? `element:${banner}` : "me" });
  }
  ed.addAction(r, newAction("sound", ed.design));
  ed.setAction(r, ed.rules[r].actions.length - 1, "asset", "sounds/streak.wav");
  const chat = ed.addRule(newRule("chat.arena", ed.design));
  ed.setRule(chat, "cond.contains", "round over");
  ed.addAction(chat, newAction("reset", ed.design));
  ed.addAction(chat, newAction("set", ed.design));
  ed.setAction(chat, 1, "target", score);
  ed.setAction(chat, 1, "value", "Round over");
  const problems = ruleProblems(ed.design, { sounds: ["sounds/streak.wav"] });
  if (problems.length) throw new Error(`the When design has problems: ${JSON.stringify(problems)}`);
  return ed.design;
}

// Multi Kill (website#344), made with the When tab's operations: kills within 3 s of each other
// chain Double to Deca. Each tier is one rule, "I make a kill, in a row within 3 s, count is N",
// with its own banner, voice and, from 4, a burst at its banner; Deca is "count at least 10".
function multiKillDesign() {
  const ed = new Editor(design({ chain_titles: Object.fromEntries(TIERS.map((t, k) => [k + 2, `${t.toUpperCase()} KILL`])) }));
  const banners = TIERS.map(() => {
    const id = ed.add("text", "hud");
    ed.set(id, "visible", "shown");
    ed.set(id, "anchor", "top");
    ed.set(id, "y", 160);
    ed.set(id, "life", 2);
    ed.set(id, "text", "{chain.title} x{chain}");
    return id;
  });
  TIERS.forEach((tier, k) => {
    const n = k + 2;
    const r = ed.addRule(newRule("kill.mine", ed.design));
    ed.setRule(r, "within", 3);
    ed.setCond(r, n === 10 ? { chain_at_least: 10 } : { chain_is: n });
    ed.addAction(r, newAction("show", ed.design));
    ed.setAction(r, 0, "target", banners[k]);
    if (k > 0) {
      ed.addAction(r, newAction("hide", ed.design));
      ed.setAction(r, 1, "target", banners[k - 1]);
    }
    ed.addAction(r, newAction("sound", ed.design));
    ed.setAction(r, ed.rules[r].actions.length - 1, "asset", `sounds/${tier}.wav`);
    if (n >= 4) {
      ed.addAction(r, newAction("burst", ed.design));
      const j = ed.rules[r].actions.length - 1;
      ed.setAction(r, j, "spec.count", 8 * (n - 2));
      ed.setAction(r, j, "spec.at", `element:${banners[k]}`);
    }
  });
  const problems = ruleProblems(ed.design, { sounds: TIERS.map((t) => `sounds/${t}.wav`) });
  if (problems.length) throw new Error(`the Multi Kill design has problems: ${JSON.stringify(problems)}`);
  if (ed.counters.length || ed.rules.length !== 9) throw new Error("Multi Kill should be 9 rules and no counters");
  return ed.design;
}

// A design made with the editor's own operations, every inspector field set the way the inspector
// sets it (degrees and turns converted), so the client's ranges accept what the editor writes.
function editorDesign() {
  const ed = new Editor(design({}));
  const t = ed.add("text", "hud");
  ed.set(t, "text", "K {me.kills}");
  ed.set(t, "anchor", "top");
  ed.set(t, "y", 40);
  ed.set(t, "opts.font", "assets/digits.png");
  ed.set(t, "opts.scale", 2);
  ed.set(t, "opts.color", "#ffc94d");
  ed.set(t, "opts.blend", "add");
  ed.set(t, "opts.pulse", { rate: 1.5, scale: 1.08 });
  ed.set(t, "opts.from", COMES_IN.pop);
  ed.set(t, "opts.ease", 0.25);
  const r = ed.add("rect", "hud");
  ed.set(r, "anchor", "bottom-left");
  ed.set(r, "opts.rotate", fieldByKey("opts.rotate").fromUi(45));
  ed.set(r, "opts.spin", fieldByKey("opts.spin").fromUi(0.5));
  ed.set(r, "opts.pivot", PIVOTS["top-left"]);
  ed.set(r, "opts.alpha", 0.4);
  const i = ed.add("image", "world");
  ed.set(i, "asset", "assets/sheet.png");
  ed.set(i, "opts.src", sliceGrid(64, 16, 4, 1)[1]);
  ed.set(i, "opts.tint", "#40c0ff");
  ed.group(i);
  const l = ed.add("line", "under");
  ed.set(l, "opts.width", 3);
  ed.add("panel", "panels");
  return ed.design;
}

// Prints every draw call of `hook` (on_draw_hud by default) with all its arguments, tables written
// out in key order, then "frame end": `call: text(512, 40, "Title", {align="center",key="title",...})`.
// It is defined last, so it wraps whatever draws in that hook: the design, or the Lua a layer was
// turned into. The first `upTo` frames only (3 unless asked): the client's sandbox keeps at most 100
// prints a second of host time and drops the rest. With `pace`, the lines wait in a queue and each
// call of the hook prints at most `pace` of them (the hook runs 10 times a second, so 8 stay under
// the cap however the frames fall in a second), and once they're all out, `spy done <count>`: a
// reader checks it has them all.
const drawSpy = (hook = "on_draw_hud", upTo = 3, step = "", pace = 0) => `
local function ser(v)
  if type(v) == 'string' then return string.format('%q', v) end
  if type(v) ~= 'table' then return tostring(v) end
  local ks = {}
  for k in pairs(v) do ks[#ks + 1] = tostring(k) end
  table.sort(ks)
  local out = {}
  for _, k in ipairs(ks) do out[#out + 1] = k .. '=' .. ser(v[k]) end
  return '{' .. table.concat(out, ',') .. '}'
end
local spied = ${hook}
local frames = 0
local queue, sent, told = {}, 0, false
local function say(line)
  ${pace ? "queue[#queue + 1] = line" : "print(line)"}
end
local function flush()
  ${pace ? `for _ = 1, ${pace} do
    if sent >= #queue then break end
    sent = sent + 1
    print(queue[sent])
  end
  if frames > ${upTo} and sent >= #queue and not told then
    told = true
    print('spy done ' .. #queue)
  end` : ""}
end
function ${hook}(ui)
  frames = frames + 1
  flush()
  if frames > ${upTo} then return spied(ui) end${step}
  local spy = setmetatable({}, { __index = function(_, name)
    local f = ui[name]
    if type(f) ~= 'function' then return f end
    return function(...)
      local parts = {}
      for i = 1, select('#', ...) do parts[i] = ser((select(i, ...))) end
      say('call: ' .. name .. '(' .. table.concat(parts, ', ') .. ')')
      return f(...)
    end
  end })
  spied(spy)
  say('frame end')
end
`;
const DRAW_SPY = drawSpy();

// A HUD layer of every kind (outline, shadow, glow and from; anchored edges and corners; a grid
// font's line height; an image; a group's children), a world shape and a panel left in the
// design: drawn by the runtime, and again after the HUD layer is turned into Lua.
function turnDesigns() {
  const ed = new Editor({ format: DESIGN_FORMAT, runtime: "1.1.0", elements: [], counters: [], rules: [] },
    { scripts: { "scripts/main.lua": MAIN_LUA_STUB } });
  const add = (kind, group, fields, parent) => {
    const id = ed.add(kind, group, parent);
    for (const [k, v] of Object.entries(fields)) ed.set(id, k, v);
    return id;
  };
  add("text", "hud", { anchor: "top", y: 40, text: "Title", outline: { color: "#102030", width: 2 },
    shadow: { color: "#00000080", dx: 3, dy: 3 }, "opts.scale": 2, "opts.blend": "add",
    "opts.from": { x: 0, y: -40, alpha: 0 }, "opts.ease": 0.5 });
  add("text", "hud", { anchor: "bottom-right", x: -10, y: -10, text: "Score 0" });
  add("text", "hud", { anchor: "bottom", y: -30, text: "123", "opts.font": "assets/digits.png", "opts.scale": 2 });
  add("rect", "hud", { anchor: "center", x: 5, "opts.fill": true });
  add("image", "hud", { anchor: "right", asset: "assets/sheet.png" });
  const g = add("group", "hud", { anchor: "bottom-left", x: 20, y: -20 });
  add("line", "hud", { x2: 60 }, g);
  add("text", "hud", { y: -18, text: "in a group" }, g);
  add("rect", "world", { x: 100, y: 50 });
  add("panel", "panels", { anchor: "top-right", x: -250 });
  const before = { design: JSON.parse(JSON.stringify(ed.design)), main: ed.scripts["scripts/main.lua"] + DRAW_SPY };
  const t = turnIntoLua(ed, "hud");
  if (!t.ok) throw new Error(`the HUD layer should turn into Lua: ${t.why} ${JSON.stringify(t.blocked)}`);
  return { before, after: { design: ed.design, main: ed.scripts["scripts/main.lua"] + DRAW_SPY } };
}
const TURN = turnDesigns();
const TURN_IMAGES = {
  "assets/digits.png": png(128, 96, () => [255, 255, 255, 255]),
  "assets/sheet.png": png(64, 16, (x) => [x * 4, 128, 255, 255]),
};
// Files & Lua's Turn into Lua: the same drawing before and after.
PACKS.turn_before = { ...TURN.before, images: TURN_IMAGES };
PACKS.turn_after = { ...TURN.after, images: TURN_IMAGES };

/**
 * A design `build` makes, drawn as it is and again after `turns` (layer ids, in order) are turned
 * into Lua, with `main` as scripts/main.lua: { before, after } packs, both with the draw spy.
 */
function turnCase(build, turns, main = MAIN_LUA_STUB, spy = DRAW_SPY) {
  const ed = new Editor({ format: DESIGN_FORMAT, runtime: "1.1.0", elements: [], counters: [], rules: [] },
    { scripts: { "scripts/main.lua": main } });
  const add = (kind, group, fields) => {
    const id = ed.add(kind, group);
    for (const [k, v] of Object.entries(fields)) ed.set(id, k, v);
    return id;
  };
  build(add);
  const before = { design: JSON.parse(JSON.stringify(ed.design)), main: ed.scripts["scripts/main.lua"] + spy };
  for (const g of turns) {
    const t = turnIntoLua(ed, g);
    if (!t.ok) throw new Error(`the ${g} layer should turn into Lua: ${t.why}`);
  }
  return { before, after: { design: ed.design, main: ed.scripts["scripts/main.lua"] + spy } };
}
// The map's layers: World (on the map, over ships) and Under ships and names, each with a shape,
// a text and a line in map pixels, beside a HUD text that stays. Not following a ship: a layer
// that follows one stays in the design.
const mapLayers = (add) => {
  add("text", "hud", { anchor: "top", y: 20, text: "Stays" });
  for (const [g, y] of [["world", 300], ["under", 500]]) {
    add("rect", g, { follow: undefined, x: 200, y, w: 40, h: 20, "opts.fill": true });
    add("text", g, { follow: undefined, x: 210, y: y + 4, text: g === "world" ? "Over ships" : "Under ships",
      outline: { color: "#000000", width: 1 } });
    add("line", g, { follow: undefined, x: 200, y: y + 30, x2: 80 });
  }
};
const WORLD = turnCase(mapLayers, ["world"], MAIN_LUA_STUB, drawSpy("on_draw_world"));
PACKS.turn_world_before = WORLD.before;
PACKS.turn_world_after = WORLD.after;
const UNDER = turnCase(mapLayers, ["under"], MAIN_LUA_STUB, drawSpy("on_draw_under"));
PACKS.turn_under_before = UNDER.before;
PACKS.turn_under_after = UNDER.after;
// A panel with a text on it: the HUD layer, drawn after the panel, turns in after the rest.
const panelUnder = (add) => {
  add("panel", "panels", { anchor: "center", w: 300, h: 120, title: "Board" });
  add("text", "hud", { anchor: "center", text: "On the board", outline: { color: "#000000", width: 1 } });
  add("rect", "hud", { anchor: "center", y: 30, w: 200, h: 4, "opts.fill": true });
};
const OVER = turnCase(panelUnder, ["hud"]);
PACKS.turn_over_before = OVER.before;
PACKS.turn_over_after = OVER.after;
// Then the panel too: each turned layer keeps its place, the panel's under the text.
PACKS.turn_both_after = turnCase(panelUnder, ["hud", "panels"]).after;
// A pack with its own HUD drawing and a design beside it: its own drawing stays first.
const OWN = `-- A pack's own HUD, drawn before the designer's beside it.
function on_draw_hud(ui)
  ui.rect(10, 10, 80, 30, { color = '#203040', fill = true, key = 'own_box' })
  ui.text(20, 16, 'Own', { color = '#ffffff', key = 'own_text' })
end

${ON_TOP_LINES.join("\n")}
`;
const BESIDE = turnCase((add) => {
  add("rect", "hud", { anchor: "top-left", x: 40, y: 20, w: 60, h: 20, "opts.fill": true });
  add("text", "hud", { anchor: "top-left", x: 45, y: 22, text: "Design" });
}, ["hud"], OWN);
PACKS.turn_beside_before = BESIDE.before;
PACKS.turn_beside_after = BESIDE.after;

/**
 * `d` (a whole design, rules and all) drawn as it is and after `layer` is turned into Lua, with
 * the author's `events` (authorMain's body) driving it and the spy on `hook` for `frames` frames.
 */
function drivenCase(d, layer, events, hook = "on_draw_hud", frames = 25) {
  // oss-pack ticks on the wall clock, so a shake or a fade would land differently run to run. Here
  // the design's clock moves only with the spied frames, 0.1 s each, with each frame's moments;
  // after them it stands still, so nothing drawn changes. The spy's lines are paced (drawSpy), so
  // none is dropped however the frames fall against the client's prints-a-second cap.
  const spy = drawSpy(hook, frames, `
  design.on_tick(0.1)
  local at = MOMENTS[frames]
  if at then at() end`, 8);
  const main = `${MAIN_LUA_STUB}
function on_tick() end
local function kill(k) design.fire('kill', { killer = { pid = 0 }, killed = { pid = k } }) end
local function die() design.fire('kill', { killer = { pid = 9 }, killed = { pid = 0 } }) end
MOMENTS = {
${events}
}
`;
  const before = { design: structuredClone(d), main: main + spy };
  const ed = new Editor(structuredClone(d), { scripts: { "scripts/main.lua": main } });
  const t = turnIntoLua(ed, layer);
  if (!t.ok) throw new Error(`the ${layer} layer should turn into Lua: ${t.why} ${JSON.stringify(t.blocked)}`);
  if (ed.design.elements.some((e) => t.ids.includes(e.id))) throw new Error("the turned elements should leave the design");
  return { before, after: { design: ed.design, main: ed.scripts["scripts/main.lua"] + spy } };
}
// A HUD layer that rules drive: a banner shown by a kill chain (vars, a chain title, its life and
// fade, a hide by a death that cuts it short), a one-at-a-time group (a key and the clock take
// turns), a token text that shakes, a rect a state colours by a counter, a text a Set rewrites
// and an element whose key is cut to 64 bytes; with a text the design keeps, a rule left with
// a sound, and a counter rule that stays.
const LONG = `shown-${"x".repeat(58)}`; // with "#1", 66 bytes: its key is cut
const DRIVEN = drivenCase(design({
  runtime: "1.5.1",
  chain_titles: { 2: "DOUBLE" },
  counters: [{ id: "c", from: 0 }],
  elements: [
    { id: "banner", kind: "text", anchor: "top", y: 80, text: "{vars.who} {chain.title} {streak.title}", visible: "shown", life: 0.4, fade: 0.2,
      outline: { color: "#000000", width: 1 }, shadow: { color: "#00000080", dx: 2, dy: 2 }, opts: { scale: 2, from: { y: -20, alpha: 0 }, ease: 0.3 } },
    { id: "pop", kind: "group", anchor: "center", y: 40, one_at_a_time: true },
    { id: "a", kind: "text", parent: "pop", text: "A", fade: 0.1 },
    { id: "b", kind: "rect", parent: "pop", w: 10, h: 10, opts: { fill: true } },
    { id: "score", kind: "text", x: 10, y: 10, text: "K {me.kills} D {me.deaths} C {counter.c}", shake: { amp: 3, rate: 8 } },
    { id: "bar", kind: "rect", x: 10, y: 40, w: 50, h: 6, opts: { color: "#ffffff", fill: false },
      states: [{ test: { counter: "c", above: 1 }, opts: { color: "#ff0000", fill: true } }] },
    { id: "msg", kind: "text", anchor: "bottom-left", x: 10, y: -20, text: "hello" },
    { id: LONG, kind: "panel", anchor: "right", x: -100, w: 80, h: 30, title: "Long", visible: "shown" },
    { id: "kept", kind: "panel", anchor: "top-right", x: -200, w: 100, h: 40, title: "Kept" },
  ],
  rules: [
    { id: "big", when: "kill.mine", within: 2, cond: { chain_at_least: 2 },
      actions: [{ act: "show", target: "banner", vars: { who: "x{chain}" } }, { act: "sound", asset: "sounds/a.wav" }] },
    { id: "pa", when: "key.F5", actions: [{ act: "show", target: "a" }, { act: "show", target: LONG, mode: "keep" }] },
    { id: "pb", when: "every.0.7", actions: [{ act: "show", target: "b" }] },
    { id: "up", when: "up", actions: [{ act: "add", counter: "c", value: 2 }] },
    { id: "m", when: "death", actions: [{ act: "set", target: "msg", field: "text", value: "dead {me.deaths}" },
      { act: "set", target: "msg", field: "opts.color", value: "#ff8000" }, { act: "hide", target: "banner" }] },
  ],
}), "hud", `  [2] = function() kill(1) end,
  [4] = function() kill(2) end,
  [6] = function() design.fire('key.F5', {}) end,
  [9] = function() design.fire('up', {}) end,
  [11] = function() kill(3) end,
  [12] = function() kill(4) end,
  [13] = function() die() end,
  [16] = function() kill(5) end,
  [19] = function() design.fire('key.F5', {}) end,`);
PACKS.turn_driven_before = { ...DRIVEN.before, sounds: ["sounds/a.wav"] };
PACKS.turn_driven_after = { ...DRIVEN.after, sounds: ["sounds/a.wav"] };
// The usual kill-chain banner: shown only by a "within" rule, which leaves the design whole, with
// its own {chain} and title filled from that show; a death ends the chain.
const CHAIN = drivenCase(design({
  runtime: "1.5.1",
  chain_titles: { 2: "DOUBLE", 3: "TRIPLE" },
  elements: [
    { id: "combo", kind: "text", anchor: "center", text: "{chain} in a row: {chain.title}", visible: "shown", life: 0.5, fade: 0.2 },
    { id: "kept", kind: "text", anchor: "top", y: 10, text: "Kept" },
  ],
  rules: [{ id: "combo", when: "kill.mine", within: 1, cond: { chain_at_least: 2 }, actions: [{ act: "show", target: "combo" }] }],
}), "hud", `  [2] = function() kill(1) end,
  [4] = function() kill(2) end,
  [6] = function() kill(3) end,
  [9] = function() die() end,
  [10] = function() kill(4) end,
  [12] = function() kill(5) end,
  [24] = function() kill(6) end,`);
PACKS.turn_chain_before = CHAIN.before;
PACKS.turn_chain_after = CHAIN.after;
// The same banner across an arena change (website#646): entering an arena ends the chain, in the
// runtime and in the turned Lua, which counts on its own.
const ARENA_CHAIN = drivenCase(design({
  chain_titles: { 2: "DOUBLE", 3: "TRIPLE" },
  elements: [
    { id: "combo", kind: "text", anchor: "center", text: "{chain} in a row: {chain.title}", visible: "shown", life: 0.5, fade: 0.2 },
    { id: "kept", kind: "text", anchor: "top", y: 10, text: "Kept" },
  ],
  rules: [{ id: "combo", when: "kill.mine", within: 1, cond: { chain_at_least: 2 }, actions: [{ act: "show", target: "combo" }] }],
}), "hud", `  [2] = function() kill(1) end,
  [4] = function() kill(2) end,
  [9] = function() design.on_arena_leave(); design.on_arena_enter('Next') end,
  [10] = function() kill(3) end,
  [12] = function() kill(4) end,`);
PACKS.turn_arena_chain_before = ARENA_CHAIN.before;
PACKS.turn_arena_chain_after = ARENA_CHAIN.after;
// More shown elements than a Lua function may hold locals for (200), had each kept one at the
// top of the hook.
const MANY = Array.from({ length: 210 }, (_, i) => ({ id: `m${i}`, kind: "text", anchor: "top-left", x: 10 * i, y: 10, text: `m${i}`, visible: "shown" }));
const MANY_CASE = drivenCase(design({
  runtime: "1.5.1",
  elements: MANY,
  rules: [{ id: "all", when: "kill.mine", actions: MANY.map((e) => ({ act: "show", target: e.id })) }],
}), "hud", "  [2] = function() kill(1) end,", "on_draw_hud", 3);
PACKS.turn_many_before = MANY_CASE.before;
PACKS.turn_many_after = MANY_CASE.after;
// The World layer, following my ship and fading in on a key: drawn on the map, keyed to my pid.
const FOLLOW = drivenCase(design({
  runtime: "1.5.1",
  elements: [
    { id: "tag", kind: "text", layer: "world", follow: "me", y: -30, text: "me {me.kills}", visible: "shown", life: 0.5 },
    { id: "ring", kind: "rect", layer: "world", follow: "me", x: -20, y: -20, w: 40, h: 40 },
    { id: "hud", kind: "text", anchor: "top", y: 10, text: "Stays" },
  ],
  rules: [{ id: "t", when: "kill.mine", actions: [{ act: "show", target: "tag" }] }],
}), "world", `  [3] = function() kill(1) end,
  [12] = function() kill(2) end,`, "on_draw_world");
PACKS.turn_follow_before = FOLLOW.before;
PACKS.turn_follow_after = FOLLOW.after;

// A look (pack-format 0.5.0) and a design bound to it, made with the creator's own bind.js on the
// look as look.js loads it. The manifest's defaults differ from the defaults written in design.lua
// (made from an older look), so what is drawn shows which the runtime read: oss.look's values, or
// the written defaults on a client without oss.look.
const LOOK_SETTINGS = [
  { key: "team_colors", type: "color", name: "Team colours", per_team: 2, default: ["#11AA11", "#2222BB"] },
  { key: "title", type: "text", name: "Title", tokens: ["team", "player"], default: "{player} ON {team}" },
  { key: "size", type: "scale", name: "Size", default: 1.5 },
  { key: "fade", type: "number", name: "Opacity", min: 0, max: 1, default: 0.25 },
  { key: "banners", type: "bool", name: "Banners", default: true },
  { key: "place", type: "anchor", name: "Score place", default: { anchor: "br", dx: -16, dy: -8 } },
  { key: "skin", type: "variant", name: "Skin", from: "skin" },
  { key: "hits", type: "variant", name: "Hit sound", from: "hits" },
  { key: "flags", type: "bool", name: "Flags", per_team: 2, default: [true, false] },
];
const LOOK_VARIANTS = [
  { set: "skin", id: "red", name: "Red", dir: "assets/skin/red" },
  { set: "skin", id: "blue", name: "Blue", dir: "assets/skin/blue" },
  { set: "hits", id: "loud", name: "Loud", dir: "sounds/hits/loud" },
  { set: "hits", id: "soft", name: "Soft", dir: "sounds/hits/soft" },
];
const LOOK_IMAGES = {
  "assets/skin/red/flag.png": png(4, 2, () => [200, 40, 40, 255]),
  "assets/skin/blue/flag.png": png(4, 2, () => [40, 40, 200, 255]),
};
const LOOK_SOUNDS = ["sounds/hits/loud/hit.wav", "sounds/hits/soft/hit.wav"];
function lookDesign() {
  const paths = [...Object.keys(LOOK_IMAGES), ...LOOK_SOUNDS];
  // The look the design was bound to: the same settings with other defaults.
  const older = LOOK_SETTINGS.map((x) => ({ ...x }));
  older.find((x) => x.key === "team_colors").default = ["#FF0000", "#0000FF"];
  older.find((x) => x.key === "title").default = "OLD TITLE";
  older.find((x) => x.key === "size").default = 1;
  older.find((x) => x.key === "fade").default = 0.75;
  older.find((x) => x.key === "banners").default = false;
  older.find((x) => x.key === "place").default = { anchor: "tl", dx: 0, dy: 0 };
  const look = loadLook(older, LOOK_VARIANTS, paths);
  if (look.problems.length) throw new Error(`the e2e look: ${JSON.stringify(look.problems)}`);
  const s = (k) => look.settings.find((x) => x.key === k);
  const ed = new Editor({ format: DESIGN_FORMAT, runtime: "1.1.0", elements: [], counters: [], rules: [] });
  const add = (kind, fields) => {
    const id = ed.add(kind, "hud");
    for (const [k, v] of Object.entries(fields)) ed.set(id, k, v);
    return id;
  };
  ed.rename(add("text", { x: 10, y: 10, text: bindTo(s("title")), "opts.color": bindTo(s("team_colors")),
    "opts.scale": bindTo(s("size")), "opts.alpha": bindTo(s("fade")) }), "title");
  ed.rename(add("text", { anchor: bindTo(s("place")), text: "PLACED" }), "placed");
  ed.rename(add("text", { x: 10, y: 60, text: "BANNER", shown_if: bindShown(s("banners"), true) }), "banner");
  ed.rename(add("rect", { x: 10, y: 90, w: 20, h: 10, "opts.color": bindTo(s("team_colors"), 1) }), "team1");
  const flag = variantFiles("image", look, paths).find((f) => f.set === "skin" && f.file === "flag.png");
  // Its written default is the other variant's file, so the drawn path shows variant_path picked it.
  ed.rename(add("image", { x: 10, y: 120, asset: { ...bindVariant(flag.set, flag.file, look), default: "assets/skin/blue/flag.png" } }), "flag");
  // A panel's title from the text setting: its look tokens filled as a text's are.
  const panel = ed.add("panel", "panels");
  ed.set(panel, "title", bindTo(s("title")));
  ed.rename(panel, "box");
  // A shown_if on a per_team on/off, written by hand (the editor offers none): my team's entry.
  ed.design.elements.push({ id: "mine", kind: "text", layer: "hud", x: 10, y: 150, text: "MINE",
    shown_if: { look: "flags", equals: true, default: [true, false] } });
  const hit = variantFiles("sound", look, paths).find((f) => f.set === "hits");
  ed.addRule({ id: "hit", when: "key.F5", actions: [{ act: "sound", asset: bindVariant(hit.set, hit.file, look) }] });
  ed.design.keys = ["F5"];
  return ed.design;
}
const LOOK_SPY = drawSpy("on_draw_hud", 2);
const lookPack = (main) => ({ design: lookDesign(), main, images: LOOK_IMAGES, sounds: LOOK_SOUNDS,
  look: { setting: LOOK_SETTINGS, variant: LOOK_VARIANTS } });
// The client's look: oss.look's values (the manifest's defaults here).
PACKS.look = lookPack(MAIN_LUA_STUB + LOOK_SPY);
// oss.variant_path raising, as it does for a set the client hasn't loaded: the written default.
PACKS.look_novariant = lookPack("oss.variant_path = function() error('no such set') end\n" + MAIN_LUA_STUB + LOOK_SPY);
// A client without oss.look (one that predates it): the defaults written in design.lua.
PACKS.look_none = lookPack("oss.look = nil\noss.variant_path = nil\n" + MAIN_LUA_STUB + LOOK_SPY);
// The look changing as the client tells a pack: oss.look gives other values from 0.5 s on, and
// on_look is called with what changed. A value of the wrong kind (size as text) draws the default
// written in design.lua; banners off hides the banner.
PACKS.look_change = lookPack(`local real = oss.look
local alt = nil
oss.look = function()
  if alt then return alt end
  return real()
end
${MAIN_LUA_STUB}
local t, told = 0, false
local tick = on_tick
function on_tick(dt)
  tick(dt)
  t = t + dt
  if t >= 0.5 and not told then
    told = true
    alt = real()
    alt.title = 'NEW {team} {me.deaths}'
    alt.team_colors = { '#ABCDEF', '#123456' }
    alt.size = 'big'
    alt.banners = false
    alt.place = { anchor = 'mc', dx = 4, dy = 0 }
    print('look changes')
    on_look({ 'team_colors', 'title', 'size', 'banners', 'place' })
  end
end
${drawSpy("on_draw_hud", 12)}`);

// Rules that test the look (runtime 1.10.0), as website#212's Multi Kill "Sounds" setting: a choice
// of voice, tones or off, and one rule for each that plays its sound on F5, made with the When
// tab's own operations. The manifest's default (voice) differs from the one written in design.lua
// (tones, from an older look), so which rule runs shows which value the runtime tested.
const RULE_SETTINGS = [{ key: "sounds", type: "choice", name: "Sounds", default: "voice",
  choices: [{ id: "voice", name: "Voice" }, { id: "tones", name: "Tones" }, { id: "off", name: "Off" }] }];
const RULE_SOUNDS = ["sounds/voice.wav", "sounds/tone.wav", "sounds/always.wav", "sounds/bad.wav"];
function lookRulesDesign() {
  const older = loadLook(RULE_SETTINGS.map((x) => ({ ...x, default: "tones" })), undefined, RULE_SOUNDS);
  if (older.problems.length) throw new Error(`the e2e look: ${JSON.stringify(older.problems)}`);
  const sounds = older.settings[0];
  const ed = new Editor({ format: DESIGN_FORMAT, runtime: "1.1.0", elements: [], counters: [], rules: [] });
  const rule = (id, asset, equals) => {
    ed.addRule({ id, when: "key.F5", actions: [{ act: "sound", asset }] });
    if (equals) ed.setCond(ed.design.rules.length - 1, { look: bindShown(sounds, equals) });
  };
  rule("voice", "sounds/voice.wav", "voice");
  rule("tones", "sounds/tone.wav", "tones");
  rule("always", "sounds/always.wav", null);
  // Written by hand (the When tab makes none of these): a test that isn't a table, names no
  // setting or an empty one, or has no value never passes.
  ed.design.rules.push({ id: "no-key", when: "key.F5", cond: { look: { equals: "voice" } }, actions: [{ act: "sound", asset: "sounds/bad.wav" }] },
    { id: "not-table", when: "key.F5", cond: { look: "sounds" }, actions: [{ act: "sound", asset: "sounds/bad.wav" }] },
    { id: "empty-key", when: "key.F5", cond: { look: { look: "", equals: "voice", default: "voice" } }, actions: [{ act: "sound", asset: "sounds/bad.wav" }] },
    { id: "no-value", when: "key.F5", cond: { look: { look: "sounds" } }, actions: [{ act: "sound", asset: "sounds/bad.wav" }] });
  // A state that tests the look: green while sounds is voice (its written default, tones, isn't).
  ed.design.elements.push({ id: "state", kind: "text", layer: "hud", x: 10, y: 10, text: "STATE", opts: { color: "#ffffff" },
    states: [{ test: { look: bindShown(sounds, "voice") }, opts: { color: "#00ff00" } }] });
  ed.design.keys = ["F5"];
  if (ed.design.runtime !== RUNTIME_VERSION) throw new Error(`a look test moves the design to the page's runtime, not ${ed.design.runtime}`);
  return ed.design;
}
const lookRulesPack = (main) => ({ design: lookRulesDesign(), main: main + drawSpy("on_draw_hud", 1), sounds: RULE_SOUNDS, look: { setting: RULE_SETTINGS } });
// oss.look gives the manifest's default: voice.
PACKS.look_rules = lookRulesPack(MAIN_LUA_STUB);
// A client without oss.look: the default written in design.lua, tones.
PACKS.look_rules_none = lookRulesPack("oss.look = nil\n" + MAIN_LUA_STUB);
// The zone turns the sounds off at 0.5 s, then to a value of the wrong kind at 1 s: off runs
// neither rule, and a number tests the written default (tones).
PACKS.look_rules_change = lookRulesPack(`local real = oss.look
local alt = nil
oss.look = function()
  if alt then return alt end
  return real()
end
${MAIN_LUA_STUB}
local t, step = 0, 0
local tick = on_tick
function on_tick(dt)
  tick(dt)
  t = t + dt
  if t >= 0.5 and step == 0 then
    step = 1
    alt = real()
    alt.sounds = 'off'
    print('sounds off')
    on_look({ 'sounds' })
  elseif t >= 1 and step == 1 then
    step = 2
    alt.sounds = 5
    print('sounds 5')
    on_look({ 'sounds' })
  end
end
`);

// Groups the player can move (runtime 1.8.0). oss-pack has no HUD panels, so the pack's own Lua
// stands in for the client: oss.hud_panel prints what it was asked and refuses the radar's name, as
// the client does, and ui.slot gives the panels where "the player" put them, for this pack's id
// only. "clock" is moved, then hidden at 0.5 s; "two-part" and "two_part" share a panel name, so
// the second is drawn at its anchor; "radar" can't be a panel; "plain" isn't one. on_look at 0.3 s
// places the panels again.
const panelDesign = () => design({ elements: [
  { id: "clock", kind: "group", layer: "hud", anchor: "top-right", x: -8, y: 120, panel: { w: 80, h: 20, frame: "box" } },
  { id: "clock-text", kind: "text", layer: "hud", parent: "clock", x: -4, y: 2, text: "CLOCK" },
  { id: "two-part", kind: "group", layer: "hud", anchor: "bottom-left", x: 10, y: -30, panel: { w: 60, h: 16 } },
  { id: "two-text", kind: "text", layer: "hud", parent: "two-part", text: "FIRST" },
  { id: "two_part", kind: "group", layer: "hud", anchor: "left", x: 6, y: 0, panel: { w: 60, h: 16 } },
  { id: "dup-text", kind: "text", layer: "hud", parent: "two_part", text: "SECOND" },
  { id: "radar", kind: "group", layer: "hud", anchor: "top", x: 0, y: 40, panel: { w: 40, h: 16 } },
  { id: "radar-text", kind: "text", layer: "hud", parent: "radar", text: "SLOT" },
  { id: "plain", kind: "group", layer: "hud", anchor: "top-left", x: 20, y: 20 },
  { id: "plain-text", kind: "text", layer: "hud", parent: "plain", text: "PLAIN" },
] });
// `grow`: how much "the player" made each panel bigger than it asked.
const panelStub = (packId, grow = 1) => `local t = 0
local OWN = '${packId}:'
local placed = {}
oss.hud_panel = function(name, spec)
  if name == 'radar' then error('oss.hud_panel: radar is a HUD slot') end
  placed[name] = spec
  print(string.format('hud_panel %s %dx%d %s %d %d %s', name, spec.w, spec.h, spec.place.anchor, spec.place.dx, spec.place.dy, spec.frame))
  print(string.format('hud_range %s %d-%d %d-%d', name, spec.min_w, spec.max_w, spec.min_h, spec.max_h))
  return true
end
local PLAYER = { clock = { 100, 200 }, two_part = { 300, 400 }, face = { 100, 200 }, big = { 50, 60 }, foot = { 50, 600 } }
local function slot(full)
  local name = string.sub(full, 1, #OWN) == OWN and string.sub(full, #OWN + 1) or nil
  local at, spec = name and PLAYER[name], name and placed[name]
  if not (at and spec) then return nil end
  return { x = at[1], y = at[2], w = spec.w * ${grow}, h = spec.h * ${grow}, shown = not (name == 'clock' and t >= 0.5), by = 'player', frame = spec.frame }
end
function on_tick(dt)
  design.on_tick(dt)
  local was = t
  t = t + dt
  if was < 0.3 and t >= 0.3 then on_look({}) end
end
function on_draw_hud(ui)
  ui.slot = slot
  design.on_draw_hud(ui)
end
`;
const PANEL_STUB = panelStub("e2e.designer-panel");
PACKS.panel = { design: withPack(panelDesign(), "e2e.designer-panel"), main: `${MAIN_LUA_STUB}
${PANEL_STUB}` };
// The same design, saved without the pack's id: the runtime can't read a panel, so it asks for none.
PACKS.panel_nopack = { design: panelDesign(), main: `${MAIN_LUA_STUB}
${PANEL_STUB}` };
// Saved with another pack's id (the pack's id changed since): the client makes the panels, the
// runtime can't read them, so it releases them and draws the groups at their anchors.
PACKS.panel_wrongid = { design: withPack(panelDesign(), "e2e.someone-else"),
  main: `${MAIN_LUA_STUB}
${PANEL_STUB}
oss.hud_release = function(name) print('hud_release ' .. tostring(name)); return true end
` };
// A panel group whose anchor comes from the look: the look's place is its default place, and a new
// place on on_look (at 0.3 s) asks for the panel again with it. "The player" has it at 100,200.
PACKS.panel_look = {
  design: withPack(design({ elements: [
    { id: "clock", kind: "group", layer: "hud", anchor: { look: "place", default: { anchor: "br", dx: -16, dy: -8 } },
      panel: { w: 80, h: 20, frame: "box" } },
    { id: "clock-text", kind: "text", layer: "hud", parent: "clock", x: -4, y: 2, text: "CLOCK" },
  ] }), "e2e.designer-panel_look"),
  main: `local place = { anchor = 'tr', dx = -8, dy = 100 }
oss.look = function() return { place = place } end
${MAIN_LUA_STUB}
${panelStub("e2e.designer-panel_look")}
local was_tick = on_tick
local n = 0
function on_tick(dt)
  n = n + dt
  if place.anchor == 'tr' and n >= 0.25 then place = { anchor = 'mc', dx = 4, dy = 0 } end
  was_tick(dt)
end
`,
};
// Resized by the player to twice its size, under a name of its own (kept from before a rename);
// a rule moves the group 10 to the left at 0.2 s, within the panel.
PACKS.panel_resized = {
  design: withPack(design({ elements: [
    { id: "clock", kind: "group", layer: "hud", anchor: "top-right", x: -8, y: 120, panel: { w: 80, h: 20, frame: "box", name: "face" } },
    { id: "clock-text", kind: "text", layer: "hud", parent: "clock", x: -4, y: 2, text: "CLOCK" },
    { id: "clock-bar", kind: "rect", layer: "hud", parent: "clock", x: -40, y: 10, w: 40, h: 4 },
    { id: "clock-line", kind: "line", layer: "hud", parent: "clock", x: -40, y: 18, x2: -10, y2: 18 },
  ] }), "e2e.designer-panel_resized"),
  main: `${MAIN_LUA_STUB}
${panelStub("e2e.designer-panel_resized", 2)}
local was_tick = on_tick
local moved = false
function on_tick(dt)
  if not moved and t >= 0.2 then moved = true; design.set('clock', 'x', -18) end
  was_tick(dt)
end
-- oss-pack's trace leaves out a text's scale and pivot: say them once.
local was_draw = on_draw_hud
local told = false
function on_draw_hud(ui)
  local text = ui.text
  ui.text = function(x, y, s, o)
    if not told and type(o) == 'table' and o.scale then
      told = true
      print(string.format('text_scale %s %g pivot %s', s, o.scale, o.pivot and (o.pivot[1] .. ',' .. o.pivot[2]) or 'none'))
    end
    return text(x, y, s, o)
  end
  was_draw(ui)
  ui.text = text
end
`,
};
// Made four times bigger: a text whose own Size is 5 (its scale stops at the client's 16, and its
// pulse grows with it) at its own pivot, an image at its own size, and one with only a width.
PACKS.panel_big = {
  design: withPack(design({ elements: [
    { id: "big", kind: "group", layer: "hud", anchor: "top-left", x: 10, y: 10, panel: { w: 100, h: 40, name: "big" } },
    { id: "big-text", kind: "text", layer: "hud", parent: "big", x: 2, y: 2, text: "HI",
      opts: { scale: 5, pivot: [0, 0], pulse: { rate: 1.5, scale: 1.08 } } },
    { id: "big-image", kind: "image", layer: "hud", parent: "big", y: 20, asset: "assets/sheet.png" },
    { id: "big-wide", kind: "image", layer: "hud", parent: "big", y: 30, w: 32, asset: "assets/sheet.png" },
    { id: "foot", kind: "group", layer: "hud", anchor: "bottom-left", x: 10, y: -10, panel: { w: 60, h: 20, name: "foot" } },
    { id: "foot-text", kind: "text", layer: "hud", parent: "foot", text: "LOW" },
  ] }), "e2e.designer-panel_big"),
  images: { "assets/sheet.png": png(64, 16, (x) => [x * 4, 128, 255, 255]) },
  main: `${MAIN_LUA_STUB}
${panelStub("e2e.designer-panel_big", 4)}
-- oss-pack's trace leaves out a text's scale, pivot and pulse: say them once.
local was_draw = on_draw_hud
local told = false
function on_draw_hud(ui)
  local text = ui.text
  ui.text = function(x, y, s, o)
    if not told and type(o) == 'table' and o.scale then
      told = true
      print(string.format('text_scale %s %g pivot %g,%g pulse %g', s, o.scale, o.pivot[1], o.pivot[2], o.pulse.scale))
    end
    return text(x, y, s, o)
  end
  was_draw(ui)
  ui.text = text
end
`,
};
// A client without panels: every group is drawn at its anchor.
PACKS.panel_old = { design: withPack(panelDesign(), "e2e.designer-panel_old"),
  main: `${MAIN_LUA_STUB}
${PANEL_STUB}
oss.hud_panel = nil
` };

// Runtime 1.9.0: kills from several players, read into a feed and into texts with the kill's
// tokens. Names with braces are drawn as typed; the third kill is my own death; the fourth's
// killer has no frequency, so his part takes the feed's colour. "kills" keeps 3 lines, newest on
// top, coloured by team (I'm on frequency 0) and the feed's colour a name ("yellow"); "low" keeps
// 2, newest at the bottom, in a hex colour of its own.
// oss-pack draws on the wall clock, so these packs move the design's clock from the draw hook
// instead, 0.1 s a frame, and fire each frame's kills (KILLS[frame]): what's drawn is the same run
// to run. Each frame in `snaps` prints every text drawn but black outlines (oss-pack keeps 100
// prints a second), `fd: "Text"@x,y{color=...,key=...,alpha=...}`; every frame prints
// `count <frame>: <calls> keyed <n>` after them.
const killFeed = (line, extra = {}) => ({ max: 3, newest: "top", gap: 18, life: 1.05, fade: 0.3, mine: "#00ff00", enemy: "#ff0000", line, ...extra });
const FEED_PARTS = [{ text: "{event.killer.name}", color: "killer" }, { text: " > ", color: "feed" }, { text: "{event.killed.name}", color: "killed" }];
const feedMain = (kills, snaps) => `${MAIN_LUA_STUB}
function on_tick() end
local function kill(killer, killed, bounty) design.fire('kill', { killer = killer, killed = killed, bounty = bounty }) end
local KILLS = {
${kills}
}
local SNAP = { ${snaps.map((f) => `[${f}] = true`).join(", ")} }
local frames = 0
function on_draw_hud(ui)
  frames = frames + 1
  design.on_tick(0.1)
  if KILLS[frames] then KILLS[frames]() end
  local due = SNAP[frames]
  local seen, n, keyed = {}, 0, 0
  local spy = setmetatable({ text = function(x, y, s, o)
    n = n + 1
    if o and o.key then keyed = keyed + 1 end
    if due and not (o and o.color == '#000000') then seen[#seen + 1] = string.format('fd: %q@%s,%s{color=%s,key=%s,alpha=%s}', s, tostring(x), tostring(y),
      tostring(o and o.color), tostring(o and o.key), tostring(o and o.alpha)) end
    return ui.text(x, y, s, o)
  end }, { __index = ui })
  design.on_draw_hud(spy)
  if due then
    print('snap ' .. frames)
    for _, l in ipairs(seen) do print(l) end
  end
  print('count ' .. frames .. ': ' .. n .. ' keyed ' .. keyed)
end
`;
// Frame f's clock is 0.1 f: kills at 0.2, 0.3, 0.4 and 0.5 s.
const KILLS = `  [2] = function() kill({ pid = 1, name = 'Rival', freq = 1, ship = 2 }, { pid = 2, name = '{me.name}', freq = 0 }, 50) end,
  [3] = function() kill({ pid = 0, name = 'Me', freq = 0, ship = 1 }, { pid = 3, name = 'Br{ace}s', freq = 1 }, 20) end,
  [4] = function() kill({ pid = 4, name = 'Cat{event.bounty}', freq = 2 }, { pid = 0, name = 'Me', freq = 0 }, 0) end,
  [5] = function() kill({ pid = 1, name = 'Rival' }, { pid = 5, name = 'Dee', freq = 1 }, 5) end,`;
PACKS.feed = {
  design: design({
    elements: [
      { id: "kills", kind: "feed", layer: "hud", anchor: "top-right", x: -10, y: 40, feed: killFeed(FEED_PARTS),
        opts: { color: "yellow" }, outline: { color: "#000000", width: 1 } },
      { id: "low", kind: "feed", layer: "hud", anchor: "bottom-left", x: 10, y: -10,
        feed: killFeed([{ text: "{event.killed.name}", color: "#ffcc00" }], { max: 2, newest: "bottom", gap: 20 }) },
      { id: "who", kind: "text", layer: "hud", anchor: "top-left", x: 10, y: 10, visible: "shown", life: 3,
        text: "{event.killer.name} > {event.killed.name} ${event.bounty} f{event.killer.freq}/{event.killed.freq} s{event.killer.ship}" },
      { id: "dead", kind: "text", layer: "hud", anchor: "top-left", x: 10, y: 30, visible: "shown", life: 3, text: "Killed by {event.killer.name}" },
      { id: "onload", kind: "text", layer: "hud", anchor: "top-left", x: 10, y: 50, visible: "shown", life: 5, text: "[{event.killer.name}|{vars.k}]" },
    ],
    rules: [
      { id: "feed", when: "kill", actions: [{ act: "show", target: "kills" }, { act: "show", target: "low" }, { act: "show", target: "who" }] },
      { id: "died", when: "death", actions: [{ act: "show", target: "dead" }] },
      { id: "start", when: "load", actions: [{ act: "show", target: "onload", vars: { k: "{event.bounty}x" } }] },
    ],
  }),
  // At 0.3 s (2 kills), 0.6 s (all 4), 1.5 s (the second and third fading: they went at 1.35 and
  // 1.45; the fourth goes at 1.55) and 2.0 s (all gone at 1.85).
  main: feedMain(KILLS, [3, 6, 15, 20]),
};
// A full feed of 6 lines of 3 parts with an outline: 18 texts and 144 copies, all keyed. Before it,
// outlined texts take keys first: where the keys or calls can't take all the feed's copies it draws
// none, and never fewer than its lines.
const fullFeed = (texts) => design({
  elements: [
    ...Array.from({ length: texts }, (_, i) => ({ id: `t${i}`, kind: "text", layer: "hud", anchor: "top-left", x: i % 1000, y: 300,
      text: "x", outline: { color: "#000000", width: 1 } })),
    { id: "kills", kind: "feed", layer: "hud", anchor: "top-right", x: -10, y: 40, feed: killFeed(FEED_PARTS, { max: 6, life: 10 }),
      opts: { color: "#ffffff" }, outline: { color: "#000000", width: 1 } },
  ],
  rules: [{ id: "feed", when: "kill", actions: [{ act: "show", target: "kills" }] }],
});
// Seven kills in the first seven frames; the feed keeps the last six.
const SEVEN = Array.from({ length: 7 }, (_, i) => `  [${i + 1}] = function() kill({ pid = 1, name = 'Rival${i}', freq = 1 }, { pid = 2, name = 'Dee', freq = 0 }) end,`).join("\n");
// Where a feed isn't drawn as the others: in a one-at-a-time group ("pop"), whose turn passing to
// "a" (a key at frame 3) leaves the feed's line; and in a group on the map ("far"), drawn nowhere.
PACKS.feed_places = {
  design: design({
    elements: [
      { id: "pop", kind: "group", layer: "hud", anchor: "top-left", x: 100, y: 100, one_at_a_time: true },
      { id: "a", kind: "text", parent: "pop", text: "A" },
      { id: "kills", kind: "feed", parent: "pop", feed: killFeed([{ text: "{event.killer.name}", color: "feed" }], { life: 10 }) },
      { id: "w", kind: "group", layer: "world", follow: "me" },
      { id: "far", kind: "feed", parent: "w", feed: killFeed([{ text: "FAR {event.killer.name}", color: "feed" }], { life: 10 }) },
    ],
    rules: [
      { id: "feed", when: "kill", actions: [{ act: "show", target: "kills" }, { act: "show", target: "far" }] },
      { id: "turn", when: "key.F5", actions: [{ act: "show", target: "a" }] },
    ],
  }),
  main: feedMain(`  [2] = function() kill({ pid = 1, name = 'Rival', freq = 1 }, { pid = 0, name = 'Me', freq = 0 }) end,
  [3] = function() design.fire('key.F5', {}) end,`, [5]),
};
// Through the client's own hooks: a kill with flags and the killed player's ship, a burst the
// same rule aims at the feed before its first draw, and leaving the arena at frame 4.
PACKS.feed_more = {
  design: design({
    elements: [
      { id: "kills", kind: "feed", layer: "hud", anchor: "top-right", x: -10, y: 40, opts: { color: "#ffffff" },
        feed: killFeed([{ text: "{event.killer.name} {event.flags} s{event.killed.ship}", color: "feed" }], { life: 10, align: "right" }) },
    ],
    rules: [{ id: "feed", when: "kill", actions: [{ act: "show", target: "kills" }, { act: "burst", spec: { count: 5, at: "element:kills" } }] }],
  }),
  main: feedMain(`  [2] = function() on_kill({ killer = { pid = 1, name = 'Rival', freq = 1, ship = 2 }, killed = { pid = 5, name = 'Dee', freq = 0, ship = 4 }, bounty = 9, flags = 3 }) end,
  [4] = function() on_arena_leave() end,`, [3, 5]),
};
PACKS.feed_full = { design: fullFeed(0), main: feedMain(SEVEN, [9]) };
PACKS.feed_keys = { design: fullFeed(10), main: feedMain(SEVEN, []) };
PACKS.feed_crowded = { design: fullFeed(100), main: feedMain(SEVEN, []) };
// In a panel the player made twice as big: the feed's lines grow with it.
PACKS.feed_panel = {
  design: withPack(design({
    elements: [
      { id: "foot", kind: "group", layer: "hud", anchor: "bottom-left", x: 10, y: -10, panel: { w: 60, h: 20, name: "foot" } },
      { id: "kills", kind: "feed", layer: "hud", parent: "foot", feed: killFeed([{ text: "{event.killer.name}", color: "killer" }], { max: 2 }),
        opts: { color: "#ffffff" } },
    ],
    rules: [{ id: "feed", when: "kill", actions: [{ act: "show", target: "kills" }] }],
  }), "e2e.designer-feed_panel"),
  main: `${MAIN_LUA_STUB}
${panelStub("e2e.designer-feed_panel", 2)}
local was_tick2 = on_tick
local fired = false
function on_tick(dt)
  was_tick2(dt)
  if not fired and t >= 0.2 then fired = true; design.fire('kill', { killer = { pid = 1, name = 'Rival', freq = 1 }, killed = { pid = 0, name = 'Me', freq = 0 } }) end
end
local was_draw = on_draw_hud
local told = false
function on_draw_hud(ui)
  local text = ui.text
  ui.text = function(x, y, s, o)
    if not told and s == 'Rival' then
      told = true
      print(string.format('feed_text %s@%s,%s scale %g', s, tostring(x), tostring(y), o.scale))
    end
    return text(x, y, s, o)
  end
  was_draw(ui)
  ui.text = text
end
`,
};

// What oss-pack offline lacks for name effects, in a pack's main.lua: each other player in view with
// the label the client draws under a ship (40 x 12 HUD units, centred under it), placed with the
// HUD's own from_world, kept from the HUD hook, which measures the labels.
const LABELS_LUA = `local real, from_world = oss.visible_players, nil
oss.visible_players = function()
  local list = {}
  for _, p in ipairs(real()) do
    local q = {}
    for k, v in pairs(p) do q[k] = v end
    if p.pid ~= 0 and from_world then
      local hx, hy = from_world(p.x, p.y)
      q.on_screen = true
      q.label = { x = hx - 20, y = hy + 12, w = 40, h = 12 }
    end
    list[#list + 1] = q
  end
  return list
end
local was_hud = on_draw_hud
function on_draw_hud(ui)
  from_world = ui.from_world
  was_hud(ui)
end`;
// Prints what pid 1 wears once, at 1.5 s (after the zone's DATA at 1 s).
const WEARS_AT = `local t, said = 0, false
local was_tick = on_tick
function on_tick(dt)
  was_tick(dt)
  t = t + dt
  if t >= 1.5 and not said then said = true; print('at 1.5 pid 1 wears ' .. tostring(design.name_effect(1))) end
end`;

// Name effects (runtime 1.11.0): two recipes, and the zone's DATA handed in by oss-pack's --ext.
// oss-pack runs offline with no name labels (visible_players() has no on_screen or label there),
// so main.lua gives each other player in view the label the client draws under a ship: 40 x 12
// HUD units, centred under it, placed with the HUD's own from_world (kept from the HUD hook, which
// measures the labels). Everything else is the real runtime.
// A spy prints each glow the under hook draws (its key, follow and alpha), and the effect each
// player wears, twice a second. The glow and the dot are the Name effects tab's own.
PACKS.name_effects = {
  design: design({
    name_effects: [
      { id: 1, glow: { color: "#ff6a20", alpha: 0.5, pulse: 1.5, image: "assets/name-effects/glow.png" },
        emitters: [{ from: "above", rate: 20, life: [1, 0.6], speed: [10, 30], angle: [-110, -70], scale: [1, 0],
          alpha: [1, 0], color: "#ffb040", blend: "add", gravity: -20, image: "assets/name-effects/dot.png" }] },
      { id: 2, emitters: [{ from: "sides", rate: 6, life: [0.3, 0.5], speed: [40, 80], angle: [0, 360], color: "#9feeff", blend: "add" },
        { from: "around", rate: 99, life: 9, speed: 5000, angle: 45, scale: 99, alpha: 2, color: "bad", drag: 99, gravity: 9999 }] },
    ],
  }),
  images: {
    [GLOW_PATH]: await encodePng(glowImage()),
    [DOT_PATH]: await encodePng(dotImage()),
  },
  main: `${MAIN_LUA_STUB}
${LABELS_LUA}
local was_under = on_draw_under
function on_draw_under(g)
  local spy = setmetatable({}, { __index = g })
  local function note(kind, o)
    if o and o.key and string.sub(o.key, 1, 4) == 'nfx:' then
      print(string.format('glow %s %s follow %s alpha %.3f%s', kind, o.key, tostring(o.follow), o.alpha, o.pulse and ' pulse' or ''))
    end
  end
  spy.image = function(path, x, y, w, h, o) note('image', o); return g.image(path, x, y, w, h, o) end
  spy.rect = function(x, y, w, h, o) note('rect', o); return g.rect(x, y, w, h, o) end
  was_under(spy)
end
local t, next_say = 0, 0.5
local was_tick = on_tick
function on_tick(dt)
  was_tick(dt)
  t = t + dt
  if t >= next_say then
    next_say = next_say + 0.5
    local w = {}
    for pid = 1, 10 do w[#w + 1] = tostring(design.name_effect(pid) or '-') end
    print('wears ' .. table.concat(w, ' '))
  end
end
`,
};

// A design with an empty name_effects list (a cosmetic start's): the runtime installs no on_ext, so
// the zone's DATA is never read, and says no one wears an effect.
PACKS.no_name_effects = {
  design: design({ name_effects: [] }),
  main: `${MAIN_LUA_STUB}
print('on_ext ' .. type(on_ext))
${WEARS_AT}
`,
};

// A nil written first in the list (by hand): the runtime reads the effect after it, as the tab lists it.
PACKS.nfx_nil_first = {
  design: design({ name_effects: [null, { id: 1, glow: { color: "#ffffff", alpha: 0.5 } }] }),
  main: `${MAIN_LUA_STUB}
${WEARS_AT}
`,
};

// A HELLO the client doesn't send (oss.send false, twice) is tried again a second later, not at
// every tick; each try is printed.
PACKS.nfx_hello_retry = {
  design: design({ name_effects: [{ id: 1, glow: { color: "#ffffff", alpha: 0.5 } }] }),
  main: `${MAIN_LUA_STUB}
local real_send, tries = oss.send, 0
oss.send = function(p)
  tries = tries + 1
  print('send try ' .. tries)
  if tries <= 2 then return false end
  return real_send(p)
end
`,
};

// More particles than a name may keep (40 a second for up to a second), their life written longest
// first: the runtime holds a name at 24 alive, counting each burst for its longest life.
PACKS.nfx_capped = {
  design: design({ name_effects: [{ id: 1, emitters: [{ from: "below", rate: 40, life: [1, 0.3], color: "#ffffff" }] }] }),
  main: `${MAIN_LUA_STUB}
${LABELS_LUA}
`,
};

// A design.lua with keys written by hand past the list ([1e9] and [1/0], which the page never
// writes): they cost the loader nothing, and the effect at [1] is still worn.
PACKS.nfx_huge_keys = {
  design: design({ name_effects: [{ id: 1, glow: { color: "#ffffff", alpha: 0.5 } }] }),
  editDesign: (text) => {
    const at = text.indexOf("name_effects = {");
    if (at < 0) throw new Error("nfx_huge_keys: no name_effects list to change");
    const open = at + "name_effects = {".length;
    return text.slice(0, open) + " [1e9] = { id = 7 }, [1/0] = { id = 8 }," + text.slice(open);
  },
  main: `${MAIN_LUA_STUB}
print('on_ext ' .. type(on_ext))
${WEARS_AT}
`,
};

// Eight names whose effects ask for more bursts than the client allows: each keeps 4 alive (rate
// 8 for 0.5 s), which is less than its share of the bursts (8 x 8 names / 6 = 10.7), so it asks
// for a burst of 4 twice a second: 16 a second against 6. The bursts go round them all, not to
// the first six.
PACKS.nfx_crowd = {
  design: design({ name_effects: [{ id: 1, emitters: [{ from: "below", rate: 8, life: 0.5, color: "#ffffff" }] }] }),
  main: `${MAIN_LUA_STUB}
${LABELS_LUA}
`,
};

// A name whose particles live 5 s, its label off screen from 2 s to 2.8 s (longer than the 0.5 s
// fade): when it comes back, the particles started before still count toward its 24.
PACKS.nfx_returns = {
  design: design({ name_effects: [{ id: 1, emitters: [{ from: "below", rate: 64, life: 5, color: "#ffffff" }] }] }),
  main: `${MAIN_LUA_STUB}
${LABELS_LUA}
local t = 0
local was_tick = on_tick
function on_tick(dt) was_tick(dt); t = t + dt end
local shown = oss.visible_players
oss.visible_players = function()
  local list = shown()
  if t >= 2 and t < 2.8 then
    for _, p in ipairs(list) do p.on_screen = false end
  end
  return list
end
`,
};

// Two with one id (a glow alone, then particles), one whose id is text, and id 3 with particles:
// the first id 1 is the effect and the text id is none, so only pid 3's name gets particles.
PACKS.nfx_duplicates = {
  design: design({ name_effects: [
    { id: 1, glow: { color: "#ff0000", alpha: 0.5 } },
    { id: 1, emitters: [{ from: "below", rate: 12, life: 1, color: "#ffffff" }] },
    { id: "2", emitters: [{ from: "below", rate: 12, life: 1, color: "#ffffff" }] },
    { id: 3, emitters: [{ from: "below", rate: 12, life: 1, color: "#ffffff" }] },
  ] }),
  main: `${MAIN_LUA_STUB}
${LABELS_LUA}
local t, said = 0, false
local was_tick = on_tick
function on_tick(dt)
  was_tick(dt)
  t = t + dt
  if t >= 1.5 and not said then
    said = true
    print('at 1.5 pid 1 wears ' .. tostring(design.name_effect(1)) .. ', pid 2 wears ' .. tostring(design.name_effect(2)))
  end
end
`,
};

// Two sets of particles on one name, the first with an image the pack hasn't got: its bursts are
// refused, and the second still gets its share of the bursts.
PACKS.nfx_refused = {
  design: design({ name_effects: [{ id: 1, emitters: [
    { from: "above", rate: 12, life: 1, image: "assets/name-effects/missing.png" },
    { from: "below", rate: 12, life: 1, color: "#9feeff" },
  ] }] }),
  main: `${MAIN_LUA_STUB}
${LABELS_LUA}
`,
};

// The game mode's clock (runtime 1.12.0): oss-pack runs no game mode, so the pack's own Lua gives
// oss.game_clock(), the next value of GAME_CLOCKS every 0.25 s of ticks (from the first tick at 0),
// and each frame's texts print as `game "1:06" "66" "66" "left 1:06!"` when they change.
const GAME_TEXTS = ["{game.clock:clock}", "{game.clock}", "{game.clock:int}", "left {game.clock:clock}!"];
const GAME_CLOCKS = [
  "nil",                                           // none yet
  "{ seconds = 65.2, up = false, running = true }", // down: rounded up
  "{ seconds = 65.8, up = true, running = true }",  // up: rounded down
  "{ seconds = 0.4, up = false, running = false }", // stopped, down: 0:01 until it is out
  "{ seconds = 0, up = false, running = false }",   // out
  "{ seconds = -3, up = true, running = true }",    // below 0: 0
  "{ seconds = 1e12, up = true, running = true }",  // huge: held where %d prints it
  "{ seconds = math.huge, up = true }",            // not finite: none
  "{ seconds = 0/0, up = false }",                  // not a number: none
  "{ seconds = '12', up = false }",                 // a string: none
  "'12'",                                          // not a table: none
  "{ seconds = 599.5, running = true }",            // no `up`: counting down, rounded up
];
const gameSpy = `
function on_draw_hud(ui)
  local seen = {}
  local spy = setmetatable({ text = function(x, y, s, o)
    seen[#seen + 1] = string.format('%q', s)
    return ui.text(x, y, s, o)
  end }, { __index = ui })
  design.on_draw_hud(spy)
  local line = 'game ' .. table.concat(seen, ' ')
  if line ~= shown then shown = line; print(line) end
end
`;
const gameDesign = () => design({ elements: GAME_TEXTS.map((text, i) => ({ id: `g${i}`, kind: "text", layer: "hud", anchor: "top-left", x: 10, y: 20 + 20 * i, text })) });
PACKS.game_clock = {
  design: gameDesign(),
  main: `${MAIN_LUA_STUB}
local clocks = { ${GAME_CLOCKS.map((c) => `function() return ${c} end`).join(",\n  ")} }
local t, shown = 0, nil
oss.game_clock = function() return clocks[math.min(#clocks, math.floor(t / 0.25) + 1)]() end
local tick = on_tick
function on_tick(dt)
  tick(dt)
  t = t + dt
end
${gameSpy}`,
};
// A client that predates the game clock: no oss.game_clock at all.
PACKS.game_clock_none = {
  design: gameDesign(),
  main: `oss.game_clock = nil
${MAIN_LUA_STUB}
local shown = nil
${gameSpy}`,
};

// The smallest valid WAV: 1 sample of silence, 8 kHz mono 8-bit.
function silence() {
  const b = Buffer.alloc(45);
  b.write("RIFF", 0); b.writeUInt32LE(37, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(1, 40); b[44] = 128;
  return new Uint8Array(b);
}

await mkdir(out, { recursive: true });
const summary = {};
for (const [name, p] of Object.entries(PACKS)) {
  const files = p.files ?? designerFiles(p.design, runtime, p.main ?? null);
  if (p.main) files.push({ path: "scripts/main.lua", data: enc.encode(p.main) });
  if (p.editDesign) {
    // design.lua as written by hand: what the page writes, then changed as a person might.
    const f = files.find((x) => x.path === DESIGN_PATH);
    f.data = enc.encode(p.editDesign(new TextDecoder().decode(f.data)));
  }
  for (const s of p.sounds || []) files.push({ path: s, data: silence() });
  for (const [path, data] of Object.entries(p.images || {})) files.push({ path, data });
  const r = await buildPack({ meta: meta(name), files });
  if (!r.ok) { console.error(name, JSON.stringify(r.problems)); process.exit(1); }
  let zip = r.zip;
  if (p.look) {
    // The look's tables, written as the creator's Look tab writes them.
    const opened = await openPack(zip);
    zip = await packBytes(opened, { set: p.look });
  }
  await writeFile(join(out, `${name}.zip`), zip);
  summary[name] = files.length;
}
console.log(JSON.stringify(summary));
