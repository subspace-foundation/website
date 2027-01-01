// A cosmetic pack's game-state warning (cosmetic.js): where the design or the pack's own scripts use
// API 2 game state, which a cosmetic pack SHOULD NOT (pack-format, "Cosmetic packs"), shown on the
// Skins and Name effects tabs without blocking. Run with: node --test tests/create/

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { page, installDocument } from "./dom.mjs";
import { designGameState, scriptGameState, namedGameState, withoutLuaComments, gameStateUses, cosmeticPanel } from "../../static/create/cosmetic.js";
import { isCosmetic as fromSkins } from "../../static/create/skins-page.js";
import { createNameEffectsView, STARTS } from "../../static/create/name-effects-page.js";
import { createSkinsView, newSkin } from "../../static/create/skins-page.js";
import { Editor } from "../../static/create/editor.js";
import { BLANK_DESIGN } from "../../static/create/open.js";

let undo = () => {};
after(() => undo());

test("the design's game state: goal and flag-win rules, the nearest flag, {scores.…}, and {score} through a bound look text", () => {
  assert.deepEqual(designGameState(BLANK_DESIGN), []);
  const d = {
    elements: [
      { id: "t", kind: "text", text: "Team 0: {scores.teams.0}" },
      { id: "u", kind: "text", text: { look: "title", default: "Go" } },
      { id: "v", kind: "text", text: { look: "banner", default: "Score {score}" } },
      { id: "w", kind: "text", text: "{me.kills} kills" },
    ],
    rules: [
      { id: "a", when: "goal", actions: [{ act: "sound", asset: "s.wav" }] },
      { id: "b", when: "goal", actions: [] },
      { id: "c", when: "flag_victory", actions: [] },
      { id: "e", when: "kill.mine", actions: [{ act: "burst", spec: { at: "flag" } }, { act: "show", target: "t", place: "flag" }] },
      { id: "f", when: "load", actions: [{ act: "show", target: "w", vars: { note: "{scores.timer:clock}" } }] },
    ],
    counters: [{ id: "k", start: 0 }],
  };
  assert.deepEqual(designGameState(d, [{ key: "title", type: "text", default: "{team} leads by {score}" }]), [
    "2 rules run when a goal is scored",
    "1 rule run when a flag game is won",
    "2 actions at the nearest flag",
    "the arena's scores ({scores.…}) in 2 texts",
    "2 values bound to a look text with {score}",
  ]);
  assert.deepEqual(designGameState({ elements: [{ text: { look: "title", default: "Go" } }] }, [{ key: "title", default: "Go" }]), [], "a look text without {score}");
});

test("a script's game state: the four oss tables and the two API 2 hooks, not in comments", () => {
  assert.deepEqual(namedGameState("local p = oss.players()\nfunction on_goal(ev) end\nlocal s = oss . scores()"), ["oss.players", "oss.scores", "on_goal"]);
  assert.deepEqual(namedGameState("-- oss.flags() would do\n--[[ on_flag_victory\n oss.balls ]] local x = 1"), []);
  assert.deepEqual(namedGameState("--[==[ oss.scores ]] still a comment ]==] print(oss.balls)"), ["oss.balls"]);
  assert.deepEqual(namedGameState('print("-- not a comment", oss.flags)'), ["oss.flags"], "a string's -- starts no comment");
  assert.deepEqual(namedGameState("local t = [[ -- ]] oss.flags()"), ["oss.flags"], "nor a long string's");
  assert.deepEqual(namedGameState("my_oss.players_list = 1; on_goals = 2; oss.visible_players()"), [], "other names aren't it");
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
