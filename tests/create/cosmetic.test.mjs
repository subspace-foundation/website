// A cosmetic pack's game-state warning (cosmetic.js): where the design or the pack's own scripts use
// API 2 game state, which a cosmetic pack SHOULD NOT (pack-format, "Cosmetic packs"), shown on the
// Skins and Name effects tabs without blocking. Run with: node --test tests/create/

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { page, installDocument } from "./dom.mjs";
import { designTexts } from "../../static/create/editor.js";
import { designGameState, scriptGameState, namedGameState, withoutLuaComments, gameStateUses, cosmeticPanel } from "../../static/create/cosmetic.js";
import { isCosmetic as fromSkins } from "../../static/create/skins-page.js";
import { createNameEffectsView, STARTS } from "../../static/create/name-effects-page.js";
import { createSkinsView, newSkin } from "../../static/create/skins-page.js";
import { Editor } from "../../static/create/editor.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

let undo = () => {};
after(() => undo());

test("the design's game state: goal and flag-win rules, the nearest flag, {scores.…}, the game's clock, and {score} through a bound look text", () => {
  assert.deepEqual(designGameState(BLANK_DESIGN), []);
  const d = {
    elements: [
      { id: "t", kind: "text", text: "Team 0: {scores.teams.0}" },
      { id: "u", kind: "text", text: { look: "title", default: "Go" } },
      { id: "v", kind: "text", text: { look: "banner", default: "Score {score}" } },
      { id: "w", kind: "text", text: "{me.kills} kills" },
      { id: "g", kind: "text", text: "Round {game.clock:clock}" },
    ],
    rules: [
      { id: "a", when: "goal", actions: [{ act: "sound", asset: "s.wav" }] },
      { id: "b", when: "goal", actions: [] },
      { id: "c", when: "flag_victory", actions: [] },
      { id: "e", when: "kill.mine", actions: [{ act: "burst", spec: { at: "flag" } }, { act: "show", target: "t", place: "flag" }] },
      { id: "f", when: "load", actions: [{ act: "show", target: "w", vars: { note: "{scores.timer:clock}" } }] },
      { id: "h", when: "load", actions: [{ act: "set", target: "g", field: "text", value: "{game.clock}" }] },
    ],
    counters: [{ id: "k", start: 0 }],
  };
  assert.deepEqual(designGameState(d, [{ key: "title", type: "text", default: "{team} leads by {score}" }]), [
    "2 rules run when a goal is scored",
    "1 rule run when a flag game is won",
    "2 actions at the nearest flag",
    "the arena's scores ({scores.…}) in 2 texts",
    "the game mode's clock ({game.clock}) in 2 texts",
    "2 values bound to a look text with {score}",
  ]);
  // Each form of the clock's token, and one text that only looks like it.
  const clock = (text) => designGameState({ elements: [{ id: "t", kind: "text", text }] });
  for (const t of ["{game.clock}", "{game.clock:int}", "left: {game.clock:clock}"]) assert.deepEqual(clock(t), ["the game mode's clock ({game.clock}) in 1 text"], t);
  for (const t of ["{game.clocks}", "game.clock", "{game.time}"]) assert.deepEqual(clock(t), [], t);
  assert.deepEqual(designGameState({ elements: [{ id: "t", kind: "text", text: { look: "k", default: "{game.clock:clock}" } }] }), ["the game mode's clock ({game.clock}) in 1 text"], "a bound text's own default");
  // Where the runtime draws a token as written, it reads no game state: a panel's title, a hide's vars.
  assert.deepEqual(designGameState({
    elements: [{ id: "p", kind: "group", title: "{game.clock:clock} {scores.timer:clock}" }],
    rules: [{ id: "r", when: "load", actions: [
      { act: "hide", target: "p", vars: { a: "{game.clock}", b: "{scores.teams.0}" } },
      { act: "set", target: "p", field: "opts.color", value: "{game.clock} {scores.teams.0}" },
    ] }],
  }), []);
  // A feed line's part is filled like a text.
  assert.deepEqual(designGameState({ elements: [{ id: "f", kind: "feed", feed: { line: [{ text: "{scores.teams.0}" }, { text: "{game.clock}" }] } }] }),
    ["the arena's scores ({scores.…}) in 1 text", "the game mode's clock ({game.clock}) in 1 text"]);
  assert.deepEqual(designGameState({ elements: [{ text: { look: "title", default: "Go" } }] }, [{ key: "title", default: "Go" }]), [], "a look text without {score}");
});

test("a hand-written design that isn't what the editor writes: no game state found, nothing thrown", () => {
  const odd = [
    { elements: { a: { id: "a", kind: "text", text: "{game.clock}" } }, rules: { r: { when: "goal", actions: [] } } },
    { elements: [null, 3, "text"], rules: [null, { id: "r", when: "load" }, { id: "s", when: "load", actions: { a: { act: "set", field: "text", value: "{game.clock}" } } }, { id: "t", when: "load", actions: [null, 7, { act: "show", vars: "{game.clock}" }] }] },
    { elements: "none", rules: 4 },
    null,
  ];
  for (const d of odd) assert.deepEqual(designGameState(d), [], JSON.stringify(d));
  for (const d of [null, undefined, 5]) assert.deepEqual(designTexts(d), [], `designTexts(${d})`);
  // The panel shows the choice over such a design without throwing.
  assert.equal(panel({ ...odd[0], cosmetic: true }).nodes[2], null);
  assert.equal(panel({ ...BLANK_DESIGN, ...odd[1], cosmetic: true }).nodes[2], null);
});

test("a script's game state: the oss tables, the game clock and the arena's timers, and the two API 2 hooks, not in comments", () => {
  assert.deepEqual(namedGameState("local p = oss.players()\nfunction on_goal(ev) end\nlocal s = oss . scores()"), ["oss.players", "oss.scores", "on_goal"]);
  assert.deepEqual(namedGameState("-- oss.flags() would do\n--[[ on_flag_victory\n oss.balls ]] local x = 1"), []);
  assert.deepEqual(namedGameState("--[==[ oss.scores ]] still a comment ]==] print(oss.balls)"), ["oss.balls"]);
  assert.deepEqual(namedGameState('print("-- not a comment", oss.flags)'), ["oss.flags"], "a string's -- starts no comment");
  assert.deepEqual(namedGameState("local t = [[ -- ]] oss.flags()"), ["oss.flags"], "nor a long string's");
  assert.deepEqual(namedGameState("my_oss.players_list = 1; on_goals = 2; oss.visible_players()"), [], "other names aren't it");
  assert.deepEqual(namedGameState("local a = oss.arena_timers()\nlocal c = oss . game_clock()"), ["oss.game_clock", "oss.arena_timers"], "the clock and the timers, in order");
  assert.deepEqual(namedGameState("-- oss.game_clock()\nlocal x = oss.game_clocks or oss.arena_timer"), [], "not in a comment, nor another name");
  assert.deepEqual(scriptGameState({ "scripts/hud.lua": "print(oss.scores(), oss.game_clock())" }), ["scripts/hud.lua names oss.scores and oss.game_clock"]);
  // A layer turned into Lua fills its tokens with design.fill: they read the game state too.
  assert.deepEqual(namedGameState("local s = design.fill('{game.clock:clock} {scores.teams.0}', vars)"), ["{scores.…}", "{game.clock}"]);
  assert.deepEqual(namedGameState("local t = oss.arena_timers()\nlocal s = design.fill('{game.clock}') .. tostring(oss.game_clock())"), ["oss.game_clock", "{game.clock}", "oss.arena_timers"], "each token beside what it reads");
  assert.deepEqual(namedGameState("-- design.fill('{game.clock}')\nlocal s = design.fill('{me.kills}')"), [], "not in a comment, nor another token");
  assert.deepEqual(scriptGameState({ "scripts/main.lua": "local s = design.fill('{game.clock:clock}', vars)", "scripts/designer/runtime.lua": "'{game.clock}'" }),
    ["scripts/main.lua names {game.clock}"]);
  assert.equal(withoutLuaComments("a -- b\nc"), "a  \nc");
  assert.deepEqual(scriptGameState({
    "scripts/main.lua": "function on_flag_victory() print(oss.flags()) end",
    "scripts/designer/design.lua": "oss.scores", "scripts/designer/runtime.lua": "function D.on_goal() end",
    "scripts/hud.lua": "print(oss.players())", "scripts/quiet.lua": "print(1)",
  }), ["scripts/hud.lua names oss.players", "scripts/main.lua names oss.flags and on_flag_victory"]);
  assert.deepEqual(scriptGameState({ "scripts/m.lua": "oss.players oss.flags oss.balls" }), ["scripts/m.lua names oss.players, oss.flags and oss.balls"]);
  assert.deepEqual(gameStateUses({ rules: [{ when: "goal" }] }, { "scripts/main.lua": "oss.balls()" }), ["1 rule run when a goal is scored", "scripts/main.lua names oss.balls"]);
  assert.equal(fromSkins({ cosmetic: true }, {}), true, "the Skins tab's isCosmetic is the shared one");
});

function panel(design, scripts = {}, settings = []) {
  const { el } = page([]);
  const ed = new Editor(design, { scripts });
  return { ed, nodes: cosmeticPanel({ el, ed: () => ed, manifest: () => ({}), look: () => ({ settings }), prefix: "x" }) };
}

test("the warning shows only while the pack is cosmetic and uses game state, and blocks nothing", () => {
  const plays = { ...BLANK_DESIGN, rules: [{ id: "a", when: "goal", actions: [] }] };
  assert.equal(panel({ ...plays, cosmetic: false }).nodes[2], null, "not cosmetic: nothing to warn of");
  assert.equal(panel({ ...BLANK_DESIGN, cosmetic: true }).nodes[2], null, "cosmetic and quiet");
  const warn = panel({ ...plays, cosmetic: true }, { "scripts/main.lua": "oss.scores()" }).nodes[2];
  assert.equal(warn.id, "x-gamestate");
  assert.equal(warn.role, "note");
  assert.match(warn.textContent, /shouldn't read the game's state .*: 1 rule run when a goal is scored; scripts\/main\.lua names oss\.scores\. The game still runs it/);
});

test("both tabs show the cosmetic choice and the warning, and the choice is one undo step", async () => {
  const { $, el, body } = page(["s-view", "n-view"]);
  undo = installDocument(body);
  const design = { ...structuredClone(BLANK_DESIGN), cosmetic: true, skins: [newSkin(BLANK_DESIGN)], name_effects: [{ id: 1, name: "Embers", access: "free", ...structuredClone(STARTS.embers) }] };
  const ed = new Editor(design, { scripts: { "scripts/main.lua": "function on_goal() end" } });
  const session = { packId: "a.b", version: "1.0.0", files: [], report: { manifest: {} } };
  const look = () => ({ settings: [] });
  const skins = createSkinsView({ host: $("s-view"), el, ed: () => ed, session: () => session, look });
  const nfx = createNameEffectsView({ host: $("n-view"), el, ed: () => ed, session: () => session, look });
  ed.onChange(() => { skins.render(); nfx.render(); });
  await skins.open();
  nfx.open();
  assert.match($("s-gamestate").textContent, /scripts\/main\.lua names on_goal/);
  assert.match($("n-gamestate").textContent, /scripts\/main\.lua names on_goal/);
  assert.equal($("n-cosmetic").checked, true);
  $("n-cosmetic").checked = false;
  await $("n-cosmetic").fire("change");
  assert.equal(ed.design.cosmetic, false);
  assert.equal($("s-cosmetic").checked, false, "one choice, on both tabs");
  assert.equal($("n-gamestate"), null);
  assert.match($("n-cosmetic-msg").textContent, /^Not cosmetic.*skins and name effects only/);
  ed.undo();
  assert.equal(ed.design.cosmetic, true);
  assert.ok($("n-gamestate"));
});
