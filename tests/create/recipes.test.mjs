// Recipes (recipes.js): the framework's helpers and the HUD timer's design data, checked against
// the creator's own rules (rules.js, design.js) and the client's image and panel rules. The runtime
// running this data is tests/create-e2e/test_recipe_runtime.py. Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { RECIPES, recipeById, HUD_TIMER, applyRecipe, partIds, freeId, ruleIds, stepsFor, pngBytes, digitFont,
  FONT_SIZE, timerProblems, timerStyles, lastSecondsParts, startOffset, clockText, TIMER_MOMENTS, timerSoundRoles, freeFile } from "../../static/create/recipes.js";
import { ruleProblems, parseMoment, MOMENTS } from "../../static/create/rules.js";
import { panelProblems, writeDesign, readDesign, withPack, DESIGN_FORMAT, RUNTIME_VERSION } from "../../static/create/design.js";
import { runtimeNeeded, ANCHORS } from "../../static/create/editor.js";
import { imageSize, gridFont } from "../../static/create/assets.js";
import { readWave } from "../../static/create/sounds.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

const blank = () => structuredClone(BLANK_DESIGN);
const answers = (change = {}) => {
  const a = HUD_TIMER.start(blank());
  return { ...a, ...change, sounds: { ...a.sounds, ...(change.sounds || {}) } };
};
const build = (a, design = blank(), opts) => HUD_TIMER.build(a, design, opts);
const byId = (parts, id) => parts.elements.find((e) => e.id === id);

// ---- the framework -------------------------------------------------------------------------------

test("the recipes are listed by id", () => {
  assert.deepEqual(RECIPES.map((r) => r.id), ["hud-timer", "streak-banner", "team-scoreboard", "kill-feed", "event-sounds", "ship-aura", "multi-kill"]);
  assert.equal(recipeById("hud-timer"), HUD_TIMER);
  assert.equal(recipeById("nope"), null);
});

test("a recipe's parts go where its last build's were, and nothing else in the design moves", () => {
  const design = { ...blank(),
    elements: [{ id: "a", kind: "text" }, { id: "old", kind: "text" }, { id: "b", kind: "text" }],
    counters: [{ id: "c1" }, { id: "oldc" }],
    rules: [{ id: "r1", when: "load", actions: [] }, { id: "r2", when: "load", actions: [] }, { id: "r3", when: "death", actions: [] }] };
  const before = { elements: ["old"], counters: ["oldc"], rules: ["r2"], files: [] };
  const parts = { elements: [{ id: "n1" }, { id: "n2" }], counters: [{ id: "nc" }], rules: [{ id: "r2", when: "kill", actions: [] }, { id: "r4", when: "goal", actions: [] }] };
  const out = applyRecipe(design, parts, before);
  assert.deepEqual(out.elements.map((e) => e.id), ["a", "n1", "n2", "b"]);
  assert.deepEqual(out.counters.map((c) => c.id), ["c1", "nc"]);
  assert.deepEqual(out.rules.map((r) => r.id + r.when), ["r1load", "r2kill", "r4goal", "r3death"]);
  assert.deepEqual(design.elements.map((e) => e.id), ["a", "old", "b"], "the design given isn't changed");
  parts.elements[0].id = "changed";
  assert.equal(out.elements[1].id, "n1", "the parts are copied in");
  // A first build (nothing before) goes at the end.
  assert.deepEqual(applyRecipe(design, parts).elements.map((e) => e.id), ["a", "old", "b", "changed", "n2"]);
});

test("ids: a stem when it's free or the recipe's own, else the next number", () => {
  assert.equal(freeId("timer", new Set()), "timer");
  assert.equal(freeId("timer", new Set(["timer"])), "timer-2");
  assert.equal(freeId("timer", new Set(["timer", "timer-2"])), "timer-3");
  assert.equal(freeId("timer", new Set(["timer"]), new Set(["timer"])), "timer");
  assert.equal(freeId("timer", new Set(["timer", "timer_2"]), new Set(["timer_2"]), "_"), "timer_2");
  assert.deepEqual(ruleIds({ rules: [{ id: "r1" }, { id: "r3" }] }, 3), ["r2", "r4", "r5"]);
  assert.deepEqual(ruleIds({ rules: [{ id: "r1" }, { id: "r7" }] }, 3, ["r7"]), ["r7", "r2", "r3"]);
  assert.deepEqual(ruleIds({ rules: [{ id: "r1" }] }, 1, ["r1", "r2"]), ["r1"]);
  // A rule of the recipe's that was deleted from the design keeps its id, once.
  assert.deepEqual(ruleIds({ rules: [{ id: "r1" }] }, 3, ["r2"]), ["r2", "r3", "r4"]);
  assert.deepEqual(partIds({ elements: [{ id: "e" }], counters: [], rules: [{ id: "r1" }], files: [{ path: "p" }] }),
    { elements: ["e"], counters: [], rules: ["r1"], files: ["p"] });
});

test("a PNG made here is one the creator and the client read, pixel for pixel", async () => {
  const pic = { width: 3, height: 2, data: new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 0, 10, 11, 12, 255, 13, 14, 15, 255, 16, 17, 18, 128]) };
  const bytes = await pngBytes(pic);
  assert.deepEqual(imageSize(bytes), { type: "png", width: 3, height: 2 });
  // IDAT: one filter byte (none) and the row's RGBA, row by row.
  const at = Buffer.from(bytes).indexOf("IDAT");
  const len = new DataView(bytes.buffer, bytes.byteOffset).getUint32(at - 4);
  const raw = inflateSync(Buffer.from(bytes.subarray(at + 4, at + 4 + len)));
  assert.deepEqual([...raw], [0, ...pic.data.slice(0, 12), 0, ...pic.data.slice(12)]);
  assert.equal(bytes[25], 6, "RGBA");
});

test("the digit fonts are grid fonts with 0-9 and a colon, light grey for the text's colour to tint", () => {
  for (const fmt of ["segment", "round", "square", "pixel", "dots"]) {
    const f = digitFont(fmt);
    assert.deepEqual([f.width, f.height], [FONT_SIZE.width, FONT_SIZE.height]);
    assert.ok(gridFont(f.width, f.height).ok);
    const cell = (ch) => {
      const i = ch.charCodeAt(0) - 32, cx = (i % 16) * 16, cy = Math.floor(i / 16) * 24;
      const px = [];
      for (let y = 0; y < 24; y++) for (let x = 0; x < 16; x++) px.push([...f.data.slice(((cy + y) * f.width + cx + x) * 4, ((cy + y) * f.width + cx + x) * 4 + 4)]);
      return px.filter((p) => p[3]);
    };
    for (const ch of "0123456789:") {
      const drawn = cell(ch);
      assert.ok(drawn.length > 8, `${fmt} ${ch}`);
      for (const [r, g, b] of drawn) {
        assert.ok(r === g && g === b, `${fmt} ${ch}: grey`);
        assert.ok(r > 0, `${fmt} ${ch}: never black, which is see-through`);
      }
    }
    assert.equal(cell("A").length, 0, "only what a clock needs");
    assert.notDeepEqual(cell("1"), cell("7"));
  }
  assert.throws(() => digitFont("comic"), /no number style/);
});

// ---- the HUD timer's answers ------------------------------------------------------------------------

test("the timer's steps skip the moments when it shows the arena's timer", () => {
  assert.deepEqual(stepsFor(HUD_TIMER, answers()).map((s) => s.id), ["count", "moments", "look", "place", "sounds", "try"]);
  assert.deepEqual(stepsFor(HUD_TIMER, answers({ count: "arena" })).map((s) => s.id), ["count", "look", "place", "sounds", "try"]);
  assert.deepEqual(stepsFor(HUD_TIMER, answers({ count: "game" })).map((s) => s.id), ["count", "look", "place", "sounds", "try"], "the game's clock too");
});

test("the timer starts discreet: a small box in the top left, counting down two minutes from the start", () => {
  const a = answers();
  assert.deepEqual([a.count, a.seconds, a.start.kind, a.shape, a.size, a.anchor], ["down", 120, "load", "box", "s", "top-left"]);
  assert.deepEqual(timerProblems(a), {});
});

test("what the timer's answers can't make, by step", () => {
  const p = (change) => timerProblems(answers(change));
  assert.match(p({ seconds: 0 }).count, /needs a time/);
  assert.match(p({ seconds: 6000 }).count, /0 to 5999/);
  assert.match(p({ seconds: 1.5 }).count, /whole seconds/);
  assert.deepEqual(p({ count: "up", seconds: 0, warn: false }), {}, "up for ever");
  assert.match(p({ count: "up", seconds: 0 }).look, /time to stop at/);
  assert.deepEqual(p({ count: "arena", seconds: -1, start: { kind: "key", key: "nope" } }), {}, "the arena's timer has no time or moments");
  assert.deepEqual(p({ count: "game", seconds: -1, start: { kind: "key", key: "nope" }, warnAt: 0 }), {}, "nor has the game's clock, or last seconds");
  assert.match(p({ count: "clock" }).count, /Pick what the timer counts/);
  assert.match(p({ count: undefined }).count, /Pick what the timer counts/);
  assert.match(p({ stop: { kind: "chat.arena", text: "  " } }).moments, /arena message for stop/);
  assert.match(p({ start: { kind: "key", key: "Q" } }).moments, /key for start/);
  assert.match(p({ start: { kind: "key", key: "F9" }, reset: { kind: "key", key: "F9" } }).moments, /key of its own/);
  assert.match(p({ color: "white" }).look, /#rrggbb/);
  assert.match(p({ shape: "titled", title: " " }).look, /title/);
  assert.match(p({ warnAt: 0 }).look, /1 to 60/);
  assert.deepEqual(p({ warnAt: 0, warn: false }), {});
  assert.match(p({ anchor: "middle" }).place, /Pick where/);
  assert.match(p({ sounds: { end: { kind: "tone", tone: "kazoo" } } }).sounds, /tone/);
  assert.match(p({ sounds: { end: { kind: "pack", path: "" } } }).sounds, /pack's sounds/);
  assert.match(p({ start: { kind: "chat.arena", text: "Round" }, stop: { kind: "chat.arena", text: " round " } }).moments, /messages apart/);
  // Rules wait for a message containing their text: "Round over" would start a clock waiting for "Round".
  assert.match(p({ start: { kind: "chat.arena", text: "Round" }, stop: { kind: "chat.arena", text: "Round over" } }).moments, /messages apart/);
  assert.match(p({ start: { kind: "chat.arena", text: "the round starts now" }, stop: { kind: "chat.arena", text: "round" } }).moments, /messages apart/);
  assert.deepEqual(p({ start: { kind: "chat.arena", text: "Round starts" }, stop: { kind: "chat.arena", text: "Round over" } }), {});
  // A sound the timer doesn't play (its row isn't shown) never holds a step.
  const unpicked = { tick: { kind: "pack", path: "" }, end: { kind: "pack", path: "" }, start: { kind: "tone", tone: "kazoo" } };
  assert.deepEqual(Object.keys(p({ warn: false, sounds: unpicked })), ["sounds"], "the start and end sounds still count");
  assert.deepEqual(p({ count: "up", seconds: 0, warn: false, sounds: { tick: unpicked.tick, end: unpicked.end } }), {});
  assert.deepEqual(p({ count: "arena", sounds: unpicked }), {});
  assert.deepEqual(p({ count: "game", sounds: unpicked }), {});
  // Each control's moment is one the When tab offers.
  const ids = new Set(MOMENTS.map((m) => m.id));
  for (const list of Object.values(TIMER_MOMENTS)) for (const m of list) if (m.id !== "none") assert.ok(ids.has(m.id), m.id);
});

test("the sounds a timer plays, as its Sounds step shows them", () => {
  assert.deepEqual(timerSoundRoles(answers()), ["start", "tick", "end"]);
  assert.deepEqual(timerSoundRoles(answers({ warn: false })), ["start", "end"]);
  assert.deepEqual(timerSoundRoles(answers({ count: "up", seconds: 0 })), ["start"], "no end, so no last seconds either");
  assert.deepEqual(timerSoundRoles(answers({ count: "up", seconds: 30 })), ["start", "tick", "end"]);
  assert.deepEqual(timerSoundRoles(answers({ count: "arena" })), []);
  assert.deepEqual(timerSoundRoles(answers({ count: "game" })), []);
});

test("the files a recipe makes keep clear of the pack's own, but take back the recipe's", async () => {
  assert.equal(freeFile("sounds", "timer-end", "wav", new Set()), "sounds/timer-end.wav");
  assert.equal(freeFile("sounds", "timer-end", "wav", new Set(["sounds/timer-end.wav"])), "sounds/timer-end-2.wav");
  assert.equal(freeFile("sounds", "timer-end", "wav", new Set(["sounds/timer-end.wav", "sounds/timer-end-2.wav"])), "sounds/timer-end-3.wav");
  assert.equal(freeFile("sounds", "timer-end", "wav", new Set(["sounds/timer-end.wav"]), new Set(["sounds/timer-end.wav"])), "sounds/timer-end.wav");
  const a = answers({ sounds: { end: { kind: "tone", tone: "alarm" } } });
  const paths = ["sounds/timer-end.wav", "assets/timer-digits-segment.png"];
  const parts = await build(a, blank(), { paths });
  assert.deepEqual(parts.files.map((x) => x.path), ["assets/timer-digits-segment-2.png", "sounds/timer-end-2.wav"]);
  assert.equal(byId(parts, "timer-text").opts.font, "assets/timer-digits-segment-2.png");
  assert.equal(parts.rules.find((r) => r.when === "counter.timer.end").actions[0].asset, "sounds/timer-end-2.wav");
  // Built again over itself, it keeps its own names.
  const again = await build(a, applyRecipe(blank(), parts), { paths: [...paths, ...parts.files.map((x) => x.path)], before: partIds(parts) });
  assert.deepEqual(again.files.map((x) => x.path), ["assets/timer-digits-segment-2.png", "sounds/timer-end-2.wav"]);
});

test("the number styles: the client's font, the five digit styles, then the pack's grid fonts", () => {
  const s = timerStyles(["assets/big.png"]);
  assert.deepEqual(s.map((x) => x.id), ["client", "digits:segment", "digits:round", "digits:square", "digits:pixel", "digits:dots", "font:assets/big.png"]);
  assert.equal(s.at(-1).label, "big.png");
});

// ---- the HUD timer's parts ------------------------------------------------------------------------------

test("the default timer: a panel group with a box and the clock, a counter, a rule, and its grid font", async () => {
  const parts = await build(answers());
  assert.deepEqual(parts.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
  const g = byId(parts, "timer");
  assert.deepEqual(g, { id: "timer", kind: "group", anchor: "top-left", x: 8, y: 8, panel: { w: 62, h: 26, name: "timer" } });
  assert.deepEqual(byId(parts, "timer-box"), { id: "timer-box", kind: "rect", parent: "timer", x: 0, y: 0, w: 62, h: 26,
    opts: { color: "#101820", fill: true, alpha: 0.6 } });
  const t = byId(parts, "timer-text");
  assert.equal(t.text, "{counter.timer:clock}");
  assert.deepEqual(t.opts, { color: "#ffffff", align: "center", scale: 0.75, font: "assets/timer-digits-segment.png" });
  // Centred: the line (24) is scaled about its middle, which sits at the box's middle.
  assert.equal(t.x, 31);
  assert.equal(t.y + 24 / 2, 13);
  assert.deepEqual(t.states, [{ test: { counter: "timer", below: 11 }, opts: { color: "#ff4040" } }]);
  assert.deepEqual(parts.counters, [{ id: "timer", from: 120, step: -1, every: 1, stop_at: 0 }]);
  assert.deepEqual(parts.rules, [{ id: "r1", when: "load", actions: [{ act: "reset", counter: "timer" }, { act: "start", counter: "timer" }] }]);
  assert.deepEqual(parts.files.map((f) => f.path), ["assets/timer-digits-segment.png"]);
  assert.deepEqual(imageSize(parts.files[0].data), { type: "png", ...FONT_SIZE });
  assert.deepEqual(parts.made.map((m) => m.what), [
    "The timer: layer group timer, with timer-box, timer-text",
    "The LCD segments digits, a grid font",
    "The counter timer, counting down from 2:00",
    "Rule r1: starts it",
  ]);
  assert.match(parts.made[0].where, /^Design tab, Layers, HUD\. Players move and resize it \(panel timer\); it starts at the top left\.$/);
  assert.equal(parts.made[2].where, "When tab, Counters");
});

test("every timer is design data the creator accepts and the runtime it names draws", async () => {
  const cases = [
    answers(),
    answers({ count: "up", seconds: 0, warn: false, shape: "plain", style: "client" }),
    answers({ count: "up", seconds: 90, shape: "titled", title: "ROUND", style: "digits:dots", anchor: "bottom-right", size: "l" }),
    answers({ count: "arena", anchor: "center" }),
    answers({ start: { kind: "chat.arena", text: "Round starts" }, stop: { kind: "death" }, reset: { kind: "key", key: "F11" },
      sounds: { start: { kind: "tone", tone: "ding" }, tick: { kind: "tone", tone: "blip" }, end: { kind: "pack", path: "sounds/mine.wav" } } }),
  ];
  for (const a of cases) {
    const parts = await build(a);
    const design = applyRecipe(blank(), parts);
    const paths = [...parts.files.map((f) => f.path), "sounds/mine.wav"];
    assert.deepEqual(ruleProblems(design, { sounds: paths.filter((p) => p.startsWith("sounds/")), paths }), [], JSON.stringify(a));
    assert.deepEqual(panelProblems(design), {});
    assert.ok(((v) => !v || v.localeCompare(RUNTIME_VERSION, "en", { numeric: true }) <= 0)(runtimeNeeded(design)), "it needs no runtime newer than the page's");
    const read = readDesign(writeDesign(withPack(design, "my.timer")));
    assert.ok(read.ok, read.message);
    assert.deepEqual(read.design, design, "it reads back as written");
    for (const r of design.rules) assert.ok(MOMENTS.some((m) => m.id === parseMoment(r.when).kind), r.when);
    for (const f of parts.files.filter((x) => x.path.endsWith(".wav"))) assert.ok(readWave(f.data).ok, f.path);
  }
});

test("the moments, sounds and warnings each control and step asks for", async () => {
  const parts = await build(answers({
    seconds: 30, warnAt: 5,
    start: { kind: "chat.arena", text: "  Round starts " }, stop: { kind: "key", key: "F10" }, reset: { kind: "arena_leave" },
    sounds: { start: { kind: "tone", tone: "ding" }, tick: { kind: "tone", tone: "blip" }, end: { kind: "pack", path: "sounds/mine.ogg" } },
  }));
  assert.deepEqual(parts.rules, [
    { id: "r1", when: "chat.arena", cond: { contains: "Round starts" }, actions: [{ act: "reset", counter: "timer" }, { act: "start", counter: "timer" },
      { act: "sound", asset: "sounds/timer-start.wav", volume: 0.8 }] },
    { id: "r2", when: "key.F10", actions: [{ act: "stop", counter: "timer" }] },
    { id: "r3", when: "arena_leave", actions: [{ act: "reset", counter: "timer" }] },
    { id: "r4", when: "every.1", cond: { counter: "timer", running: true, below: 6, above: 0 }, actions: [{ act: "sound", asset: "sounds/timer-tick.wav", volume: 0.6 }] },
    { id: "r5", when: "counter.timer.end", actions: [{ act: "sound", asset: "sounds/mine.ogg", volume: 0.9 }] },
  ]);
  assert.deepEqual(parts.files.map((f) => f.path), ["assets/timer-digits-segment.png", "sounds/timer-start.wav", "sounds/timer-tick.wav"]);
  assert.deepEqual(parts.made.slice(-5).map((m) => m.what), ["Rule r1: starts it", "Rule r2: stops it", "Rule r3: puts it back",
    "Rule r4: ticks in the last seconds", "Rule r5: plays the end sound"]);
  // No warning: no state and no tick, though a tick sound was picked.
  const quiet = await build(answers({ warn: false, sounds: { tick: { kind: "tone", tone: "blip" } } }));
  assert.equal(byId(quiet, "timer-text").states, undefined);
  assert.ok(!quiet.rules.some((r) => r.when === "every.1"));
  assert.ok(!quiet.files.some((f) => f.path.includes("tick")));
  // Up for ever: no stop value, so no warning and no end sound.
  const ever = await build(answers({ count: "up", seconds: 0, warn: false, sounds: { end: { kind: "tone", tone: "alarm" } } }));
  assert.deepEqual(ever.counters, [{ id: "timer", from: 0, step: 1, every: 1 }]);
  assert.deepEqual(ever.rules.map((r) => r.when), ["load"]);
  // Even asked directly, a timer counting up for ever has no last seconds to warn of.
  const endless = await build(answers({ count: "up", seconds: 0, warn: true }));
  assert.equal(byId(endless, "timer-text").states, undefined);
  assert.ok(!endless.rules.some((r) => r.when === "every.1"));
  // Up to 1:30, red for its last 10 seconds.
  const up = await build(answers({ count: "up", seconds: 90 }));
  assert.deepEqual(up.counters, [{ id: "timer", from: 0, step: 1, every: 1, stop_at: 90 }]);
  assert.deepEqual(byId(up, "timer-text").states[0].test, { counter: "timer", above: 79 });
  assert.equal(up.made[2].what, "The counter timer, counting up to 1:30");
  // The arena's timer: its token, and no counter or rules.
  const arena = await build(answers({ count: "arena", sounds: { start: { kind: "tone", tone: "ding" } } }));
  assert.equal(byId(arena, "timer-text").text, "{scores.timer:clock}");
  assert.equal(byId(arena, "timer-text").states, undefined);
  assert.deepEqual([arena.counters, arena.rules], [[], []]);
  assert.ok(!arena.files.some((f) => f.path.startsWith("sounds/")));
  // The game's clock: its token, no counter, rules, warning or sounds, and the runtime that reads it.
  const game = await build(answers({ count: "game", warn: true, sounds: { start: { kind: "tone", tone: "ding" }, end: { kind: "tone", tone: "alarm" } } }));
  assert.equal(byId(game, "timer-text").text, "{game.clock:clock}");
  assert.equal(byId(game, "timer-text").states, undefined);
  assert.deepEqual([game.counters, game.rules], [[], []]);
  assert.ok(!game.files.some((f) => f.path.startsWith("sounds/")));
  assert.equal(byId(game, "timer").panel.w, byId(arena, "timer").panel.w, "as wide as the arena's timer");
  assert.equal(runtimeNeeded(applyRecipe(BLANK_DESIGN, game)), "1.12.0");
  assert.notEqual(runtimeNeeded(applyRecipe(BLANK_DESIGN, arena)), "1.12.0");
});

test("shapes, sizes and number styles size the box to the longest time it shows", async () => {
  const plain = await build(answers({ shape: "plain", style: "client" }));
  assert.deepEqual(plain.elements.map((e) => e.id), ["timer", "timer-text"]);
  const pt = byId(plain, "timer-text");
  assert.deepEqual(pt.outline, { color: "#000000", width: 1 });
  assert.deepEqual(pt.opts, { color: "#ffffff", align: "center", scale: 1.25 });
  // Its padding (2 a side) and a scaled unit of outline a side.
  assert.equal(byId(plain, "timer").panel.w, Math.ceil(4 * 8 * 1.25 + 4 + 2 * 2));
  assert.deepEqual(plain.files, [], "the client's font needs no file");
  // Ten minutes and more take five characters; up for ever allows 59:59. In a box at Small the
  // client's font has 18 of the 26 units: scale 1, in quarter steps.
  assert.equal(byId(await build(answers({ seconds: 600, style: "client" })), "timer").panel.w, 5 * 8 + 8 + 6);
  assert.equal(byId(await build(answers({ count: "up", seconds: 0, warn: false, style: "client" })), "timer").panel.w, 5 * 8 + 8 + 6);
  assert.equal(byId(await build(answers({ seconds: 599, style: "client" })), "timer").panel.w, 4 * 8 + 8 + 6);
  // Titled: the title over the clock, both centred, the box taller by the title's room.
  const titled = await build(answers({ shape: "titled", title: " Round time ", size: "m", style: "digits:pixel" }));
  const tt = byId(titled, "timer-title");
  assert.deepEqual([tt.text, tt.opts.scale, tt.opts.align], ["Round time", 0.5, "center"]);
  assert.equal(byId(titled, "timer").panel.h, 32 + 13);
  assert.equal(tt.y + 8, 4 + 13 / 2, "the title's middle is its room's");
  assert.equal(byId(titled, "timer-text").y + 12, 13 + 4 + 12, "the clock's middle is its room's");
  assert.equal(byId(titled, "timer-text").opts.scale, 1);
  // A pack's own grid font: its cells set the line and the advance.
  const own = await build(answers({ style: "font:assets/big.png", size: "l" }), blank(), { fonts: { "assets/big.png": { width: 128, height: 96 } } });
  const ot = byId(own, "timer-text");
  assert.deepEqual([ot.opts.font, ot.opts.scale], ["assets/big.png", 2.25]);
  assert.equal(byId(own, "timer").panel.w, Math.ceil(4 * 8 * 2.25 + 14));
  assert.deepEqual(own.files, [], "the pack's font is already in the pack");
});

test("the anchor's share of the line keeps the clock centred from any corner", async () => {
  for (const [anchor, style, size] of [...ANCHORS.map((x) => [x, "digits:segment", "s"]), ...ANCHORS.map((x) => [x, "client", "l"])]) {
    const parts = await build(answers({ anchor, style, size }));
    const g = byId(parts, "timer"), t = byId(parts, "timer-text"), box = byId(parts, "timer-box");
    const fy = anchor.startsWith("top") ? 0 : anchor.startsWith("bottom") ? 1 : 0.5;
    const fx = anchor.endsWith("left") ? 0 : anchor.endsWith("right") ? 1 : 0.5;
    // The box fills the panel from the anchor's point; the clock's line middle is the panel's.
    assert.deepEqual([box.x, box.y, box.w, box.h], [0, 0, g.panel.w, g.panel.h]);
    // The client's font: a 16-unit line whatever the scale (the runtime's own measure), scaled
    // about its middle like any text.
    const lh = style === "client" ? 16 : 24 * t.opts.scale, line = style === "client" ? 16 : 24;
    const panelTop = -fy * g.panel.h, lineTop = t.y - fy * lh;
    assert.equal(lineTop + line / 2, panelTop + g.panel.h / 2, `${anchor} ${style}`);
    assert.equal(t.x, -fx * g.panel.w + g.panel.w / 2, anchor);
    assert.deepEqual([g.x, g.y], startOffset(anchor));
  }
  assert.deepEqual(startOffset("top-left"), [8, 8]);
  assert.deepEqual(startOffset("bottom-right"), [-8, -8]);
  assert.deepEqual(startOffset("top"), [0, 8]);
  assert.deepEqual(startOffset("center"), [0, 0]);
});

test("a timer beside a design's own parts takes ids, a panel name and rules of its own", async () => {
  const design = { ...blank(),
    elements: [{ id: "timer", kind: "text", layer: "hud" }, { id: "clock", kind: "group", layer: "hud", panel: { w: 40, h: 20, name: "timer_2" } }],
    counters: [{ id: "timer" }], rules: [{ id: "r1", when: "death", actions: [] }] };
  const parts = await build(answers(), design);
  // "timer" is an element and "timer_2" another group's panel name: the group is timer_3.
  assert.deepEqual(parts.elements.map((e) => e.id), ["timer_3", "timer_3-box", "timer_3-text"]);
  assert.equal(byId(parts, "timer_3").panel.name, "timer_3");
  // Its counter takes the group's id, free among counters.
  assert.deepEqual(parts.counters.map((c) => c.id), ["timer_3"]);
  assert.equal(byId(parts, "timer_3-text").text, "{counter.timer_3:clock}");
  assert.deepEqual(parts.rules.map((r) => r.id), ["r2"]);
  assert.equal(parts.files[0].path, "assets/timer-3-digits-segment.png");
  const merged = applyRecipe(design, parts);
  assert.deepEqual(panelProblems(merged), {});
  // Built again over itself, it takes the same ids back.
  const again = await build(answers({ shape: "titled" }), merged, { before: partIds(parts) });
  assert.deepEqual(again.elements.map((e) => e.id), ["timer_3", "timer_3-box", "timer_3-title", "timer_3-text"]);
  assert.deepEqual(again.counters.map((c) => c.id), ["timer_3"]);
  assert.deepEqual(again.rules.map((r) => r.id), ["r2"]);
  const twice = applyRecipe(merged, again, partIds(parts));
  assert.deepEqual(twice.elements.map((e) => e.id), ["timer", "clock", "timer_3", "timer_3-box", "timer_3-title", "timer_3-text"]);
  assert.deepEqual(twice.rules.map((r) => r.id), ["r1", "r2"]);
});

test("a counter of the group's name already in the design: the timer's counter takes the next", async () => {
  const parts = await build(answers(), { ...blank(), counters: [{ id: "timer" }] });
  assert.equal(parts.elements[0].id, "timer");
  assert.deepEqual(parts.counters.map((c) => c.id), ["timer_2"]);
  assert.equal(byId(parts, "timer-text").text, "{counter.timer_2:clock}");
  assert.deepEqual(parts.rules[0].actions.map((a) => a.counter), ["timer_2", "timer_2"]);
});

test("jumping to the last seconds starts the counter just before the warning, at once", async () => {
  const down = await build(answers({ start: { kind: "key", key: "F9" } }));
  const last = lastSecondsParts(down, answers({ start: { kind: "key", key: "F9" } }));
  assert.equal(last.counters[0].from, 13);
  assert.deepEqual(last.rules[0].when, "load");
  assert.equal(down.counters[0].from, 120, "the parts given aren't changed");
  assert.equal(down.rules[0].when, "key.F9");
  const chat = await build(answers({ start: { kind: "chat.arena", text: "go" }, seconds: 8 }));
  const lc = lastSecondsParts(chat, answers({ seconds: 8 }));
  assert.equal(lc.counters[0].from, 8, "never more than it counts from");
  assert.equal(lc.rules[0].cond, undefined);
  const up = await build(answers({ count: "up", seconds: 60 }));
  assert.equal(lastSecondsParts(up, answers({ count: "up", seconds: 60 })).counters[0].from, 47);
  assert.equal(lastSecondsParts(up, answers({ count: "up", seconds: 60, warn: false })), null);
  assert.equal(lastSecondsParts(await build(answers({ count: "arena" })), answers({ count: "arena" })), null);
  const ever = await build(answers({ count: "up", seconds: 0, warn: false }));
  assert.equal(lastSecondsParts(ever, answers({ count: "up", seconds: 0 })), null);
});

test("clock text as the runtime's clock format writes it", () => {
  assert.deepEqual([0, 9, 60, 125, 5999].map(clockText), ["0:00", "0:09", "1:00", "2:05", "99:59"]);
});

test("the design format the parts are written in is the one design.js writes", () => {
  assert.equal(BLANK_DESIGN.format, DESIGN_FORMAT);
});
