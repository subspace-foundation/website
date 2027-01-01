// The event sounds recipe (recipes.js): the rules and sounds it makes from its answers, checked as
// the editor, design.lua and the runtime's rules take them. Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { EVENT_SOUNDS, KILL_FEED, EVENT_MOMENTS, EVENT_MAX, eventProblems, eventRule, eventsOn, applyRecipe, partIds, stepsFor, recipeById, RECIPES }
  from "../../static/create/recipes.js";
import { ruleProblems, elementProblems, parseMoment, MOMENTS, soundKey, soundUse, SOUND_LIMITS, trySteps } from "../../static/create/rules.js";
import { writeDesign, readDesign, withPack } from "../../static/create/design.js";
import { runtimeNeeded } from "../../static/create/editor.js";
import { readWave } from "../../static/create/sounds.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

const blank = () => structuredClone(BLANK_DESIGN);
const answers = (change = {}) => {
  const a = EVENT_SOUNDS.start(blank());
  return { ...a, ...change, on: { ...a.on, ...(change.on || {}) }, sounds: { ...a.sounds, ...(change.sounds || {}) }, volume: { ...a.volume, ...(change.volume || {}) } };
};
const build = (a, design = blank(), opts) => EVENT_SOUNDS.build(a, design, opts);
const ALL = Object.fromEntries(EVENT_MOMENTS.map((m) => [m.id, true]));
const sound = (asset, volume = 1) => ({ act: "sound", asset, volume, key: soundKey(asset) });

test("event sounds are listed after the kill feed, with three steps", () => {
  assert.equal(recipeById("event-sounds"), EVENT_SOUNDS);
  assert.equal(RECIPES.at(-1), EVENT_SOUNDS);
  assert.equal(RECIPES.at(-2), KILL_FEED);
  assert.deepEqual(stepsFor(EVENT_SOUNDS, answers()).map((s) => s.id), ["moments", "sounds", "try"]);
  assert.equal(EVENT_SOUNDS.noun, "sound set");
  assert.equal(EVENT_SOUNDS.title, "Sound set", "the start page's button is named “Make a Sound set”");
});

test("the first answers: a rising tone when I make a kill and a falling one when I die, nothing on the HUD", async () => {
  const parts = await build(answers());
  assert.deepEqual(parts.elements, []);
  assert.deepEqual(parts.counters, []);
  assert.deepEqual(parts.files.map((f) => f.path), ["sounds/events-mykill.wav", "sounds/events-mydeath.wav"]);
  assert.deepEqual(parts.rules, [
    { id: "r1", when: "kill.mine", actions: [sound("sounds/events-mykill.wav")] },
    { id: "r2", when: "death", actions: [sound("sounds/events-mydeath.wav")] },
  ]);
  assert.deepEqual(parts.made.map((m) => m.what), [
    "The sound for “I make a kill”, a tone", "The sound for “I die”, a tone",
    "Rule r1: plays its sound when “I make a kill”", "Rule r2: plays its sound when “I die”",
  ]);
  assert.deepEqual(parts.made.map((m) => m.where), ["Assets, sounds: events-mykill.wav", "Assets, sounds: events-mydeath.wav", "When tab, Rules", "When tab, Rules"]);
});

test("the Made list names a moment with its setting", async () => {
  const parts = await build(answers({ on: { mykill: false, mydeath: false, streak: true, message: true, key: true }, streak: 4, text: " Round over ", key: "F11" }));
  assert.deepEqual(parts.made.filter((m) => m.what.startsWith("Rule")).map((m) => m.what), [
    "Rule r1: plays its sound when “My streak reaches 4”",
    "Rule r2: plays its sound when “An arena message says ‘Round over’”",
    "Rule r3: plays its sound when “I press F11”",
  ]);
  assert.equal(parts.made[0].what, "The sound for “My streak reaches 4”, a tone");
});

test("each moment's rule: its moment and its test", () => {
  const a = answers({ streak: 7, text: "  Round over ", key: "F11" });
  const rule = (id) => eventRule(EVENT_MOMENTS.find((m) => m.id === id), a);
  assert.deepEqual(rule("mykill"), { when: "kill.mine" });
  assert.deepEqual(rule("mydeath"), { when: "death" });
  assert.deepEqual(rule("streak"), { when: "streak", cond: { streak_is: 7 } }, "once, on the kill that reaches it");
  assert.deepEqual(rule("otherkill"), { when: "kill", cond: { mine: false } }, "not my own kills: those have their own");
  assert.deepEqual(rule("goal"), { when: "goal" });
  assert.deepEqual(rule("flag"), { when: "flag_victory" });
  assert.deepEqual(rule("enter"), { when: "arena_enter" });
  assert.deepEqual(rule("message"), { when: "chat.arena", cond: { contains: "Round over" } });
  assert.deepEqual(rule("key"), { when: "key.F11" });
  for (const m of EVENT_MOMENTS) assert.ok(MOMENTS.some((x) => x.id === parseMoment(rule(m.id).when).kind), m.id);
});

test("every set of sounds the answers make is a design the editor, design.lua and the runtime take", async () => {
  const cases = [
    answers(),
    answers({ on: { ...ALL, enter: false, flag: false }, text: "Round over", key: "F12", streak: 2 }),
    answers({ on: { mykill: false, mydeath: false, goal: true, flag: true }, sounds: { goal: { kind: "pack", path: "sounds/goal.ogg" }, flag: { kind: "pack", path: "sounds/win.wav" } }, volume: { goal: 10, flag: 55 } }),
    answers({ on: { ...ALL, key: false, flag: false }, streak: 10, text: "x".repeat(64), sounds: Object.fromEntries(EVENT_MOMENTS.map((m) => [m.id, { kind: "pack", path: "sounds/win.wav" }])) }),
  ];
  for (const a of cases) {
    assert.deepEqual(eventProblems(a), {}, JSON.stringify(a));
    const parts = await build(a, blank(), { paths: ["sounds/goal.ogg", "sounds/win.wav"] });
    const design = applyRecipe(blank(), parts);
    const paths = [...parts.files.map((f) => f.path), "sounds/goal.ogg", "sounds/win.wav"];
    assert.deepEqual(ruleProblems(design, { sounds: paths, paths }), [], JSON.stringify(a));
    assert.deepEqual(elementProblems(design), {});
    assert.equal(runtimeNeeded(design), null, "sound rules need no newer runtime: every client plays them");
    const use = soundUse(design);
    assert.ok(use.starts / SOUND_LIMITS.starts < 0.9 && use.voices / SOUND_LIMITS.voices < 0.9, `the When tab's meters stay out of the red (90%): ${JSON.stringify(use)}`);
    const read = readDesign(writeDesign(withPack(design, "my.sounds")));
    assert.ok(read.ok, read.message);
    assert.deepEqual(read.design, design, "it reads back as written");
    assert.equal(design.rules.length, eventsOn(a).length, "a rule for each moment that's on");
    for (const f of parts.files) assert.ok(readWave(f.data).ok, f.path);
  }
});

test("each sound plays through the runtime's sound action only, replacing itself while it still plays", async () => {
  const parts = await build(answers({ on: { ...ALL, key: false, enter: false }, text: "Round over", sounds: { goal: { kind: "pack", path: "sounds/win.wav" }, flag: { kind: "pack", path: "sounds/win.wav" } } }),
    blank(), { paths: ["sounds/win.wav"] });
  assert.deepEqual(Object.keys(parts).sort(), ["counters", "elements", "files", "made", "rules"], "no script: nothing plays another way");
  for (const r of parts.rules) {
    assert.equal(r.actions.length, 1);
    const [x] = r.actions;
    assert.deepEqual(Object.keys(x).sort(), ["act", "asset", "key", "volume"]);
    assert.equal(x.act, "sound");
    assert.equal(x.key, soundKey(x.asset), "a sound that comes again while it plays starts over, never doubled");
    assert.ok(x.volume >= 0.1 && x.volume <= 1);
  }
  // One voice per file at most: the two moments on the same pack sound share it.
  const keys = new Set(parts.rules.map((r) => r.actions[0].key));
  assert.equal(keys.size, 6, "seven moments, two of them on one file");
  assert.ok(keys.size <= SOUND_LIMITS.voices, "under the client's voices");
  assert.equal(parts.rules.find((r) => r.when === "goal").actions[0].key, parts.rules.find((r) => r.when === "flag_victory").actions[0].key);
});

test("a pack's own sound is used where it is, with its volume; a tone is made for each moment that has one", async () => {
  const parts = await build(answers({ on: { mydeath: false, goal: true }, sounds: { mykill: { kind: "pack", path: "sounds/boom.ogg" } }, volume: { mykill: 40, goal: 70 } }),
    blank(), { paths: ["sounds/boom.ogg"] });
  assert.deepEqual(parts.files.map((f) => f.path), ["sounds/events-goal.wav"]);
  assert.deepEqual(parts.rules.map((r) => r.actions[0]), [sound("sounds/boom.ogg", 0.4), sound("sounds/events-goal.wav", 0.7)]);
  // A file of the pack's at a tone's path is left alone: the tone takes a free name.
  const beside = await build(answers(), blank(), { paths: ["sounds/events-mykill.wav"] });
  assert.deepEqual(beside.files.map((f) => f.path), ["sounds/events-mykill-2.wav", "sounds/events-mydeath.wav"]);
});

test("beside the design's own rules the sounds take free rule ids, and a second build takes back its own", async () => {
  const design = blank();
  design.rules = [{ id: "r1", when: "load", actions: [] }];
  const first = await build(answers(), design);
  assert.deepEqual(first.rules.map((r) => r.id), ["r2", "r3"]);
  const after = applyRecipe(design, first);
  const again = await build(answers({ on: { goal: true } }), after, { before: partIds(first), paths: first.files.map((f) => f.path) });
  assert.deepEqual(again.rules.map((r) => [r.id, r.when]), [["r2", "kill.mine"], ["r3", "death"], ["r4", "goal"]]);
  assert.deepEqual(again.files.map((f) => f.path), ["sounds/events-mykill.wav", "sounds/events-mydeath.wav", "sounds/events-goal.wav"]);
  // Turning a moment off takes its rule away.
  const off = await build(answers({ on: { mydeath: false } }), applyRecipe(after, again, partIds(first)), { before: partIds(again) });
  assert.deepEqual(applyRecipe(applyRecipe(after, again, partIds(first)), off, partIds(again)).rules.map((r) => r.id), ["r1", "r2"]);
});

test("the stage can fire most moments for Try it; a key and entering an arena have no steps (the page restarts the pack for the arena)", () => {
  const a = answers({ streak: 3, text: "Round over" });
  const steps = (id) => trySteps(eventRule(EVENT_MOMENTS.find((m) => m.id === id), a));
  assert.deepEqual(steps("mykill"), [["kill.mine", ""]]);
  assert.deepEqual(steps("mydeath"), [["death", ""]]);
  assert.deepEqual(steps("streak"), [["kill.mine", ""], ["kill.mine", ""], ["kill.mine", ""]]);
  assert.deepEqual(steps("otherkill"), [["kill", ""]]);
  assert.deepEqual(steps("goal"), [["goal", "0"]]);
  assert.deepEqual(steps("flag"), [["flag_victory", "0 1000"]]);
  assert.deepEqual(steps("message"), [["arena", "Round over"]]);
  assert.equal(steps("key"), null);
  assert.equal(steps("enter"), null);
});

test("each problem names its step", () => {
  const p = (change) => eventProblems(answers(change));
  assert.deepEqual(p({}), {});
  assert.deepEqual(p({ on: { mykill: false, mydeath: false } }), { moments: "Pick at least one moment." });
  const most = { moments: "At most 7 moments: the client starts at most 8 of a pack's sounds a second, and this leaves room for one more." };
  assert.equal(EVENT_MAX, 7);
  assert.deepEqual(p({ on: ALL, text: "Round over" }), most);
  assert.deepEqual(p({ on: { ...ALL, goal: false }, text: "Round over" }), most, "eight is too many: the When tab would show 8 of 8 as over");
  assert.deepEqual(p({ on: { ...ALL, goal: false, flag: false }, text: "Round over" }), {}, "seven is fine");
  assert.deepEqual(p({ on: { streak: true }, streak: 1 }), { moments: "The streak is 2 to 10 kills." });
  assert.deepEqual(p({ on: { streak: true }, streak: 11 }), { moments: "The streak is 2 to 10 kills." });
  assert.deepEqual(p({ on: { streak: true }, streak: 2.5 }), { moments: "The streak is 2 to 10 kills." });
  assert.deepEqual(p({ on: { message: true }, text: "   " }), { moments: "Say what the arena message contains." });
  assert.deepEqual(p({ on: { message: true }, text: "x".repeat(65) }), { moments: "The arena message's text is at most 64 characters." });
  assert.deepEqual(p({ on: { key: true }, key: "A" }), { moments: "Pick a key." });
  assert.deepEqual(p({ sounds: { mykill: { kind: "none" } } }), { sounds: "Give “I make a kill” a sound, or turn it off in Moments." });
  assert.deepEqual(p({ sounds: { mydeath: { kind: "tone", tone: "nope" } } }), { sounds: "Pick a tone for “I die”." });
  assert.deepEqual(p({ sounds: { mykill: { kind: "pack", path: "" } } }), { sounds: "Pick one of the pack's sounds for “I make a kill”, or add your own." });
  assert.deepEqual(p({ volume: { mykill: 5 } }), { sounds: "A volume is 10 to 100%." });
  assert.deepEqual(p({ volume: { mykill: 101 } }), { sounds: "A volume is 10 to 100%." });
  assert.deepEqual(p({ on: { streak: true }, streak: 1, sounds: { streak: { kind: "none" } } }),
    { moments: "The streak is 2 to 10 kills.", sounds: "Give “My streak reaches” a sound, or turn it off in Moments." }, "a setting that isn't good yet isn't named");
  assert.deepEqual(p({ on: { streak: true, key: true }, streak: 4, key: "F2", sounds: { streak: { kind: "none" } } }),
    { sounds: "Give “My streak reaches 4” a sound, or turn it off in Moments." }, "a good one is, as the Sounds step's row says it");
  assert.deepEqual(p({ on: { key: true }, key: "F2", sounds: { key: { kind: "tone", tone: "nope" } } }), { sounds: "Pick a tone for “I press F2”." });
  // A moment that's off isn't checked.
  assert.deepEqual(p({ streak: 0, text: "", key: "nope", sounds: { goal: { kind: "none" } }, volume: { goal: 0 } }), {});
});
