// Runtime 1.10.0: a rule that runs only while a look setting has a value (website#212, 4b), and a
// burst at a feed moving a design to 1.10.0. The editor's model, the checks, the rule's title,
// design.lua's round trip and the defaults written with the test. The When tab's row is in
// when-ui.test.mjs, and the runtime itself in tests/create-e2e. Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { writeDesign, readDesign, DESIGN_FORMAT, RUNTIME_VERSION } from "../../static/create/design.js";
import { Editor, KINDS, runtimeNeeded } from "../../static/create/editor.js";
import { ruleProblems, ruleTitle } from "../../static/create/rules.js";
import { bindShown, lookTestProblem, withLookDefaults, isLookTest, bindingProblems } from "../../static/create/bind.js";
import { loadLook } from "../../static/create/look.js";
import { turnLayer, turnIntoLua } from "../../static/create/files-page.js";

const runtime = await readFile(new URL("../../static/create/designer/runtime.lua", import.meta.url), "utf8");
const blank = (rt = "1.1.0") => ({ format: DESIGN_FORMAT, runtime: rt, elements: [], counters: [], rules: [] });
const SETTINGS = [
  { key: "sounds", type: "choice", name: "Sounds", default: "voice",
    choices: [{ id: "voice", name: "Voice" }, { id: "tones", name: "Tones" }, { id: "off", name: "Off" }] },
  { key: "banners", type: "bool", name: "Banners", default: true },
  { key: "accent", type: "color", name: "Accent", default: "#FF0000" },
  { key: "flags", type: "bool", name: "Flags", per_team: 2, default: [true, false] },
  { key: "skin", type: "variant", name: "Skin", from: "skin" },
];
const VARIANTS = [{ set: "skin", id: "red", name: "Red", dir: "assets/skin/red" }, { set: "skin", id: "blue", name: "Blue", dir: "assets/skin/blue" }];
const look = loadLook(SETTINGS, VARIANTS, ["assets/skin/red/a.png", "assets/skin/blue/a.png"]);
assert.deepEqual(look.problems, []);
const s = (k) => look.settings.find((x) => x.key === k);
const soundRule = (cond) => ({ id: "r", when: "kill.mine", ...(cond ? { cond } : {}), actions: [{ act: "sound", asset: "sounds/a.wav" }] });

test("the runtime tests a rule's look as it tests an element's shown_if", () => {
  // It passes only a table that names a setting and a value (the e2e tests run each case).
  assert.match(runtime, /if type\(t\) ~= 'table' or type\(t\.look\) ~= 'string' or t\.look == '' or t\.equals == nil or not lookShows\(t\) then return false end/);
  assert.ok(runtime.indexOf("local function lookShows") < runtime.indexOf("local function passes"), "lookShows is in scope");
});

test("a rule that tests the look needs 1.10.0 and moves the design to the page's runtime", () => {
  assert.equal(RUNTIME_VERSION, "1.11.1");
  const ed = new Editor(blank());
  ed.addRule(soundRule());
  assert.equal(ed.design.runtime, "1.1.0", "a sound needs nothing newer");
  ed.setCond(0, { look: bindShown(s("sounds"), "tones") });
  assert.deepEqual(ed.design.rules[0].cond, { look: { look: "sounds", equals: "tones", default: "voice" } });
  assert.equal(runtimeNeeded(ed.design), "1.10.0");
  assert.equal(ed.design.runtime, RUNTIME_VERSION);
  ed.undo();
  assert.equal(ed.design.runtime, "1.1.0", "undo takes it back");
  // Beside other tests: the counter's stay.
  ed.setCond(0, { below: 3, counter: "c" });
  ed.setCond(0, { ...ed.design.rules[0].cond, look: bindShown(s("banners"), false) });
  assert.deepEqual(ed.design.rules[0].cond, { below: 3, counter: "c", look: { look: "banners", equals: false, default: true } });
});

test("a burst at a feed needs 1.10.0; one at another element, or a feed alone, doesn't", () => {
  const feed = { id: "kills", kind: "feed", ...structuredClone(KINDS.feed.start) };
  const text = { id: "t", kind: "text", text: "T" };
  const burstAt = (at) => ({ ...blank(), elements: [feed, text], rules: [{ id: "r", when: "kill", actions: [{ act: "burst", spec: { count: 4, at } }] }] });
  assert.equal(runtimeNeeded(burstAt("element:kills")), "1.10.0");
  assert.equal(runtimeNeeded(burstAt("element:t")), "1.9.0", "the feed alone needs 1.9.0");
  assert.equal(runtimeNeeded(burstAt("me")), "1.9.0");
  assert.equal(runtimeNeeded({ ...blank(), elements: [text], rules: [{ id: "r", when: "kill", actions: [{ act: "burst", spec: { at: "element:kills" } }] }] }), null,
    "no feed called kills: nothing newer");
  // A 1.9.0 design gets the page's runtime once a burst aims at its feed, so a save replaces 1.9.0.
  const ed = new Editor({ ...burstAt("element:t"), runtime: "1.9.0" });
  ed.setAction(0, 0, "spec", { count: 4, at: "element:kills" });
  assert.equal(ed.design.runtime, RUNTIME_VERSION);
});

test("an element state's look test needs 1.10.0, and a save writes its setting's default now", () => {
  const stateTest = (lk) => ({ ...blank(), elements: [{ id: "t", kind: "text", text: "T", states: [{ test: { look: lk }, opts: { color: "#00ff00" } }] }] });
  assert.equal(runtimeNeeded(stateTest({ look: "sounds", equals: "tones", default: "tones" })), "1.10.0");
  assert.equal(runtimeNeeded({ ...blank(), elements: [{ id: "t", kind: "text", text: "T", states: [{ test: { counter: "c", below: 2 }, opts: {} }] }] }), null,
    "a counter state needs nothing newer");
  const fresh = withLookDefaults(stateTest({ look: "sounds", equals: "tones", default: "tones" }), look);
  assert.deepEqual(fresh.elements[0].states[0].test.look, { look: "sounds", equals: "tones", default: "voice" });
  // One naming no value is left as written (a refresh would give it the setting's default).
  assert.deepEqual(withLookDefaults(stateTest({ look: "sounds", default: "tones" }), look).elements[0].states[0].test.look, { look: "sounds", default: "tones" });
  // Its problems are the element's, worded for a state.
  assert.deepEqual(bindingProblems(stateTest({ look: "flags", equals: true, default: [true, false] }), look, []),
    [{ id: "t", key: "states", state: 0, message: "flags has a value for each team now, so it can't say whether this state applies: pick another setting." }]);
  assert.deepEqual(bindingProblems(stateTest({ look: "" }), look, []).map((p) => p.message), ["Pick a look setting and the value it must have."]);
  assert.deepEqual(bindingProblems(stateTest({ look: "accent", equals: "#FF0000", default: "#FF0000" }), look, []).map((p) => p.message),
    ["accent is a colour setting now, and a state tests an on/off, choice or variant one: it tests the default written with it."]);
  assert.deepEqual(bindingProblems(stateTest(bindShown(s("sounds"), "off")), look, []), []);
  assert.deepEqual(bindingProblems({ ...blank(), elements: [{ id: "t", kind: "text", states: [{ test: { counter: "c", below: 1 } }] }] }, look, []), [],
    "a state without a look test");
  // A 1.9.0 design that gains one moves to the page's runtime.
  const ed = new Editor({ ...blank("1.9.0"), elements: [{ id: "t", kind: "text", text: "T" }] });
  ed.change((d) => { d.elements[0].states = [{ test: { look: bindShown(s("banners"), true) }, opts: { color: "#00ff00" } }]; });
  assert.equal(ed.design.runtime, RUNTIME_VERSION);
});

test("Lua turned from a layer that tests the look asks for 1.10.0", () => {
  const text = { id: "t", kind: "text", layer: "hud", text: "T", visible: "shown" };
  const byRule = { ...blank(RUNTIME_VERSION), elements: [text],
    rules: [{ id: "r", when: "kill.mine", cond: { look: bindShown(s("banners"), true) }, actions: [{ act: "show", target: "t" }] }] };
  const t = turnLayer(byRule, "hud", null);
  assert.ok(t.ok, JSON.stringify(t.blocked));
  assert.equal(t.runtime, "1.10.0");
  assert.match(t.lua, /design\.test\(/);
  assert.deepEqual(t.rules, [], "the rule went with its layer, so the design alone no longer says it needs 1.10.0");
  const byState = { ...blank(RUNTIME_VERSION), elements: [{ id: "s", kind: "rect", layer: "hud", w: 4, h: 4,
    states: [{ test: { look: bindShown(s("banners"), true) }, opts: { color: "#00ff00" } }] }] };
  const u = turnLayer(byState, "hud", null);
  assert.ok(u.ok, JSON.stringify(u.blocked));
  assert.equal(u.runtime, "1.10.0");
  const plain = turnLayer({ ...blank(RUNTIME_VERSION), elements: [{ id: "s", kind: "rect", layer: "hud", w: 4, h: 4 }] }, "hud", null);
  assert.notEqual(plain.runtime, "1.10.0");
});

test("Turn into Lua writes a look test with its setting's default now, not the one it was picked with", () => {
  // Picked while banners defaulted to true; the setting now defaults to false.
  const picked = bindShown(s("banners"), true);
  assert.equal(picked.default, true);
  const now = loadLook([{ ...SETTINGS[1], default: false }], [], []);
  const design = { ...blank(RUNTIME_VERSION), elements: [{ id: "t", kind: "text", layer: "hud", text: "T", visible: "shown" },
    { id: "s", kind: "rect", layer: "hud", w: 4, h: 4, states: [{ test: { look: picked }, opts: { color: "#00ff00" } }] }],
  rules: [{ id: "r", when: "kill.mine", cond: { look: picked }, actions: [{ act: "show", target: "t" }] }] };
  const ed = new Editor(structuredClone(design), { scripts: {} });
  const t = turnIntoLua(ed, "hud", null, now);
  assert.ok(t.ok, JSON.stringify(t.blocked));
  assert.doesNotMatch(t.lua, /default = true/);
  assert.equal(t.lua.match(/look = 'banners', equals = true, default = false/g)?.length, 2, "the rule's test and the state's");
  // Without a look, as the design has them (the old behaviour, for callers with none).
  const ed2 = new Editor(structuredClone(design), { scripts: {} });
  assert.match(turnIntoLua(ed2, "hud", null).lua, /look = 'banners', equals = true, default = true/);
  assert.equal(ed.design.rules[0]?.cond?.look?.default ?? null, null, "the design itself isn't rewritten: the rule went with its layer");
});

test("the Files tab turns a layer with the page's look", async () => {
  const src = await readFile(new URL("../../static/create/files-page.js", import.meta.url), "utf8");
  assert.match(src, /turnIntoLua\(ed\(\), g\.id, mainState\(last, ed\(\)\.scripts\), look\(\)\)/);
  const page = await readFile(new URL("../../static/create/editor-page.js", import.meta.url), "utf8");
  assert.match(page, /createFilesView\(\{[^}]*look: \(\) => lookNow\(\)/);
});

test("a look test's problems: its shape, its setting gone, retyped or per team, its value gone", () => {
  const pick = "Pick a look setting and the value it must have.";
  for (const bad of [null, "sounds", [], { look: "sounds" }, { equals: "voice" }, { set: "skin", file: "a.png" },
    { look: "", equals: "voice", default: "voice" }, { look: "sounds", equals: null, default: "voice" }]) {
    assert.equal(lookTestProblem(bad, look), pick, JSON.stringify(bad));
    assert.equal(isLookTest(bad), false, JSON.stringify(bad));
  }
  assert.equal(isLookTest({ look: "banners", equals: false }), true, "false is a value");
  assert.equal(lookTestProblem(bindShown(s("sounds"), "tones"), look), null);
  assert.equal(lookTestProblem(bindShown(s("banners"), false), look), null);
  assert.equal(lookTestProblem(bindShown(s("skin"), "blue"), look), null);
  assert.equal(lookTestProblem({ look: "gone", equals: 1, default: 1 }, look), "The look has no setting gone now, so this tests the default written with it.");
  assert.equal(lookTestProblem({ look: "accent", equals: "#FF0000", default: "#FF0000" }, look),
    "accent is a colour setting now, and a rule tests an on/off, choice or variant one: it tests the default written with it.");
  assert.equal(lookTestProblem({ look: "flags", equals: true, default: [true, false] }, look),
    "flags has a value for each team now, so it can't say whether this rule runs: pick another setting.");
  assert.equal(lookTestProblem({ look: "sounds", equals: "loud", default: "voice" }, look), 'sounds can\'t be "loud" now: pick the value again.');
  // A look that doesn't load (the Look tab says why), or none given: only the shape is checked.
  assert.equal(lookTestProblem({ look: "gone", equals: 1 }, { settings: [], variants: [], problems: [{}] }), null);
  assert.equal(lookTestProblem({ look: "gone", equals: 1 }, null), null);
});

test("ruleProblems says what's wrong with a rule's look test, on its field", () => {
  const d = (cond) => ({ ...blank(RUNTIME_VERSION), rules: [soundRule(cond)] });
  assert.deepEqual(ruleProblems(d({ look: bindShown(s("sounds"), "off") }), { look }), []);
  assert.deepEqual(ruleProblems(d({ look: { look: "gone", equals: 1, default: 1 } }), { look }),
    [{ rule: 0, field: "look", message: "The look has no setting gone now, so this tests the default written with it." }]);
  assert.deepEqual(ruleProblems(d({ look: "sounds" })), [{ rule: 0, field: "look", message: "Pick a look setting and the value it must have." }],
    "without a look, the shape still is");
});

test("a rule's name says the look value it runs for", () => {
  assert.equal(ruleTitle(soundRule({ look: bindShown(s("sounds"), "tones") })), "I make a kill, while sounds is tones");
  assert.equal(ruleTitle(soundRule({ look: bindShown(s("banners"), true) })), "I make a kill, while banners is on");
  assert.equal(ruleTitle(soundRule({ look: bindShown(s("banners"), false), counter: "c", below: 3 })), "I make a kill, c below 3, while banners is off");
  // A test naming no setting or no value names nothing.
  assert.equal(ruleTitle(soundRule({ look: { look: "", equals: "voice" } })), "I make a kill");
  assert.equal(ruleTitle(soundRule({ look: { look: "sounds" } })), "I make a kill");
});

test("design.lua keeps a look test, and a save writes the setting's default now beside it", () => {
  const d = { ...blank(RUNTIME_VERSION), rules: [soundRule({ look: { look: "sounds", equals: "tones", default: "tones" } })] };
  assert.deepEqual(readDesign(writeDesign(d)).design.rules[0].cond, d.rules[0].cond);
  const fresh = withLookDefaults(d, look);
  assert.deepEqual(fresh.rules[0].cond.look, { look: "sounds", equals: "tones", default: "voice" });
  assert.equal(d.rules[0].cond.look.default, "tones", "a copy");
  // A test with no value is left as written.
  const noValue = withLookDefaults({ ...d, rules: [soundRule({ look: { look: "sounds", default: "tones" } })] }, look);
  assert.deepEqual(noValue.rules[0].cond.look, { look: "sounds", default: "tones" });
  // A setting gone keeps the default it has.
  const gone = withLookDefaults({ ...d, rules: [soundRule({ look: { look: "gone", equals: 1, default: 2 } })] }, look);
  assert.deepEqual(gone.rules[0].cond.look, { look: "gone", equals: 1, default: 2 });
});
