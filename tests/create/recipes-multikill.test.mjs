// The Multi Kill recipe (recipes.js): the banner, sounds and rules it makes from its answers, checked
// as the editor, design.lua and the runtime's rules take them. Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { MULTI_KILL, SHIP_AURA, STREAK_BANNER, MULTI_TIERS, MULTI_TITLES, BANNER_SHAPES, BANNER_SIZES, multiProblems, multiTiers,
  multiBurstCount, multiBurstWords, bannerStyles, applyRecipe, partIds, stepsFor, recipeById, RECIPES } from "../../static/create/recipes.js";
import { ruleProblems, elementProblems, trySteps, BURSTS } from "../../static/create/rules.js";
import { writeDesign, readDesign, withPack } from "../../static/create/design.js";
import { runtimeNeeded, ANCHORS } from "../../static/create/editor.js";
import { readWave, risingNote, RISING_TOP, TONE_RATE } from "../../static/create/sounds.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

const blank = () => structuredClone(BLANK_DESIGN);
const answers = (change = {}) => ({ ...MULTI_KILL.start(blank()), ...change });
const build = (a, design = blank(), opts) => MULTI_KILL.build(a, design, opts);
const tierRules = (parts) => parts.rules.filter((r) => r.when === "kill.mine");

test("Multi Kill is listed after the ship aura, with the streak banner's steps", () => {
  assert.equal(recipeById("multi-kill"), MULTI_KILL);
  assert.equal(RECIPES[RECIPES.indexOf(SHIP_AURA) + 1], MULTI_KILL);
  assert.deepEqual(stepsFor(MULTI_KILL, answers()).map((s) => s.id), ["when", "words", "look", "place", "effects", "try"]);
  assert.equal(MULTI_KILL.title, "Multi Kill", "the start page's button is named “Make a Multi Kill”");
  assert.equal(MULTI_KILL.noun, "banner");
  assert.equal(MULTI_KILL.styles, bannerStyles, "the same lettering as the streak banner");
});

test("the first answers: 3 s apart, up to DECA KILL, a rising note per count and bursts from 4", async () => {
  const a = answers();
  assert.deepEqual(multiProblems(a), {});
  assert.deepEqual(multiTiers(a), MULTI_TIERS);
  const parts = await build(a);
  assert.deepEqual(parts.elements.map((e) => e.id), ["multikill", "multikill-ribbon", "multikill-title", "multikill-count"]);
  const group = parts.elements[0];
  assert.deepEqual({ kind: group.kind, anchor: group.anchor, x: group.x, y: group.y, visible: group.visible, life: group.life, panel: group.panel.name },
    { kind: "group", anchor: "top", x: 0, y: 36, visible: "shown", life: 2, panel: "multikill" },
    "a HUD panel players move, starting under the energy bar at the top centre, shown by the rules");
  assert.equal(parts.counters.length, 0, "no counters: the runtime counts kills in a row");
  const rules = tierRules(parts);
  assert.equal(rules.length, 9, "one rule a count, DOUBLE to DECA");
  rules.forEach((r, i) => {
    const t = i + 2;
    assert.equal(r.within, 3);
    assert.deepEqual(r.cond, t === 10 ? { chain_at_least: 10 } : { chain_is: t });
    assert.deepEqual(r.actions[0], { act: "show", target: "multikill", vars: { title: MULTI_TITLES[t], count: t === 10 ? "{chain} IN A ROW" : `${t} IN A ROW` } });
    assert.deepEqual(r.actions[1], { act: "sound", asset: `sounds/multikill-${t}.wav`, volume: 0.9 });
    if (t < 4) assert.equal(r.actions.length, 2, `no burst at ${t}`);
    else assert.deepEqual(r.actions[2], { act: "burst", spec: { ...BURSTS.sparks.spec, count: multiBurstCount(t), at: "me" } });
  });
  assert.deepEqual(parts.rules.at(-1), { id: "r10", when: "arena_enter", actions: [{ act: "hide", target: "multikill" }] },
    "entering an arena hides the banner from the last one");
  assert.deepEqual(parts.files.map((f) => f.path), MULTI_TIERS.map((t) => `sounds/multikill-${t}.wav`));
  assert.deepEqual(parts.made.map((m) => m.what).slice(-2), ["Rule r9: shows DECA KILL at 10 kills in a row and up", "Rule r10: hides the banner when I enter an arena"]);
  assert.match(parts.made[0].where, /players move and resize it \(panel multikill\); it starts at the top centre, under the energy bar\./);
});

test("the rising notes rise: each count's note is higher than the last, and they read back as WAVs", async () => {
  const parts = await build(answers());
  // The bell note's pitch, from its zero crossings after the grace note.
  const pitch = (data) => {
    const w = readWave(data);
    assert.ok(w.ok);
    const from = Math.floor(TONE_RATE * 0.07), to = from + Math.floor(TONE_RATE * 0.1);
    const s = (i) => data[44 + i] - 128;
    let ups = 0;
    for (let i = from; i < to; i++) if (s(i) < 0 && s(i + 1) >= 0) ups++;
    return ups / 0.1;
  };
  const pitches = parts.files.map((f) => pitch(f.data));
  for (let i = 1; i < pitches.length; i++) assert.ok(pitches[i] > pitches[i - 1], `${pitches}`);
  assert.ok(Math.abs(pitches[0] - 523.25) < 40, `the first is about C5: ${pitches[0]}`);
  assert.deepEqual(risingNote(RISING_TOP + 5), risingNote(RISING_TOP), "past the top stays at the top");
  assert.deepEqual(risingNote(-1), risingNote(0));
});

test("each answer changes the rules, sounds and banner as it says", async () => {
  // Up to 5, 1.5 s apart, no count line, one tone for every count, rings from 2.
  const p = await build(answers({ top: 5, within: 1.5, count: false, sounds: { kill: { kind: "tone", tone: "chime" } }, burst: "ring", burstFrom: 2 }));
  const rules = tierRules(p);
  assert.deepEqual(rules.map((r) => [r.within, r.cond]), [[1.5, { chain_is: 2 }], [1.5, { chain_is: 3 }], [1.5, { chain_is: 4 }], [1.5, { chain_at_least: 5 }]]);
  assert.deepEqual(rules.map((r) => r.actions[0].vars), [2, 3, 4, 5].map((t) => ({ title: MULTI_TITLES[t] })));
  assert.deepEqual(p.files.map((f) => f.path), ["sounds/multikill-kill.wav"]);
  assert.ok(rules.every((r) => r.actions[1].asset === "sounds/multikill-kill.wav"));
  assert.deepEqual(rules.map((r) => r.actions[2].spec.count), [8, 16, 24, 32]);
  assert.ok(rules.every((r) => r.actions[2].spec.speed[0] === BURSTS.ring.spec.speed[0]));
  assert.ok(!p.elements.some((e) => e.id === "multikill-count"), "no count line");
  // A pack sound, no burst, words of my own.
  const q = await build(answers({ top: 3, sounds: { kill: { kind: "pack", path: "sounds/boom.ogg" } }, burst: "none", titles: { ...MULTI_TITLES, 2: " TWO! ", 3: "THREE" } }));
  assert.deepEqual(tierRules(q).map((r) => r.actions), [
    [{ act: "show", target: "multikill", vars: { title: "TWO!", count: "2 IN A ROW" } }, { act: "sound", asset: "sounds/boom.ogg", volume: 0.9 }],
    [{ act: "show", target: "multikill", vars: { title: "THREE", count: "{chain} IN A ROW" } }, { act: "sound", asset: "sounds/boom.ogg", volume: 0.9 }],
  ]);
  assert.deepEqual(q.files, []);
  // No sound: only the show and the burst.
  const n = await build(answers({ sounds: { kill: { kind: "none" } } }));
  assert.ok(tierRules(n).every((r) => !r.actions.some((x) => x.act === "sound")));
  assert.deepEqual(n.files, []);
  // A burst from past the top starts at the top.
  const b = await build(answers({ top: 4, burstFrom: 9 }));
  assert.deepEqual(tierRules(b).map((r) => r.actions.some((x) => x.act === "burst")), [false, false, true]);
  // The banner fits its widest count line: with one-letter titles, 10 IN A ROW is wider than 9 IN A ROW.
  const short = Object.fromEntries(MULTI_TIERS.map((t) => [t, "X"]));
  const widthTo = async (top) => (await build(answers({ top, titles: short }))).elements[0].panel.w;
  assert.ok(await widthTo(10) > await widthTo(9), `${await widthTo(10)} > ${await widthTo(9)}`);
  // The look and place are the streak banner's.
  for (const shape of BANNER_SHAPES) for (const size of BANNER_SIZES) for (const anchor of ["top", "bottom-left"]) {
    const look = { shape: shape.id, size: size.id, anchor, color: "#102030", back: "#405060", seconds: 3.5 };
    const mk = (await build(answers(look))).elements.find((e) => e.kind === "group");
    const sb = (await STREAK_BANNER.build({ ...STREAK_BANNER.start(), ...look }, blank())).elements.find((e) => e.kind === "group");
    assert.deepEqual({ ...mk, id: "", panel: { ...mk.panel, name: "", w: 0 } }, { ...sb, id: "", panel: { ...sb.panel, name: "", w: 0 } }, JSON.stringify(look));
  }
});

test("every answer makes a design the editor, design.lua and the runtime take as it is", async () => {
  const cases = [{}, { within: 1, top: 3 }, { within: 10, top: 10 }, { within: 2.5 }];
  for (const shape of BANNER_SHAPES) for (const size of BANNER_SIZES) cases.push({ shape: shape.id, size: size.id });
  for (const anchor of ANCHORS) cases.push({ anchor });
  for (const burst of ["none", ...Object.keys(BURSTS)]) cases.push({ burst, burstFrom: 2 });
  for (const kind of ["rising", "tone", "none"]) cases.push({ count: false, sounds: { kill: { kind, tone: "up" } } });
  for (const change of cases) {
    const a = answers(change);
    assert.deepEqual(multiProblems(a), {}, JSON.stringify(change));
    const parts = await build(a);
    const design = applyRecipe(blank(), parts);
    const paths = parts.files.map((f) => f.path);
    assert.deepEqual(ruleProblems(design, { paths, sounds: paths }), [], JSON.stringify(change));
    assert.deepEqual(elementProblems(design), {}, JSON.stringify(change));
    assert.equal(runtimeNeeded(design), "1.11.1", "counting my kills in a row ends on entering an arena from 1.11.1");
    const read = readDesign(writeDesign(withPack(design, "my.multikill")));
    assert.ok(read.ok, read.message);
    assert.deepEqual(read.design, design, "it reads back as written");
  }
});

test("the burst's words: the same at every count, growing at each, or growing to 64 and staying", () => {
  assert.equal(multiBurstWords(10, 10), "64 particles at 10 in a row and up.");
  assert.equal(multiBurstWords(9, 10), "64 particles at 9 in a row and up.", "9 and 10 are both 64");
  assert.equal(multiBurstWords(3, 3), "16 particles at 3 in a row and up.");
  assert.equal(multiBurstWords(5, 3), "16 particles at 3 in a row and up.", "a start above the top is the top");
  assert.equal(multiBurstWords(2, 5), "It grows at each count: 8 particles at 2 in a row, up to 32 at 5.");
  assert.equal(multiBurstWords(4, 9), "It grows at each count: 24 particles at 4 in a row, up to 64 at 9.");
  assert.equal(multiBurstWords(4, 10), "It grows with the count: 24 particles at 4 in a row, up to 64 from 9 in a row.");
  assert.equal(multiBurstWords(8, 10), "It grows with the count: 56 particles at 8 in a row, up to 64 from 9 in a row.");
});

test("the problems say what to fix, on the step that has it", () => {
  assert.deepEqual(multiProblems(answers({ within: 0.5 })), { when: "Kills count in a row within 1 to 10 seconds of the last." });
  assert.deepEqual(multiProblems(answers({ within: 11 })), { when: "Kills count in a row within 1 to 10 seconds of the last." });
  assert.deepEqual(multiProblems(answers({ within: "" })), { when: "Kills count in a row within 1 to 10 seconds of the last." });
  assert.deepEqual(multiProblems(answers({ top: 2 })), { when: "The titles top out at 3 to 10 in a row." });
  assert.deepEqual(multiProblems(answers({ top: 11 })), { when: "The titles top out at 3 to 10 in a row." });
  assert.deepEqual(multiProblems(answers({ top: 4, titles: { ...MULTI_TITLES, 3: "  " } })), { words: "Give 3 in a row a title." });
  assert.deepEqual(multiProblems(answers({ top: 4, titles: { ...MULTI_TITLES, 4: "" } })), { words: "Give 4 in a row and up a title." });
  assert.deepEqual(multiProblems(answers({ top: 4, titles: { ...MULTI_TITLES, 5: "" } })), {}, "a count above the top needs no title");
  assert.deepEqual(multiProblems(answers({ color: "red" })), { look: "Colours are #rrggbb." });
  assert.deepEqual(multiProblems(answers({ seconds: 6 })), { look: "The banner stays 1 to 5 seconds." });
  assert.deepEqual(multiProblems(answers({ anchor: "middle" })), { place: "Pick where the banner starts." });
  assert.deepEqual(multiProblems(answers({ burst: "fireworks" })), { effects: "Pick a burst." });
  assert.deepEqual(multiProblems(answers({ top: 5, burstFrom: 6 })), {}, "past the top, the burst starts at the top");
  assert.deepEqual(multiProblems(answers({ burstFrom: 1 })), { effects: "The burst starts at 2 to 10 in a row." });
  assert.deepEqual(multiProblems(answers({ burstFrom: 11 })), { effects: "The burst starts at 2 to 10 in a row." });
  assert.deepEqual(multiProblems(answers({ burstFrom: 3.5 })), { effects: "The burst starts at 2 to 10 in a row." });
  assert.deepEqual(multiProblems(answers({ burst: "none", burstFrom: 99 })), {}, "no burst, no start to check");
  assert.deepEqual(multiProblems(answers({ sounds: { kill: { kind: "tone", tone: "moo" } } })), { effects: "Pick a tone." });
  assert.deepEqual(multiProblems(answers({ sounds: { kill: { kind: "pack", path: "" } } })), { effects: "Pick one of the pack's sounds, or add your own." });
});

test("a second build takes its own ids and files again, and keeps clear of a streak banner and the author's", async () => {
  const a = answers({ top: 4 });
  const first = await build(a);
  const design = applyRecipe(blank(), first);
  const again = await build(answers({ top: 3 }), design, { before: partIds(first), paths: first.files.map((f) => f.path) });
  assert.deepEqual(again.elements.map((e) => e.id), ["multikill", "multikill-ribbon", "multikill-title", "multikill-count"]);
  assert.deepEqual(again.rules.map((r) => r.id), ["r1", "r2", "r3"]);
  assert.deepEqual(again.files.map((f) => f.path), ["sounds/multikill-2.wav", "sounds/multikill-3.wav"]);
  // Beside a streak banner, and an author's own multikill element, rule r1 and file: all its own.
  const streak = await STREAK_BANNER.build(STREAK_BANNER.start(), blank());
  const theirs = applyRecipe(blank(), streak);
  theirs.elements.push({ id: "multikill", kind: "text", layer: "hud", text: "mine" });
  const beside = await build(a, theirs, { paths: ["sounds/multikill-2.wav"] });
  assert.equal(beside.elements[0].id, "multikill_2");
  assert.notEqual(beside.elements[0].panel.name, streak.elements[0].panel.name);
  assert.equal(beside.rules[0].id, `r${streak.rules.length + 1}`);
  assert.equal(beside.files[0].path, "sounds/multikill-2-2.wav");
  assert.ok(beside.rules.every((r) => r.actions[0].target === "multikill_2"));
});

test("the stage can fire each count's rule for Try it, but not entering an arena, which Try does by restarting the pack", async () => {
  const parts = await build(answers());
  for (const r of parts.rules) {
    if (r.when === "arena_enter") assert.equal(trySteps(r), null);
    else assert.ok(trySteps(r), JSON.stringify(r.cond));
  }
});
