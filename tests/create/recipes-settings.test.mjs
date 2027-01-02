// The Player settings recipe (recipes.js PLAYER_SETTINGS, its steps in recipe-page.js): the HUD parts
// it offers, the look's [[setting]] rows it writes and the bindings that use them, a setting of the
// author's it uses instead of adding another, keys that keep clear of the author's, its checks,
// and, in the panel, its rows following the design through one undo step.
// Run with: node --test tests/create/
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { page, installDocument, tick, El } from "./dom.mjs";
import { PLAYER_SETTINGS, SETTING_NAME, settingParts, settingWants, settingKeys, settingsProblems, unpatch, applyRecipe, partIds } from "../../static/create/recipes.js";
import { createRecipePanel } from "../../static/create/recipe-page.js";
import { loadLook, LIMITS } from "../../static/create/look.js";
import { Editor, runtimeNeeded } from "../../static/create/editor.js";
import { BIND_RUNTIME } from "../../static/create/bind.js";

// Whether runtime version `v` draws bindings.
const drawsBindings = (v) => v.split(".").map(Number).reduce((c, n, i) => c || n - BIND_RUNTIME.split(".").map(Number)[i], 0) >= 0;
import { BLANK_DESIGN } from "../../static/create/open.js";

const build = (a, design, opts) => PLAYER_SETTINGS.build(a, design, opts);
const answers = (over = {}) => ({ ...PLAYER_SETTINGS.start(), ...over });

// Two HUD parts players can move (a timer with one colour of words, a feed with two), a HUD group
// that isn't one, and a group on the map.
const DESIGN = {
  ...BLANK_DESIGN,
  elements: [
    { id: "timer", kind: "group", layer: "hud", x: 0, y: 0, panel: {} },
    { id: "timer-box", kind: "rect", layer: "hud", parent: "timer", x: 0, y: 0, w: 40, h: 12, opts: { color: "#101010" } },
    { id: "timer-text", kind: "text", layer: "hud", parent: "timer", x: 2, y: 2, text: "1:23", opts: { color: "#ffd040" } },
    { id: "feed", kind: "group", layer: "hud", x: 0, y: 40, panel: {} },
    { id: "feed-row", kind: "group", layer: "hud", parent: "feed", x: 0, y: 0 },
    { id: "feed-who", kind: "text", layer: "hud", parent: "feed-row", x: 0, y: 0, text: "who", opts: { color: "#60E070" } },
    { id: "feed-what", kind: "text", layer: "hud", parent: "feed-row", x: 20, y: 0, text: "what", opts: { color: "#FF6060" } },
    { id: "feed-also", kind: "text", layer: "hud", parent: "feed", x: 0, y: 12, text: "again", opts: { color: "#60e070" } },
    { id: "plain", kind: "text", layer: "hud", parent: "feed", x: 0, y: 24, text: "plain" },
    { id: "loose", kind: "group", layer: "hud", x: 0, y: 80 },
    { id: "map", kind: "group", layer: "world", x: 0, y: 0, panel: {} },
  ],
};
const el = (design, id) => design.elements.find((e) => e.id === id);
const clean = (look) => loadLook(look, null, []);

test("it offers the HUD parts players can move, with the colours their words are drawn in", () => {
  const parts = settingParts(DESIGN);
  assert.deepEqual(parts.map((p) => [p.id, p.canHide, p.colours]), [
    ["timer", true, ["#FFD040"]],
    ["feed", true, ["#60E070", "#FF6060"]],
  ]);
  assert.deepEqual(parts[1].texts.map((t) => t.id), ["feed-who", "feed-what", "feed-also"], "words under its groups too; words with no colour of their own aren't");
  const shown = { ...DESIGN, elements: DESIGN.elements.map((e) => (e.id === "timer" ? { ...e, shown_if: { look: "mode", equals: "hill", default: "hill" } } : e)) };
  assert.equal(settingParts(shown)[0].canHide, false, "a Shown while of the author's stays theirs");
  assert.deepEqual(settingWants(shown, answers({ picks: { timer: { hide: true } } })), []);
});

test("a build writes the settings and the bindings that use them, as the look's own checks take them", async () => {
  const a = answers({ picks: { timer: { hide: true, colour: true }, feed: { colour: true } } });
  const made = await build(a, DESIGN);
  assert.deepEqual(made.settings, [
    { key: "show_timer", type: "bool", name: "Show timer", default: true, player: true },
    { key: "timer_colour", type: "color", name: "Timer colour", default: "#FFD040", player: true },
    { key: "feed_colour", type: "color", name: "Feed colour 1", default: "#60E070", player: true },
    { key: "feed_colour_2", type: "color", name: "Feed colour 2", default: "#FF6060", player: true },
  ]);
  assert.deepEqual(clean(made.settings).problems, []);
  assert.deepEqual([made.elements, made.counters, made.rules, made.files], [[], [], [], []], "it puts no parts of its own in the design");
  const d = applyRecipe(DESIGN, made);
  assert.deepEqual(el(d, "timer").shown_if, { look: "show_timer", equals: true, default: true });
  assert.deepEqual(el(d, "timer-text").opts.color, { look: "timer_colour", default: "#FFD040" });
  assert.deepEqual(["feed-who", "feed-what", "feed-also"].map((id) => el(d, id).opts.color.look), ["feed_colour", "feed_colour_2", "feed_colour"]);
  assert.equal(el(d, "timer-box").opts.color, "#101010", "only words take the colour");
  assert.equal(el(d, "plain").opts, undefined);
  assert.ok(drawsBindings(runtimeNeeded(d)), "bindings need the runtime that draws them");
  assert.deepEqual(unpatch(d, made.patch), DESIGN, "its patch taken back is the design as it was");
  assert.deepEqual(made.made.map((m) => m.what).slice(0, 2), ["The setting show_timer, “Show timer”: each player sets their own", "The setting timer_colour, “Timer colour”: each player sets their own"]);

  const everyone = await build({ ...a, who: "everyone", names: { "show:timer": "  Timer on screen " } }, DESIGN);
  assert.deepEqual(everyone.settings[0], { key: "show_timer", type: "bool", name: "Timer on screen", default: true }, "the zone's: no player key; the name trimmed");
});

test("a setting the author has with the key and type it wants is used as it is, not added again", async () => {
  const theirs = [
    { key: "show_timer", type: "bool", name: "Timer", default: false, player: true },
    { key: "timer_colour", type: "text", name: "Timer words", default: "" },
  ];
  const a = answers({ picks: { timer: { hide: true, colour: true } } });
  const made = await build(a, DESIGN, { look: theirs });
  assert.deepEqual(made.settings.map((r) => r.key), ["timer_colour_2"], "show_timer is theirs; timer_colour is a text, so the colour takes a free key");
  const d = applyRecipe(DESIGN, made);
  assert.deepEqual(el(d, "timer").shown_if, { look: "show_timer", equals: true, default: false }, "with their default");
  assert.equal(el(d, "timer-text").opts.color.look, "timer_colour_2");
  assert.ok(made.made.some((m) => m.what === "Your setting show_timer, “Timer”, used as it is"));
  assert.deepEqual(clean([...theirs, ...made.settings]).problems, []);
  // One per team can't back a Shown while: it's left alone, and the recipe's takes a free key.
  const team = await build(a, DESIGN, { look: [{ key: "show_timer", type: "bool", name: "Teams", default: [true, false], per_team: 2 }] });
  assert.deepEqual(team.settings.map((r) => r.key), ["show_timer_2", "timer_colour"]);
  // Their name isn't the recipe's to check: an empty name typed for it changes nothing.
  assert.deepEqual(settingsProblems({ ...a, names: { "show:timer": "" } }, { design: DESIGN, look: theirs }), {});
});

test("a second build takes back its own settings and bindings, and makes them again rather than reuse them", async () => {
  const first = await build(answers({ picks: { timer: { hide: true, colour: true } } }), DESIGN);
  const d1 = applyRecipe(DESIGN, first);
  const look = [{ key: "other", type: "bool", name: "Other", default: true }, ...first.settings];
  const a2 = answers({ picks: { timer: { hide: true } } });
  const second = await build(a2, d1, { before: partIds(first), look });
  assert.deepEqual(second.settings.map((r) => r.key), ["show_timer"], "its own, made again under the same key");
  assert.ok(!second.made.some((m) => /used as it is/.test(m.what)));
  const d2 = applyRecipe(d1, second, partIds(first));
  assert.equal(el(d2, "timer-text").opts.color, "#ffd040", "the colour it no longer binds is as it was");
  assert.deepEqual(el(d2, "timer").shown_if, { look: "show_timer", equals: true, default: true });
  assert.deepEqual(settingParts(d2, partIds(second))[0].canHide, true, "its own Shown while doesn't count as the author's");
});

test("a field changed by hand since a build is the author's: taking the build back leaves it", async () => {
  const made = await build(answers({ picks: { timer: { hide: true, colour: true } } }), DESIGN);
  const d = applyRecipe(DESIGN, made);
  el(d, "timer-text").opts.color = "#00FF00";
  const back = unpatch(d, made.patch);
  assert.equal(el(back, "timer-text").opts.color, "#00FF00");
  assert.equal(el(back, "timer").shown_if, undefined);
});

test("a row of its own kept in the look is made again in place, and one of another type is kept clear of", async () => {
  const a = answers({ picks: { timer: { hide: true } } });
  const author = { key: "show_timer", type: "color", name: "Theirs", default: "#FFFFFF" }; // not a bool: not reused
  const keyOf = (kept) => settingKeys(DESIGN, a, { settings: [kept.key] }, [author, kept]).rows[0].key;
  assert.equal(keyOf({ key: "show_timer_2", type: "bool", name: "Show timer", default: true }), "show_timer_2", "its own again");
  assert.equal(keyOf({ key: "show_timer_2", type: "color", name: "Odd", default: "#000000" }), "show_timer_3", "never over another type");
  // The build makes the keys the names step shows.
  const odd = { key: "show_timer_2", type: "color", name: "Odd", default: "#000000" };
  const made = await build(a, DESIGN, { before: { settings: [odd.key] }, look: [author, odd] });
  assert.deepEqual(made.settings.map((r) => r.key), ["show_timer_3"]);
  // Made again in place, it counts once: at the limit, it still fits.
  const own = { key: "show_timer_2", type: "bool", name: "Show timer", default: true, player: true };
  const fill = Array.from({ length: LIMITS.settings - 2 }, (_, i) => ({ key: `s${i}`, type: "bool", name: `S${i}`, default: true }));
  assert.equal(settingsProblems(a, { design: DESIGN, before: { settings: [own.key] }, look: [...fill, author, own] }).parts, undefined);
});

test("its checks: something to change, names players can tell apart, and the look's count", () => {
  const p = (a, ctx = {}) => settingsProblems(answers(a), { design: DESIGN, look: [], ...ctx });
  assert.deepEqual(settingsProblems(answers()), {}, "nothing to check against without the design");
  assert.match(p({}).parts, /^Pick something players can change\.$/);
  assert.match(settingsProblems(answers(), { design: BLANK_DESIGN, look: [] }).parts, /no HUD part players can move yet/);
  assert.match(p({ picks: { timer: { hide: true } } }, { look: null }).parts, /manifest\.toml's settings can't be read/);
  assert.deepEqual(p({ picks: { timer: { hide: true } } }), {});
  assert.deepEqual(p({ picks: { gone: { hide: true }, timer: { hide: true } } }), {}, "a part the design no longer has asks for nothing");
  const one = { picks: { timer: { hide: true } } };
  assert.match(p({ ...one, names: { "show:timer": "  " } }).names, new RegExp(`^Each name is ${SETTING_NAME.min} to ${SETTING_NAME.max} characters long\\.$`));
  assert.equal(p({ ...one, names: { "show:timer": "x".repeat(SETTING_NAME.max) } }).names, undefined);
  assert.ok(p({ ...one, names: { "show:timer": "x".repeat(SETTING_NAME.max + 1) } }).names);
  assert.equal(p({ picks: { timer: { hide: true, colour: true } }, names: { "show:timer": "Timer", "colour:timer:#FFD040": "timer " } }).names,
    "Two settings are called “timer”: give each its own name, so players can tell them apart.");
  const full = (n) => Array.from({ length: n }, (_, i) => ({ key: `s${i}`, type: "bool", name: `S${i}`, default: true }));
  assert.equal(p(one, { look: full(LIMITS.settings - 1) }).parts, undefined, "the last one fits");
  assert.equal(p(one, { look: full(LIMITS.settings) }).parts,
    `The look holds ${LIMITS.settings} settings at most, and this makes ${LIMITS.settings + 1}: pick fewer, or delete some on the Look tab.`);
  assert.equal(p({ picks: { timer: { hide: true }, feed: { hide: true } } }, { look: full(LIMITS.settings - 1) }).parts,
    `The look holds ${LIMITS.settings} settings at most, and this makes ${LIMITS.settings + 1}: pick fewer, or delete some on the Look tab.`);
  assert.equal(p(one, { look: [...full(LIMITS.settings - 1), { key: "show_timer", type: "bool", name: "T", default: true }] }).parts, undefined,
    "a setting it uses adds nothing");
  // Its own row these answers don't make again, still in the look (another setting names it), still counts.
  const mineNow = [{ key: "show_timer", type: "bool", name: "Show timer", default: true, player: true },
    { key: "timer_colour", type: "color", name: "Timer colour", default: "#FFD040", player: true }];
  const before = { settings: ["show_timer", "timer_colour"] };
  assert.equal(p(one, { before, look: [...full(LIMITS.settings - 2), ...mineNow] }).parts, undefined, "32: it fits");
  assert.equal(p({ picks: { timer: { hide: true }, feed: { hide: true } } }, { before, look: [...full(LIMITS.settings - 2), ...mineNow] }).parts,
    `The look holds ${LIMITS.settings} settings at most, and this makes ${LIMITS.settings + 1}: pick fewer, or delete some on the Look tab.`,
    "timer_colour stays, so the feed's is one too many");
});

// ---- in the panel ----------------------------------------------------------------------------------

let undoDoc = () => {};
after(() => undoDoc());
Object.defineProperty(El.prototype, "style", { configurable: true, get() { return (this._style ??= {}); } });

/** The recipe's panel on DESIGN, its look rows in `look` (the author's first), as the editor page gives them. */
// `on` carries an earlier panel's editor, look and dropped rows (a second run on the same pack), or its `design`.
function panel(look = [], on = {}) {
  undoDoc();
  const { el: make, body, $ } = page(["e-recipe"]);
  undoDoc = installDocument(body);
  const ed = on.ed ?? new Editor(structuredClone(on.design ?? DESIGN));
  const log = { done: null };
  const rows = on.rows ?? { now: structuredClone(look) };
  const droppedRows = on.droppedRows ?? new Map();
  const p = createRecipePanel({
    el: make, host: $("e-recipe"), recipe: PLAYER_SETTINGS, ed: () => ed,
    putFiles() {}, dropFiles() {}, fonts: () => [], fileBytes: () => undefined, sounds: () => [], addSounds: async () => [],
    canFire: () => false, fire() {}, restart() {}, tryDesign() {}, onDone: (made, parts) => { log.done = { made, parts }; },
    lookRows: () => ({ settings: rows.now, variants: null }),
    putSettings: (add) => {
      for (const r of structuredClone(add)) { const i = rows.now.findIndex((x) => x.key === r.key); if (i >= 0) rows.now[i] = r; else rows.now.push(r); }
    },
    dropSettings: (keys) => { rows.now = rows.now.filter((r) => !keys.includes(r.key)); },
    droppedRows,
  });
  const host = $("e-recipe");
  const settle = async () => { await tick(); await p.settled(); await tick(); };
  const tickBox = async (label) => { const c = host.labelled(label); c.checked = true; await c.fire("change"); await settle(); };
  const keys = () => rows.now.map((r) => r.key);
  const click = async (text) => { await host.all().find((x) => x.tagName === "BUTTON" && x.textContent.trim() === text).click(); await settle(); };
  const untick = async (label) => { const c = host.labelled(label); c.checked = false; await c.fire("change"); await settle(); };
  return { p, ed, rows, droppedRows, host, settle, tickBox, untick, keys, log, click };
}

test("in the panel its rows go in with its answers, and the whole run is one undo step", async () => {
  const theirs = { key: "show_feed", type: "bool", name: "Feed", default: true, player: true };
  const t = panel([theirs]);
  await t.settle();
  assert.deepEqual(t.keys(), ["show_feed"], "nothing picked: nothing made");
  await t.tickBox("timer: Players can hide it");
  await t.tickBox("timer: They can change the colour of its words");
  await t.tickBox("feed: Players can hide it");
  assert.deepEqual(t.keys(), ["show_feed", "show_timer", "timer_colour"], "show_feed is theirs: used, not added again");
  assert.deepEqual(el(t.ed.design, "feed").shown_if, { look: "show_feed", equals: true, default: true });
  assert.ok(drawsBindings(t.ed.design.runtime), "moved to a runtime that draws bindings");
  t.ed.undo();
  assert.deepEqual(t.ed.design, DESIGN, "one Undo takes the whole run back");
  assert.deepEqual(t.rows.now, [theirs], "and its rows, but never the author's");
  t.ed.redo();
  assert.deepEqual(t.keys(), ["show_feed", "show_timer", "timer_colour"], "Redo brings them back");
  assert.equal(el(t.ed.design, "timer-text").opts.color.look, "timer_colour");
});

test("in the panel a row the author changed on the Look tab stays, and an answer taken back takes its row", async () => {
  const t = panel();
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  await t.tickBox("timer: They can change the colour of its words");
  const box = t.host.labelled("timer: They can change the colour of its words");
  box.checked = false;
  await box.fire("change");
  await t.settle();
  assert.deepEqual(t.keys(), ["show_timer"], "the colour it no longer wants goes");
  assert.equal(el(t.ed.design, "timer-text").opts.color, "#ffd040");
  // The author makes it theirs on the Look tab: off to start with, under their own name.
  Object.assign(t.rows.now[0], { name: "Timer shown", default: false });
  await t.tickBox("timer: They can change the colour of its words");
  assert.deepEqual(t.keys(), ["show_timer", "timer_colour"], "theirs is used, not made again beside it");
  assert.deepEqual(t.rows.now[0], { key: "show_timer", type: "bool", name: "Timer shown", default: false, player: true });
  assert.deepEqual(el(t.ed.design, "timer").shown_if, { look: "show_timer", equals: true, default: false }, "with their default");
  t.host.all().find((x) => x.tagName === "BUTTON" && x.textContent.trim() === "Next").click();
  assert.match(t.host.textContent, /Your setting show_timer, used as it is/);
  assert.equal(t.host.labelled("Name of the setting: Shows or hides timer"), null);
  t.ed.undo();
  assert.deepEqual(t.keys(), ["show_timer"], "changed by hand: the author's now");
});

test("in the panel a row another setting's Show if or the pack's Lua names stays when the design lets it go", async () => {
  const t = panel();
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  await t.tickBox("timer: They can change the colour of its words");
  // The author's setting shown only while the recipe's is on, and main.lua reading the colour.
  t.rows.now.push({ key: "seconds", type: "bool", name: "Seconds", default: true, show_if: { key: "show_timer", equals: true } });
  t.ed.change((d, scripts) => { scripts["scripts/main.lua"] = "local c = oss.look().timer_colour\n"; });
  const flip = async (label, on) => { const c = t.host.labelled(label); c.checked = on; await c.fire("change"); await t.settle(); };
  await flip("timer: Players can hide it", false);
  assert.equal(el(t.ed.design, "timer").shown_if, undefined);
  assert.deepEqual(t.keys(), ["show_timer", "timer_colour", "seconds"], "the design lets show_timer go, but seconds' Show if names it");
  assert.deepEqual(clean(t.rows.now).problems, [], "so the look still loads");
  await flip("timer: Players can hide it", true);
  await flip("timer: They can change the colour of its words", false);
  assert.equal(el(t.ed.design, "timer-text").opts.color, "#ffd040");
  assert.deepEqual(t.keys(), ["show_timer", "timer_colour", "seconds"], "main.lua still reads timer_colour");
  t.ed.change((d, scripts) => { scripts["scripts/main.lua"] = "-- nothing\n"; });
  assert.deepEqual(t.keys(), ["show_timer", "seconds"], "named by nothing now: gone");
  // show_timer stayed as the recipe made it: it's still the recipe's, not reported as the author's.
  t.host.all().find((x) => x.tagName === "BUTTON" && x.textContent.trim() === "Next").click();
  assert.doesNotMatch(t.host.textContent, /Your setting show_timer/);
  assert.ok(t.host.labelled("Name of the setting: Shows or hides timer"), "named in the recipe");
});

test("a second run on the pack: Redo brings back its row, not the first run's", async () => {
  const click = async (t, text) => { await t.host.all().find((x) => x.tagName === "BUTTON" && x.textContent.trim() === text).click(); await t.settle(); };
  const one = panel();
  await one.settle();
  await one.tickBox("timer: Players can hide it");
  for (let i = 0; i < 3; i++) await click(one, "Next");
  await click(one, "Finish");
  await click(one, "Back to the editor");
  one.ed.undo();
  assert.deepEqual(one.keys(), []);
  const two = panel([], one);
  await two.settle();
  await two.tickBox("timer: Players can hide it");
  await click(two, "Next");
  const input = two.host.labelled("Name of the setting: Shows or hides timer");
  input.value = "Clock on";
  await input.fire("input");
  await two.settle();
  assert.equal(two.rows.now[0].name, "Clock on");
  two.ed.undo();
  assert.deepEqual(two.keys(), []);
  two.ed.redo();
  assert.deepEqual(two.rows.now.map((r) => [r.key, r.name]), [["show_timer", "Clock on"]], "the second run's row");
});

test("a second run straight after the first is an undo step of its own", async () => {
  const click = async (t, text) => { await t.host.all().find((x) => x.tagName === "BUTTON" && x.textContent.trim() === text).click(); await t.settle(); };
  const one = panel();
  await one.settle();
  await one.tickBox("timer: Players can hide it");
  await click(one, "Next");
  await click(one, "Next");
  await click(one, "Next");
  await click(one, "Finish");
  await click(one, "Back to the editor");
  const two = panel([], one);
  await two.settle();
  await two.tickBox("feed: Players can hide it");
  assert.deepEqual(two.keys(), ["show_timer", "show_feed"]);
  two.ed.undo();
  assert.deepEqual(two.keys(), ["show_timer"], "Undo takes back the second run only");
  two.ed.undo();
  assert.deepEqual(two.keys(), []);
});

test("a row taken away waits for Redo only until the look has that key again", async () => {
  const click = async (t, text) => { await t.host.all().find((x) => x.tagName === "BUTTON" && x.textContent.trim() === text).click(); await t.settle(); };
  const t = panel();
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  for (let i = 0; i < 3; i++) await click(t, "Next");
  await click(t, "Finish");
  await click(t, "Back to the editor");
  t.ed.undo();
  assert.ok(t.droppedRows.has("show_timer"), "waiting for Redo");
  // The author makes their own show_timer, then binds it by hand.
  t.rows.now.push({ key: "show_timer", type: "bool", name: "Mine", default: true });
  t.ed.change((d) => { d.elements.find((e) => e.id === "timer").shown_if = { look: "show_timer", equals: true, default: true }; });
  assert.equal(t.droppedRows.has("show_timer"), false, "theirs now: nothing waits");
  t.rows.now = [];
  t.ed.change((d) => { d.elements.find((e) => e.id === "feed").visible = "shown"; });
  assert.deepEqual(t.keys(), [], "deleting theirs doesn't bring the recipe's old row back");
});

test("after Back to the editor the rows still follow Undo and Redo", async () => {
  const t = panel();
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  const click = async (text) => { await t.host.all().find((x) => x.tagName === "BUTTON" && x.textContent.trim() === text).click(); await t.settle(); };
  for (let i = 0; i < 3; i++) await click("Next");
  await click("Finish");
  assert.match(t.host.textContent, /The setting show_timer, “Show timer”/);
  await click("Back to the editor");
  t.ed.undo();
  assert.deepEqual(t.keys(), [], "Undo after the panel closed takes the row too");
  t.ed.redo();
  assert.deepEqual(t.keys(), ["show_timer"]);
});

test("the Made list leaves out a row the look no longer has", async () => {
  const t = panel();
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  await t.tickBox("timer: They can change the colour of its words");
  t.rows.now = t.rows.now.filter((r) => r.key !== "timer_colour"); // deleted on the Look tab
  const click = async (text) => { await t.host.all().find((x) => x.tagName === "BUTTON" && x.textContent.trim() === text).click(); await t.settle(); };
  for (let i = 0; i < 3; i++) await click("Next");
  await click("Finish");
  assert.match(t.host.textContent, /The setting show_timer/);
  assert.doesNotMatch(t.host.textContent, /The setting timer_colour/);
});

test("in the panel the names step names each new setting, and a setting of the author's keeps its own", async () => {
  const t = panel([{ key: "show_timer", type: "bool", name: "Timer", default: true }]);
  await t.settle();
  const next = () => t.host.all().find((x) => x.tagName === "BUTTON" && x.textContent.trim() === "Next");
  const title = () => t.host.all().find((x) => x.tagName === "H2")?.textContent;
  assert.ok(next().disabled, "nothing picked holds Next");
  assert.match(t.host.textContent, /Pick something players can change\./);
  await t.tickBox("timer: Players can hide it");
  await t.tickBox("timer: They can change the colour of its words");
  await next().click();
  assert.equal(title(), "2. What they're called");
  assert.match(t.host.textContent, /Your setting show_timer, used as it is: rename it on the Look tab\./);
  const name = t.host.labelled("Name of the setting: Colour of timer's words (#FFD040)");
  assert.equal(name.value, "Timer colour");
  assert.equal(name.maxLength, SETTING_NAME.max);
  assert.match(t.host.textContent, /Its key is timer_colour\./);
  name.value = "";
  await name.fire("input");
  await t.settle();
  assert.ok(next().disabled);
  assert.match(t.host.textContent, /Each name is 1 to 40 characters long\./);
  assert.deepEqual(t.keys(), ["show_timer", "timer_colour"], "a build that can't be made leaves the last one");
  name.value = "Clock colour";
  await name.fire("input");
  await t.settle();
  assert.equal(t.rows.now[1].name, "Clock colour", "its own row, in its place");
  assert.deepEqual(t.keys(), ["show_timer", "timer_colour"]);
  await next().click();
  assert.equal(title(), "3. Who changes them");
  assert.equal(t.rows.now[1].player, true, "each player's, to start with");
  await t.host.all().find((x) => x.tagName === "BUTTON" && x.textContent === "The zone, for everyone").click();
  await t.settle();
  assert.equal(t.rows.now[1].player, undefined);
  assert.match(t.host.textContent, /The zone sets them for every arena/);
  await next().click();
  assert.match(t.host.textContent, /Turn on the live client to try them here/);
  assert.match(t.host.textContent, /The settings and the Shown while and Colour fields that use them are made again from these answers/);
  assert.doesNotMatch(t.host.textContent, /parts are rebuilt/);
});

test("in the panel a design with no HUD part players can move says how to make one", async () => {
  undoDoc();
  const { el: make, body, $ } = page(["e-recipe"]);
  undoDoc = installDocument(body);
  const ed = new Editor(structuredClone(BLANK_DESIGN));
  createRecipePanel({
    el: make, host: $("e-recipe"), recipe: PLAYER_SETTINGS, ed: () => ed,
    putFiles() {}, dropFiles() {}, fonts: () => [], fileBytes: () => undefined, sounds: () => [], addSounds: async () => [],
    canFire: () => false, fire() {}, restart() {}, tryDesign() {}, onDone() {}, lookRows: () => ({ settings: [], variants: null }),
  });
  await tick();
  assert.match($("e-recipe").textContent, /The design has no HUD part players can move yet\./);
});

test("Back to the editor closes it from any step, with nothing picked, and on a design with no parts", async () => {
  const t = panel();
  await t.settle();
  assert.ok(t.host.all().some((x) => x.tagName === "BUTTON" && x.textContent === "Next" && x.disabled), "nothing picked: no Next");
  await t.click("Back to the editor");
  assert.deepEqual(t.log.done?.made, [], "closed, having made nothing");
  assert.deepEqual(t.ed.design, DESIGN);
  assert.deepEqual(t.keys(), []);
  const none = panel([], { design: BLANK_DESIGN });
  await none.settle();
  assert.match(none.host.textContent, /no HUD part players can move yet/);
  await none.click("Back to the editor");
  assert.ok(none.log.done, "not a dead end");
  // From a later step too, keeping what the answers made.
  const some = panel();
  await some.settle();
  await some.tickBox("timer: Players can hide it");
  await some.click("Next");
  await some.click("Back to the editor");
  assert.deepEqual(some.keys(), ["show_timer"]);
  assert.match(some.log.done.made.map((m) => m.what).join("; "), /The setting show_timer/);
});

test("unticking the last box takes the last build back, so the design matches the boxes", async () => {
  const t = panel();
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  await t.tickBox("timer: They can change the colour of its words");
  await t.untick("timer: Players can hide it");
  await t.untick("timer: They can change the colour of its words");
  assert.deepEqual(t.ed.design, DESIGN, "nothing picked: nothing bound");
  assert.deepEqual(t.keys(), [], "and no rows");
  await t.click("Back to the editor");
  assert.deepEqual(t.ed.design, DESIGN, "closing leaves it so");
  assert.deepEqual(t.keys(), []);
});

test("reopened, it says which of a part's settings players have already", async () => {
  const one = panel();
  await one.settle();
  await one.tickBox("timer: Players can hide it");
  await one.tickBox("timer: They can change the colour of its words");
  await one.click("Back to the editor");
  const two = panel([], one);
  await two.settle();
  assert.match(two.host.textContent, /they can already: it's shown while the setting show_timer is on/);
  assert.match(two.host.textContent, /they can already: its words' colours are the setting timer_colour/);
  assert.doesNotMatch(two.host.textContent, /a Shown while of yours|no hex colour|has a hex colour of its own/);
  assert.equal(two.host.labelled("timer: Players can hide it").disabled, true);
  assert.equal(two.host.labelled("feed: Players can hide it").disabled, false, "the feed is still free");
});

test("opened with nothing picked it changes nothing, and with the look unreadable an untick keeps its rows bound", async () => {
  // A hand-written design without counters: opening the recipe makes no edit (no undo step, no save).
  const bare = structuredClone(DESIGN);
  delete bare.counters;
  const t = panel([], { design: bare });
  await t.settle();
  assert.equal(t.ed.past.length, 0, "no undo step");
  assert.deepEqual(t.ed.design, bare);
  // The look can't be read: unticking the last box takes nothing back, so no row is left unbound.
  const u = panel();
  await u.settle();
  await u.tickBox("timer: Players can hide it");
  const read = u.rows.now;
  u.rows.now = null;
  const c = u.host.labelled("timer: Players can hide it");
  c.checked = false;
  await c.fire("change");
  await u.settle();
  assert.deepEqual(el(u.ed.design, "timer").shown_if, { look: "show_timer", equals: true, default: true }, "still bound");
  u.rows.now = read;
  assert.deepEqual(u.keys(), ["show_timer"]);
});

test("reopened, a part the author shows by some other setting value says so plainly", async () => {
  const d = structuredClone(DESIGN);
  el(d, "timer").shown_if = { look: "mode", equals: false, default: true };
  const t = panel([{ key: "mode", type: "bool", name: "Mode", default: true, player: true }], { design: d });
  await t.settle();
  assert.match(t.host.textContent, /they can already: it's shown by the setting mode/);
  assert.doesNotMatch(t.host.textContent, /mode is on/);
});

test("a setting the zone sets for everyone isn't one players can change: no “they can already”", async () => {
  const d = structuredClone(DESIGN);
  el(d, "timer").shown_if = { look: "show_timer", equals: true, default: true };
  el(d, "timer-text").opts.color = { look: "timer_colour", default: "#FFD040" };
  const zone = [{ key: "show_timer", type: "bool", name: "Show timer", default: true },
    { key: "timer_colour", type: "color", name: "Timer colour", default: "#FFD040" }];
  const t = panel(zone, { design: d });
  await t.settle();
  assert.doesNotMatch(t.host.textContent, /they can already/);
  assert.match(t.host.textContent, /it's shown while the setting show_timer is on, which the zone sets for everyone/);
  assert.match(t.host.textContent, /its words' colours are the setting timer_colour, which the zone sets for everyone/);
  // A recipe run for everyone reads the same when reopened.
  const one = panel();
  await one.settle();
  await one.tickBox("timer: Players can hide it");
  await one.click("Next");
  await one.click("Next");
  await one.host.all().find((x) => x.tagName === "BUTTON" && x.textContent === "The zone, for everyone").click();
  await one.settle();
  await one.click("Back to the editor");
  assert.equal(one.rows.now[0].player, undefined);
  const two = panel([], one);
  await two.settle();
  assert.match(two.host.textContent, /it's shown while the setting show_timer is on, which the zone sets for everyone/);
  assert.doesNotMatch(two.host.textContent, /they can already/);
  // A key with no setting row, or one player row beside one zone row: neither claim.
  const odd = structuredClone(DESIGN);
  el(odd, "timer").shown_if = { look: "gone", equals: true, default: true };
  el(odd, "feed-who").opts.color = { look: "mine", default: "#60E070" };
  el(odd, "feed-also").opts.color = { look: "ours", default: "#60E070" };
  el(odd, "feed-what").opts.color = { look: "ours", default: "#FF6060" };
  const three = panel([{ key: "mine", type: "color", name: "Mine", default: "#60E070", player: true },
    { key: "ours", type: "color", name: "Ours", default: "#60E070" }], { design: odd });
  await three.settle();
  assert.match(three.host.textContent, /it's shown while the setting gone is on(?!, which)/);
  assert.match(three.host.textContent, /its words' colours are the settings mine, ours(?!, which)/);
  assert.doesNotMatch(three.host.textContent, /they can already|the zone sets/);
});

test("Undo then Finish makes the bindings again", async () => {
  const t = panel();
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  for (let i = 0; i < 3; i++) await t.click("Next");
  t.ed.undo();
  await t.settle();
  assert.equal(el(t.ed.design, "timer").shown_if, undefined);
  await t.click("Finish");
  assert.deepEqual(el(t.ed.design, "timer").shown_if, { look: "show_timer", equals: true, default: true }, "made again");
  assert.deepEqual(t.keys(), ["show_timer"]);
  assert.match(t.host.textContent, /timer, drawn only while show_timer is on/);
});

test("unticking the last box leaves the design as it was, runtime too, and no empty undo step", async () => {
  const old = { ...structuredClone(DESIGN), runtime: "1.0.0" };
  const t = panel([], { design: old });
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  assert.notEqual(t.ed.design.runtime, "1.0.0", "a binding moves the runtime");
  assert.equal(t.ed.past.length, 1);
  await t.untick("timer: Players can hide it");
  assert.deepEqual(t.ed.design, old, "runtime and all");
  assert.equal(t.ed.past.length, 0, "no empty step left");
  assert.equal(t.ed.future.length, 0);
  assert.deepEqual(t.keys(), []);
  // Ticked again, it's made again, as one step.
  await t.tickBox("timer: Players can hide it");
  assert.deepEqual(el(t.ed.design, "timer").shown_if, { look: "show_timer", equals: true, default: true });
  assert.deepEqual(t.keys(), ["show_timer"]);
  assert.equal(t.ed.past.length, 1);
});

test("on an old design with no counters or rules, ticking then unticking leaves it exactly as it was", async () => {
  const old = { ...structuredClone(DESIGN), runtime: "1.0.0" };
  delete old.counters;
  delete old.rules;
  const t = panel([], { design: old });
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  assert.notEqual(t.ed.design.runtime, "1.0.0");
  await t.untick("timer: Players can hide it");
  assert.deepEqual(t.ed.design, old, "no empty lists left, runtime as it was");
  assert.equal(t.ed.past.length, 0, "no do-nothing Undo step");
  assert.equal(t.ed.future.length, 0);
});

test("an author's own empty list survives tick and untick, beside a list that was never there", async () => {
  const old = { ...structuredClone(DESIGN), runtime: "1.0.0", counters: [] };
  delete old.rules;
  const t = panel([], { design: old });
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  await t.untick("timer: Players can hide it");
  assert.deepEqual(t.ed.design, old, "counters: [] kept, no rules key added");
  assert.ok(Array.isArray(t.ed.design.counters) && !t.ed.design.counters.length);
  assert.ok(!("rules" in t.ed.design));
  assert.equal(t.ed.past.length, 0);
});

test("an edit of the author's between tick and untick keeps its step, the bump with it, and Undo takes each back", async () => {
  const old = { ...structuredClone(DESIGN), runtime: "1.0.0" };
  const t = panel([], { design: old });
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  const bumped = t.ed.design.runtime;
  t.ed.change((d) => { d.name = "Renamed"; });
  await t.settle();
  await t.untick("timer: Players can hide it");
  assert.equal(el(t.ed.design, "timer").shown_if, undefined, "the binding is taken back");
  assert.equal(t.ed.design.name, "Renamed", "the author's edit stays");
  assert.equal(t.ed.design.runtime, bumped, "the bump stays: the run was interrupted");
  assert.equal(t.ed.past.length, 3, "tick, the author's edit, untick");
  assert.deepEqual(t.keys(), []);
  const bound = { look: "show_timer", equals: true, default: true };
  t.ed.undo();
  await t.settle();
  assert.deepEqual(el(t.ed.design, "timer").shown_if, bound, "the untick taken back");
  assert.equal(t.ed.design.name, "Renamed");
  t.ed.undo();
  await t.settle();
  assert.deepEqual(el(t.ed.design, "timer").shown_if, bound);
  assert.equal(t.ed.design.name, old.name, "the rename taken back");
  t.ed.undo();
  await t.settle();
  assert.deepEqual(t.ed.design, old, "the tick taken back");
  assert.equal(t.ed.future.length, 3);
});

test("a binding deleted by hand, then unticked: the author's deletion stays, with its own step", async () => {
  const t = panel();
  await t.settle();
  t.ed.change((d) => { d.name = "Renamed"; });
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  t.ed.change((d) => { delete d.elements.find((e) => e.id === "timer").shown_if; });
  await t.settle();
  const mine = t.ed.snapshot();
  assert.equal(t.ed.past.length, 3, "rename, tick, the hand deletion");
  await t.untick("timer: Players can hide it");
  assert.equal(t.ed.snapshot(), mine, "nothing left to take back: the design as the author left it");
  assert.equal(t.ed.past.length, 3, "the author's step isn't dropped");
  assert.deepEqual(t.keys(), []);
  t.ed.undo();
  await t.settle();
  assert.deepEqual(el(t.ed.design, "timer").shown_if, { look: "show_timer", equals: true, default: true }, "Undo takes back the hand deletion");
});

test("with undo history from before the run, ticking then unticking leaves the design as the run found it, with no empty step", async () => {
  const old = { ...structuredClone(DESIGN), runtime: "1.0.0" };
  const t = panel([], { design: old });
  await t.settle();
  t.ed.change((d) => { d.name = "Renamed"; });
  const renamed = structuredClone(t.ed.design);
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  assert.equal(t.ed.past.length, 2);
  await t.untick("timer: Players can hide it");
  assert.deepEqual(t.ed.design, renamed, "as the run found it, runtime included");
  assert.equal(t.ed.past.length, 1, "only the rename");
  assert.equal(t.ed.future.length, 0);
});

test("with a problem in the answers, it says Back to the editor keeps the last build that worked", async () => {
  const t = panel();
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  await t.click("Next");
  const input = t.host.labelled("Name of the setting: Shows or hides timer");
  input.value = "";
  await input.fire("input");
  await t.settle();
  assert.match(t.host.textContent, /Back to the editor now keeps the last build that worked, without these answers\./);
  await t.click("Back to the editor");
  assert.equal(t.rows.now[0].name, "Show timer", "the last good build's name");
  // Undo took the build back: there's nothing to keep, so no such note.
  const undone = panel();
  await undone.settle();
  await undone.tickBox("timer: Players can hide it");
  undone.ed.undo();
  await undone.settle();
  await undone.click("Next");
  const gone = undone.host.labelled("Name of the setting: Shows or hides timer");
  gone.value = "";
  await gone.fire("input");
  await undone.settle();
  assert.match(undone.host.textContent, /Each name is/);
  assert.doesNotMatch(undone.host.textContent, /Back to the editor now keeps/);
  // Nothing picked yet: nothing built, so nothing to keep, and no such note.
  const none = panel();
  await none.settle();
  assert.doesNotMatch(none.host.textContent, /Back to the editor now keeps/);
  // Settings that can't be read from the start: a problem, but nothing was built to keep.
  const unread = panel([], { rows: { now: null } });
  await unread.settle();
  await unread.tickBox("timer: Players can hide it");
  assert.match(unread.host.textContent, /manifest\.toml's settings can't be read/);
  assert.doesNotMatch(unread.host.textContent, /Back to the editor now keeps/);
});

test("reopened, ticking and unticking takes back only this run's build, not the last run's", async () => {
  const one = panel();
  await one.settle();
  await one.tickBox("timer: Players can hide it");
  await one.click("Back to the editor");
  const two = panel([], one);
  await two.settle();
  await two.tickBox("feed: Players can hide it");
  assert.deepEqual(two.keys(), ["show_timer", "show_feed"]);
  await two.untick("feed: Players can hide it");
  assert.equal(el(two.ed.design, "feed").shown_if, undefined);
  assert.deepEqual(el(two.ed.design, "timer").shown_if, { look: "show_timer", equals: true, default: true }, "the last run's stays");
  assert.deepEqual(two.keys(), ["show_timer"]);
  assert.equal(two.ed.past.length, 1, "only the last run's step: no empty one left");
  assert.equal(two.ed.future.length, 0);
});

test("Back to the editor after Undo names what the design shows now", async () => {
  const t = panel();
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  t.ed.undo();
  await t.settle();
  await t.click("Back to the editor");
  assert.deepEqual(t.log.done.made, [], "Undo took the setting and its binding back: nothing to name");
});

test("the Made list follows the design: a reused setting goes with its binding, a key order changes nothing, and a text changed by hand is named", async () => {
  const reuse = panel([{ key: "show_timer", type: "bool", name: "Timer", default: true }]);
  await reuse.settle();
  await reuse.tickBox("timer: Players can hide it");
  reuse.ed.undo();
  await reuse.settle();
  await reuse.click("Back to the editor");
  assert.deepEqual(reuse.log.done.made, [], "the author's row stays, but the design no longer uses it");
  const t = panel();
  await t.settle();
  await t.tickBox("timer: Players can hide it");
  await t.tickBox("feed: They can change the colours of its words (2 colours, a setting each)");
  // The same Shown while written in another key order, and one of two texts set back by hand.
  t.ed.change((d) => {
    d.elements.find((e) => e.id === "timer").shown_if = { default: true, equals: true, look: "show_timer" };
    d.elements.find((e) => e.id === "feed-also").opts.color = "#000000";
  });
  await t.settle();
  await t.click("Back to the editor");
  const what = t.log.done.made.map((m) => m.what);
  assert.ok(what.includes("timer, drawn only while show_timer is on"), "the same binding, in another order");
  assert.ok(what.some((w) => /^feed-who, feed-also: their colour from feed_colour \(since changed by hand: feed-also\)$/.test(w)), what.join(" | "));
});

test("a colour entry with a text changed by hand and another deleted says both", async () => {
  const d = structuredClone(DESIGN);
  d.elements.push({ id: "feed-more", kind: "text", layer: "hud", parent: "feed", x: 0, y: 36, text: "more", opts: { color: "#60E070" } });
  const t = panel([], { design: d });
  await t.settle();
  await t.tickBox("feed: They can change the colours of its words (2 colours, a setting each)");
  t.ed.change((x) => {
    x.elements.find((e) => e.id === "feed-also").opts.color = "#000000";
    x.elements = x.elements.filter((e) => e.id !== "feed-more");
  });
  await t.settle();
  await t.click("Back to the editor");
  const what = t.log.done.made.map((m) => m.what);
  assert.ok(what.includes("feed-who, feed-also, feed-more: their colour from feed_colour (since changed by hand: feed-also; since deleted: feed-more)"), what.join(" | "));
});
