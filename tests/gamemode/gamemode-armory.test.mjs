// A game mode editor mode as the Armory keeps it (static/gamemode-armory.js, website#576): the
// editor's answers as a foundation.mode/1 for classic.custom, back again, within the service's limits.
import test from "node:test";
import assert from "node:assert/strict";
import * as A from "../../static/gamemode-armory.js";
import * as E from "../../static/gamemode-editor.js";
import * as T from "../../static/gamemode-templates.js";
import { modeProblem } from "../../static/armory-api.js";

const back = (settings) => E.normalise(A.fromSettings(settings));

test("a blank mode keeps nothing: settings are only the answers that differ from one", () => {
  assert.deepEqual(A.toSettings(E.newData("blank", "expert")), {});
  const d = E.newData("blank", "first");
  d.ships.pace = "fast";
  d.game.teams.count = 4;
  assert.deepEqual(A.toSettings(d), { "ships.pace": "fast", "game.teams.count": 4, "wizard.experience": "first" });
});

test("the round trip: answers → Armory item → answers, for every starting point, with tweaks, and with no rules", () => {
  for (const start of ["blank", ...T.list().map((t) => t.id)]) {
    const d = E.newData(start, "some");
    d.ships.tweaks["Warbird:MaximumSpeed"] = "4000";
    d.ships.tweaks["Leviathan:LandmineFireEnergyUpgrade"] = "12";
    d.ships.roles.Shark = "gunner";
    d.game.time.warnings = [120, 10];
    const item = A.toArmory("Mine", d, "Nova");
    assert.deepEqual(back(JSON.parse(JSON.stringify(item)).settings), d, start);
  }
  const none = E.normalise({ ships: { pace: "slow" } });
  assert.equal(none.game, null);
  assert.equal(A.toSettings(none)["game.none"], true);
  assert.deepEqual(back(A.toSettings(none)), none);
});

test("an editor mode names classic.custom and keeps the service's shape and limits", () => {
  for (const t of T.list()) {
    const mode = A.toArmory(t.name, E.newData(t.id, "expert"), "Nova");
    assert.deepEqual(mode.feature, { id: "classic.custom", version: "1.0.0" });
    assert.equal(mode.format, "foundation.mode/1");
    assert.equal(modeProblem(mode), "", t.id);
    assert.equal(E.armoryProblem(mode), "", t.id);
    assert.ok(A.isEditorMode(mode));
  }
  assert.ok(!A.isEditorMode({ feature: { id: "foundation.ctf", version: "1.0.0" } }));
  assert.ok(!A.isEditorMode(null));
  // past 200 settings, or 16 KB, the Armory won't keep it: the editor says why
  const d = E.newData("blank", "expert");
  for (let i = 0; i < 201; i++) d.ships.tweaks[`Warbird:Setting${i}`] = String(i);
  assert.match(E.armoryProblem(A.toArmory("Big", d, "Nova")), /changes 201 things from a blank mode, and the Armory keeps at most 200/);
  const long = E.newData("blank", "expert");
  for (let i = 0; i < 150; i++) long.ships.tweaks[`Warbird:${"S".repeat(50)}${i}`] = "9".repeat(60);
  assert.match(E.armoryProblem(A.toArmory("Long", long, "Nova")), /larger than 16 KB/);
});

test("reading a share back keeps only answers the editor has, of the type it has them", () => {
  const d = back({ "ships.pace": 5, "ships.items": "lots", "game.teams.count": "9", "game.time.warnings": ["x"], "nope.key": 1, "ships.greens": false, "wizard.template": "ctf", "wizard.other": 3, "ships.tweaks.Spider:MaximumSpeed": 3900 });
  assert.equal(d.ships.pace, "standard", "a number where a word goes is left out");
  assert.equal(d.ships.items, "lots");
  assert.equal(d.game.teams.count, 2, "a string where a number goes is left out");
  assert.deepEqual(d.game.time.warnings, [60, 30, 10]);
  assert.equal(d.ships.greens, false);
  assert.equal(d.wizard.template, "ctf");
  assert.equal(d.wizard.other, undefined);
  assert.equal(d.ships.tweaks["Spider:MaximumSpeed"], "3900");
  assert.equal(d.nope, undefined);
  assert.deepEqual(back("not settings"), E.normalise(A.fromSettings({})));
});

test("a Foundry card's words: the editor's rules summary, and each tuned ship", () => {
  const d = E.newData("ctf", "expert");
  d.ships.tweaks["Warbird:MaximumSpeed"] = "4000";
  d.ships.tweaks["Warbird:InitialSpeed"] = "2000";
  d.ships.tweaks["Javelin:MaxBombs"] = "2";
  const w = A.editorWords(A.toSettings(d));
  assert.match(w.summary, /^Two teams of up to 8, kept even\. Capture the flag/);
  assert.match(w.summary, /First to 3 captures wins the round\./);
  assert.deepEqual(w.ships, ["Warbird: 2 settings tuned", "Javelin: 1 setting tuned"]);
  assert.deepEqual(A.editorWords({ "game.none": true, "ships.pace": "fast" }), { summary: "Fast pace, standard items.", ships: [] });
});

test("a share's hostile keys name no answer: nothing throws, and nothing outside the answers changes", () => {
  const hostile = { "__proto__.__proto__": [], "__proto__.polluted": "yes", "constructor.prototype.polluted": "yes", "ships.__proto__.x": "y",
    "ships.tweaks.__proto__": "1", "wizard.__proto__": "x", "toString": "no", "ships.pace": "fast" };
  let d;
  assert.doesNotThrow(() => { d = back(hostile); });
  assert.equal(d.ships.pace, "fast", "the rest still reads");
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
  assert.equal(Object.getPrototypeOf(d.ships.tweaks), Object.prototype);
  assert.deepEqual(d.ships.tweaks, {});
  assert.doesNotThrow(() => A.editorWords(hostile));
});
