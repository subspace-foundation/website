// A recipe's steps in the editor (recipe-page.js) on a small DOM stand-in (dom.mjs): each answer
// rebuilds the recipe's parts in the design, Back and Next walk the steps, a problem holds Next,
// files the recipe made come and go with its answers, Try makes moments happen on the stage, and
// Finish ends with the Made list. Run with: node --test tests/create/

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { page, installDocument, tick, El } from "./dom.mjs";
import { createRecipePanel } from "../../static/create/recipe-page.js";
import { HUD_TIMER, STREAK_BANNER, TEAM_SCOREBOARD, KILL_FEED, EVENT_SOUNDS, SHIP_AURA, MULTI_KILL } from "../../static/create/recipes.js";
import { Editor } from "../../static/create/editor.js";
import { BLANK_DESIGN } from "../../static/create/open.js";
import { PANEL_FIELD } from "../../static/create/help.js";

let undo = () => {};
after(() => undo());

// What a browser element has and dom.mjs's doesn't, for this file only (each test file runs
// alone): a style object, focus, and querySelectorAll for the simple selectors the panel uses
// ("tag", ".class", "tag.class", comma lists).
Object.defineProperty(El.prototype, "style", { configurable: true, get() { return (this._style ??= {}); } });
const matches = (e, sel) => sel.split(",").map((x) => x.trim()).some((x) => {
  const [tag, cls] = x.split(".");
  return (!tag || e.tagName === tag.toUpperCase()) && (!cls || e.className.split(" ").includes(cls));
});
El.prototype.querySelectorAll = function (sel) { return this.all().filter((e) => matches(e, sel)); };
El.prototype.querySelector = function (sel) { return this.querySelectorAll(sel)[0] ?? null; };
El.prototype.focus = function () { if (!this.disabled) globalThis.document.activeElement = this; };

/** A recipe's panel (the HUD timer's unless `recipe` says) on a fresh design, with everything the editor page gives it recorded. */
function panel({ recipe = HUD_TIMER, canFire = () => true, sounds = [], fonts = [], addSounds = async () => [], design = BLANK_DESIGN, packFonts = false,
  files: had = {}, alive = () => true, packOpen = () => true, paths = null } = {}) {
  undo();
  const { el, body, $ } = page(["e-recipe"]);
  undo = installDocument(body);
  const ed = new Editor(structuredClone({ ...design }));
  const log = { put: [], dropped: [], fired: [], restarts: 0, tried: [], done: null, added: [] };
  const files = new Map(Object.entries(had));
  const p = createRecipePanel({
    el, host: $("e-recipe"), recipe, ed: () => ed,
    putFiles: (list) => { for (const f of list) files.set(f.path, f.data); log.put.push(list.map((f) => f.path)); },
    dropFiles: (paths) => { for (const x of paths) files.delete(x); log.dropped.push(paths); },
    // packFonts: the pack's grid fonts are what it holds now, the recipe's own font among them.
    fonts: () => (packFonts ? [...files.keys()].filter((x) => x.endsWith(".png")).map((path) => ({ path, width: 256, height: 144 })) : fonts),
    fileBytes: (path) => files.get(path), paths: paths ?? (() => [...files.keys()]), sounds: () => sounds, alive: () => alive(), packOpen: () => packOpen(),
    addSounds: async (list) => { log.added.push(list); return addSounds(list); },
    canFire, fire: (plan) => log.fired.push(plan), restart: () => { log.restarts++; },
    tryDesign: (d) => log.tried.push(d), onDone: (made, parts) => { log.done = { made, parts }; },
  });
  const host = $("e-recipe");
  const button = (text) => host.all().find((x) => x.tagName === "BUTTON" && x.textContent.trim() === text) ?? null;
  const labelled = (label) => host.labelled(label);
  const settle = async () => { await tick(); await p.settled(); await tick(); };
  const title = () => host.all().find((x) => x.tagName === "H2")?.textContent;
  const msg = () => host.all().find((x) => x.tagName === "P" && x.className.startsWith("c2-msg"))?.textContent ?? "";
  const pick = async (label, value) => { const s = labelled(label); s.value = value; await s.fire("change"); await settle(); };
  // A number input's `type` is "number", which hides El's type(): set its value and fire input.
  const enter = async (label, value) => { const i = labelled(label); i.value = value; await i.fire("input"); await settle(); };
  return { p, ed, log, files, host, button, labelled, settle, title, msg, pick, enter, body };
}

test("the first answers make the timer at once, and Next walks the steps", async () => {
  const t = panel();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
  assert.deepEqual(t.ed.design.counters.map((c) => c.id), ["timer"]);
  assert.deepEqual(t.log.put, [["assets/timer-digits-segment.png"]]);
  assert.equal(t.title(), "1. What it counts");
  assert.ok(t.button("Back").disabled);
  const titles = [];
  for (let i = 0; i < 5; i++) { await t.button("Next").click(); titles.push(t.title()); }
  assert.deepEqual(titles, ["2. Start, stop and reset", "3. How it looks", "4. Where it starts", "5. Sounds", "6. Try it"]);
  assert.ok(t.button("Finish"));
  await t.button("Back").click();
  assert.equal(t.title(), "5. Sounds");
});

test("an answer changes the parts in place, one undo step for the recipe's changes", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click(); // How it looks
  await t.button("Box with a title").click();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-title", "timer-text"]);
  await t.labelled("Title").type("ROUND");
  await t.settle();
  assert.equal(t.ed.element("timer-title").text, "ROUND");
  await t.button("Just the numbers").click();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-text"]);
  // The recipe's changes merge into one undo step: Undo goes back to the blank design.
  t.ed.undo();
  assert.deepEqual(t.ed.design.elements, []);
});

test("with a problem, Back to the editor says what it keeps: the last timer, or the timer as changed by hand", async () => {
  const t = panel();
  await t.settle();
  await t.enter("Minutes", "0");
  await t.enter("Seconds", "0");
  assert.match(t.msg(), /Back to the editor now keeps the last build that worked, without these answers\.$/);
  await t.enter("Seconds", "45");
  assert.equal(t.msg(), "");
  // Changed by hand: it's the author's version that stays.
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer").x = 40; });
  await t.settle();
  await t.enter("Seconds", "0");
  assert.match(t.msg(), /Back to the editor now keeps the build as it is, your changes included, without these answers\.$/);
  await t.button("Back to the editor").click();
  await t.settle();
  assert.equal(t.ed.element("timer").x, 40);
  assert.equal(t.ed.design.counters[0].from, 45);
});

test("after Undo to an older timer changed by hand, a problem claims no last build", async () => {
  const t = panel();
  await t.settle();
  t.ed.change((d) => { d.name = "split"; }); // an edit of the author's: the next answer is a step of its own
  await t.enter("Minutes", "1");
  assert.equal(t.ed.design.counters[0].from, 60);
  t.ed.undo();
  await t.settle();
  assert.equal(t.ed.design.counters[0].from, 120, "the older timer");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer").x = 40; });
  await t.settle();
  await t.enter("Minutes", "0"); // 0:00, a problem in one answer
  assert.match(t.msg(), /needs a time to count down from/);
  assert.doesNotMatch(t.msg(), /Back to the editor now keeps/);
});

test("a problem in the step holds Next and says why; fixing it lets the timer change again", async () => {
  const t = panel();
  await t.settle();
  await t.enter("Minutes", "0");
  await t.enter("Seconds", "0");
  assert.match(t.msg(), /needs a time to count down from/);
  assert.ok(t.button("Next").disabled);
  assert.equal(t.ed.design.counters[0].from, 120, "the last good timer stays");
  await t.enter("Seconds", "45");
  assert.equal(t.msg(), "");
  assert.ok(!t.button("Next").disabled);
  assert.equal(t.ed.design.counters[0].from, 45);
});

test("the arena's timer skips the moments, and its sounds step says why there are none", async () => {
  const t = panel();
  await t.settle();
  await t.button("The arena's timer").click();
  await t.settle();
  assert.deepEqual(t.ed.design.counters, []);
  assert.deepEqual(t.ed.design.rules, []);
  await t.button("Next").click();
  assert.equal(t.title(), "2. How it looks");
  await t.button("Next").click();
  await t.button("Next").click();
  assert.equal(t.title(), "4. Sounds");
  assert.match(t.host.textContent, /no moments to play sounds at/);
});

test("the game's clock: no moments, time or sounds; its notes; a second build and Undo", async () => {
  const t = panel();
  await t.settle();
  await t.button("The game's clock").click();
  await t.settle();
  assert.equal(t.labelled("Minutes"), null, "no time to set");
  assert.match(t.host.textContent, /counts as the game mode's own HUD does/);
  assert.match(t.host.textContent, /shows -:-- while there's none/);
  const text = () => t.ed.design.elements.find((e) => e.id === "timer-text").text;
  assert.equal(text(), "{game.clock:clock}");
  assert.deepEqual([t.ed.design.counters, t.ed.design.rules], [[], []]);
  assert.equal(t.ed.design.runtime, "1.12.0", "the design moves to the runtime that reads the clock");
  assert.equal(t.ed.past.length, 1);
  // The arena's timer now points at the game's clock for a round's time.
  await t.button("The arena's timer").click();
  await t.settle();
  assert.equal(text(), "{scores.timer:clock}");
  assert.match(t.host.textContent, /pick The game's clock/);
  assert.doesNotMatch(t.host.textContent, /comes when the client lets packs read it/);
  await t.button("The game's clock").click();
  await t.settle();
  assert.equal(t.ed.past.length, 1, "the answers join one step");
  await t.button("Next").click();
  assert.equal(t.title(), "2. How it looks");
  assert.equal(t.labelled("Warn in the last seconds"), null, "no last seconds");
  await t.button("Box with a title").click();
  await t.settle();
  assert.ok(t.ed.design.elements.some((e) => e.id === "timer-title"), "a second build");
  assert.equal(text(), "{game.clock:clock}");
  await t.button("Next").click();
  await t.button("Next").click();
  assert.equal(t.title(), "4. Sounds");
  assert.match(t.host.textContent, /The game's clock starts and stops on its own/);
  await t.button("Next").click();
  assert.match(t.host.textContent, /The stage runs no game mode, so the timer shows -:-- here/);
  t.ed.undo();
  await t.settle();
  assert.deepEqual(t.ed.design.elements, [], "Undo takes the timer back");
});

test("the moments: a control's arena text and key are asked for only when it needs them", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  assert.equal(t.labelled("Stop: the arena message contains"), null);
  await t.pick("Stop", "chat.arena");
  assert.match(t.msg(), /arena message for stop/);
  await t.labelled("Stop: the arena message contains").type("Round over");
  await t.settle();
  await t.pick("Reset", "key");
  await t.pick("Reset: the key", "F12");
  assert.deepEqual(t.ed.design.rules.map((r) => [r.when, r.cond?.contains]), [["load", undefined], ["chat.arena", "Round over"], ["key.F12", undefined]]);
});

test("a number style the recipe made goes when another is picked, and the pack's own fonts are offered", async () => {
  const t = panel({ fonts: [{ path: "assets/big.png", width: 128, height: 96 }] });
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  const styles = t.host.all().filter((x) => x.className === "c2-rstyle").map((b) => b.textContent);
  assert.deepEqual(styles, ["1:23The client's font", "LCD segments", "Round", "Square", "Pixel", "Dot matrix", "big.png"]);
  await t.host.all().find((x) => x.className === "c2-rstyle" && x.textContent === "Round").click();
  await t.settle();
  assert.equal(t.ed.element("timer-text").opts.font, "assets/timer-digits-round.png");
  assert.deepEqual(t.log.dropped, [["assets/timer-digits-segment.png"]]);
  await t.host.all().find((x) => x.className === "c2-rstyle" && x.textContent === "big.png").click();
  await t.settle();
  assert.equal(t.ed.element("timer-text").opts.font, "assets/big.png");
  assert.equal(t.ed.element("timer-text").opts.scale, 1, "its 8 × 16 cells: a 16 line in the box's 18 units");
  assert.deepEqual(t.log.dropped.at(-1), ["assets/timer-digits-round.png"]);
  assert.ok(!t.files.has("assets/timer-digits-round.png"));
});

test("the number styles leave out the font this recipe made: it's one of the digit styles", async () => {
  const t = panel({ packFonts: true });
  await t.settle();
  assert.ok(t.files.has("assets/timer-digits-segment.png"));
  await t.button("Next").click();
  await t.button("Next").click();
  const styles = t.host.all().filter((x) => x.className === "c2-rstyle").map((b) => b.textContent);
  assert.equal(styles.length, 6);
  assert.ok(!styles.includes("timer-digits-segment.png"));
});

test("the client's font sample takes the timer's colour by style property, never a style attribute", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  const sample = () => t.host.all().find((x) => x.className === "c2-rclient");
  assert.equal(sample().style.color, "#ffffff");
  assert.equal(sample().getAttribute("style"), null, "the site's CSP refuses style attributes");
  const colour = t.labelled("Numbers");
  colour.value = "#00ff80";
  await colour.fire("input");
  await t.settle();
  await t.button("Next").click();
  await t.button("Back").click();
  assert.equal(sample().style.color, "#00ff80");
  for (const x of t.host.all()) assert.equal(x.getAttribute("style"), null, x.tagName);
});

test("sounds: a tone becomes a pack sound the rules play; a file of your own is added and picked", async () => {
  const t = panel({ addSounds: async () => ["sounds/mine.wav"] });
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  assert.equal(t.title(), "5. Sounds");
  await t.pick("Each of the last seconds", "tone");
  const tone = t.labelled("Each of the last seconds: the tone");
  assert.equal(tone.children.find((o) => o.selected)?.value, "blip", "a blip a second, to start with");
  assert.ok(t.files.has("sounds/timer-tick.wav"));
  assert.ok(t.ed.design.rules.some((r) => r.when === "every.1" && r.actions[0].asset === "sounds/timer-tick.wav"));
  // A file of your own: the picker opens the file input, whose file the editor adds.
  const input = t.labelled("When it ends: your own sound");
  let opened = false;
  input.click = () => { opened = true; };
  await t.pick("When it ends", "own");
  assert.ok(opened);
  input.files = [{ name: "mine.wav" }];
  await input.fire("change");
  await t.settle();
  assert.equal(t.log.added.length, 1);
  assert.deepEqual(t.ed.design.rules.find((r) => r.when === "counter.timer.end").actions, [{ act: "sound", asset: "sounds/mine.wav", volume: 0.9 }]);
  // Back to none: the tone the recipe made goes.
  await t.pick("Each of the last seconds", "none");
  assert.ok(!t.files.has("sounds/timer-tick.wav"));
});

test("a sound of the author's own under the name a tone would take is never written over or dropped", async () => {
  const mine = new Uint8Array([1, 2, 3]);
  const t = panel({ addSounds: async () => { t.files.set("sounds/timer-end.wav", mine); return ["sounds/timer-end.wav"]; } });
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  const input = t.labelled("When it ends: your own sound");
  input.click = () => {};
  await t.pick("When it ends", "own");
  assert.equal(t.labelled("When it ends").value, "none", "until a file is picked, the row shows the answer as it is");
  input.files = [{ name: "timer-end.wav" }];
  await input.fire("change");
  await t.settle();
  await t.pick("When it ends", "tone");
  assert.equal(t.files.get("sounds/timer-end.wav"), mine, "the author's file is as it was");
  assert.ok(t.files.has("sounds/timer-end-2.wav"));
  assert.equal(t.ed.design.rules.find((r) => r.when === "counter.timer.end").actions[0].asset, "sounds/timer-end-2.wav");
  await t.pick("When it ends", "none");
  assert.equal(t.files.get("sounds/timer-end.wav"), mine, "and stays when the recipe stops using it");
  assert.ok(!t.files.has("sounds/timer-end-2.wav"), "the tone the recipe made goes");
});

test("a pack file of the recipe's names left from before is kept: the recipe makes its own beside it", async () => {
  const old = new Uint8Array([9, 9]);
  const t = panel({ files: { "assets/timer-digits-segment.png": old } });
  await t.settle();
  assert.equal(t.ed.element("timer-text").opts.font, "assets/timer-digits-segment-2.png");
  await t.button("Next").click();
  await t.button("Next").click();
  await t.host.all().find((x) => x.className === "c2-rstyle" && x.textContent === "Round").click();
  await t.settle();
  assert.equal(t.files.get("assets/timer-digits-segment.png"), old);
  assert.ok(!t.files.has("assets/timer-digits-segment-2.png"));
});

test("a sound row that isn't shown holds nothing: Next and the rebuilds go on", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("Each of the last seconds", "pack");
  assert.match(t.msg(), /pack's sounds/);
  assert.ok(t.button("Next").disabled);
  // The warning off hides the tick row, and its answer with it.
  await t.button("Back").click();
  await t.button("Back").click();
  const warn = t.labelled("Warn in the last seconds");
  warn.checked = false;
  await warn.fire("change");
  await t.settle();
  assert.equal(t.msg(), "");
  assert.equal(t.ed.element("timer-text").states, undefined, "the rebuild ran");
  await t.button("Next").click();
  await t.button("Next").click();
  assert.equal(t.title(), "5. Sounds");
  assert.equal(t.labelled("Each of the last seconds"), null);
  assert.ok(!t.button("Next").disabled);
});

test("parts changed by hand are the author's: the recipe neither takes their place nor their ids", async () => {
  const t = panel();
  await t.settle();
  assert.deepEqual(t.ed.design.rules.map((r) => r.id), ["r1"]);
  // The recipe's rule deleted in the When tab, and a rule of the author's given its id.
  t.ed.removeRule(0);
  t.ed.addRule({ id: "r1", when: "death", actions: [] });
  // The recipe's box changed by hand.
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Next").click();
  await t.pick("Stop", "death");
  const rules = t.ed.design.rules.map((r) => `${r.id}:${r.when}`);
  assert.ok(rules.includes("r1:death"), "the author's rule stays");
  assert.deepEqual(rules.filter((r) => r !== "r1:death").map((r) => r.split(":")[1]), ["load", "death"], "the recipe's rules take ids of their own");
  assert.equal(new Set(t.ed.design.rules.map((r) => r.id)).size, t.ed.design.rules.length);
  // The timer changed by hand is the author's now, with its counter: the recipe makes a new one.
  assert.equal(t.ed.element("timer-box").opts.alpha, 1);
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text", "timer_2", "timer_2-box", "timer_2-text"]);
  assert.deepEqual(t.ed.design.counters.map((c) => c.id), ["timer", "timer_2"]);
  assert.equal(t.ed.element("timer-text").text, "{counter.timer:clock}", "the author's timer still has its counter");
  assert.match(t.host.textContent, /timer was changed by hand, so it's yours now/);
  // From then on the new timer is the recipe's: another answer changes it in place.
  await t.pick("Stop", "none");
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text", "timer_2", "timer_2-box", "timer_2-text"]);
});

test("a file of the recipe's replaced by the author's makes the timer theirs too", async () => {
  const t = panel();
  await t.settle();
  const theirs = new Uint8Array([7, 7, 7]);
  t.files.set("assets/timer-digits-segment.png", theirs);
  await t.button("Next").click();
  await t.button("Next").click();
  await t.host.all().find((x) => x.className === "c2-rstyle" && x.textContent === "Round").click();
  await t.settle();
  assert.equal(t.files.get("assets/timer-digits-segment.png"), theirs);
  assert.ok(t.ed.element("timer_2"));
  assert.equal(t.ed.element("timer-text").opts.font, "assets/timer-digits-segment.png", "their timer keeps their font");
});

test("a file of the recipe's replaced after one of its parts was deleted makes the timer the author's", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.pick("Stop", "death");
  t.ed.removeRule(t.ed.design.rules.findIndex((r) => r.when === "load"));
  const theirs = new Uint8Array([5, 5]);
  t.files.set("assets/timer-digits-segment.png", theirs);
  await t.pick("Reset", "death");
  assert.match(t.host.textContent, /timer was changed by hand/);
  assert.equal(t.files.get("assets/timer-digits-segment.png"), theirs);
});

test("a file of the recipe's the author replaced is never written over, whatever the design does", async () => {
  const t = panel();
  await t.settle();
  const theirs = new Uint8Array([9, 9]);
  t.files.set("assets/timer-digits-segment.png", theirs);
  t.ed.select("timer");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 0.5; });
  t.ed.undo();
  assert.equal(t.files.get("assets/timer-digits-segment.png"), theirs);
});

test("Finish puts back a part of the recipe's deleted by hand", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.pick("Stop", "death");
  t.ed.removeRule(t.ed.design.rules.findIndex((r) => r.when === "load"));
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.ed.design.rules.filter((r) => r.when === "load").length, 1);
});

test("a part of the recipe's deleted by hand is made again by the next answer", async () => {
  const t = panel();
  await t.settle();
  t.ed.change((d) => { d.elements = d.elements.filter((e) => e.id !== "timer-box"); });
  t.ed.removeRule(0);
  await t.button("Next").click();
  await t.pick("Stop", "death");
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"], "back in its place");
  assert.deepEqual(t.ed.design.counters.map((c) => c.id), ["timer"]);
  assert.deepEqual(t.ed.design.rules.map((r) => r.when), ["load", "death"]);
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
});

test("Finish after jumping to the last seconds puts the timer as designed back on the stage", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  await t.button("Jump to the last seconds").click();
  assert.equal(t.log.restarts, 0);
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "Made");
  assert.equal(t.log.restarts, 1);
});

test("Finish after an Undo makes the timer again: the Made list names what's in the design", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  t.ed.undo();
  assert.deepEqual(t.ed.design.elements, []);
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "Made");
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
  assert.deepEqual(t.ed.design.rules.map((r) => r.id), ["r1"]);
});

test("a build that finishes after the editor moved to another pack is dropped", async () => {
  let open = true;
  const t = panel({ alive: () => open });
  await t.settle();
  const was = structuredClone(t.ed.design);
  open = false;
  await t.button("Box with a title")?.click();
  await t.button("Next").click();
  await t.button("Next").click();
  await t.button("Box with a title").click();
  await t.settle();
  assert.deepEqual(t.ed.design, was);
});

test("the text fields keep to their lengths", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.pick("Start", "chat.arena");
  assert.equal(t.labelled("Start: the arena message contains").maxLength, 120);
  assert.equal(t.labelled("Start: the arena message contains").spellcheck, false);
  await t.enter("Start: the arena message contains", "go");
  await t.button("Next").click();
  await t.button("Box with a title").click();
  assert.equal(t.labelled("Title").maxLength, 24);
});

test("Undo and Redo between answers move between the recipe's own builds, with their files", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  t.ed.select("timer"); // any other editor action ends the recipe's undo step
  await t.host.all().find((x) => x.className === "c2-rstyle" && x.textContent === "Round").click();
  await t.settle();
  assert.ok(!t.files.has("assets/timer-digits-segment.png"), "nothing uses the segment font now");
  t.ed.undo();
  assert.equal(t.ed.element("timer-text").opts.font, "assets/timer-digits-segment.png");
  assert.ok(t.files.has("assets/timer-digits-segment.png"), "the font the undone design names is back");
  assert.ok(!t.files.has("assets/timer-digits-round.png"));
  t.ed.redo();
  assert.ok(t.files.has("assets/timer-digits-round.png"));
  assert.ok(!t.files.has("assets/timer-digits-segment.png"));
  t.ed.undo();
  // Still the recipe's: the next answer changes that timer in place, with no second one.
  await t.button("Just the numbers").click();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-text"]);
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
  // Finish on an undone build makes the answers' timer again: the Made list is what's there.
  t.ed.select("timer");
  t.ed.undo();
  assert.ok(t.ed.element("timer-box"));
  for (let i = 0; i < 3; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-text"]);
  assert.match(t.host.textContent, /The timer: layer group timer, with timer-text/);
});

test("a recipe file the author replaced stays, used or not", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("Each of the last seconds", "tone");
  const theirs = new Uint8Array([4, 4]);
  t.files.set("sounds/timer-tick.wav", theirs);
  t.ed.removeRule(t.ed.design.rules.findIndex((r) => r.when === "every.1"));
  assert.equal(t.files.get("sounds/timer-tick.wav"), theirs);
  // With the tick rule gone the design is the build before it, and the file is just the author's:
  // the next answer's tick tone takes a name of its own.
  await t.pick("When it starts", "tone");
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
  assert.equal(t.files.get("sounds/timer-tick.wav"), theirs);
  assert.equal(t.ed.design.rules.find((r) => r.when === "every.1").actions[0].asset, "sounds/timer-tick-2.wav");
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
});

test("a hand edit to a part only the newest build has makes the timer the author's", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("Each of the last seconds", "tone");
  const tick = t.ed.design.rules.findIndex((r) => r.when === "every.1");
  t.ed.change((d) => { d.rules[tick].actions[0].volume = 0.3; });
  await t.pick("When it starts", "tone");
  assert.match(t.host.textContent, /timer was changed by hand/);
  const ticks = t.ed.design.rules.filter((r) => r.when === "every.1");
  assert.deepEqual(ticks.map((r) => [r.cond.counter, r.actions[0].volume]), [["timer", 0.3], ["timer_2", 0.6]], "the author's rule as they left it, and the new timer's own");
  assert.ok(t.ed.element("timer_2"));
});

test("a hand edit to a moment rule only the newest build has makes the timer the author's", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.pick("Stop", "chat.arena");
  await t.enter("Stop: the arena message contains", "halt");
  const stop = t.ed.design.rules.findIndex((r) => r.when === "chat.arena");
  t.ed.change((d) => { d.rules[stop].cond.contains = "freeze"; });
  await t.pick("Reset", "death");
  assert.match(t.host.textContent, /timer was changed by hand/);
  assert.deepEqual(t.ed.design.rules.filter((r) => r.when === "chat.arena").map((r) => r.cond.contains), ["freeze", "halt"]);
});

test("Undo across a tone change gives the tone file back its bytes, with no split", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("Each of the last seconds", "tone");
  const blip = t.files.get("sounds/timer-tick.wav");
  await t.button("Back").click();
  await t.button("Back").click();
  t.ed.select("timer");
  const numbers = t.labelled("Numbers");
  numbers.value = "#ff0000";
  await numbers.fire("input");
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  await t.pick("Each of the last seconds: the tone", "ding");
  assert.notDeepEqual(t.files.get("sounds/timer-tick.wav"), blip);
  t.ed.undo();
  assert.equal(t.ed.element("timer-text").opts.color, "#ffffff");
  assert.deepEqual(t.files.get("sounds/timer-tick.wav"), blip, "the undone design's tone");
  await t.pick("When it starts", "tone");
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
});

test("Finish on an undone build drops what the answers no longer make", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.pick("Stop", "death");
  t.ed.select("timer");
  await t.pick("Stop", "none");
  assert.deepEqual(t.ed.design.rules.map((r) => r.when), ["load"]);
  t.ed.undo();
  assert.deepEqual(t.ed.design.rules.map((r) => r.when), ["load", "death"], "the elements are as the last build's");
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.deepEqual(t.ed.design.rules.map((r) => r.when), ["load"]);
  assert.doesNotMatch(t.host.textContent, /stops it/);
});

test("Finish on an undone build of as many parts makes the answers' timer", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  const numbers = t.labelled("Numbers");
  t.ed.select("timer");
  numbers.value = "#00ff00";
  await numbers.fire("input");
  await t.settle();
  t.ed.undo();
  assert.equal(t.ed.element("timer-text").opts.color, "#ffffff");
  for (let i = 0; i < 3; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.ed.element("timer-text").opts.color, "#00ff00");
});

test("once the editor shows another pack, the recipe's files stop following the design", async () => {
  let here = true;
  const t = panel({ packOpen: () => here });
  await t.settle();
  here = false;
  t.ed.undo();
  assert.ok(t.files.has("assets/timer-digits-segment.png"));
  here = true;
  t.ed.redo();
  t.ed.undo();
  assert.ok(t.files.has("assets/timer-digits-segment.png"), "and don't start again");
});

test("a rule the author adds later may take an id an earlier build used: it's theirs, and the timer stays the recipe's", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.pick("Stop", "death");
  await t.pick("Stop", "none");
  assert.deepEqual(t.ed.design.rules.map((r) => r.id), ["r1"]);
  t.ed.addRule({ id: "r2", when: "kill.mine", actions: [] }); // the When tab's next id
  await t.pick("Reset", "death");
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
  assert.deepEqual(t.ed.design.rules.map((r) => `${r.id}:${r.when}`), ["r1:load", "r3:death", "r2:kill.mine"]);
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"], "Finish makes no second timer");
  assert.ok(t.ed.design.rules.some((r) => r.id === "r2" && r.when === "kill.mine"));
});

test("a counter the author adds under the name the recipe's had is never taken", async () => {
  const t = panel();
  await t.settle();
  await t.button("The arena's timer").click();
  await t.settle();
  assert.deepEqual(t.ed.design.counters, []);
  t.ed.addCounter(); // "timer", just as the recipe's was
  assert.deepEqual(t.ed.design.counters.map((c) => c.id), ["timer"]);
  await t.button("Next").click();
  await t.button("Box with a title").click();
  await t.settle();
  assert.deepEqual(t.ed.design.counters.map((c) => c.id), ["timer"], "the author's counter stays");
  await t.button("Back").click();
  await t.button("Down to zero").click();
  await t.settle();
  assert.deepEqual(t.ed.design.counters.map((c) => c.id), ["timer", "timer_2"], "the recipe's counter takes a name of its own");
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
});

test("a file the author adds under a name a dropped recipe file had is theirs", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("When it ends", "tone");
  await t.pick("When it ends", "none");
  assert.ok(!t.files.has("sounds/timer-end.wav"));
  const theirs = new Uint8Array([3, 3]);
  t.files.set("sounds/timer-end.wav", theirs); // added in the Assets column
  await t.pick("When it starts", "tone");
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
  assert.equal(t.files.get("sounds/timer-end.wav"), theirs);
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
});

test("a recipe file the pack's own Lua names stays", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("When it ends", "tone");
  t.ed.setScript("scripts/main.lua", 'audio.play("sounds/timer-end.wav")');
  await t.pick("When it ends", "none");
  assert.ok(t.files.has("sounds/timer-end.wav"));
});

test("back in the editor, the recipe's files are the design's like any others", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  await t.button("Back to the editor").click();
  t.ed.undo();
  assert.ok(t.files.has("assets/timer-digits-segment.png"), "no longer followed once the panel is closed");
});

test("going back and forth between answers keeps one copy of each build", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  for (let i = 0; i < 4; i++) {
    await t.button("Just the numbers").click();
    await t.settle();
    await t.button("In a box").click();
    await t.settle();
  }
  assert.equal(t.p.buildsKept, 2);
});

test("after Undo, a hand edit to a part only the build Undo brought back has makes the timer the author's", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("Each of the last seconds", "tone");
  t.ed.select("timer");
  await t.pick("Each of the last seconds", "none");
  assert.ok(!t.ed.design.rules.some((r) => r.when === "every.1"));
  t.ed.undo();
  const tick = t.ed.design.rules.findIndex((r) => r.when === "every.1");
  assert.ok(tick >= 0, "Undo brings the tick rule back");
  t.ed.change((d) => { d.rules[tick].actions[0].volume = 0.3; });
  await t.pick("When it starts", "tone");
  assert.match(t.host.textContent, /timer was changed by hand/);
  assert.deepEqual(t.ed.design.rules.filter((r) => r.when === "every.1").map((r) => [r.cond.counter, r.actions[0].volume]), [["timer", 0.3]]);
  assert.ok(t.ed.element("timer_2"));
});

test("after Undo, a rule the author adds under an id only a later build had is theirs", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  t.ed.select("timer");
  await t.pick("Each of the last seconds", "tone");
  t.ed.undo();
  assert.deepEqual(t.ed.design.rules.map((r) => r.id), ["r1"]);
  t.ed.addRule({ id: "r2", when: "kill.mine", actions: [] });
  await t.pick("When it starts", "tone");
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
  assert.ok(t.ed.design.rules.some((r) => r.id === "r2" && r.when === "kill.mine"));
});

test("after Undo, a part deleted by hand is made again, with no split", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  t.ed.select("timer");
  const numbers = t.labelled("Numbers");
  numbers.value = "#ff0000";
  await numbers.fire("input");
  await t.settle();
  t.ed.undo();
  assert.equal(t.ed.element("timer-text").opts.color, "#ffffff");
  t.ed.change((d) => { d.elements = d.elements.filter((e) => e.id !== "timer-box"); });
  await t.host.all().find((x) => x.className === "c2-rstyle" && x.textContent === "Round").click();
  await t.settle();
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
  assert.deepEqual(t.ed.design.elements.map((e) => e.id).sort(), ["timer", "timer-box", "timer-text"]);
});

test("Undo past a split gives the timer back to the recipe, and the note goes", async () => {
  const t = panel();
  await t.settle();
  t.ed.select("timer");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Next").click();
  await t.pick("Stop", "death");
  assert.ok(t.ed.element("timer_2"));
  assert.match(t.host.textContent, /timer was changed by hand/);
  t.ed.undo();
  t.ed.undo();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
  await t.pick("Reset", "death");
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"], "made again in place");
});

test("a hand edit while a build is being made is kept: the build is made again from it", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  const was = t.p.buildsStarted;
  t.host.all().find((x) => x.className === "c2-rstyle" && x.textContent === "Round").click();
  while (t.p.buildsStarted === was) await Promise.resolve(); // the build has begun: its font is being drawn
  t.ed.select("timer");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.settle();
  assert.equal(t.ed.element("timer-box").opts.alpha, 1, "the author's edit stays");
  assert.match(t.host.textContent, /timer was changed by hand/);
  assert.ok(t.ed.element("timer_2"));
  assert.equal(t.p.buildsStarted, was + 2, "made again from the edited design");
});

test("a file of the recipe's the author replaced and nothing uses stays theirs", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("Each of the last seconds", "tone");
  const theirs = new Uint8Array([4, 4]);
  t.files.set("sounds/timer-tick.wav", theirs);
  t.ed.change((d) => { d.rules = d.rules.filter((r) => r.when !== "every.1"); d.rules.push({ id: "r9", when: "kill.mine", actions: [] }); });
  await t.pick("When it starts", "tone");
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
  assert.equal(t.files.get("sounds/timer-tick.wav"), theirs);
  assert.equal(t.ed.design.rules.find((r) => r.when === "every.1").actions[0].asset, "sounds/timer-tick-2.wav");
});

test("Finish puts back a file of the recipe's deleted in the Assets column", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("Each of the last seconds", "tone");
  t.files.delete("sounds/timer-tick.wav");
  await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.ok(t.files.has("sounds/timer-tick.wav"));
});

test("a long drag keeps the states Undo can reach, and only those", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  t.ed.select("timer");
  await t.host.all().find((x) => x.className === "c2-rstyle" && x.textContent === "Round").click();
  await t.settle();
  assert.ok(!t.files.has("assets/timer-digits-segment.png"));
  t.ed.change((d) => { d.elements.push({ id: "mine", type: "text", text: "hi", x: 0, y: 0, opts: {} }); });
  for (let i = 0; i < 600; i++) t.ed.change((d) => { d.elements.find((e) => e.id === "mine").x = i; }, { merge: "drag:mine" });
  assert.ok(t.p.statesKept < 50, `kept ${t.p.statesKept}`);
  t.ed.undo(); // the drag
  t.ed.undo(); // the element added
  t.ed.undo(); // Round
  assert.equal(t.ed.element("timer-text").opts.font, "assets/timer-digits-segment.png");
  assert.ok(t.files.has("assets/timer-digits-segment.png"), "the undone build's font is back");
  await t.button("Back").click();
  await t.pick("Stop", "death");
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
});

test("a recipe file the pack's Lua kept goes once the Lua lets it go, however long ago its build was", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("Each of the last seconds", "tone");
  t.ed.setScript("scripts/main.lua", 'audio.play("sounds/timer-tick.wav")');
  await t.pick("Each of the last seconds", "none");
  assert.ok(t.files.has("sounds/timer-tick.wav"));
  t.ed.change((d) => { d.elements.push({ id: "mine", type: "text", text: "hi", x: 0, y: 0, opts: {} }); });
  for (let i = 1; i <= 260; i++) t.ed.change((d) => { d.elements.find((e) => e.id === "mine").x = i; }); // past the editor's 200 undo steps
  t.ed.setScript("scripts/main.lua", "");
  t.ed.change((d) => { d.elements.find((e) => e.id === "mine").x = 0; });
  assert.ok(!t.files.has("sounds/timer-tick.wav"));
});

test("Finish waits for a build made again because the design changed meanwhile", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  t.ed.select("timer");
  await t.pick("Each of the last seconds", "tone");
  t.ed.undo();
  assert.deepEqual(t.ed.design.rules.map((r) => r.id), ["r1"]);
  await t.button("Next").click();
  const was = t.p.buildsStarted;
  t.button("Finish").click();
  while (t.p.buildsStarted === was) await Promise.resolve();
  t.ed.addRule({ id: "r2", when: "kill.mine", actions: [] });
  await t.settle();
  assert.equal(t.title(), "Made");
  const items = t.host.all().filter((x) => x.tagName === "LI").map((x) => x.textContent);
  assert.ok(items.some((x) => /^Rule r3/.test(x)), items.join(" / "));
  assert.ok(!items.some((x) => /^Rule r2/.test(x)));
});

test("builds nothing can bring back any more are let go", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  for (const style of ["Round", "Square", "Pixel"]) {
    t.ed.select("timer");
    await t.host.all().find((x) => x.className === "c2-rstyle" && x.textContent === style).click();
    await t.settle();
  }
  assert.equal(t.p.buildsKept, 4);
  t.ed.change((d) => { d.elements.push({ id: "mine", type: "text", text: "hi", x: 0, y: 0, opts: {} }); });
  for (let i = 1; i <= 260; i++) t.ed.change((d) => { d.elements.find((e) => e.id === "mine").x = i; });
  assert.equal(t.p.buildsKept, 1, "only the build the design shows");
});

test("a pack whose files keep clashing with the recipe's gives up after a few tries, and says so", async () => {
  const theirs = new Uint8Array([8, 8]);
  const t = panel({ paths: () => [] }); // a page that can't list the pack's files
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  t.files.set("sounds/timer-tick.wav", theirs);
  const started = t.p.buildsStarted;
  await t.pick("Each of the last seconds", "tone");
  assert.equal(t.files.get("sounds/timer-tick.wav"), theirs);
  assert.match(t.msg(), /kept changing/);
  assert.equal(t.p.buildsStarted - started, 6, "the build and five more tries");
});

test("Finish after the recipe gave up tries again, and stays on the step while it still can't", async () => {
  const theirs = new Uint8Array([8, 8]);
  const t = panel({ paths: () => [] });
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  t.files.set("sounds/timer-tick.wav", theirs);
  await t.pick("Each of the last seconds", "tone");
  assert.match(t.msg(), /kept changing/);
  await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "6. Try it", "no Made list of the build before");
  assert.match(t.msg(), /kept changing/);
  t.files.delete("sounds/timer-tick.wav");
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "Made");
  assert.match(t.host.textContent, /The tick sound, a tone/);
});

test("Finish with a kept timer puts back a file of it deleted in Assets", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("Each of the last seconds", "tone");
  await t.button("Next").click();
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer").x = 40; });
  t.files.delete("sounds/timer-tick.wav");
  await t.button("Finish").click();
  await t.settle();
  assert.match(t.host.textContent, /kept as you left it/);
  assert.ok(t.files.has("sounds/timer-tick.wav"));
  assert.match(t.host.textContent, /The tick sound, a tone/);
});

test("a kept timer's Made list leaves out what the author deleted, and says which of a group's parts went", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  t.ed.change((d) => {
    d.elements.find((e) => e.id === "timer").x = 40;
    d.elements = d.elements.filter((e) => e.id !== "timer-box");
    d.rules = [];
  });
  await t.button("Finish").click();
  await t.settle();
  assert.match(t.host.textContent, /kept as you left it/);
  const items = t.host.all().filter((x) => x.tagName === "LI").map((x) => x.textContent);
  assert.match(items[0], /layer group timer, with timer-box, timer-text \(since deleted: timer-box\)/);
  assert.ok(!items.some((x) => /^Rule /.test(x)), items.join(" | "));
  assert.ok(items.some((x) => /The counter timer/.test(x)));
});

test("Finish after only a file of the timer's was changed keeps it, and doesn't call the file the recipe's", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  t.files.set("assets/timer-digits-segment.png", new Uint8Array([1, 2, 3])); // the author's own font in its place
  const started = t.p.buildsStarted;
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.p.buildsStarted, started, "nothing made");
  assert.match(t.host.textContent, /kept as you left it/);
  assert.doesNotMatch(t.host.textContent, /digits, a grid font/);
  assert.deepEqual([...t.files.get("assets/timer-digits-segment.png")], [1, 2, 3]);
});

test("the Made list isn't drawn again for every change once the panel is done", async () => {
  const t = panel();
  await t.settle();
  t.ed.select("timer");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Next").click();
  await t.pick("Stop", "death");
  assert.match(t.host.textContent, /timer was changed by hand/);
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "Made");
  t.ed.change((d) => { d.elements = d.elements.filter((e) => !/^timer($|-)/.test(e.id)); });
  const first = t.host.all().find((x) => x.tagName === "LI");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer_2").x = 5; });
  assert.equal(t.host.all().find((x) => x.tagName === "LI"), first);
});

test("Finish keeps a timer changed by hand as it is, makes no second one, and says so", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  t.ed.select("timer");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer").x = 40; }); // dragged on the stage in Try it
  const started = t.p.buildsStarted;
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "Made");
  assert.equal(t.p.buildsStarted, started, "nothing made");
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
  assert.deepEqual(t.ed.design.counters.map((c) => c.id), ["timer"]);
  assert.equal(t.ed.element("timer").x, 40);
  assert.match(t.host.textContent, /timer was changed by hand, so it's kept as you left it, and no second timer was made/);
  assert.equal(t.host.all().filter((x) => x.tagName === "LI").length, 4, "its parts are listed");
  await t.button("Back to the editor").click();
  assert.equal(t.log.done.parts.elements[0].id, "timer");
});

test("Finish keeps the build the design shows, an undone one included", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  t.ed.select("timer");
  const numbers = t.labelled("Numbers");
  numbers.value = "#ff0000";
  await numbers.fire("input");
  await t.settle();
  t.ed.undo();
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer").x = 40; });
  for (let i = 0; i < 3; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.match(t.host.textContent, /kept as you left it/);
  await t.button("Back to the editor").click();
  assert.equal(t.log.done.parts.elements.find((e) => e.id === "timer-text").opts.color, "#ffffff", "the build the design shows, not the last one made");
});

test("Change the answers after keeping a hand-changed timer makes a new one beside it from them", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  t.ed.select("timer");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer").x = 40; });
  await t.button("Finish").click();
  await t.settle();
  await t.button("Change the answers").click();
  assert.doesNotMatch(t.host.textContent, /kept as you left it/);
  await t.button("Finish").click();
  await t.settle();
  assert.match(t.host.textContent, /kept as you left it/, "still no answer changed: still kept");
  assert.ok(!t.ed.element("timer_2"));
  await t.button("Change the answers").click();
  await t.button("Back").click();
  await t.pick("When it starts", "tone");
  assert.match(t.host.textContent, /timer was changed by hand, so it's yours now/);
  await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.ok(t.ed.element("timer_2"));
  assert.equal(t.ed.element("timer").x, 40);
  assert.doesNotMatch(t.host.textContent, /kept as you left it/);
});

test("an answer that takes away a part the author's own rules or layers name says so", async () => {
  const t = panel();
  await t.settle();
  assert.match(t.host.textContent, /A part of it you delete comes back with the next answer/);
  t.ed.addRule({ id: "r7", when: "counter.timer.end", actions: [] });
  t.ed.change((d) => { d.elements.push({ id: "mine", type: "text", text: "{counter.timer:clock}", x: 0, y: 0, opts: {} }); });
  await t.button("The arena's timer").click();
  await t.settle();
  assert.match(t.msg(), /Rule r7 still names counter timer; Layer mine still names counter timer: the answers no longer make them/);
  await t.button("Down to zero").click();
  await t.settle();
  assert.equal(t.msg(), "", "the counter is back");
});

test("the still-names warning follows the design: it stays while a rule names the part, and goes when it's mended or back", async () => {
  const t = panel();
  await t.settle();
  t.ed.addRule({ id: "r7", when: "load", actions: [{ act: "start", counter: "timer" }] });
  await t.button("The arena's timer").click();
  await t.settle();
  assert.match(t.msg(), /Rule r7 still names counter timer/);
  // An answer that takes nothing away keeps it: the rule still names the counter.
  await t.button("Next").click();
  await t.button("Just the numbers").click();
  await t.settle();
  assert.match(t.msg(), /Rule r7 still names counter timer/);
  // Mending the rule by hand takes it away, with no answer.
  t.ed.change((d) => { d.rules.find((r) => r.id === "r7").actions = [{ act: "sound", asset: "sounds/x.wav" }]; });
  assert.equal(t.msg(), "");
  // Undo brings the rule back as it was, and the warning with it; Undo past the answer brings the counter back.
  t.ed.undo();
  assert.match(t.msg(), /Rule r7 still names counter timer/);
  while (!t.ed.design.counters.length && t.ed.past.length) t.ed.undo();
  assert.ok(t.ed.design.counters.some((c) => c.id === "timer"));
  assert.equal(t.msg(), "", "the counter is there again");
});

test("text that only looks like a removed id names nothing", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  await t.button("Box with a title").click();
  await t.settle();
  t.ed.addRule({ id: "r7", when: "chat.arena", cond: { contains: "timer-title" }, actions: [{ act: "show", target: "x", vars: { v: "timer-title" } }] });
  t.ed.change((d) => { d.elements.push({ id: "words", kind: "text", text: "timer-title {counter.timerx}", x: 0, y: 0, opts: {} }); });
  await t.button("In a box").click();
  await t.settle();
  assert.equal(t.msg(), "");
});

test("the Made list says when a rule still names a part the answers took away", async () => {
  const t = panel();
  await t.settle();
  t.ed.addRule({ id: "r7", when: "counter.timer.end", actions: [] });
  await t.button("The arena's timer").click();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "Made");
  assert.match(t.host.textContent, /Rule r7 still names counter timer/);
});

test("taking away a layer the author's rule names says so, and nothing when none does", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  await t.button("Box with a title").click();
  await t.settle();
  t.ed.addRule({ id: "r7", when: "load", actions: [{ act: "hide", target: "timer-title" }] });
  t.ed.change((d) => { d.elements.push({ id: "mine", kind: "text", parent: "timer-box", text: "", x: 0, y: 0, opts: {} }); });
  await t.button("In a box").click();
  await t.settle();
  assert.match(t.msg(), /Rule r7 still names layer timer-title: the answers no longer make it/);
  await t.button("Just the numbers").click();
  await t.settle();
  assert.match(t.msg(), /Rule r7 still names layer timer-title; Layer mine still names layer timer-box: the answers no longer make them/);
  t.ed.change((d) => { d.rules = d.rules.filter((r) => r.id !== "r7"); d.elements = d.elements.filter((e) => e.id !== "mine"); });
  assert.equal(t.msg(), "", "nothing of the author's names them now");
});

test("after Undo to a timer left to the author, the note names it", async () => {
  const t = panel();
  await t.settle();
  t.ed.select("timer");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Next").click();
  await t.pick("Stop", "death");
  assert.ok(t.ed.element("timer_2"));
  t.ed.undo();
  assert.ok(!t.ed.element("timer_2"));
  await t.pick("Reset", "death");
  assert.match(t.host.textContent, /timer was changed by hand/);
  assert.doesNotMatch(t.host.textContent, /timer_2 was changed by hand/);
});

test("the note stays while the author's timer is beside the recipe's, and goes with it", async () => {
  const t = panel();
  await t.settle();
  t.ed.select("timer");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Next").click();
  await t.pick("Stop", "death");
  assert.match(t.host.textContent, /timer was changed by hand/);
  const title = t.labelled("Reset");
  title.value = "death";
  await title.fire("change"); // an answer that doesn't draw the step again
  await t.settle();
  assert.match(t.host.textContent, /timer was changed by hand/, "still beside it");
  t.ed.change((d) => { d.elements = d.elements.filter((e) => !/^timer($|-)/.test(e.id)); }); // the author deletes theirs
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
  t.ed.undo();
  assert.match(t.host.textContent, /timer was changed by hand/);
});

test("a file the author adds while a build is being made is never written over", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  const was = t.p.buildsStarted;
  const s = t.labelled("Each of the last seconds");
  s.value = "tone";
  s.fire("change");
  while (t.p.buildsStarted === was) await Promise.resolve();
  const theirs = new Uint8Array([6, 6]);
  t.files.set("sounds/timer-tick.wav", theirs);
  await t.settle();
  assert.equal(t.files.get("sounds/timer-tick.wav"), theirs);
  assert.equal(t.ed.design.rules.find((r) => r.when === "every.1").actions[0].asset, "sounds/timer-tick-2.wav");
});

test("Undo past the recipe takes its files with it", async () => {
  const t = panel();
  await t.settle();
  assert.ok(t.files.has("assets/timer-digits-segment.png"));
  t.ed.undo();
  assert.deepEqual(t.ed.design.elements, []);
  assert.ok(!t.files.has("assets/timer-digits-segment.png"));
  t.ed.redo();
  assert.ok(t.files.has("assets/timer-digits-segment.png"));
});

test("a sound of your own named like one the recipe made gets a name of its own", async () => {
  const added = [];
  const t = panel({ addSounds: async (list) => { added.push(...list.map((x) => x.name)); return [`sounds/${list[0].name}`]; } });
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.pick("Each of the last seconds", "tone");
  const tone = t.files.get("sounds/timer-tick.wav");
  t.files.set("sounds/timer-tick-own.wav", new Uint8Array([5]));
  const input = t.labelled("When it ends: your own sound");
  input.click = () => {};
  input.files = [new File([new Uint8Array([1, 2])], "timer-tick.wav", { type: "audio/wav" })];
  await input.fire("change");
  await t.settle();
  assert.deepEqual(added, ["timer-tick-own-2.wav"], "clear of the recipe's tone and of the pack's files");
  assert.deepEqual(t.files.get("sounds/timer-tick.wav"), tone, "the recipe's tone as it was");
  assert.doesNotMatch(t.host.textContent, /changed by hand/);
});

test("a redraw gives focus back to the control that had it", async () => {
  const t = panel();
  await t.settle();
  const up = t.button("Up from zero");
  up.focus();
  await up.click();
  assert.equal(document.activeElement.textContent, "Up from zero");
  assert.equal(document.activeElement.getAttribute("aria-pressed"), "true", "the redrawn button");
  assert.notEqual(document.activeElement, up);
  t.button("Next").focus();
  await t.button("Next").click();
  assert.equal(t.title(), "2. Start, stop and reset");
  assert.equal(document.activeElement, t.button("Next"));
  // Back to the first step: Back is disabled there, so the step's heading takes focus.
  t.button("Back").focus();
  await t.button("Back").click();
  assert.equal(document.activeElement.tagName, "H2");
  assert.equal(document.activeElement.textContent, "1. What it counts");
  // A select keeps focus through the redraw its pick makes.
  await t.button("Next").click();
  const stop = t.labelled("Stop");
  stop.focus();
  await t.pick("Stop", "death");
  assert.equal(document.activeElement, t.labelled("Stop"));
  assert.notEqual(document.activeElement, stop);
});

test("the recipe column is a labelled region", async () => {
  const html = (await import("node:fs")).readFileSync(new URL("../../templates/create2.html", import.meta.url), "utf8");
  assert.match(html, /id="e-recipe" hidden role="region" aria-label="Recipe"/);
});

test("Try makes the moments happen, and the timer as designed comes back after the last seconds", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.pick("Stop", "chat.arena");
  await t.labelled("Stop: the arena message contains").type("halt");
  await t.settle();
  await t.pick("Reset", "key");
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  assert.equal(t.title(), "6. Try it");
  await t.button("Start: restart the pack").click();
  assert.equal(t.log.restarts, 1);
  await t.button("Stop: arena message").click();
  assert.deepEqual(t.log.fired, [{ steps: [["arena", "halt"]], every: 0.25 }]);
  assert.match(t.host.textContent, /Reset: click the stage, then press F11\./);
  await t.button("Jump to the last seconds").click();
  assert.equal(t.log.tried.length, 1);
  assert.equal(t.log.tried[0].counters[0].from, 13);
  assert.equal(t.ed.design.counters[0].from, 120, "the design keeps its own");
  // Leaving the step puts the timer as designed back on the stage.
  await t.button("Back").click();
  assert.equal(t.log.restarts, 2);
  await t.button("Next").click();
  assert.equal(t.log.restarts, 2, "nothing to put back");
});

test("Back to the editor after Change the answers selects the new timer, not the kept one", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer").x = 40; });
  await t.button("Finish").click();
  await t.settle();
  assert.match(t.host.textContent, /kept as you left it/);
  await t.button("Change the answers").click();
  await t.button("Back").click();
  await t.pick("When it starts", "tone");
  assert.ok(t.ed.element("timer_2"));
  await t.button("Back to the editor").click();
  await t.settle();
  assert.equal(t.log.done.parts.elements.find((e) => e.kind === "group")?.id, "timer_2");
});

test("Back to the editor from the Try step puts the design as it is back on the stage", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  await t.button("Jump to the last seconds").click();
  const before = t.log.restarts;
  await t.button("Back to the editor").click();
  await t.settle();
  assert.ok(t.log.done);
  assert.equal(t.log.restarts, before + 1, "the preview went with the panel");
});

test("without the live client, Try says how to get it", async () => {
  const t = panel({ canFire: () => false });
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  assert.match(t.host.textContent, /Turn on the live client to try it here/);
  assert.equal(t.button("Jump to the last seconds"), null);
});

test("Finish shows what was made and where it lives; Back to the editor closes the panel", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "Made");
  const items = t.host.all().filter((x) => x.tagName === "LI").map((x) => x.textContent);
  assert.deepEqual(items, [
    "The timer: layer group timer, with timer-box, timer-textDesign tab, Layers, HUD. Players move and resize it (panel timer); it starts at the top left.",
    "The LCD segments digits, a grid fontAssets: timer-digits-segment.png",
    "The counter timer, counting down from 2:00When tab, Counters",
    "Rule r1: starts itWhen tab, Rules",
  ]);
  await t.button("Change the answers").click();
  assert.equal(t.title(), "6. Try it");
  const started = t.p.buildsStarted;
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.p.buildsStarted, started, "nothing changed, so Finish makes nothing again");
  await t.button("Back to the editor").click();
  assert.equal(t.log.done.made.length, 4);
  assert.equal(t.log.done.parts.elements[0].id, "timer");
});

test("a recipe run on a design with parts of its own keeps them", async () => {
  const design = { ...BLANK_DESIGN, elements: [{ id: "timer", kind: "text", layer: "hud", text: "mine" }],
    rules: [{ id: "r1", when: "death", actions: [] }] };
  const t = panel({ design });
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer_2", "timer_2-box", "timer_2-text"]);
  assert.deepEqual(t.ed.design.rules.map((r) => r.id), ["r1", "r2"]);
  assert.equal(t.ed.element("timer").text, "mine");
});

// ---- the streak banner -----------------------------------------------------------------------------

const banner = (opts = {}) => panel({ recipe: STREAK_BANNER, ...opts });
const showOf = (r) => r.actions.find((x) => x.act === "show");
// The show that carries a banner's title: the group's, or with an end line the title's own.
const titleShow = (r) => r.actions.find((x) => x.act === "show" && x.vars?.title !== undefined);

test("the streak banner is made at once, and Next walks its steps", async () => {
  const t = banner();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["streak", "streak-ribbon", "streak-title", "streak-count"]);
  assert.equal(t.ed.design.rules.length, 4);
  assert.equal(t.title(), "1. When it shows");
  assert.match(t.host.textContent, /The banner's parts are rebuilt from these answers/);
  assert.doesNotMatch(t.host.textContent, /timer/i);
  const titles = [];
  for (let i = 0; i < 5; i++) { await t.button("Next").click(); titles.push(t.title()); }
  assert.deepEqual(titles, ["2. What it says", "3. How it looks", "4. Where it starts", "5. Sound and burst", "6. Try it"]);
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "Made");
  assert.equal(t.host.all().filter((x) => x.tagName === "LI").length, 5);
});

test("the banner's first streak sets its titles, and the end of a streak adds a title and a sound", async () => {
  const t = banner();
  await t.settle();
  await t.button("5").click();
  await t.settle();
  assert.deepEqual(t.ed.design.rules.map((r) => r.cond), [{ streak_is: 5 }, { streak_at_least: 6 }]);
  const ended = t.labelled("Show a banner when my streak ends");
  ended.checked = true;
  await ended.fire("change");
  await t.settle();
  assert.deepEqual(t.ed.design.rules.at(-1).cond, { streak_at_least: 5 });
  await t.button("Next").click();
  assert.ok(!t.labelled("Streak of 4"), "a title it doesn't show isn't asked");
  await t.labelled("Streak of 6 and up").type("LEGENDARY");
  await t.settle();
  assert.equal(titleShow(t.ed.design.rules[1]).vars.title, "LEGENDARY");
  await t.labelled("When it ends").type("");
  await t.settle();
  assert.match(t.msg(), /when your streak ends/);
  assert.ok(t.button("Next").disabled);
  await t.labelled("When it ends").type("DOWN YOU GO");
  await t.settle();
  assert.equal(t.ed.design.elements.find((e) => e.id === "streak-ended").text, "DOWN YOU GO", "the end's words, a line of their own");
  assert.deepEqual(t.ed.design.rules.at(-1).actions.filter((x) => x.act === "show").map((x) => x.target), ["streak", "streak-ended"]);
  for (let i = 0; i < 3; i++) await t.button("Next").click();
  assert.equal(t.title(), "5. Sound and burst");
  assert.ok(t.labelled("When my streak ends"), "the end's sound row");
  await t.pick("When my streak ends", "tone");
  assert.deepEqual(t.ed.design.rules.at(-1).actions.find((x) => x.act === "sound").asset, "sounds/streak-ended.wav");
  assert.ok(t.files.has("sounds/streak-ended.wav"));
  await t.pick("Burst at my ship", "none");
  assert.ok(t.ed.design.rules.every((r) => !r.actions.some((x) => x.act === "burst")));
});

test("the banner's look and place change its parts in place", async () => {
  const t = banner();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  await t.button("Just the words").click();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["streak", "streak-title", "streak-count"]);
  await t.enter("Seconds it stays", "3.5");
  assert.equal(t.ed.element("streak").life, 3.5);
  await t.enter("Seconds it stays", "8");
  assert.match(t.msg(), /1 to 5 seconds/);
  assert.equal(t.ed.element("streak").life, 3.5, "the last good banner stays");
  await t.enter("Seconds it stays", "2");
  await t.button("Next").click();
  await t.host.all().find((x) => x.getAttribute?.("aria-label") === "bottom left").click();
  await t.settle();
  assert.equal(t.ed.element("streak").anchor, "bottom-left");
  assert.match(t.host.textContent, /bottom left of the screen, 8 units in from the edges.*the client slides the banner to the nearest free place beside where it starts/);
  await t.host.all().find((x) => x.getAttribute?.("aria-label") === "top centre").click();
  await t.settle();
  assert.match(t.host.textContent, /top centre of the screen, just under the energy bar \(36 units down\), clear of the client's own HUD on most screens\. Where a part of the client's own HUD or another panel is in the way, the client slides the banner/);
  assert.doesNotMatch(t.host.textContent, /keeps it there/, "it promises no more than the client does");
  await t.host.all().find((x) => x.getAttribute?.("aria-label") === "bottom left").click();
  await t.settle();
  // One undo step for all of it.
  t.ed.undo();
  assert.deepEqual(t.ed.design.elements, []);
});

test("the banner's lettering offers the pack's grid fonts and no digit styles", async () => {
  const t = banner({ fonts: [{ path: "assets/big.png", width: 512, height: 192 }] });
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  const styles = t.host.all().filter((x) => x.className === "c2-rstyle").map((x) => x.textContent);
  assert.deepEqual(styles, ["STREAKThe client's font", "big.png"]);
  await t.host.all().find((x) => x.className === "c2-rstyle" && x.textContent === "big.png").click();
  await t.settle();
  assert.equal(t.ed.element("streak-title").opts.font, "assets/big.png");
});

test("Try it makes each streak on the stage from nothing, and the end of one", async () => {
  const t = banner();
  await t.settle();
  const ended = t.labelled("Show a banner when my streak ends");
  ended.checked = true;
  await ended.fire("change");
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  assert.equal(t.title(), "6. Try it");
  assert.deepEqual(t.host.all().filter((x) => x.tagName === "BUTTON" && /^Streak of|^End my/.test(x.textContent)).map((x) => x.textContent),
    ["Streak of 3", "Streak of 4", "Streak of 5", "Streak of 6", "End my streak"]);
  await t.button("Streak of 4").click();
  const k = ["kill.mine", ""];
  assert.deepEqual(t.log.fired, [{ steps: [["death", ""], k, k, k, k], every: 0.6 }]);
  await t.button("End my streak").click();
  assert.deepEqual(t.log.fired[1], { steps: [["death", ""], k, k, k, ["death", ""]], every: 0.6 });
});

test("without the live client, the banner's Try it says how to turn it on", async () => {
  const t = banner({ canFire: () => false });
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  assert.match(t.host.textContent, /Turn on the live client to try it here/);
  assert.ok(!t.button("Streak of 3"));
});

test("a banner changed by hand is kept at Finish, and the notes call it a banner", async () => {
  const t = banner();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  t.ed.change((d) => { d.elements.find((e) => e.id === "streak").x = 40; });
  await t.button("Finish").click();
  await t.settle();
  assert.match(t.host.textContent, /streak was changed by hand, so it's kept as you left it, and no second banner was made/);
});

test("the first build giving up holds Finish on the step too", async () => {
  const theirs = new Uint8Array([8, 8]);
  // The defaults make a digit font: a file of the author's at its path, on a page that can't list files.
  const t = panel({ paths: () => [], files: { "assets/timer-digits-segment.png": theirs } });
  await t.settle();
  assert.match(t.msg(), /kept changing/);
  assert.equal(t.p.parts, null);
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "6. Try it", "no empty Made list");
  assert.match(t.msg(), /kept changing/);
});

test("the recipe's error stays through design edits until the next answer", async () => {
  const theirs = new Uint8Array([8, 8]);
  const t = panel({ paths: () => [] });
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  t.files.set("sounds/timer-tick.wav", theirs);
  await t.pick("Each of the last seconds", "tone");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer").x = 30; });
  assert.match(t.msg(), /kept changing/, "a drag doesn't clear it");
  t.files.delete("sounds/timer-tick.wav");
  await t.pick("When it starts", "tone");
  assert.equal(t.msg(), "");
});

test("a build that throws leaves Finish on the step", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 2; i++) await t.button("Next").click();
  const build = HUD_TIMER.build;
  HUD_TIMER.build = async () => { throw new Error("no font"); };
  try {
    await t.button("Box with a title").click();
    await t.settle();
    assert.match(t.msg(), /couldn't make that: no font/);
    for (let i = 0; i < 3; i++) await t.button("Next").click();
    await t.button("Finish").click();
    await t.settle();
    assert.equal(t.title(), "6. Try it");
  } finally { HUD_TIMER.build = build; }
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "Made");
  assert.ok(t.ed.element("timer-title"), "made from the answers once it can");
});

test("the still-names warning follows Undo to an answer that took the part away", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  t.ed.addRule({ id: "r7", when: "load", actions: [{ act: "hide", target: "timer-box" }] });
  await t.button("Just the numbers").click();
  await t.settle();
  assert.match(t.msg(), /Rule r7 still names layer timer-box/);
  // An edit of the author's between the answers, so each answer is an undo step of its own.
  t.ed.change((d) => { d.elements.push({ id: "mine", kind: "text", text: "hi", x: 0, y: 0, opts: {} }); });
  await t.button("In a box").click();
  await t.settle();
  assert.equal(t.msg(), "");
  t.ed.undo(); // back to just the numbers
  assert.ok(!t.ed.element("timer-box"));
  assert.match(t.msg(), /Rule r7 still names layer timer-box/);
});

test("the Made list's warning follows the design while it's open", async () => {
  const t = panel();
  await t.settle();
  t.ed.addRule({ id: "r7", when: "counter.timer.end", actions: [] });
  await t.button("The arena's timer").click();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.button("Finish").click();
  await t.settle();
  const warn = () => t.host.all().find((x) => x.tagName === "P" && x.className === "c2-msg");
  assert.match(warn().textContent, /Rule r7 still names counter timer/);
  assert.ok(!warn().hidden);
  t.ed.change((d) => { d.rules = d.rules.filter((r) => r.id !== "r7"); });
  assert.equal(warn().textContent, "");
  assert.ok(warn().hidden);
});

// ---- follow-ups from the banner's reviews -------------------------------------------------------

test("after a split, what the author deletes of the timer left to them isn't blamed on the answers", async () => {
  const t = panel();
  await t.settle();
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Next").click();
  await t.pick("Stop", "death");
  assert.deepEqual(t.ed.design.counters.map((c) => c.id), ["timer", "timer_2"], "a new timer beside the author's");
  // The author deletes their own timer's layers and counter, but keeps its rule.
  t.ed.change((d) => {
    d.counters = d.counters.filter((c) => c.id !== "timer");
    d.elements = d.elements.filter((e) => e.id !== "timer" && !e.id.startsWith("timer-"));
  });
  await t.settle();
  assert.ok(t.ed.design.rules.some((r) => r.actions.some((x) => x.counter === "timer")), "their rule still names it");
  assert.doesNotMatch(t.msg(), /answers no longer make/, "the answers didn't take it away");
});

test("Undo past a split makes the timer the recipe's again, for the still-names warning too", async () => {
  const t = panel();
  await t.settle();
  t.ed.addRule({ id: "mine", when: "death", actions: [{ act: "reset", counter: "timer" }] });
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Next").click();
  await t.pick("Stop", "death");
  assert.ok(t.ed.element("timer_2"));
  t.ed.undo();
  t.ed.undo(); // the hand edit too: the timer is the recipe's again
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
  await t.button("Back").click();
  await t.button("The arena's timer").click();
  await t.settle();
  assert.deepEqual(t.ed.design.counters, [], "the answers took the counter away");
  assert.match(t.msg(), /Rule mine still names counter timer: the answers no longer make it/);
});

test("Undo to a build of the answers as they are ends a give-up: the error goes and Finish needs no build", async () => {
  const t = panel();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  // An edit of the author's between the answers, so each answer is an undo step of its own.
  t.ed.change((d) => { d.elements.push({ id: "mine", kind: "text", text: "hi", x: 0, y: 0, opts: {} }); });
  await t.pick("Each of the last seconds", "tone");
  assert.ok(t.files.has("sounds/timer-tick.wav"));
  const build = HUD_TIMER.build;
  HUD_TIMER.build = async () => { throw new Error("no font"); };
  try {
    await t.pick("Each of the last seconds", "none"); // the answers as they were before the tone
    assert.match(t.msg(), /couldn't make that: no font/);
    t.ed.undo(); // the design as those answers built it
    await t.settle();
    assert.equal(t.msg(), "", "the error went with its cause");
    assert.ok(!t.ed.design.rules.some((r) => r.when === "every.1"), "no tick rule");
    const started = t.p.buildsStarted;
    await t.button("Next").click();
    await t.button("Finish").click();
    await t.settle();
    assert.equal(t.title(), "Made");
    assert.equal(t.p.buildsStarted, started, "the design holds the answers' build already");
  } finally { HUD_TIMER.build = build; }
});

// ---- the team scoreboard -------------------------------------------------------------------------

const scoreboard = (opts = {}) => panel({ recipe: TEAM_SCOREBOARD, ...opts });

test("the scoreboard's first answers make two teams at once, and Next walks its steps", async () => {
  const t = scoreboard();
  await t.settle();
  assert.equal(t.ed.design.elements[0].id, "scoreboard");
  assert.deepEqual(t.ed.design.rules.map((r) => r.when), ["goal"]);
  assert.deepEqual(t.log.put, [["assets/scoreboard-digits-segment.png"]]);
  assert.equal(t.title(), "1. The teams");
  const titles = [];
  for (let i = 0; i < 5; i++) { await t.button("Next").click(); titles.push(t.title()); }
  assert.deepEqual(titles, ["2. How it's laid out", "3. How it looks", "4. Where it starts", "5. When a goal is scored", "6. Try it"]);
});

test("the teams: names, frequencies and colours change the board; a third team makes it a list", async () => {
  const t = scoreboard();
  await t.settle();
  await t.labelled("Team 1: name").type("WOLVES");
  await t.settle();
  assert.equal(t.ed.element("scoreboard-name-1").text, "WOLVES");
  await t.enter("Team 2: frequency", "5");
  assert.equal(t.ed.element("scoreboard-score-2").text, "{scores.teams.5}");
  await t.enter("Team 2: frequency", "");
  assert.match(t.msg(), /whole number from 0 to 9999/);
  assert.ok(t.button("Next").disabled);
  await t.enter("Team 2: frequency", "0");
  assert.match(t.msg(), /Two teams have frequency 0/);
  await t.enter("Team 2: frequency", "1");
  const c = t.labelled("Team 2: colour");
  c.value = "#00ff00";
  await c.fire("input");
  await t.settle();
  assert.equal(t.ed.element("scoreboard-name-2").opts.color, "#00ff00");
  await t.button("Add a team").click();
  await t.settle();
  assert.equal(t.p.answers.layout, "list", "side by side fits two teams");
  assert.deepEqual(t.p.answers.teams.at(-1), { freq: 2, name: "TEAM 3", color: "#60e070" });
  assert.equal(t.ed.element("scoreboard-score-3").text, "{scores.teams.2}");
  assert.equal(t.msg(), "");
  await t.button("Add a team").click();
  await t.settle();
  assert.equal(t.button("Add a team"), null, "four at most");
  await t.labelled("Remove Team 1").click();
  await t.settle();
  assert.deepEqual(t.p.answers.teams.map((x) => x.name), ["BLUE", "TEAM 3", "TEAM 4"]);
  assert.ok(!t.ed.element("scoreboard-name-4"));
  await t.button("Next").click();
  assert.equal(t.host.all().find((x) => x.getAttribute?.("aria-pressed") === "true" && x.textContent === "A list")?.textContent, "A list");
  await t.button("Side by side").click();
  await t.settle();
  assert.match(t.msg(), /Side by side fits two teams/);
  assert.ok(t.button("Next").disabled);
});

test("the scoreboard's look, place and goal steps", async () => {
  const t = scoreboard();
  await t.settle();
  await t.button("Next").click();
  const timer = t.labelled("Show the arena's timer");
  timer.checked = true;
  await timer.fire("change");
  await t.settle();
  assert.equal(t.ed.element("scoreboard-timer").text, "{scores.timer:clock}");
  await t.button("Next").click();
  await t.button("Just the text").click();
  await t.settle();
  assert.ok(!t.ed.element("scoreboard-box"));
  const own = t.labelled("Numbers in each team's colour");
  own.checked = false;
  await own.fire("change");
  await t.settle();
  assert.ok(t.labelled("Numbers, colon and timer"), "one colour for every number, and the colon and timer");
  await t.button("Next").click();
  assert.match(t.host.textContent, /top centre of the screen, just under the energy bar \(36 units down\), clear of the client's own HUD on most screens\. Where a part of the client's own HUD or another panel is in the way, the client slides the scoreboard/);
  await t.labelled("bottom left").click();
  await t.settle();
  assert.match(t.host.textContent, /bottom left of the screen, 8 units in from the edges/);
  await t.button("Next").click();
  assert.equal(t.title(), "5. When a goal is scored");
  await t.labelled("Word over the board").type("");
  await t.settle();
  assert.ok(!t.ed.element("scoreboard-goal"));
  await t.pick("When a goal is scored", "tone");
  assert.ok(t.files.has("sounds/scoreboard-goal.wav"));
  assert.deepEqual(t.ed.design.rules[0].actions.map((x) => x.act), ["show", "sound"]);
  assert.equal(t.p.answers.sounds.goal.tone, "chime");
  const flash = t.labelled("Flash the board");
  flash.checked = false;
  await flash.fire("change");
  await t.settle();
  assert.deepEqual(t.ed.design.rules[0].actions.map((x) => x.act), ["sound"]);
});

test("Try it shows the scoreboard with sample scores, and each team's button scores a goal on it", async () => {
  const t = scoreboard();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  assert.equal(t.title(), "6. Try it");
  await t.button("A goal").click();
  assert.deepEqual(t.log.fired.at(-1), { steps: [["goal", "0"]], every: 0.25 });
  await t.button("Show sample scores").click();
  const tried = t.log.tried.at(-1);
  assert.deepEqual(tried.counters.map((c) => [c.id, c.from]), [["scoreboard_try_1", 3], ["scoreboard_try_2", 2]]);
  assert.equal(tried.elements.find((e) => e.id === "scoreboard-score-1").text, "{counter.scoreboard_try_1}");
  assert.equal(t.ed.element("scoreboard-score-1").text, "{scores.teams.0}", "the design keeps the scores");
  assert.equal(t.button("Show sample scores"), null);
  await t.button("Goal for BLUE").click();
  assert.deepEqual(t.log.fired.at(-1), { steps: [["arena", "sample goal #2"], ["goal", "1"]], every: 0.25 });
  const restarts = t.log.restarts;
  await t.button("Show the board as designed").click();
  assert.equal(t.log.restarts, restarts + 1, "the design back on the stage");
  assert.ok(t.button("Show sample scores"));
  await t.button("Show sample scores").click();
  await t.button("Back").click();
  assert.equal(t.log.restarts, restarts + 2, "leaving the step brings the design back too");
});

test("without the live client, the scoreboard's Try it says how to turn it on", async () => {
  const t = scoreboard({ canFire: () => false });
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  assert.match(t.host.textContent, /Turn on the live client/);
  assert.equal(t.button("Show sample scores"), null);
});

test("the scoreboard's shared colour says what it colours, and goes when there's nothing", async () => {
  const label = async (change) => {
    const t = scoreboard();
    await t.settle();
    Object.assign(t.p.answers, change);
    await t.button("Next").click();
    await t.button("Next").click(); // How it looks
    return ["Numbers", "Colon", "Timer", "Colon and timer", "Numbers and colon", "Numbers and timer", "Numbers, colon and timer"]
      .filter((l) => t.labelled(l));
  };
  assert.deepEqual(await label({}), ["Colon"], "side by side, numbers in team colours, no timer");
  assert.deepEqual(await label({ timer: true }), ["Colon and timer"]);
  assert.deepEqual(await label({ layout: "list", timer: true }), ["Timer"], "a list has no colon");
  assert.deepEqual(await label({ layout: "list" }), [], "nothing left to colour");
  assert.deepEqual(await label({ layout: "list", teamNumbers: false }), ["Numbers"]);
  assert.deepEqual(await label({ teamNumbers: false }), ["Numbers and colon"]);
});

test("Try it's sample is the board the design holds: an older build after Undo, or one changed by hand", async () => {
  const t = scoreboard();
  await t.settle();
  await t.button("Next").click();
  const timer = t.labelled("Show the arena's timer");
  // An edit of the author's between the answers, so the timer is an undo step of its own.
  t.ed.change((d) => { d.elements.push({ id: "mine", kind: "text", text: "hi", x: 0, y: 0, opts: {} }); });
  timer.checked = true;
  await timer.fire("change");
  await t.settle();
  assert.ok(t.ed.element("scoreboard-timer"));
  t.ed.undo();
  await t.settle();
  assert.ok(!t.ed.element("scoreboard-timer"));
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  await t.button("Show sample scores").click();
  let tried = t.log.tried.at(-1);
  assert.ok(!tried.elements.some((e) => e.id === "scoreboard-timer"), "the board as the design holds it, no timer");
  assert.equal(tried.elements.find((e) => e.id === "scoreboard-score-1").text, "{counter.scoreboard_try_1}");
  await t.button("Show the board as designed").click();
  // A hand change: the sample keeps it, and nothing is there twice.
  t.ed.change((d) => { d.elements.find((e) => e.id === "scoreboard-name-1").text = "OURS"; });
  await t.settle();
  await t.button("Show sample scores").click();
  tried = t.log.tried.at(-1);
  assert.equal(tried.elements.find((e) => e.id === "scoreboard-name-1").text, "OURS");
  const ids = tried.elements.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length, "no element twice");
  assert.equal(tried.elements.filter((e) => e.panel).length, 1, "one panel");
});

test("after a split, an earlier build with the same ids isn't blamed either (an answer changed before the hand edit)", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  // A second build with the same ids (timer, timer-*): the numbers' colour.
  const colour = t.labelled("Numbers");
  colour.value = "#00ff80";
  await colour.fire("input");
  await t.settle();
  assert.equal(t.ed.element("timer-text").opts.color, "#00ff80");
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Back").click();
  await t.pick("Stop", "death");
  assert.deepEqual(t.ed.design.counters.map((c) => c.id), ["timer", "timer_2"], "a new timer beside the author's");
  t.ed.change((d) => {
    d.counters = d.counters.filter((c) => c.id !== "timer");
    d.elements = d.elements.filter((e) => e.id !== "timer" && !e.id.startsWith("timer-"));
  });
  await t.settle();
  assert.ok(t.ed.design.rules.some((r) => r.actions.some((x) => x.counter === "timer")), "their rule still names it");
  assert.doesNotMatch(t.msg(), /answers no longer make/, "neither build of those ids is the answers' doing");
});

test("Undo past a split gives back the ids of every build that made them (an answer changed before the hand edit)", async () => {
  const t = panel();
  await t.settle();
  t.ed.addRule({ id: "mine", when: "death", actions: [{ act: "reset", counter: "timer" }] });
  await t.button("Next").click();
  await t.button("Next").click();
  const colour = t.labelled("Numbers");
  colour.value = "#00ff80";
  await colour.fire("input");
  await t.settle();
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Back").click();
  await t.pick("Stop", "death");
  assert.ok(t.ed.element("timer_2"));
  t.ed.undo();
  t.ed.undo(); // the hand edit too: the timer is the recipe's again
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["timer", "timer-box", "timer-text"]);
  assert.equal(t.ed.element("timer-text").opts.color, "#00ff80");
  await t.button("Back").click();
  await t.button("The arena's timer").click();
  await t.settle();
  assert.deepEqual(t.ed.design.counters, [], "the answers took the counter away");
  assert.match(t.msg(), /Rule mine still names counter timer: the answers no longer make it/);
});

test("after Undo of a frequency or timer change, the sample runs the board the design holds, scores and timer", async () => {
  const t = scoreboard();
  await t.settle();
  // An edit of the author's between the answers, so each answer is an undo step of its own.
  const mine = (id) => t.ed.change((d) => { d.elements.push({ id, kind: "text", text: "hi", x: 0, y: 0, opts: {} }); });
  mine("mine1");
  await t.button("Next").click();
  const timer = t.labelled("Show the arena's timer");
  timer.checked = true;
  await timer.fire("change");
  await t.settle();
  mine("mine2");
  await t.button("Back").click();
  await t.enter("Team 2: frequency", "7");
  await t.settle();
  assert.equal(t.ed.element("scoreboard-score-2").text, "{scores.teams.7}");
  t.ed.undo(); // the frequency
  t.ed.undo(); // mine2
  t.ed.undo(); // the timer
  await t.settle();
  assert.equal(t.ed.element("scoreboard-score-2").text, "{scores.teams.1}", "the board as it was: freq 1");
  assert.ok(!t.ed.element("scoreboard-timer"), "and no timer");
  // The answers still say freq 7 and a timer; the sample follows the board.
  t.ed.redo(); // the timer back: the board has one, the answers too
  await t.settle();
  assert.ok(t.ed.element("scoreboard-timer"));
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  await t.button("Show sample scores").click();
  const tried = t.log.tried.at(-1);
  assert.equal(tried.elements.find((e) => e.id === "scoreboard-score-2").text, "{counter.scoreboard_try_2}", "freq 1's score is the sample's");
  assert.equal(tried.elements.find((e) => e.id === "scoreboard-timer").text, "{counter.scoreboard_try_timer:clock}");
  assert.ok(tried.counters.some((c) => c.id === "scoreboard_try_timer"));
  await t.button("Goal for BLUE").click();
  assert.deepEqual(t.log.fired.at(-1).steps, [["arena", "sample goal #2"], ["goal", "1"]], "the board's frequency, not the answers'");
});

test("with the board's layer group deleted by hand, Try says why there's nothing to run", async () => {
  const t = scoreboard();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  assert.ok(t.button("Show sample scores"));
  t.ed.change((d) => { d.elements = d.elements.filter((e) => e.id !== "scoreboard"); });
  await t.settle();
  assert.equal(t.log.tried.length, 0, "nothing tried");
  assert.match(t.msg(), /no board to run: its layer group scoreboard isn't in the design\. Undo, or change an answer, brings it back/);
  assert.ok(!t.host.all().some((x) => x.tagName === "BUTTON" && x.textContent === "Show sample scores"));
});

test("Undo past a split onto an earlier build of the same ids gives them back too", async () => {
  const t = panel();
  await t.settle();
  t.ed.addRule({ id: "mine", when: "death", actions: [{ act: "reset", counter: "timer" }] });
  await t.button("Next").click();
  await t.button("Next").click();
  const colour = t.labelled("Numbers");
  colour.value = "#00ff80";
  await colour.fire("input");
  await t.settle();
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Back").click();
  await t.pick("Stop", "death");
  assert.ok(t.ed.element("timer_2"));
  t.ed.undo(); // the split
  t.ed.undo(); // the hand edit
  t.ed.undo(); // the colour: the first build
  await t.settle();
  assert.equal(t.ed.element("timer-text").opts.color, "#ffffff");
  assert.ok(t.ed.design.rules.some((r) => r.id === "mine"));
  await t.button("Back").click();
  await t.button("The arena's timer").click();
  await t.settle();
  assert.deepEqual(t.ed.design.counters, [], "the answers took the counter away");
  assert.match(t.msg(), /Rule mine still names counter timer: the answers no longer make it/);
});

test("ids the recipe makes again after a split are its own: taking them away is the answers' doing", async () => {
  const t = panel();
  await t.settle();
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Next").click();
  await t.pick("Stop", "death");
  assert.ok(t.ed.element("timer_2"));
  // The author deletes both timers; their rule naming counter timer stays.
  t.ed.change((d) => {
    d.counters = [];
    d.elements = d.elements.filter((e) => !/^timer(_2)?(-|$)/.test(e.id));
  });
  t.ed.addRule({ id: "mine", when: "death", actions: [{ act: "reset", counter: "timer" }] });
  await t.settle();
  await t.pick("Stop", "none"); // the recipe makes its timer again, by the free id timer
  assert.deepEqual(t.ed.design.counters.map((c) => c.id), ["timer"]);
  await t.button("Back").click();
  await t.button("The arena's timer").click();
  await t.settle();
  assert.deepEqual(t.ed.design.counters, []);
  assert.match(t.msg(), /Rule mine still names counter timer: the answers no longer make (it|them)/);
});

test("the Try step comes back when Undo brings back the board's layer group", async () => {
  const t = scoreboard();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  t.ed.change((d) => { d.elements = d.elements.filter((e) => e.id !== "scoreboard"); });
  await t.settle();
  assert.match(t.msg(), /no board to run/, "the step says so at once");
  assert.ok(!t.host.all().some((x) => x.tagName === "BUTTON" && x.textContent === "Show sample scores"));
  t.ed.undo();
  await t.settle();
  assert.ok(t.button("Show sample scores"), "the board is back, and so is its button");
  assert.doesNotMatch(t.msg(), /no board to run/);
});

test("a build that changes nothing while a split is undone leaves the split as it was for Redo", async () => {
  const t = panel();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  const colour = t.labelled("Numbers");
  colour.value = "#00ff80";
  await colour.fire("input");
  await t.settle();
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Back").click();
  await t.pick("Stop", "death");
  t.ed.undo(); // the split
  t.ed.undo(); // the hand edit: the colour's build
  await t.settle();
  await t.pick("Stop", "none"); // the answers as they were: the same build, no change, Redo kept
  assert.ok(t.ed.canRedo);
  t.ed.redo();
  t.ed.redo();
  await t.settle();
  assert.ok(t.ed.element("timer_2"), "the split is back");
  t.ed.change((d) => {
    d.counters = d.counters.filter((c) => c.id !== "timer");
    d.elements = d.elements.filter((e) => e.id !== "timer" && !e.id.startsWith("timer-"));
  });
  await t.settle();
  assert.ok(t.ed.design.rules.some((r) => r.actions.some((x) => x.counter === "timer")), "their rule still names it");
  assert.doesNotMatch(t.msg(), /answers no longer make/, "the split's ids are still the author's");
});

test("a split made by a file edited by hand joins the last answer's undo step, and Undo past it gives its ids back", async () => {
  const t = panel();
  await t.settle();
  const ours = t.files.get("assets/timer-digits-segment.png");
  t.ed.addRule({ id: "mine", when: "death", actions: [{ act: "reset", counter: "timer" }] });
  await t.button("Next").click();
  await t.button("Next").click();
  const colour = t.labelled("Numbers");
  colour.value = "#00ff80";
  await colour.fire("input");
  await t.settle();
  t.files.set("assets/timer-digits-segment.png", new Uint8Array([9, 9])); // the author's font
  await t.button("Back").click();
  await t.pick("Stop", "death");
  assert.ok(t.ed.element("timer_2"), "a split");
  t.ed.undo(); // the colour and the split, one step
  await t.settle();
  assert.ok(!t.ed.element("timer_2"));
  assert.equal(t.ed.element("timer-text").opts.color, "#ffffff");
  t.files.set("assets/timer-digits-segment.png", ours); // the recipe's font again
  await t.button("Back").click();
  await t.button("The arena's timer").click();
  await t.settle();
  assert.deepEqual(t.ed.design.counters, [], "the answers took the counter away");
  assert.match(t.msg(), /Rule mine still names counter timer: the answers no longer make it/);
});

test("deleting all of the new build by hand, back to the state before the split, isn't Undo: the split stays", async () => {
  const t = panel();
  await t.settle();
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer-box").opts.alpha = 1; });
  await t.button("Next").click();
  await t.pick("Stop", "death");
  assert.ok(t.ed.element("timer_2"));
  // Everything the split added, in one change: the design is as it was just before the split.
  const before = t.ed.past.at(-1);
  t.ed.change((d) => { Object.assign(d, JSON.parse(before).design); });
  assert.equal(t.ed.snapshot(), before);
  await t.settle();
  t.ed.change((d) => { d.elements.push({ id: "mine", kind: "text", text: "hi", x: 0, y: 0, opts: {} }); });
  await t.settle();
  t.ed.change((d) => {
    d.counters = d.counters.filter((c) => c.id !== "timer");
    d.elements = d.elements.filter((e) => e.id !== "timer" && !e.id.startsWith("timer-"));
  });
  await t.settle();
  assert.ok(t.ed.design.rules.some((r) => r.actions.some((x) => x.counter === "timer")), "their rule still names it");
  assert.doesNotMatch(t.msg(), /answers no longer make/, "the split's ids are still the author's");
});

// ---- the kill feed -------------------------------------------------------------------------------

const killFeed = (opts = {}) => panel({ recipe: KILL_FEED, ...opts });
const feedOf = (t) => t.ed.element("killfeed-lines");

test("the kill feed is made at once, and Next walks its steps", async () => {
  const t = killFeed();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["killfeed", "killfeed-lines"]);
  assert.deepEqual(t.ed.design.rules.map((r) => r.when), ["kill"]);
  assert.equal(t.title(), "1. Which kills");
  assert.match(t.host.textContent, /The feed's parts are rebuilt from these answers/);
  assert.doesNotMatch(t.host.textContent, /timer|banner/i);
  const titles = [];
  for (let i = 0; i < 5; i++) { await t.button("Next").click(); titles.push(t.title()); }
  assert.deepEqual(titles, ["2. What a line says", "3. How it looks", "4. Where it starts", "5. Sound", "6. Try it"]);
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "Made");
  assert.equal(t.host.all().filter((x) => x.tagName === "LI").length, 2);
});

test("the feed's kills and words change its rules and lines in place, one undo step for all of it", async () => {
  const t = killFeed();
  await t.settle();
  await t.button("Only kills I'm in").click();
  await t.settle();
  assert.deepEqual(t.ed.design.rules.map((r) => r.when), ["kill.mine", "death"]);
  assert.match(t.host.textContent, /The kills you make and the times you're killed/);
  await t.button("Next").click();
  await t.labelled("Between the names").type("fragged");
  await t.settle();
  assert.equal(feedOf(t).feed.line[1].text, " fragged ");
  await t.labelled("Between the names").type(" ");
  await t.settle();
  assert.match(t.msg(), /Say what goes between the two names/);
  assert.ok(t.button("Next").disabled);
  assert.equal(feedOf(t).feed.line[1].text, " fragged ", "the last good feed stays");
  await t.labelled("Between the names").type("->");
  const bounty = t.labelled("Show the bounty");
  bounty.checked = true;
  await bounty.fire("change");
  await t.settle();
  assert.deepEqual(feedOf(t).feed.line.map((p) => p.text), ["{event.killer.name}", " -> ", "{event.killed.name} ({event.bounty})"]);
  t.ed.undo();
  assert.deepEqual(t.ed.design.elements, []);
});

test("the feed's look and place change it in place", async () => {
  const t = killFeed({ fonts: [{ path: "assets/big.png", width: 512, height: 192 }] });
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  assert.equal(t.title(), "3. How it looks");
  const styles = t.host.all().filter((x) => x.className === "c2-rstyle").map((x) => x.textContent);
  assert.deepEqual(styles, ["KillThe client's font", "big.png"]);
  await t.host.all().find((x) => x.className === "c2-rstyle" && x.textContent === "big.png").click();
  await t.settle();
  assert.equal(feedOf(t).opts.font, "assets/big.png");
  await t.enter("Lines it keeps", "3");
  assert.equal(feedOf(t).feed.max, 3);
  assert.equal(t.ed.element("killfeed").panel.h, 3 * 18);
  await t.enter("Lines it keeps", "9");
  assert.match(t.msg(), /1 to 6 lines/);
  assert.equal(feedOf(t).feed.max, 3, "the last good feed stays");
  await t.enter("Lines it keeps", "4");
  await t.button("At the bottom").click();
  await t.settle();
  assert.equal(feedOf(t).feed.newest, "bottom");
  await t.enter("Seconds each line stays", "6.5");
  await t.enter("Seconds it fades", "1");
  assert.deepEqual([feedOf(t).feed.life, feedOf(t).feed.fade], [6.5, 1]);
  await t.button("Next").click();
  assert.match(t.host.textContent, /top right of the screen, under the energy number and status lines and left of the timed effects \(158 units in, 81 down\), clear of the client.s own HUD on most screens\..*the client slides the feed to the nearest free place beside where it starts \(or, in newer clients, the nearest free place anywhere\); when it finds none, it stacks the feed in the top right corner\./);
  await t.host.all().find((x) => x.getAttribute?.("aria-label") === "bottom left").click();
  await t.settle();
  assert.equal(t.ed.element("killfeed").anchor, "bottom-left");
  assert.deepEqual([feedOf(t).x, feedOf(t).y], [4, 0]);
  await t.button("Large").click();
  await t.settle();
  assert.equal(feedOf(t).feed.gap, 26);
});

test("the feed's kill sound: a tone with its own rule beside the line for every kill, gone with its answer", async () => {
  const t = killFeed();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  assert.equal(t.title(), "5. Sound");
  await t.pick("When I make a kill", "tone");
  assert.ok(t.files.has("sounds/killfeed-kill.wav"));
  assert.deepEqual(t.ed.design.rules.map((r) => [r.when, r.actions.map((x) => x.act)]), [["kill", ["show"]], ["kill.mine", ["sound"]]]);
  await t.pick("When I make a kill", "none");
  assert.ok(!t.files.has("sounds/killfeed-kill.wav"), "the tone goes with its answer");
  assert.deepEqual(t.ed.design.rules.map((r) => r.when), ["kill"]);
});

test("Try it adds lines on the stage: a kill, mine, my death, and enough to push the oldest out", async () => {
  const t = killFeed();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  assert.equal(t.title(), "6. Try it");
  await t.button("A kill in the arena").click();
  await t.button("I make a kill").click();
  await t.button("I'm killed").click();
  await t.button("Fill it").click();
  const k = ["kill", ""], m = ["kill.mine", ""], d = ["death", ""];
  assert.deepEqual(t.log.fired, [
    { steps: [k], every: 0.6 }, { steps: [m], every: 0.6 }, { steps: [d], every: 0.6 },
    { steps: [k, m, d, k, m, d], every: 0.6 }]);
  assert.match(t.host.textContent, /6 kills within one line.s life: one more than it keeps/);
  assert.match(t.host.textContent, /two other pilots/);
  assert.match(t.host.textContent, /your name in My team.s colour \(empty offline\), the victim.s in Other teams./);
  assert.match(t.host.textContent, /Offline, the stage.s ship has no name, so your side of a line is empty here; in a zone it shows your name\./);
});

test("Try it for only my kills says another's kill is left out, and fills with mine", async () => {
  const t = killFeed();
  await t.settle();
  await t.button("Only kills I'm in").click();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  assert.match(t.host.textContent, /not yours, so the feed leaves it out/);
  await t.button("Fill it").click();
  const m = ["kill.mine", ""], d = ["death", ""];
  assert.deepEqual(t.log.fired, [{ steps: [m, d, m, d, m, d], every: 0.6 }]);
});

test("without the live client, the feed's Try it says how to turn it on", async () => {
  const t = killFeed({ canFire: () => false });
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  assert.match(t.host.textContent, /Turn on the live client to try it here/);
  assert.ok(!t.button("Fill it"));
});

test("Fill it brings every kill within one line's life, so a short life still fills the feed", async () => {
  const t = killFeed();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  assert.equal(t.title(), "3. How it looks");
  await t.enter("Seconds each line stays", "0.5");
  await t.enter("Lines it keeps", "6");
  for (let i = 0; i < 3; i++) await t.button("Next").click();
  await t.button("Fill it").click();
  const k = ["kill", ""], m = ["kill.mine", ""], d = ["death", ""];
  // 7 kills in 80% of half a second: the first line is still shown when the seventh comes.
  assert.deepEqual(t.log.fired, [{ steps: [k, m, d, k, m, d, k], every: 0.066 }]);
  assert.ok(6 * 0.066 < 0.5);
  assert.match(t.host.textContent, /7 kills within one line.s life: one more than it keeps, so the oldest goes/);
  // A long life keeps them 0.6 s apart, easy to follow.
  for (let i = 0; i < 3; i++) await t.button("Back").click();
  await t.enter("Seconds each line stays", "30");
  for (let i = 0; i < 3; i++) await t.button("Next").click();
  await t.button("Fill it").click();
  assert.equal(t.log.fired.at(-1).every, 0.6);
});

test("the Player moves it help and a recipe's place note say the same of where the client moves a panel", async () => {
  const slide = (thing) => `the client slides ${thing} to the nearest free place beside where it starts (or, in newer clients, the nearest free place anywhere); when it finds none, it stacks ${thing} in`;
  assert.ok(PANEL_FIELD.does.includes(slide("it")), PANEL_FIELD.does);
  assert.match(PANEL_FIELD.does, /stacks it in a corner: a bottom one if its anchor is on the bottom row \(else a top one\), on the left if its anchor is in the left column \(else on the right\)\./);
  const t = killFeed();
  await t.settle();
  for (let i = 0; i < 3; i++) await t.button("Next").click();
  assert.equal(t.title(), "4. Where it starts");
  assert.ok(t.host.textContent.includes(slide("the feed")), t.host.textContent);
});

// ---- event sounds -------------------------------------------------------------------------------

const eventSounds = (opts = {}) => panel({ recipe: EVENT_SOUNDS, ...opts });
const turn = async (t, label, on = true) => { const c = t.labelled(label); c.checked = on; await c.fire("change"); await t.settle(); };

test("event sounds are made at once, with nothing on the HUD, and Next walks their steps", async () => {
  const t = eventSounds();
  await t.settle();
  assert.deepEqual(t.ed.design.elements, []);
  assert.deepEqual(t.ed.design.rules.map((r) => [r.when, r.actions[0].asset]), [["kill.mine", "sounds/events-mykill.wav"], ["death", "sounds/events-mydeath.wav"]]);
  assert.deepEqual([...t.files.keys()], ["sounds/events-mykill.wav", "sounds/events-mydeath.wav"]);
  assert.equal(t.title(), "1. Which moments");
  assert.match(t.host.textContent, /The sound set's parts are rebuilt from these answers/);
  assert.match(t.host.textContent, /Pick up to 7\./);
  assert.match(t.host.textContent, /The 8 starts a second are shared by every moment: in a busy arena, a frequent one like “a kill that isn't mine” can crowd out the others\./);
  const titles = [];
  for (let i = 0; i < 2; i++) { await t.button("Next").click(); titles.push(t.title()); }
  assert.deepEqual(titles, ["2. Sounds", "3. Try it"]);
  await t.button("Finish").click();
  await t.settle();
  assert.equal(t.title(), "Made");
  assert.equal(t.host.all().filter((x) => x.tagName === "LI").length, 4);
});

test("a moment's setting is asked for only while it's on, and its rule follows the answers", async () => {
  const t = eventSounds();
  await t.settle();
  assert.equal(t.labelled("The streak"), null);
  // Each moment is a row of the grid: its switch, and its setting's cell (empty while it's off or has none).
  const rows = () => t.host.all().filter((x) => x.className === "c2-rmoment");
  assert.equal(rows().length, 9);
  for (const r of rows()) assert.deepEqual(r.children.map((c) => c.tagName), ["LABEL", "SPAN"]);
  await turn(t, "My streak reaches…");
  assert.deepEqual(rows().map((r) => r.children.length), Array(9).fill(2));
  await t.enter("The streak", "3");
  assert.deepEqual(t.ed.design.rules.at(-1), { id: "r3", when: "streak", cond: { streak_is: 3 }, actions: t.ed.design.rules.at(-1).actions });
  await t.enter("The streak", "12");
  assert.match(t.msg(), /The streak is 2 to 10 kills\./);
  assert.ok(t.button("Next").disabled);
  assert.deepEqual(t.ed.design.rules.at(-1).cond, { streak_is: 3 }, "the last good rules stay");
  await t.enter("The streak", "4");
  await turn(t, "An arena message says…");
  assert.match(t.msg(), /Say what the arena message contains\./);
  await t.labelled("The arena message contains").type("Round over");
  await t.settle();
  assert.deepEqual(t.ed.design.rules.at(-1).cond, { contains: "Round over" });
  assert.equal(t.labelled("The arena message contains").maxLength, 64);
  await turn(t, "I press a key");
  await t.pick("The key", "F3");
  assert.equal(t.ed.design.rules.at(-1).when, "key.F3");
  assert.deepEqual(t.ed.design.rules.map((r) => r.when), ["kill.mine", "death", "streak", "chat.arena", "key.F3"]);
  await turn(t, "I die", false);
  assert.deepEqual(t.ed.design.rules.map((r) => r.when), ["kill.mine", "streak", "chat.arena", "key.F3"]);
  assert.ok(!t.files.has("sounds/events-mydeath.wav"), "its tone goes with it");
  await turn(t, "My streak reaches…", false);
  assert.equal(t.labelled("The streak"), null);
});

test("an eighth moment holds Next and says why", async () => {
  const t = eventSounds();
  await t.settle();
  for (const l of ["My streak reaches…", "A kill that isn't mine", "A goal is scored", "A flag game is won", "I enter an arena"]) await turn(t, l);
  assert.equal(t.ed.design.rules.length, 7);
  await turn(t, "I press a key");
  assert.match(t.msg(), /At most 7 moments: the client starts at most 8 of a pack's sounds a second, and this leaves room for one more\./);
  assert.ok(t.button("Next").disabled);
  assert.equal(t.ed.design.rules.length, 7, "the last good set stays");
  await turn(t, "A flag game is won", false);
  assert.ok(!t.button("Next").disabled);
  assert.deepEqual(t.ed.design.rules.map((r) => r.when).at(-1), "key.F8");
});

test("sounds: a row and a volume for each moment that's on; a pack sound is used where it is", async () => {
  const t = eventSounds({ sounds: ["sounds/boom.ogg"] });
  await t.settle();
  await turn(t, "A goal is scored");
  await turn(t, "My streak reaches…");
  await turn(t, "My streak reaches…", false);
  await turn(t, "I press a key");
  await t.button("Next").click();
  assert.equal(t.title(), "2. Sounds");
  assert.ok(t.labelled("I press F8") && t.labelled("I press F8: volume"), "a row is named with its setting");
  await t.button("Back").click();
  await turn(t, "I press a key", false);
  await t.button("Next").click();
  assert.ok(t.labelled("I make a kill") && t.labelled("I die") && t.labelled("A goal is scored"));
  assert.equal(t.labelled("A kill that isn't mine"), null, "a moment that's off has no row");
  await t.pick("I make a kill", "pack");
  assert.deepEqual(t.ed.design.rules[0].actions, [{ act: "sound", asset: "sounds/boom.ogg", volume: 1, key: t.ed.design.rules[0].actions[0].key }]);
  assert.ok(!t.files.has("sounds/events-mykill.wav"), "the tone it replaced goes");
  await t.enter("A goal is scored: volume", "40");
  assert.equal(t.ed.design.rules[2].actions[0].volume, 0.4);
  await t.enter("A goal is scored: volume", "0");
  assert.match(t.msg(), /A volume is 10 to 100%\./);
  await t.enter("A goal is scored: volume", "60");
  assert.ok(t.labelled("I die: volume"));
  await t.pick("I die", "none");
  assert.equal(t.labelled("I die: volume"), null, "no volume without a sound");
  assert.match(t.msg(), /Give “I die” a sound, or turn it off in Moments\./);
  assert.ok(t.button("Next").disabled);
  assert.match(t.host.textContent, /the player's own volume and mute, and the client's Packs volume; a player can mute the pack in the Packs menu/);
  assert.match(t.host.textContent, /no more than 8 start in a second/);
});

test("Try it reaches the longest streak: a death, then all ten kills", async () => {
  const t = eventSounds();
  await t.settle();
  await turn(t, "My streak reaches…");
  await t.enter("The streak", "10");
  await t.button("Next").click();
  await t.button("Next").click();
  await t.button("My streak reaches 10").click();
  assert.deepEqual(t.log.fired, [{ steps: [["death", ""], ...Array(10).fill(["kill.mine", ""])], every: 0.25 }]);
  assert.match(t.host.textContent, /a death, then 10 kills/);
});

test("a hand edit to one of the sound set's rules makes it the author's, and the next answer says so", async () => {
  const t = eventSounds();
  await t.settle();
  t.ed.change((d) => { d.rules[0].actions[0].volume = 0.5; });
  await t.settle();
  await turn(t, "A goal is scored");
  const said = /The sound set's rules were changed by hand, so rules r1 and r2 are yours now: these answers make new rules beside them\. Delete one set in the When tab if you don't want both\./;
  assert.match(t.host.textContent, said);
  assert.equal(t.ed.design.rules.find((r) => r.id === "r1").actions[0].volume, 0.5, "the author's rule is kept as they left it");
  assert.deepEqual(t.ed.design.rules.map((r) => r.when), ["kill.mine", "death", "kill.mine", "death", "goal"], "and the answers' own beside it");
  // Undo past the new set gives the old one back to the recipe, and the note goes; Redo brings it back.
  t.ed.undo();
  await t.settle();
  assert.doesNotMatch(t.host.textContent, said);
  t.ed.redo();
  await t.settle();
  assert.match(t.host.textContent, said);
  // The author deletes one of their two: the note names the one left, at once.
  t.ed.change((d) => { d.rules.splice(d.rules.findIndex((r) => r.id === "r2"), 1); });
  await t.settle();
  assert.match(t.host.textContent, /so rule r1 is yours now: these answers make new rules beside it\./);
  assert.doesNotMatch(t.host.textContent, /r1 and r2/);
});

test("the split note stays while any of the sound set's rules is left: its first deleted, another changed", async () => {
  const t = eventSounds();
  await t.settle();
  t.ed.change((d) => { d.rules.shift(); d.rules[0].actions[0].volume = 0.3; });
  await t.settle();
  await turn(t, "A goal is scored");
  assert.match(t.host.textContent, /The sound set's rules were changed by hand, so rule r2 is yours now: these answers make new rules beside it\./,
    "r1 is the new set's now: it took the deleted rule's id");
  assert.deepEqual(t.ed.design.rules.map((r) => [r.id, r.when]), [["r2", "death"], ["r1", "kill.mine"], ["r3", "death"], ["r4", "goal"]]);
  assert.equal(t.ed.design.rules.find((r) => r.id === "r2").actions[0].volume, 0.3);
});

test("Try it makes each moment happen on the stage; a streak starts from a death; a key says how, and entering an arena restarts the pack", async () => {
  const t = eventSounds();
  await t.settle();
  await turn(t, "My streak reaches…");
  await t.enter("The streak", "3");
  for (const l of ["A kill that isn't mine", "A goal is scored", "I enter an arena", "I press a key"]) await turn(t, l);
  await t.button("Next").click();
  await t.button("Next").click();
  assert.equal(t.title(), "3. Try it");
  for (const b of ["I make a kill", "I die", "My streak reaches 3", "A kill that isn't mine", "A goal is scored"]) await t.button(b).click();
  const m = ["kill.mine", ""];
  assert.deepEqual(t.log.fired, [
    { steps: [m], every: 0.25 }, { steps: [["death", ""]], every: 0.25 }, { steps: [["death", ""], m, m, m], every: 0.25 },
    { steps: [["kill", ""]], every: 0.25 }, { steps: [["goal", "0"]], every: 0.25 }]);
  assert.match(t.host.textContent, /a death, then 3 kills/);
  assert.match(t.host.textContent, /I press F8: click the stage, then press it\./);
  assert.equal(t.button("I press a key"), null);
  await t.button("I enter an arena: restart the pack").click();
  assert.equal(t.log.restarts, 1);
  assert.match(t.host.textContent, /the pack starts again in the arena/);
});

test("without the live client, event sounds' Try it says how to turn it on", async () => {
  const t = eventSounds({ canFire: () => false });
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  assert.match(t.host.textContent, /Turn on the live client to try it here/);
  assert.equal(t.button("I make a kill"), null);
});

// ---- ship aura ----

const shipAura = (opts = {}) => panel({ recipe: SHIP_AURA, ...opts });
const pressed = (t, group) => t.host.labelled(group).all().filter((b) => b.tagName === "BUTTON" && b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);

test("the ship aura is made at once: a glow following my ship, under it, and its picture", async () => {
  const t = shipAura();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => [e.id, e.kind, e.layer, e.follow, e.asset]), [["aura", "image", "under", "me", "assets/aura-glow.png"]]);
  assert.deepEqual(t.ed.design.rules, []);
  assert.deepEqual([...t.files.keys()], ["assets/aura-glow.png"]);
  assert.equal(t.title(), "1. Look");
  for (const [group, on] of [["Shape", "Glow"], ["Drawn", "Under my ship"], ["Pulse", "Gentle"], ["Spin", "Off"]]) assert.deepEqual(pressed(t, group), [on], group);
  assert.ok(t.labelled("How the aura looks around your ship"), "a preview of it");
  assert.match(t.host.textContent, /A still at the game's size, on a dark map: the game adds the pulse and spin\./);
});

test("the look's answers change the image: shape, colour, size, opacity, over the ship, pulse and spin", async () => {
  const t = shipAura();
  await t.settle();
  await t.button("Sparks").click();
  await t.settle();
  assert.deepEqual(pressed(t, "Shape"), ["Sparks"]);
  assert.match(t.host.textContent, /Eight soft dots in a ring: a spin shows only on this one\./);
  const c = t.labelled("Colour");
  c.value = "#ff8800";
  await c.fire("input");
  await t.settle();
  await t.enter("Size", "96");
  await t.enter("Opacity", "50");
  await t.button("Over my ship").click();
  await t.settle();
  await t.button("Strong").click();
  await t.settle();
  await t.button("Fast").click();
  await t.settle();
  const [e] = t.ed.design.elements;
  assert.deepEqual([e.layer, e.asset, e.x, e.y, e.w, e.h], ["world", "assets/aura-sparks.png", -48, -48, 96, 96]);
  assert.deepEqual(e.opts, { tint: "#ff8800", alpha: 0.5, blend: "add", pulse: { rate: 1.2, scale: 0.72 }, spin: 6.2832 });
  assert.deepEqual([...t.files.keys()], ["assets/aura-sparks.png"], "the glow's picture goes with the glow");
});

test("a spinning glow or ring says the spin shows on sparks; a size out of range holds Next", async () => {
  const t = shipAura();
  await t.settle();
  const note = /A glow or a ring looks the same as it turns: spin shows on sparks\./;
  assert.doesNotMatch(t.host.textContent, note, "no spin: no note");
  await t.button("Slow").click();
  await t.settle();
  assert.match(t.host.textContent, note);
  await t.button("Ring").click();
  await t.settle();
  assert.match(t.host.textContent, note, "a ring is round too");
  await t.button("Sparks").click();
  await t.settle();
  assert.doesNotMatch(t.host.textContent, note);
  await t.enter("Size", "300");
  assert.match(t.host.textContent, /The aura is 24 to 160 pixels across\./);
  assert.equal(t.button("Next").disabled, true);
  assert.equal(t.ed.design.elements[0].w, 64, "the last good build stays");
});

test("When: after a kill asks its seconds, on a streak its kills, and each makes its rules", async () => {
  const t = shipAura();
  await t.settle();
  await t.button("Next").click();
  await t.settle();
  assert.equal(t.title(), "2. When");
  assert.deepEqual(pressed(t, "Shows"), ["Always"]);
  assert.equal(t.labelled("Seconds it stays"), null);
  await t.button("After a kill").click();
  await t.settle();
  await t.enter("Seconds it stays", "4");
  assert.deepEqual(t.ed.design.rules.map((r) => [r.when, r.actions[0].act]), [["kill.mine", "show"], ["death", "hide"], ["arena_enter", "hide"]]);
  assert.deepEqual([t.ed.design.elements[0].visible, t.ed.design.elements[0].life], ["shown", 4]);
  assert.match(t.host.textContent, /Another kill while it shows starts its time again; when you die or change arenas it fades at once\./);
  await t.button("On a streak").click();
  await t.settle();
  assert.equal(t.labelled("Seconds it stays"), null);
  await t.enter("The streak", "6");
  assert.deepEqual(t.ed.design.rules.map((r) => [r.when, r.cond?.streak_is ?? null]), [["streak", 6], ["death", null], ["arena_enter", null]]);
  await t.enter("The streak", "1");
  assert.match(t.host.textContent, /The streak is 2 to 10 kills\./);
  await t.button("Always").click();
  await t.settle();
  assert.deepEqual(t.ed.design.rules, [], "always: its rules go");
  assert.equal(t.ed.design.elements[0].visible, undefined);
});

test("Try it fires a kill, a streak from a death, and a death; entering an arena and always restart the pack", async () => {
  const t = shipAura();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  await t.settle();
  assert.equal(t.title(), "3. Try it");
  await t.button("Restart the pack").click();
  assert.equal(t.log.restarts, 1);
  await t.button("Back").click();
  await t.settle();
  await t.button("On a streak").click();
  await t.settle();
  await t.enter("The streak", "3");
  await t.button("Next").click();
  await t.settle();
  await t.button("My streak reaches 3").click();
  await t.button("I die").click();
  await t.button("I enter an arena: restart the pack").click();
  assert.equal(t.log.restarts, 2, "entering an arena: the stage restarts the pack");
  const k = ["kill.mine", ""];
  assert.deepEqual(t.log.fired, [{ steps: [["death", ""], k, k, k], every: 0.25 }, { steps: [["death", ""]], every: 0.25 }]);
  await t.button("Back").click();
  await t.settle();
  await t.button("After a kill").click();
  await t.settle();
  await t.button("Next").click();
  await t.settle();
  await t.button("I make a kill").click();
  assert.deepEqual(t.log.fired.at(-1), { steps: [k], every: 0.25 });
  assert.match(t.host.textContent, /it shows for 3 s/);
});

test("the ship aura's Try it without the live client says how to turn it on", async () => {
  const t = shipAura({ canFire: () => false });
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  await t.settle();
  assert.match(t.host.textContent, /Turn on the live client to try it here/);
  assert.equal(t.button("Restart the pack"), null);
});

// ---- Multi Kill ----

const multiKill = (opts = {}) => panel({ recipe: MULTI_KILL, ...opts });
const killRules = (t) => t.ed.design.rules.filter((r) => r.when === "kill.mine");

test("Multi Kill is made at once: the banner, a rule a count up to DECA, the arena rule and the rising notes", async () => {
  const t = multiKill();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["multikill", "multikill-ribbon", "multikill-title", "multikill-count"]);
  assert.equal(killRules(t).length, 9);
  assert.deepEqual(t.ed.design.rules.at(-1).when, "arena_enter");
  assert.equal([...t.files.keys()].length, 9);
  assert.equal(t.title(), "1. Kills in a row");
  assert.match(t.host.textContent, /Only your own kills count\. A longer gap, or your death, starts the count again\./);
  assert.match(t.host.textContent, /DECA KILL also shows for every count above 10\./);
  assert.match(t.host.textContent, /Entering another arena hides the banner and starts the count again\./);
  const titles = [];
  for (let i = 0; i < 5; i++) { await t.button("Next").click(); titles.push(t.title()); }
  assert.deepEqual(titles, ["2. What it says", "3. How it looks", "4. Where it starts", "5. Sound and burst", "6. Try it"]);
});

test("Multi Kill's gap and top change the rules; a gap out of range holds Next", async () => {
  const t = multiKill();
  await t.settle();
  await t.enter("Seconds between kills", "1.5");
  assert.ok(killRules(t).every((r) => r.within === 1.5));
  await t.button("5").click();
  await t.settle();
  assert.deepEqual(killRules(t).map((r) => r.cond), [{ chain_is: 2 }, { chain_is: 3 }, { chain_is: 4 }, { chain_at_least: 5 }]);
  assert.match(t.host.textContent, /PENTA KILL also shows for every count above 5\./);
  assert.equal([...t.files.keys()].length, 4, "a note a count: the ones above the top go");
  // The burst's start (4) stays; lowered below it, the top brings it down, and raising the top keeps it there.
  await t.button("3").click();
  await t.settle();
  await t.button("10").click();
  await t.settle();
  assert.deepEqual(killRules(t).map((r) => r.actions.some((x) => x.act === "burst")), [false, true, true, true, true, true, true, true, true],
    "the burst starts at 3, where the lower top put it");
  await t.button("5").click();
  await t.settle();
  await t.enter("Seconds between kills", "12");
  assert.match(t.msg(), /within 1 to 10 seconds/);
  assert.ok(t.button("Next").disabled);
  assert.ok(killRules(t).every((r) => r.within === 1.5), "the last good design stays");
});

test("Multi Kill's top note shows the title as the banner will", async () => {
  const t = multiKill();
  await t.settle();
  await t.button("Next").click();
  await t.labelled("10 in a row and up").type("  DECA!  ");
  await t.button("Back").click();
  await t.settle();
  assert.match(t.host.textContent, /DECA! also shows for every count above 10\./);
  assert.doesNotMatch(t.host.textContent, / {2}DECA!/);
});

test("Multi Kill's words: a title a count, the top one and up, and the count line", async () => {
  const t = multiKill();
  await t.settle();
  await t.button("4").click();
  await t.settle();
  await t.button("Next").click();
  assert.ok(t.labelled("2 in a row") && t.labelled("3 in a row") && t.labelled("4 in a row and up"));
  assert.ok(!t.labelled("5 in a row"), "a title it doesn't show isn't asked");
  await t.labelled("4 in a row and up").type("MEGA KILL");
  await t.settle();
  assert.deepEqual(killRules(t).at(-1).actions[0].vars, { title: "MEGA KILL", count: "{chain} IN A ROW" });
  await t.labelled("3 in a row").type("");
  await t.settle();
  assert.match(t.msg(), /Give 3 in a row a title\./);
  await t.labelled("3 in a row").type("TRIPLE");
  const count = t.labelled("Show the count under the title");
  count.checked = false;
  await count.fire("change");
  await t.settle();
  assert.deepEqual(killRules(t).map((r) => r.actions[0].vars), [{ title: "DOUBLE KILL" }, { title: "TRIPLE" }, { title: "MEGA KILL" }]);
  assert.ok(!t.ed.element("multikill-count"));
});

test("Multi Kill's look and place are the streak banner's, and the banner starts at the top under the energy bar", async () => {
  const t = multiKill();
  await t.settle();
  await t.button("Next").click();
  await t.button("Next").click();
  assert.equal(t.title(), "3. How it looks");
  await t.button("Just the words").click();
  await t.settle();
  assert.deepEqual(t.ed.design.elements.map((e) => e.id), ["multikill", "multikill-title", "multikill-count"]);
  await t.enter("Seconds it stays", "3.5");
  assert.equal(t.ed.element("multikill").life, 3.5);
  await t.button("Next").click();
  assert.match(t.host.textContent, /top centre of the screen, just under the energy bar/);
  assert.match(t.host.textContent, /Players can make it up to four times bigger in the client's layout editor\./);
  await t.host.all().find((x) => x.getAttribute?.("aria-label") === "bottom left").click();
  await t.settle();
  assert.equal(t.ed.element("multikill").anchor, "bottom-left");
  assert.equal(t.ed.element("multikill").panel.name, "multikill", "a panel players move and resize");
});

test("Multi Kill's sound and burst: the rising note, one tone for all, no sound, and where the burst starts", async () => {
  const t = multiKill();
  await t.settle();
  for (let i = 0; i < 4; i++) await t.button("Next").click();
  assert.equal(t.title(), "5. Sound and burst");
  assert.equal(t.labelled("With each title").children.find((o) => o.selected)?.value, "rising", "a rising note to start with");
  assert.ok(t.button("Play the first") && t.button("Play the top"));
  assert.match(t.host.textContent, /It grows with the count: 24 particles at 4 in a row, up to 64 from 9 in a row\./);
  await t.pick("The burst starts at", "2");
  assert.equal(killRules(t)[0].actions.find((x) => x.act === "burst").spec.count, 8);
  assert.match(t.host.textContent, /It grows with the count: 8 particles at 2 in a row, up to 64 from 9 in a row\./);
  await t.pick("The burst starts at", "10");
  assert.match(t.host.textContent, /64 particles at 10 in a row and up\./);
  assert.doesNotMatch(t.host.textContent, /up to 64/, "no “up to” from the top");
  await t.pick("The burst starts at", "9");
  assert.match(t.host.textContent, /64 particles at 9 in a row and up\./, "9 and 10 are both 64: no growing");
  await t.pick("With each title", "tone");
  assert.deepEqual([...t.files.keys()], ["sounds/multikill-kill.wav"]);
  assert.ok(killRules(t).every((r) => r.actions.find((x) => x.act === "sound").asset === "sounds/multikill-kill.wav"));
  assert.equal(t.button("Play the first"), null, "the rising note's buttons go with it");
  await t.pick("With each title", "none");
  assert.deepEqual([...t.files.keys()], []);
  assert.ok(killRules(t).every((r) => !r.actions.some((x) => x.act === "sound")));
  await t.pick("With each title", "rising");
  assert.equal([...t.files.keys()].length, 9);
  await t.pick("Burst at my ship", "none");
  assert.ok(killRules(t).every((r) => !r.actions.some((x) => x.act === "burst")));
  assert.equal(t.labelled("The burst starts at"), null);
});

test("Multi Kill's Try it fires each count from a death, kills too far apart, and restarts for an arena", async () => {
  const t = multiKill();
  await t.settle();
  await t.button("3").click();
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  assert.equal(t.title(), "6. Try it");
  assert.deepEqual(["2 in a row", "3 in a row"].map((x) => !!t.button(x)), [true, true]);
  assert.equal(t.button("4 in a row"), null);
  await t.button("3 in a row").click();
  await t.button("Kills too far apart").click();
  await t.button("I enter an arena: restart the pack").click();
  const k = ["kill.mine", ""];
  assert.deepEqual(t.log.fired, [{ steps: [["death", ""], k, k, k], every: 0.5 }, { steps: [["death", ""], k, k, k], every: 3.5 }]);
  assert.equal(t.log.restarts, 1);
  assert.match(t.host.textContent, /3 kills 3\.5 s apart: no banner/);
  assert.match(t.host.textContent, /Each kill button starts with my death, so the count starts from nothing; then the kills come half a second apart \(but for Kills too far apart\)\./);
});

test("Multi Kill's Try it without the live client says how to turn it on", async () => {
  const t = multiKill({ canFire: () => false });
  await t.settle();
  for (let i = 0; i < 5; i++) await t.button("Next").click();
  assert.match(t.host.textContent, /Turn on the live client to try it here/);
  assert.equal(t.button("2 in a row"), null);
});

test("every recipe can be left from any step: Back to the editor keeps what the answers made", async () => {
  for (const recipe of [HUD_TIMER, STREAK_BANNER, TEAM_SCOREBOARD, KILL_FEED, EVENT_SOUNDS, SHIP_AURA, MULTI_KILL]) {
    const t = panel({ recipe });
    await t.settle();
    const made = structuredClone(t.ed.design);
    assert.ok(t.button("Back to the editor"), `${recipe.id}: on the first step`);
    if (t.button("Next") && !t.button("Next").disabled) {
      await t.button("Next").click();
      await t.settle();
      assert.ok(t.button("Back to the editor"), `${recipe.id}: on the second step`);
    }
    await t.button("Back to the editor").click();
    await t.settle();
    assert.ok(t.log.done, `${recipe.id}: closed`);
    assert.deepEqual(t.ed.design, made, `${recipe.id}: what it made stays`);
  }
});
