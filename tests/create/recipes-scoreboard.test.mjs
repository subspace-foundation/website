// The team scoreboard recipe (recipes.js): the parts it makes from its answers, checked as the
// editor, design.lua and the runtime's rules take them, and the sample the stage runs to try it.
// Also the fitting every recipe shares: a tall or wide grid font is made to fit its room and a
// panel. Run with: node --test tests/create/

import { test } from "node:test";
import assert from "node:assert/strict";
import { TEAM_SCOREBOARD, STREAK_BANNER, HUD_TIMER, scoreProblems, sampleScoreParts, sampleGoalText, boardShows, SAMPLE_SCORES, SCORE_SIZES, MAX_TEAMS,
  fitScale, fitWidth, popScale, PANEL_MAX, applyRecipe, partIds, stepsFor, recipeById, RECIPES } from "../../static/create/recipes.js";
import { ruleProblems, parseMoment, MOMENTS } from "../../static/create/rules.js";
import { panelProblems, writeDesign, readDesign, withPack, RUNTIME_VERSION } from "../../static/create/design.js";
import { runtimeNeeded } from "../../static/create/editor.js";
import { readWave } from "../../static/create/sounds.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

const blank = () => structuredClone(BLANK_DESIGN);
const answers = (change = {}) => {
  const a = TEAM_SCOREBOARD.start(blank());
  return { ...a, ...change, sounds: { ...a.sounds, ...(change.sounds || {}) } };
};
const build = (a, design = blank(), opts) => TEAM_SCOREBOARD.build(a, design, opts);
const byId = (parts, id) => parts.elements.find((e) => e.id === id);
const teams = (n) => [["RED", "#ff6060"], ["BLUE", "#60a8ff"], ["GREEN", "#60e070"], ["GOLD", "#ffd040"]].slice(0, n)
  .map(([name, color], i) => ({ freq: i, name, color }));
const BIG = { "assets/big.png": { width: 512, height: 192 } }; // a grid font of 32 x 32 cells

/** Where a text's box is across, from its x, align and pivot, as the client draws it at its scale. */
function across(e, advance) {
  const chars = e.text.startsWith("{scores.teams.") ? 3 : e.text.startsWith("{scores.timer") ? 5 : [...e.text].length;
  const width = chars * advance * e.opts.scale;
  const af = { left: 0, center: 0.5, right: 1 }[e.opts.align];
  const left = e.x - af * width;
  return [left, left + width];
}

test("the team scoreboard is listed after the banner, with six steps", () => {
  assert.equal(recipeById("team-scoreboard"), TEAM_SCOREBOARD);
  assert.equal(RECIPES[RECIPES.indexOf(STREAK_BANNER) + 1], TEAM_SCOREBOARD);
  assert.deepEqual(stepsFor(TEAM_SCOREBOARD, answers()).map((s) => s.id), ["teams", "layout", "look", "place", "goal", "try"]);
  assert.equal(TEAM_SCOREBOARD.noun, "scoreboard");
});

test("the first answers make two teams side by side under the energy bar, with a flash and a word for a goal", async () => {
  const parts = await build(answers());
  assert.deepEqual(parts.elements.map((e) => e.id), ["scoreboard", "scoreboard-box", "scoreboard-flash", "scoreboard-name-1", "scoreboard-score-1",
    "scoreboard-colon", "scoreboard-score-2", "scoreboard-name-2", "scoreboard-goal"]);
  const group = byId(parts, "scoreboard");
  assert.equal(group.panel.name, "scoreboard", "a panel the player moves and resizes");
  assert.equal(group.visible, undefined, "always shown");
  assert.equal(group.anchor, "top");
  assert.deepEqual([group.x, group.y], [0, 36], "under the energy bar");
  assert.equal(byId(parts, "scoreboard-score-1").text, "{scores.teams.0}");
  assert.equal(byId(parts, "scoreboard-score-2").text, "{scores.teams.1}");
  assert.equal(byId(parts, "scoreboard-name-1").text, "RED");
  assert.equal(byId(parts, "scoreboard-name-2").text, "BLUE");
  assert.equal(byId(parts, "scoreboard-name-1").opts.color, "#ff6060");
  assert.equal(byId(parts, "scoreboard-score-2").opts.color, "#60a8ff", "the numbers in each team's colour");
  assert.equal(byId(parts, "scoreboard-colon").opts.color, "#ffffff");
  // The numbers in the LCD digits, a grid font made here; the names in the client's font.
  assert.deepEqual(parts.files.map((f) => f.path), ["assets/scoreboard-digits-segment.png"]);
  for (const id of ["scoreboard-score-1", "scoreboard-colon", "scoreboard-score-2"]) assert.equal(byId(parts, id).opts.font, "assets/scoreboard-digits-segment.png", id);
  assert.equal(byId(parts, "scoreboard-name-1").opts.font, undefined);
  // The goal: the flash and the word show for a moment and fade, by one rule.
  const flash = byId(parts, "scoreboard-flash"), goal = byId(parts, "scoreboard-goal");
  for (const e of [flash, goal]) { assert.equal(e.visible, "shown"); assert.ok(e.life > 0 && e.fade > 0); }
  assert.equal(goal.text, "GOAL!");
  assert.ok(goal.opts.from.scale > goal.opts.scale, "the word pops in");
  assert.deepEqual(parts.rules, [{ id: "r1", when: "goal", actions: [{ act: "show", target: "scoreboard-flash" }, { act: "show", target: "scoreboard-goal" }] }]);
  assert.deepEqual(parts.counters, []);
  assert.deepEqual(parts.made.map((m) => m.what), [
    "The scoreboard: layer group scoreboard, with scoreboard-box, scoreboard-flash, scoreboard-name-1, scoreboard-score-1, scoreboard-colon, scoreboard-score-2, scoreboard-name-2, scoreboard-goal",
    "The LCD segments digits, a grid font",
    "Rule r1: flashes the board and shows GOAL! when a goal is scored"]);
});

test("every scoreboard the answers make is a design the editor, design.lua and the runtime take", async () => {
  const cases = [
    answers(),
    answers({ layout: "list", teams: teams(4), timer: true, shape: "plain", style: "client", size: "l", anchor: "bottom-left" }),
    answers({ layout: "list", teams: [{ freq: 9999, name: "SOLO", color: "#123456" }], flash: false, goalText: "" }),
    answers({ timer: true, style: "font:assets/big.png", teamNumbers: false, color: "#ffee00", anchor: "center",
      sounds: { goal: { kind: "tone", tone: "chime" } } }),
    answers({ layout: "list", teams: teams(3), style: "digits:pixel", size: "s", anchor: "right", sounds: { goal: { kind: "pack", path: "sounds/mine.wav" } } }),
  ];
  for (const a of cases) {
    assert.deepEqual(scoreProblems(a), {}, JSON.stringify(a));
    const parts = await build(a, blank(), { fonts: BIG, paths: ["assets/big.png", "sounds/mine.wav"] });
    const design = applyRecipe(blank(), parts);
    const paths = [...parts.files.map((f) => f.path), "assets/big.png", "sounds/mine.wav"];
    assert.deepEqual(ruleProblems(design, { sounds: paths.filter((p) => p.startsWith("sounds/")), paths }), [], JSON.stringify(a));
    assert.deepEqual(panelProblems(design), {});
    assert.ok(((v) => !v || v.localeCompare(RUNTIME_VERSION, "en", { numeric: true }) <= 0)(runtimeNeeded(design)), "it needs no runtime newer than the page's");
    const read = readDesign(writeDesign(withPack(design, "my.scores")));
    assert.ok(read.ok, read.message);
    assert.deepEqual(read.design, design, "it reads back as written");
    for (const r of design.rules) assert.ok(MOMENTS.some((m) => m.id === parseMoment(r.when).kind), r.when);
    for (const f of parts.files.filter((x) => x.path.endsWith(".wav"))) assert.ok(readWave(f.data).ok, f.path);
  }
});

test("side by side: the names at the ends, the scores either side of the colon, all inside the panel", async () => {
  for (const anchor of ["top", "top-left", "bottom-right"]) {
    const parts = await build(answers({ anchor }));
    const g = byId(parts, "scoreboard");
    const [fx] = { top: [0.5], "top-left": [0], "bottom-right": [1] }[anchor];
    const left = -fx * g.panel.w, right = left + g.panel.w;
    const n1 = byId(parts, "scoreboard-name-1"), s1 = byId(parts, "scoreboard-score-1"), c = byId(parts, "scoreboard-colon");
    const s2 = byId(parts, "scoreboard-score-2"), n2 = byId(parts, "scoreboard-name-2");
    assert.deepEqual([n1.opts.align, s1.opts.align, c.opts.align, s2.opts.align, n2.opts.align], ["left", "right", "center", "left", "right"]);
    // Each grows from its edge: the client scales a text about its pivot.
    assert.deepEqual([n1.opts.pivot, s1.opts.pivot, s2.opts.pivot, n2.opts.pivot], [[0, 0.5], [1, 0.5], [0, 0.5], [1, 0.5]]);
    const boxes = [across(n1, 8), across(s1, 16), across(c, 16), across(s2, 16), across(n2, 8)];
    for (let i = 0; i < boxes.length; i++) {
      assert.ok(boxes[i][0] >= left && boxes[i][1] <= right, `${anchor}: text ${i} inside the panel`);
      if (i) assert.ok(boxes[i][0] >= boxes[i - 1][1] - 0.001, `${anchor}: text ${i} clear of the one before`);
    }
    assert.equal(c.x, left + g.panel.w / 2, "the colon in the middle");
  }
});

test("a list: a line for each team, top to bottom, its name on the left and its score on the right; the timer under them", async () => {
  const parts = await build(answers({ layout: "list", teams: teams(3), timer: true, style: "client" }));
  const g = byId(parts, "scoreboard");
  const size = SCORE_SIZES.find((s) => s.id === "m").h;
  assert.equal(g.panel.h, 3 * size + Math.round(size * 0.8));
  const names = [1, 2, 3].map((i) => byId(parts, `scoreboard-name-${i}`)), scores = [1, 2, 3].map((i) => byId(parts, `scoreboard-score-${i}`));
  assert.deepEqual(scores.map((s) => s.text), ["{scores.teams.0}", "{scores.teams.1}", "{scores.teams.2}"]);
  for (let i = 0; i < 3; i++) {
    assert.equal(names[i].y, scores[i].y, "a team's name and score on one line (the client's font for both)");
    if (i) assert.equal(names[i].y - names[i - 1].y, size);
    assert.equal(names[i].opts.align, "left");
    assert.equal(scores[i].opts.align, "right");
    assert.ok(across(names[i], 8)[1] <= across(scores[i], 8)[0], "the name clear of the score");
  }
  const timer = byId(parts, "scoreboard-timer");
  assert.equal(timer.text, "{scores.timer:clock}");
  assert.ok(timer.y > names[2].y);
  assert.ok(!byId(parts, "scoreboard-colon"), "a list has no colon");
  // Side by side asked for with three teams (which the steps don't let through) is drawn as a list.
  const three = await build(answers({ teams: teams(3) }));
  assert.ok(!byId(three, "scoreboard-colon"));
  assert.equal(byId(three, "scoreboard-score-3").text, "{scores.teams.2}");
  assert.deepEqual(byId(parts, "scoreboard-name-1").outline, undefined, "on its box, no outline");
  const plain = await build(answers({ layout: "list", teams: teams(2), shape: "plain" }));
  assert.ok(!byId(plain, "scoreboard-box"));
  for (const e of plain.elements.filter((x) => x.kind === "text")) assert.deepEqual(e.outline, { color: "#000000", width: 1 }, e.id);
});

test("sizes grow the board, longer names widen it, and the numbers can be one colour", async () => {
  const s = await build(answers({ size: "s" })), l = await build(answers({ size: "l" }));
  assert.ok(byId(l, "scoreboard").panel.h > byId(s, "scoreboard").panel.h);
  assert.ok(byId(l, "scoreboard").panel.w > byId(s, "scoreboard").panel.w);
  const long = await build(answers({ teams: [{ freq: 0, name: "WARRIORS ONE", color: "#ff0000" }, { freq: 1, name: "B", color: "#0000ff" }] }));
  assert.ok(byId(long, "scoreboard").panel.w > byId(await build(answers()), "scoreboard").panel.w);
  const one = await build(answers({ teamNumbers: false, color: "#abcdef" }));
  assert.equal(byId(one, "scoreboard-score-1").opts.color, "#abcdef");
  assert.equal(byId(one, "scoreboard-name-1").opts.color, "#ff6060", "the names keep their team's colour");
});

test("why answers can't make a scoreboard: teams, frequencies, names, layout and colours", () => {
  assert.deepEqual(scoreProblems(answers()), {});
  assert.match(scoreProblems(answers({ teams: [] })).teams, /1 to 4 teams/);
  assert.match(scoreProblems(answers({ teams: [...teams(4), { freq: 7, name: "X", color: "#000000" }] })).teams, /1 to 4 teams/);
  assert.match(scoreProblems(answers({ teams: [{ freq: 1.5, name: "A", color: "#000000" }, { freq: 2, name: "B", color: "#000000" }] })).teams, /whole number from 0 to 9999/);
  assert.match(scoreProblems(answers({ teams: [{ freq: NaN, name: "A", color: "#000000" }, { freq: 2, name: "B", color: "#000000" }] })).teams, /whole number/);
  assert.match(scoreProblems(answers({ teams: [{ freq: 10000, name: "A", color: "#000000" }, { freq: 2, name: "B", color: "#000000" }] })).teams, /whole number/);
  assert.match(scoreProblems(answers({ teams: [{ freq: 3, name: "A", color: "#000000" }, { freq: 3, name: "B", color: "#000000" }] })).teams, /Two teams have frequency 3/);
  assert.match(scoreProblems(answers({ teams: [{ freq: 0, name: "  ", color: "#000000" }, { freq: 1, name: "B", color: "#000000" }] })).teams, /Give each team a name/);
  assert.match(scoreProblems(answers({ teams: [{ freq: 0, name: "A", color: "red" }, { freq: 1, name: "B", color: "#000000" }] })).teams, /#rrggbb/);
  assert.match(scoreProblems(answers({ teams: teams(3) })).layout, /Side by side fits two teams/);
  assert.deepEqual(scoreProblems(answers({ teams: teams(3), layout: "list" })), {});
  assert.match(scoreProblems(answers({ back: "#12345" })).look, /#rrggbb/);
  assert.match(scoreProblems(answers({ anchor: "nowhere" })).place, /Pick where/);
  assert.match(scoreProblems(answers({ goalColor: "gold" })).goal, /#rrggbb/);
  assert.match(scoreProblems(answers({ sounds: { goal: { kind: "tone", tone: "kazoo" } } })).goal, /Pick a tone/);
  assert.match(scoreProblems(answers({ sounds: { goal: { kind: "pack", path: "" } } })).goal, /pack's sounds/);
  assert.equal(MAX_TEAMS, 4);
});

test("the goal: each of the flash, the word and the sound, and no rule with none of them", async () => {
  const none = await build(answers({ flash: false, goalText: "  " }));
  assert.deepEqual(none.rules, []);
  assert.ok(!byId(none, "scoreboard-flash") && !byId(none, "scoreboard-goal"));
  const word = await build(answers({ flash: false, goalText: "  SCORE  ", goalColor: "#00ff00" }));
  assert.equal(byId(word, "scoreboard-goal").text, "SCORE");
  assert.equal(byId(word, "scoreboard-goal").opts.color, "#00ff00");
  assert.deepEqual(word.rules[0].actions, [{ act: "show", target: "scoreboard-goal" }]);
  const tone = await build(answers({ flash: false, goalText: "", sounds: { goal: { kind: "tone", tone: "chime" } } }));
  assert.deepEqual(tone.rules[0].actions, [{ act: "sound", asset: "sounds/scoreboard-goal.wav", volume: 0.9 }]);
  assert.ok(tone.files.some((f) => f.path === "sounds/scoreboard-goal.wav" && readWave(f.data).ok));
  assert.equal(tone.made.at(-1).what, "Rule r1: plays the goal sound when a goal is scored");
  const all = await build(answers({ sounds: { goal: { kind: "pack", path: "sounds/horn.ogg" } } }));
  assert.equal(all.made.at(-1).what, "Rule r1: flashes the board, shows GOAL! and plays the goal sound when a goal is scored");
  assert.equal(all.rules[0].actions.at(-1).asset, "sounds/horn.ogg");
  // The word fits the board, however long: here a tall, narrow list of four one-letter teams.
  const narrow = teams(4).map((t) => ({ ...t, name: t.name[0] }));
  const wide = await build(answers({ goalText: "GOOOOOOOOAL!", layout: "list", teams: narrow, style: "client", size: "l" }));
  const g = byId(wide, "scoreboard"), w = byId(wide, "scoreboard-goal");
  assert.ok(12 * 8 * w.opts.scale <= g.panel.w && 16 * w.opts.scale <= g.panel.h);
});

test("beside a design's own parts the scoreboard takes ids, a panel name and a rule of its own, and its last build's again", async () => {
  const design = { ...blank(),
    elements: [{ id: "scoreboard", kind: "text", text: "mine" }, { id: "g", kind: "group", panel: { w: 10, h: 10, name: "scoreboard_2" } }],
    rules: [{ id: "r1", when: "load", actions: [] }] };
  const parts = await build(answers(), design);
  assert.equal(parts.elements[0].id, "scoreboard_3");
  assert.equal(parts.elements[0].panel.name, "scoreboard_3");
  assert.deepEqual(parts.rules.map((r) => r.id), ["r2"]);
  assert.deepEqual(parts.files.map((f) => f.path), ["assets/scoreboard-3-digits-segment.png"]);
  const again = await build(answers({ layout: "list" }), applyRecipe(design, parts), { before: partIds(parts) });
  assert.equal(again.elements[0].id, "scoreboard_3");
  assert.deepEqual(again.rules.map((r) => r.id), ["r2"]);
  const theirs = await build(answers(), blank(), { paths: ["assets/scoreboard-digits-segment.png"] });
  assert.deepEqual(theirs.files.map((f) => f.path), ["assets/scoreboard-digits-segment-2.png"], "a file of the author's is never written over");
});

test("the sample the stage runs: each score a counter at a sample score, a goal rule for each team, the design untouched", async () => {
  const a = answers({ layout: "list", teams: [{ freq: 4, name: "A", color: "#ff0000" }, { freq: 7, name: "B", color: "#00ff00" }, { freq: 9, name: "C", color: "#0000ff" }], timer: true });
  const parts = await build(a);
  const design = applyRecipe({ ...blank(), rules: [{ id: "r2", when: "load", actions: [{ act: "show", target: "scoreboard-goal" }] }] }, parts);
  const kept = structuredClone(parts);
  const s = sampleScoreParts(parts, design);
  assert.deepEqual(parts, kept, "the build isn't changed");
  assert.deepEqual(s.counters, [
    { id: "scoreboard_try_1", from: SAMPLE_SCORES[0], step: 1, every: 1 }, { id: "scoreboard_try_2", from: SAMPLE_SCORES[1], step: 1, every: 1 },
    { id: "scoreboard_try_3", from: SAMPLE_SCORES[2], step: 1, every: 1 }, { id: "scoreboard_try_timer", from: 600, step: -1, every: 1, stop_at: 0 }]);
  assert.deepEqual(s.elements.filter((e) => /-(score-\d|timer)$/.test(e.id)).map((e) => e.text),
    ["{counter.scoreboard_try_1}", "{counter.scoreboard_try_2}", "{counter.scoreboard_try_3}", "{counter.scoreboard_try_timer:clock}"]);
  const extra = s.rules.slice(parts.rules.length);
  assert.deepEqual(extra.map((r) => [r.id, r.when, r.cond?.contains, r.actions]), [
    ["r3", "chat.arena", sampleGoalText(0), [{ act: "add", counter: "scoreboard_try_1", value: 1 }]],
    ["r4", "chat.arena", sampleGoalText(1), [{ act: "add", counter: "scoreboard_try_2", value: 1 }]],
    ["r5", "chat.arena", sampleGoalText(2), [{ act: "add", counter: "scoreboard_try_3", value: 1 }]],
    ["r6", "load", undefined, [{ act: "start", counter: "scoreboard_try_timer" }]]], "ids clear of the design's");
  // No team's message is in another's, so each button counts for its own team only.
  for (let i = 0; i < MAX_TEAMS; i++) for (let j = 0; j < MAX_TEAMS; j++) if (i !== j) assert.ok(!sampleGoalText(i).includes(sampleGoalText(j)));
  const tried = applyRecipe(design, s, partIds(parts));
  assert.deepEqual(ruleProblems(tried, { sounds: [], paths: parts.files.map((f) => f.path) }), []);
  assert.deepEqual(panelProblems(tried), {});
  const noTimer = sampleScoreParts(await build(answers()), blank());
  assert.ok(!noTimer.counters.some((c) => c.id.endsWith("timer")));
  assert.deepEqual(noTimer.rules.slice(1).map((r) => r.when), ["chat.arena", "chat.arena"]);
});

// ---- fitting, shared by every recipe -------------------------------------------------------------

test("a scale fits a line in its room: quarter steps, and sixteenths below a quarter", () => {
  assert.equal(fitScale(20, 16), 1.25);
  assert.equal(fitScale(24, 16), 1.5);
  assert.equal(fitScale(12, 96), 0.125, "a tall font in a small room, smaller than a quarter");
  assert.equal(fitScale(1, 1000), 1 / 16, "never less than a sixteenth");
  assert.equal(fitWidth(2, (k) => k * 600), 1.5);
  assert.equal(fitWidth(1, (k) => k * 8000), 0.125);
  assert.equal(fitWidth(0.5, (k) => k * 1e6), 1 / 16);
  assert.equal(popScale(1), 1.5);
  assert.equal(popScale(0.125), 0.1875);
  assert.equal(PANEL_MAX, 1000);
});

test("a tall grid font fits the banner's title room, and a wide one keeps the banner a panel's width", async () => {
  const start = STREAK_BANNER.start(blank());
  const tall = { "assets/tall.png": { width: 256, height: 576 } }; // cells of 16 x 96
  const parts = await STREAK_BANNER.build({ ...start, style: "font:assets/tall.png", size: "s" }, blank(), { fonts: tall });
  const title = parts.elements.find((e) => e.id === "streak-title");
  assert.ok(96 * title.opts.scale <= 24 - 2 * 6, "the title's line inside its room");
  assert.ok(title.opts.from.scale >= title.opts.scale);
  const wide = { "assets/wide.png": { width: 2048, height: 192 } }; // cells of 128 x 32
  const w = await STREAK_BANNER.build({ ...start, style: "font:assets/wide.png", size: "l", titles: { ...start.titles, 6: "THE UNSTOPPABLE ONE" } }, blank(), { fonts: wide });
  const g = w.elements[0];
  assert.ok(g.panel.w <= PANEL_MAX);
  const t = w.elements.find((e) => e.id === "streak-title");
  assert.ok(19 * 128 * t.opts.scale <= g.panel.w, "the longest title inside the banner");
  assert.deepEqual(panelProblems(applyRecipe(blank(), w)), {});
});

test("a wide grid font keeps the timer and the scoreboard a panel's width too", async () => {
  const wide = { "assets/wide.png": { width: 4096, height: 96 } }; // cells of 256 x 16
  const timer = await HUD_TIMER.build({ ...HUD_TIMER.start(blank()), style: "font:assets/wide.png", size: "l" }, blank(), { fonts: wide });
  assert.ok(timer.elements[0].panel.w <= PANEL_MAX);
  assert.deepEqual(panelProblems(applyRecipe(blank(), timer)), {});
  const board = await build(answers({ style: "font:assets/wide.png", size: "l", timer: true }), blank(), { fonts: wide });
  assert.ok(board.elements[0].panel.w <= PANEL_MAX);
  assert.deepEqual(panelProblems(applyRecipe(blank(), board)), {});
});

test("the sample's counters keep clear of the design's own", async () => {
  const parts = await build(answers({ timer: true }));
  const design = { ...applyRecipe(blank(), parts), counters: [{ id: "scoreboard_try_1", from: 0, step: 1, every: 1 }, { id: "scoreboard_try_timer", from: 0, step: 1, every: 1 }] };
  const s = sampleScoreParts(parts, design);
  assert.deepEqual(s.counters.map((c) => c.id), ["scoreboard_try_1_2", "scoreboard_try_2", "scoreboard_try_timer_2"]);
  assert.equal(s.elements.find((e) => e.id === "scoreboard-score-1").text, "{counter.scoreboard_try_1_2}");
  assert.equal(s.rules.find((r) => r.cond?.contains === sampleGoalText(0)).actions[0].counter, "scoreboard_try_1_2");
});

test("just the text: each text with its outline fits its line and stays inside the panel", async () => {
  for (const [layout, size] of [["versus", "l"], ["list", "l"], ["list", "s"], ["versus", "m"]]) {
    const parts = await build(answers({ layout, size, shape: "plain", style: "client", timer: true }));
    const g = byId(parts, "scoreboard");
    const left = -0.5 * g.panel.w, right = left + g.panel.w;
    const room = SCORE_SIZES.find((x) => x.id === size).h - 4;
    for (const e of parts.elements.filter((x) => x.kind === "text" && x.id !== "scoreboard-goal")) {
      const k = e.opts.scale;
      const [a, b] = across(e, 8);
      assert.ok(a - k >= left - 0.001 && b + k <= right + 0.001, `${layout} ${size}: ${e.id}'s outline inside the panel`);
      if (e.id !== "scoreboard-timer") assert.ok(16 * k + 2 * k <= room, `${layout} ${size}: ${e.id} with its outline fits its line`);
    }
  }
});

test("boardShows reads the board's own tokens, not the answers", async () => {
  const parts = await build(answers({ timer: true, teams: [{ freq: 5, name: "A", color: "#ff0000" }, { freq: 2, name: "B", color: "#0000ff" }] }));
  assert.deepEqual(boardShows(parts), { freqs: [5, 2], names: ["A", "B"], timer: true });
  assert.deepEqual(boardShows(await build(answers({ layout: "list" }))), { freqs: [0, 1], names: ["RED", "BLUE"], timer: false });
  assert.deepEqual(boardShows({ elements: [{ id: "x", kind: "text", text: "{scores.teams.3} {scores.teams.3}" }] }), { freqs: [3], names: [""], timer: false });
  const s = sampleScoreParts(parts, blank());
  assert.deepEqual(s.counters.map((c) => [c.id, c.from]), [["scoreboard_try_1", 3], ["scoreboard_try_2", 2], ["scoreboard_try_timer", 600]]);
  assert.equal(sampleScoreParts({ elements: [], counters: [], rules: [], files: [] }, blank()), null, "no group, no sample");
});
