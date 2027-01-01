// The ship aura recipe (recipes.js): the image, picture and rules it makes from its answers, checked
// as the editor, design.lua and the runtime's rules take them. Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { SHIP_AURA, EVENT_SOUNDS, AURA_SHAPES, AURA_PULSES, AURA_SPINS, AURA_WHEN, auraProblems, auraPicture, auraWhenWords,
  applyRecipe, partIds, stepsFor, recipeById, RECIPES } from "../../static/create/recipes.js";
import { ruleProblems, elementProblems, trySteps } from "../../static/create/rules.js";
import { writeDesign, readDesign, withPack } from "../../static/create/design.js";
import { runtimeNeeded } from "../../static/create/editor.js";
import { decodePng } from "../../static/create/skin-art.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

const blank = () => structuredClone(BLANK_DESIGN);
const answers = (change = {}) => ({ ...SHIP_AURA.start(blank()), ...change });
const build = (a, design = blank(), opts) => SHIP_AURA.build(a, design, opts);

test("the ship aura is listed after the sound set, with three steps", () => {
  assert.equal(recipeById("ship-aura"), SHIP_AURA);
  assert.equal(RECIPES[RECIPES.indexOf(EVENT_SOUNDS) + 1], SHIP_AURA);
  assert.deepEqual(stepsFor(SHIP_AURA, answers()).map((s) => s.id), ["look", "when", "try"]);
  assert.equal(SHIP_AURA.noun, "aura");
  assert.equal(SHIP_AURA.title, "Ship aura", "the start page's button is named “Make a Ship aura”");
});

test("the first answers make a blue glow under my ship, always shown, with a gentle pulse", async () => {
  const a = answers();
  assert.deepEqual(auraProblems(a), {});
  const parts = await build(a);
  assert.deepEqual(parts.elements, [{
    id: "aura", kind: "image", layer: "under", follow: "me", asset: "assets/aura-glow.png", x: -32, y: -32, w: 64, h: 64,
    opts: { tint: "#4fc3ff", alpha: 0.7, blend: "add", pulse: { rate: 0.6, scale: 0.88 } },
  }]);
  assert.deepEqual(parts.rules, [], "always shown: no rule");
  assert.deepEqual(parts.counters, []);
  assert.deepEqual(parts.files.map((f) => f.path), ["assets/aura-glow.png"]);
  assert.deepEqual(parts.made.map((m) => [m.what, m.where]), [
    ["The aura: image aura, following my ship, always shown", "Design tab, Layers, Under ships and names"],
    ["The aura's picture, glow, white so the colour tints it", "Assets: aura-glow.png"],
  ]);
});

test("each look answer goes to the image: shape, colour, size, opacity, layer, pulse and spin", async () => {
  const p = await build(answers({ shape: "sparks", color: "#FF8800", size: 101, opacity: 40, under: false, pulse: "strong", spin: "fast" }));
  const [e] = p.elements;
  assert.equal(e.layer, "world", "over my ship: the world layer");
  assert.equal(e.asset, "assets/aura-sparks.png");
  assert.deepEqual([e.x, e.y, e.w, e.h], [-51, -51, 101, 101], "centred on the ship");
  assert.deepEqual(e.opts, { tint: "#ff8800", alpha: 0.4, blend: "add", pulse: { rate: 1.2, scale: 0.72 }, spin: 6.2832 });
  assert.match(p.made[0].where, /Layers, World$/);
  assert.match(p.made[1].what, /picture, sparks,/);
  const slow = (await build(answers({ pulse: "none", spin: "slow" }))).elements[0].opts;
  assert.deepEqual(slow, { tint: "#4fc3ff", alpha: 0.7, blend: "add", spin: 1.5708 }, "a quarter turn a second, in radians; no pulse");
});

test("after a kill: shown for its seconds by a kill rule, hidden by a death or a new arena", async () => {
  const p = await build(answers({ when: "kill", seconds: 2.5 }));
  const [e] = p.elements;
  assert.equal(e.visible, "shown");
  assert.equal(e.life, 2.5);
  assert.equal(e.fade, 0.4);
  assert.deepEqual(p.rules, [
    { id: "r1", when: "kill.mine", actions: [{ act: "show", target: "aura" }] },
    { id: "r2", when: "death", actions: [{ act: "hide", target: "aura" }] },
    { id: "r3", when: "arena_enter", actions: [{ act: "hide", target: "aura" }] },
  ]);
  assert.deepEqual(p.made.slice(2).map((m) => m.what),
    ["Rule r1: shows the aura when I make a kill", "Rule r2: hides the aura when I die", "Rule r3: hides the aura when I enter an arena"]);
  assert.equal(p.made[0].what, "The aura: image aura, following my ship, shown for 2.5 s after each kill I make");
});

test("on a streak: shown from the kill that reaches it until I die or enter an arena, with no life", async () => {
  const p = await build(answers({ when: "streak", streak: 7 }));
  const [e] = p.elements;
  assert.equal(e.visible, "shown");
  assert.equal(e.life, undefined, "it stays until a rule hides it");
  assert.deepEqual(p.rules, [
    { id: "r1", when: "streak", cond: { streak_is: 7 }, actions: [{ act: "show", target: "aura" }] },
    { id: "r2", when: "death", actions: [{ act: "hide", target: "aura" }] },
    { id: "r3", when: "arena_enter", actions: [{ act: "hide", target: "aura" }] },
  ]);
  assert.equal(p.made[2].what, "Rule r1: shows the aura when my streak reaches 7");
  assert.equal(auraWhenWords(answers({ when: "streak", streak: 7 })), "shown from a streak of 7 until I die or change arenas");
});

test("every answer makes a design the editor, design.lua and the runtime take as it is", async () => {
  const cases = [];
  for (const shape of AURA_SHAPES) for (const w of AURA_WHEN) cases.push({ shape: shape.id, when: w.id });
  for (const p of AURA_PULSES) for (const s of AURA_SPINS) cases.push({ pulse: p.id, spin: s.id, under: false });
  cases.push({ size: 24, opacity: 10 }, { size: 160, opacity: 100 }, { when: "kill", seconds: 1 }, { when: "kill", seconds: 10 }, { when: "streak", streak: 2 }, { when: "streak", streak: 10 });
  for (const change of cases) {
    const a = answers(change);
    assert.deepEqual(auraProblems(a), {}, JSON.stringify(change));
    const parts = await build(a);
    const design = applyRecipe(blank(), parts);
    const paths = parts.files.map((f) => f.path);
    assert.deepEqual(ruleProblems(design, { paths }), [], JSON.stringify(change));
    assert.deepEqual(elementProblems(design), {}, JSON.stringify(change));
    assert.equal(runtimeNeeded(design), null, "an image following my ship needs no newer runtime");
    const read = readDesign(writeDesign(withPack(design, "my.aura")));
    assert.ok(read.ok, read.message);
    assert.deepEqual(read.design, design, "it reads back as written");
  }
});

test("each shape's picture is white, clear at its edge and corners, and shaped as it says", async () => {
  const alphaAt = (pic, fx, fy) => pic.data[(Math.floor(fy * pic.height) * pic.width + Math.floor(fx * pic.width)) * 4 + 3];
  for (const { id } of AURA_SHAPES) {
    const pic = auraPicture(id);
    assert.deepEqual([pic.width, pic.height], [128, 128]);
    for (let i = 0; i < pic.data.length; i += 4) assert.deepEqual([...pic.data.subarray(i, i + 3)], [255, 255, 255], `${id}: white, so the tint is its colour`);
    for (const [x, y] of [[0, 0], [0.999, 0], [0, 0.999], [0.999, 0.999], [0.5, 0], [0, 0.5]]) assert.equal(alphaAt(pic, x, y), 0, `${id}: nothing at ${x},${y}`);
  }
  const glow = auraPicture("glow"), ring = auraPicture("ring"), sparks = auraPicture("sparks");
  assert.ok(alphaAt(glow, 0.5, 0.5) > 240 && alphaAt(glow, 0.5, 0.75) < alphaAt(glow, 0.5, 0.6), "a glow: brightest in the middle, dimming outwards");
  assert.ok(alphaAt(ring, 0.5, 0.5) < 5 && alphaAt(ring, 0.5 + 0.36, 0.5) > 240, "a ring: clear in the middle, bright at its radius");
  assert.ok(alphaAt(sparks, 0.5 + 0.36, 0.5) > 200 && alphaAt(sparks, 0.5 + 0.36 * Math.cos(Math.PI / 8), 0.5 + 0.36 * Math.sin(Math.PI / 8)) < 10,
    "sparks: a dot on the ring, a gap between two");
  const png = await decodePng((await build(answers({ shape: "ring" }))).files[0].data);
  assert.deepEqual([png.width, png.height], [128, 128], "the file is a PNG the creator reads back");
  assert.deepEqual([...png.data.subarray(0, 8)], [...ring.data.subarray(0, 8)]);
});

test("the checks name each answer out of range", () => {
  assert.deepEqual(auraProblems(answers({ shape: "star" })), { look: "Pick a shape." });
  assert.deepEqual(auraProblems(answers({ color: "blue" })), { look: "Pick a colour." });
  for (const size of [23, 161, NaN, ""]) assert.deepEqual(auraProblems(answers({ size })), { look: "The aura is 24 to 160 pixels across." }, String(size));
  for (const opacity of [9, 101, NaN]) assert.deepEqual(auraProblems(answers({ opacity })), { look: "Its opacity is 10 to 100%." });
  for (const seconds of [0.5, 11, NaN]) assert.deepEqual(auraProblems(answers({ when: "kill", seconds })), { when: "It stays 1 to 10 seconds after a kill." });
  for (const streak of [1, 11, 4.5, NaN]) assert.deepEqual(auraProblems(answers({ when: "streak", streak })), { when: "The streak is 2 to 10 kills." });
  assert.deepEqual(auraProblems(answers({ seconds: NaN, streak: NaN })), {}, "always shown: its seconds and streak aren't asked");
  assert.deepEqual(auraProblems(answers({ size: 0, when: "streak", streak: 0 })), { look: "The aura is 24 to 160 pixels across.", when: "The streak is 2 to 10 kills." });
});

test("a second build takes its own ids and file again, and keeps clear of the author's", async () => {
  const first = await build(answers({ when: "kill" }));
  const design = applyRecipe(blank(), first);
  const again = await build(answers({ when: "streak" }), design, { before: partIds(first), paths: first.files.map((f) => f.path) });
  assert.equal(again.elements[0].id, "aura");
  assert.deepEqual(again.rules.map((r) => r.id), ["r1", "r2", "r3"]);
  assert.equal(again.files[0].path, "assets/aura-glow.png");
  const theirs = { ...blank(), elements: [{ id: "aura", kind: "rect", layer: "world", x: 0, y: 0, w: 4, h: 4 }], rules: [{ id: "r1", when: "death", actions: [] }] };
  const beside = await build(answers({ when: "kill" }), theirs, { paths: ["assets/aura-glow.png"] });
  assert.equal(beside.elements[0].id, "aura-2");
  assert.equal(beside.files[0].path, "assets/aura-2-glow.png");
  assert.deepEqual(beside.rules.map((r) => r.id), ["r2", "r3", "r4"]);
  assert.deepEqual(beside.rules.map((r) => r.actions[0].target), ["aura-2", "aura-2", "aura-2"]);
});

test("the stage can fire each rule's moment for Try it but entering an arena, which Try does by restarting the pack", async () => {
  for (const when of ["kill", "streak"]) {
    const p = await build(answers({ when, streak: 3 }));
    for (const r of p.rules) {
      if (r.when === "arena_enter") assert.equal(trySteps(r), null);
      else assert.ok(trySteps(r), `${when}: ${r.when}`);
    }
  }
});
