// The kill feed recipe (recipes.js): the parts it makes from its answers, checked as the editor,
// design.lua and the runtime's rules take them. Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { KILL_FEED, TEAM_SCOREBOARD, FEED_SIZES, FEED_WORD_MAX, FEED_TOP_RIGHT, feedOffset, FEED_BRACE, stackCorner, ANCHOR_WORDS, feedProblems, feedLine, feedWord, applyRecipe, partIds, stepsFor, recipeById, RECIPES, PANEL_MAX }
  from "../../static/create/recipes.js";
import { ruleProblems, elementProblems, parseMoment, MOMENTS, KILL_MOMENTS } from "../../static/create/rules.js";
import { panelProblems, writeDesign, readDesign, withPack, RUNTIME_VERSION } from "../../static/create/design.js";
import { runtimeNeeded, ANCHORS } from "../../static/create/editor.js";
import { readWave } from "../../static/create/sounds.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

const blank = () => structuredClone(BLANK_DESIGN);
const answers = (change = {}) => {
  const a = KILL_FEED.start(blank());
  return { ...a, ...change, sounds: { ...a.sounds, ...(change.sounds || {}) } };
};
const build = (a, design = blank(), opts) => KILL_FEED.build(a, design, opts);
const byId = (parts, id) => parts.elements.find((e) => e.id === id);

test("the kill feed is listed after the scoreboard, with six steps", () => {
  assert.equal(recipeById("kill-feed"), KILL_FEED);
  assert.equal(RECIPES.at(-1), KILL_FEED);
  assert.equal(RECIPES.at(-2), TEAM_SCOREBOARD);
  assert.deepEqual(stepsFor(KILL_FEED, answers()).map((s) => s.id), ["kills", "line", "look", "place", "sound", "try"]);
  assert.equal(KILL_FEED.noun, "feed");
});

test("the first answers make a feed of every kill at the top right: five lines, killer killed victim in team colours", async () => {
  const parts = await build(answers());
  assert.deepEqual(parts.elements.map((e) => e.id), ["killfeed", "killfeed-lines"]);
  assert.deepEqual(parts.counters, []);
  assert.deepEqual(parts.files, []);
  const group = byId(parts, "killfeed");
  assert.equal(group.visible, undefined, "always drawn: the feed's lines come and go on their own");
  assert.equal(group.panel.name, "killfeed", "a panel the player moves and resizes");
  assert.equal(group.anchor, "top-right");
  assert.deepEqual([group.x, group.y], [-158, 81], "under the energy number and status lines, left of the timed effects");
  const feed = byId(parts, "killfeed-lines");
  assert.equal(feed.kind, "feed");
  assert.equal(feed.parent, "killfeed");
  assert.deepEqual(feed.feed, {
    max: 5, newest: "top", gap: 18, life: 4, fade: 0.5, mine: "#60e070", enemy: "#ff6060",
    line: [{ text: "{event.killer.name}", color: "killer" }, { text: " killed ", color: "feed" }, { text: "{event.killed.name}", color: "killed" }],
  });
  assert.deepEqual(feed.opts, { color: "#ffffff", scale: 1 });
  assert.deepEqual(feed.outline, { color: "#000000", width: 1 }, "it reads on any background");
  assert.equal(group.panel.h, 5 * 18, "the box is as tall as its lines");
  assert.deepEqual([feed.x, feed.y], [-4, 0], "the lines end 4 in from the box's right side, from its top");
  assert.deepEqual(parts.rules, [{ id: "r1", when: "kill", actions: [{ act: "show", target: "killfeed-lines" }] }]);
  assert.deepEqual(parts.made.map((m) => m.what), ["The feed: layer group killfeed, with killfeed-lines", "Rule r1: adds a line for every kill"]);
  assert.match(parts.made[0].where, /keeps 5 lines, each for 4 s.*panel killfeed.*top right, under the energy number\./);
});

test("every feed the answers make is a design the editor, design.lua and the runtime take", async () => {
  const cases = [
    answers(),
    answers({ kills: "mine", word: "fragged", bounty: true, lines: 1, newest: "bottom", life: 0.5, fade: 0, anchor: "bottom-left", size: "s" }),
    answers({ style: "font:assets/big.png", lines: 6, life: 60, fade: 2, anchor: "center", size: "l", sounds: { kill: { kind: "tone", tone: "up" } } }),
    answers({ kills: "mine", anchor: "bottom", sounds: { kill: { kind: "pack", path: "sounds/mine.wav" } } }),
  ];
  for (const a of cases) {
    assert.deepEqual(feedProblems(a), {}, JSON.stringify(a));
    const parts = await build(a, blank(), { fonts: { "assets/big.png": { width: 512, height: 192 } }, paths: ["assets/big.png", "sounds/mine.wav"] });
    const design = applyRecipe(blank(), parts);
    const paths = [...parts.files.map((f) => f.path), "assets/big.png", "sounds/mine.wav"];
    assert.deepEqual(ruleProblems(design, { sounds: paths.filter((p) => p.startsWith("sounds/")), paths }), [], JSON.stringify(a));
    assert.deepEqual(elementProblems(design), {}, JSON.stringify(a));
    assert.deepEqual(panelProblems(design), {});
    assert.equal(runtimeNeeded(design), "1.9.0", "a feed needs runtime 1.9.0");
    assert.ok(runtimeNeeded(design).localeCompare(RUNTIME_VERSION, "en", { numeric: true }) <= 0, "no runtime newer than the page's");
    const read = readDesign(writeDesign(withPack(design, "my.feed")));
    assert.ok(read.ok, read.message);
    assert.deepEqual(read.design, design, "it reads back as written");
    for (const r of design.rules) {
      assert.ok(MOMENTS.some((m) => m.id === parseMoment(r.when).kind), r.when);
      if (r.actions.some((x) => x.act === "show")) assert.ok(KILL_MOMENTS.includes(r.when), `${r.when}: a kill's moment, which fills the names`);
    }
    for (const f of parts.files) assert.ok(readWave(f.data).ok, f.path);
    assert.ok(ANCHORS.includes(design.elements[0].anchor));
    assert.ok(design.elements[0].panel.w <= PANEL_MAX);
    for (const p of byId(parts, `${parts.elements[0].id}-lines`).feed.line) assert.ok(p.text.length <= 40, "a part is at most 40 characters");
  }
});

test("only kills I'm in: a line for each kill I make and each time I'm killed", async () => {
  const parts = await build(answers({ kills: "mine" }));
  const show = [{ act: "show", target: "killfeed-lines" }];
  assert.deepEqual(parts.rules, [{ id: "r1", when: "kill.mine", actions: show }, { id: "r2", when: "death", actions: show }]);
  assert.deepEqual(parts.made.slice(1).map((m) => m.what), ["Rule r1: adds a line for each kill I make", "Rule r2: adds a line when I'm killed"]);
});

test("the kill sound: with my kill's line, or a rule of its own beside the line for every kill", async () => {
  const tone = { kill: { kind: "tone", tone: "up" } };
  let parts = await build(answers({ kills: "mine", sounds: tone }));
  assert.deepEqual(parts.files.map((f) => f.path), ["sounds/killfeed-kill.wav"]);
  assert.deepEqual(parts.rules[0].actions, [{ act: "show", target: "killfeed-lines" }, { act: "sound", asset: "sounds/killfeed-kill.wav", volume: 0.9 }]);
  assert.deepEqual(parts.rules[1].actions, [{ act: "show", target: "killfeed-lines" }], "no sound when I'm killed");
  assert.deepEqual(parts.made.map((m) => m.what), ["The feed: layer group killfeed, with killfeed-lines", "The kill sound, a tone",
    "Rule r1: adds a line for each kill I make, with the kill sound", "Rule r2: adds a line when I'm killed"]);
  parts = await build(answers({ sounds: { kill: { kind: "pack", path: "sounds/mine.wav" } } }));
  assert.deepEqual(parts.files, []);
  assert.deepEqual(parts.rules, [
    { id: "r1", when: "kill", actions: [{ act: "show", target: "killfeed-lines" }] },
    { id: "r2", when: "kill.mine", actions: [{ act: "sound", asset: "sounds/mine.wav", volume: 0.9 }] }]);
  assert.equal(parts.made.at(-1).what, "Rule r2: plays the kill sound when I make a kill");
});

test("what a line says: the author's words with a space each side, and the bounty after the killed name", async () => {
  assert.equal(feedWord({ word: "  fragged  " }), " fragged ");
  assert.equal(feedWord({ word: "x".repeat(30) }), ` ${"x".repeat(FEED_WORD_MAX)} `);
  assert.equal(feedWord({ word: "🚀".repeat(30) }), ` ${"🚀".repeat(FEED_WORD_MAX)} `, "cut by characters: no half of an emoji");
  const parts = await build(answers({ word: "->", bounty: true }));
  assert.deepEqual(byId(parts, "killfeed-lines").feed.line, feedLine({ word: "->", bounty: true }));
  assert.deepEqual(feedLine({ word: "->", bounty: true }).map((p) => p.text), ["{event.killer.name}", " -> ", "{event.killed.name} ({event.bounty})"]);
  const plain = await build(answers());
  assert.ok(byId(parts, "killfeed").panel.w > byId(plain, "killfeed").panel.w, "the bounty widens the box");
});

test("the look: a grid font sets the font and scale; sizes set the line height; lines, newest, life and fade go to the feed", async () => {
  const font = await build(answers({ style: "font:assets/big.png", size: "l" }), blank(), { fonts: { "assets/big.png": { width: 512, height: 192 } } });
  const f = byId(font, "killfeed-lines");
  assert.equal(f.opts.font, "assets/big.png");
  assert.equal(f.opts.scale, 0.75, "a 32-unit font in a 26-unit line");
  assert.equal(f.feed.gap, 26);
  assert.ok(byId(font, "killfeed").panel.w <= PANEL_MAX);
  const heights = [];
  for (const s of FEED_SIZES) {
    const p = await build(answers({ size: s.id }));
    heights.push(byId(p, "killfeed").panel.h);
    assert.equal(byId(p, "killfeed-lines").feed.gap, s.gap);
  }
  assert.deepEqual(heights, FEED_SIZES.map((s) => 5 * s.gap));
  assert.deepEqual((await build(answers({ size: "s" }))).elements[1].opts.scale, 0.75);
  assert.deepEqual((await build(answers({ size: "l" }))).elements[1].opts.scale, 1.5);
  const p = await build(answers({ lines: 3, newest: "bottom", life: 7.5, fade: 1.25, color: "#ffd060", mine: "#00ff00", enemy: "#ff00ff" }));
  const e = byId(p, "killfeed-lines");
  assert.deepEqual([e.feed.max, e.feed.newest, e.feed.life, e.feed.fade, e.feed.mine, e.feed.enemy, e.opts.color],
    [3, "bottom", 7.5, 1.25, "#00ff00", "#ff00ff", "#ffd060"]);
  assert.equal(byId(p, "killfeed").panel.h, 3 * 18);
});

test("where it starts: the lines keep to the side of the box the screen's edge is on", async () => {
  const at = async (anchor) => {
    const p = await build(answers({ anchor }));
    const g = byId(p, "killfeed"), e = byId(p, "killfeed-lines");
    return [g.x, g.y, e.x, e.y];
  };
  assert.deepEqual(await at("top-right"), [-158, 81, -4, 0]);
  assert.deepEqual(await at("top-left"), [8, 8, 4, 0]);
  assert.deepEqual(await at("bottom-right"), [-8, -8, -4, 0], "8 in elsewhere");
  assert.deepEqual(feedOffset("top-right"), FEED_TOP_RIGHT);
  assert.deepEqual(feedOffset("left"), [8, 0]);
  assert.deepEqual(await at("top"), [0, 8, 0, 0]);
  assert.deepEqual(await at("right"), [-8, 0, -4, 0]);
  assert.deepEqual(await at("bottom-left"), [8, -8, 4, 0]);
  assert.deepEqual(await at("bottom"), [0, -8, 0, 0], "centred: no pad");
  assert.deepEqual(await at("left"), [8, 0, 4, 0]);
  assert.deepEqual(await at("center"), [0, 0, 0, 0]);
});

test("the corner the client stacks a panel in when no place is free, for each anchor", () => {
  assert.deepEqual(Object.fromEntries(Object.keys(ANCHOR_WORDS).map((a) => [a, stackCorner(a)])), {
    "top-left": "top-left", top: "top-right", "top-right": "top-right", left: "top-left", center: "top-right",
    right: "top-right", "bottom-left": "bottom-left", bottom: "bottom-right", "bottom-right": "bottom-right",
  });
  assert.equal(stackCorner("nowhere"), "top-right", "an anchor it doesn't know: the top right, as the client's default");
});

test("beside a design's own parts the feed takes ids, a panel name and rules of its own, and its last build's again", async () => {
  const design = blank();
  design.elements.push({ id: "killfeed", kind: "text", layer: "hud", text: "mine" });
  design.elements.push({ id: "box", kind: "group", layer: "hud", panel: { w: 10, h: 10, name: "killfeed_2" } });
  design.rules = [{ id: "r1", when: "load", actions: [] }];
  const first = await build(answers(), design);
  assert.deepEqual(first.elements.map((e) => e.id), ["killfeed_3", "killfeed_3-lines"]);
  assert.deepEqual(first.rules.map((r) => r.id), ["r2"]);
  const again = await build(answers({ kills: "mine" }), applyRecipe(design, first), { before: partIds(first) });
  assert.deepEqual(again.elements.map((e) => e.id), ["killfeed_3", "killfeed_3-lines"]);
  assert.equal(again.rules[0].id, "r2", "it takes its own rule back");
});

test("the problems say which step to mend", () => {
  assert.deepEqual(feedProblems(answers()), {});
  assert.deepEqual(feedProblems(answers({ kills: "some" })), { kills: "Pick which kills it shows." });
  assert.deepEqual(feedProblems(answers({ word: "  " })), { line: "Say what goes between the two names, like killed." });
  assert.deepEqual(feedProblems(answers({ word: "y".repeat(FEED_WORD_MAX + 1) })), { line: `The words between the names are at most ${FEED_WORD_MAX} characters.` });
  assert.deepEqual(feedProblems(answers({ mine: "green" })), { look: "Colours are #rrggbb." });
  assert.deepEqual(feedProblems(answers({ lines: 7 })), { look: "It keeps 1 to 6 lines." });
  assert.deepEqual(feedProblems(answers({ lines: 2.5 })), { look: "It keeps 1 to 6 lines." });
  assert.deepEqual(feedProblems(answers({ newest: "middle" })), { look: "Pick where a new line comes in." });
  assert.deepEqual(feedProblems(answers({ life: 0.25 })), { look: "Each line stays 0.5 to 60 seconds." });
  assert.deepEqual(feedProblems(answers({ fade: 3 })), { look: "A line fades out over 0 to 2 seconds." });
  assert.deepEqual(feedProblems(answers({ anchor: "nowhere" })), { place: "Pick where the feed starts." });
  assert.deepEqual(feedProblems(answers({ sounds: { kill: { kind: "tone", tone: "nope" } } })), { sound: "Pick a tone." });
  assert.deepEqual(feedProblems(answers({ sounds: { kill: { kind: "pack", path: "" } } })), { sound: "Pick one of the pack's sounds, or add your own." });
});

test("braces in the author's words draw as typed: each { that would start a token is the show's own brace", async () => {
  assert.equal(feedWord({ word: "{me.name}" }), ` ${FEED_BRACE.token}me.name} `);
  assert.equal(feedWord({ word: "a}b" }), " a}b ", "a } alone starts no token");
  assert.equal(feedWord({ word: "{".repeat(30) }), ` ${"{".repeat(FEED_WORD_MAX)} `, "a { that starts no token stays as it is");
  assert.equal(feedWord({ word: "{{x}" }), ` {${FEED_BRACE.token}x} `, "only the { that would start one");
  assert.equal(feedWord({ word: "{a:int} {b-c.d}" }), ` ${FEED_BRACE.token}a:int} ${FEED_BRACE.token}b-c.d} `, "a format, and the runtime's name characters");
  assert.equal(feedWord({ word: `${"x".repeat(22)}{a}` }), ` ${"x".repeat(22)}{a `, "cut to 24 characters first: a cut token is no token");
  assert.deepEqual(feedProblems(answers({ word: "{a}{b}" })), {});
  assert.deepEqual(feedProblems(answers({ word: "{a}{b}{c}" })),
    { line: "Each {…} in the words is kept as typed, which takes room in the design: use fewer of them." },
    "escaped, they'd be past the editor's 40 characters for a part");
  // The part, spaces and escapes, is at most 40: exactly 40 is fine, 41 isn't.
  assert.equal(feedWord({ word: "{a}{b}abcdefghij" }).length, 40);
  assert.deepEqual(feedProblems(answers({ word: "{a}{b}abcdefghij" })), {});
  assert.equal(feedWord({ word: "{a}{b}abcdefghijk" }).length, 41);
  assert.match(feedProblems(answers({ word: "{a}{b}abcdefghijk" })).line, /use fewer of them/);
  assert.deepEqual(feedProblems(answers({ word: "😀".repeat(24) })), { line: "The words take too much room in the design: shorten them." },
    "no braces: the words themselves");
  // What the runtime's pattern ({name} or {name:letters}) wouldn't take as a token stays as typed.
  assert.equal(feedWord({ word: "{ab{cd}" }), ` {ab${FEED_BRACE.token}cd} `);
  assert.equal(feedWord({ word: "{a:" }), " {a: ");
  assert.equal(feedWord({ word: "{a:b:c}" }), " {a:b:c} ");
  assert.equal(feedWord({ word: "{a b}" }), " {a b} ");
  assert.equal(feedWord({ word: "{é}" }), " {é} ", "the runtime's names are ASCII");
  for (const kills of ["all", "mine"]) {
    const parts = await build(answers({ kills, word: "shot {me.name}" }));
    const shows = parts.rules.flatMap((r) => r.actions).filter((x) => x.act === "show");
    assert.equal(shows.length, kills === "all" ? 1 : 2);
    for (const s of shows) assert.deepEqual(s.vars, { [FEED_BRACE.name]: "{" }, kills);
  }
  const plain = await build(answers({ word: "killed" }));
  assert.ok(plain.rules.flatMap((r) => r.actions).every((x) => x.vars === undefined), "no braces: no vars");
  assert.deepEqual(feedProblems(answers({ word: "{me.name}" })), {}, "braces are fine words");
  const w = async (word) => byId(await build(answers({ word })), "killfeed").panel.w;
  assert.equal(await w("{me.name}"), await w("abcdefghi"), "the box is as wide as the words drawn, not the escape");
});
