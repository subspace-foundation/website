// The map's spots for a game mode (website#240): static/map/spot-check.js against labels.js's labels.
// node --test tests/map/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mapProblems } from "../../static/mode-wizard.js";
import { MODE_SPOTS, baseHints, spotProblems, spotsFit } from "../../static/map/spot-check.js";
import { fromRegions, toRegions, create } from "../../static/map/labels.js";

const spawn = (team, x = 100 + team * 10, y = 100) => ({ kind: "spawn", name: `Spawn ${team}`, team, x, y, r: 3 });
const flag = create("flagspot", 30, 30, []);
const flags = [flag, create("flagspot", 40, 40, [flag])];
const base = create("base", 20, 20, []);
const walls = (...xy) => new Set(xy.map(([x, y]) => y * 1024 + x));
const kinds = (ps) => ps.map((p) => p.kind);

test("the modes: each catalogue game mode, and which play on the arena's team spawns", () => {
  assert.deepEqual(Object.keys(MODE_SPOTS).sort(), ["foundation.base-duel", "foundation.ctf", "foundation.duel", "foundation.escort", "foundation.hold-base"]);
  assert.deepEqual(Object.entries(MODE_SPOTS).filter(([, m]) => m.teams).map(([id, m]) => [id, m.teams]), [["foundation.ctf", 2]]);
});

test("capture the flag: a spawn for each of its two teams fits", () => {
  const ps = spotProblems([spawn(0), spawn(1), ...flags], "foundation.ctf", walls());
  assert.deepEqual(ps, []);
  assert.equal(spotsFit(ps), "The map's spawns and spots fit this mode.");
});

test("a missing team spawn is said by team", () => {
  const ps = spotProblems([spawn(0), ...flags], "foundation.ctf", walls());
  assert.deepEqual(kinds(ps), ["no_spawn"]);
  assert.equal(ps[0].say, "No spawn for the Blue team: Capture the flag plays 2 teams, and without one its ships appear anywhere on the map. Add a Team spawn for Blue in the map editor.");
  assert.deepEqual(kinds(spotProblems([...flags], "foundation.ctf")), ["no_spawn", "no_spawn"], "none at all: both");
  assert.equal(spotsFit(ps), "");
});

test("two spawns for one team: the arena takes only the last", () => {
  const ps = spotProblems([spawn(0), spawn(0, 300, 300), spawn(1), ...flags], "foundation.ctf", walls());
  assert.deepEqual(kinds(ps), ["two_spawns"]);
  assert.equal(ps[0].say, "2 spawns for the Red team: the arena takes only the last one. Keep one, or move the others to another team.");
});

test("a spawn for a team the mode doesn't play is said once per team", () => {
  const ps = spotProblems([spawn(0), spawn(1), spawn(2), spawn(2, 400, 400), spawn(3), ...flags], "foundation.ctf", walls());
  assert.deepEqual(kinds(ps), ["extra_spawn", "extra_spawn"]);
  assert.equal(ps[0].say, "A spawn for the Green team, which Capture the flag doesn't play: its 2 teams are Red and Blue.");
  assert.match(ps[1].say, /^A spawn for the Yellow team/);
});

test("a spot inside a wall, for every mode: spawns, flag spots, the flag spawn area, ball spawns, route points", () => {
  const flagspot = { ...create("flagspot", 50, 60, []) };
  const flagspawn = { ...create("flagspawn", 70, 60, []) };
  const ball = { ...create("ballspawn", 90, 60, []) };
  const route = { kind: "route", name: "route", points: [[10, 10], [20, 10], [30, 10]], stops: [1] };
  const labels = [spawn(0), spawn(1), flagspot, flagspawn, ball, route];
  const w = walls([100, 100], [50, 60], [70, 60], [90, 60], [20, 10]);
  for (const id of Object.keys(MODE_SPOTS)) {
    const ps = spotProblems(labels, id, w).filter((p) => p.kind === "in_wall");
    assert.equal(ps.length, 5, id);
  }
  const say = spotProblems(labels, "foundation.duel", w).map((p) => p.say);
  assert.deepEqual(say, [
    "The Red team spawn is inside a wall, at 100, 100: ships can't appear there. Move it onto open tiles.",
    "Flag spot 1 is inside a wall, at 50, 60: the flag can't stand there. Move it onto open tiles.",
    "The flag spawn area is inside a wall, at 70, 60: flags can't appear there. Move it onto open tiles.",
    "Ball spawn 1 is inside a wall, at 90, 60: the ball can't appear there. Move it onto open tiles.",
    "Point 2 of the escort route is inside a wall, at 20, 10. Move it onto open tiles.",
  ]);
});

test("modes that place ships by their own settings don't ask for team spawns", () => {
  for (const id of ["foundation.duel", "foundation.base-duel", "foundation.hold-base", "foundation.escort"]) {
    const labels = id === "foundation.hold-base" ? [base] : [];
    assert.deepEqual(spotProblems(labels, id, walls()), [], id);
    assert.deepEqual(spotProblems([...labels, spawn(3)], id, walls()), [], `${id}: any team's spawn is fine`);
  }
});

test("bases, areas and other editors' regions are not spots; walls not known check nothing; other modes have none", () => {
  const base = { kind: "base", name: "Base", team: 0, x: 100, y: 100, w: 5, h: 5 };
  const foreign = { kind: "foreign", name: "Old", region: {}, x: 100, y: 100, w: 1, h: 1 };
  assert.deepEqual(spotProblems([spawn(0), spawn(1), base, foreign, ...flags], "foundation.ctf", walls([100, 100], [102, 100])), [{ kind: "in_wall", say: "The Red team spawn is inside a wall, at 100, 100: ships can't appear there. Move it onto open tiles." }]);
  assert.deepEqual(spotProblems([spawn(0, 100, 100), spawn(1), ...flags], "foundation.ctf", null), [], "no walls: nothing to say about them");
  assert.deepEqual(spotProblems([], "example.chimes", walls()), []);
  assert.deepEqual(kinds(spotProblems(null, "foundation.ctf")), ["no_spawn", "no_spawn"]);
});

test("labels read back from a map's regions are checked as drawn", () => {
  const labels = fromRegions(toRegions([spawn(0, 10, 10), spawn(0, 20, 20)]));
  assert.deepEqual(kinds(spotProblems([...labels, ...flags], "foundation.ctf", walls([10, 10]))), ["two_spawns", "no_spawn", "in_wall"], "team by team, then the walls");
});

test("a spawn for each team past the mode's, in team order (10 after 2)", () => {
  const ps = spotProblems([spawn(0), spawn(1), spawn(10), spawn(2), ...flags], "foundation.ctf", walls());
  assert.deepEqual(kinds(ps), ["extra_spawn", "extra_spawn"]);
  assert.match(ps[0].say, /^A spawn for the Green team/);
  assert.match(ps[1].say, /^A spawn for team 10, which/);
});

test("an escort route point inside a wall: the beacon can't reach it", () => {
  const point = create("route", 40, 40, []); // the editor numbers route points from 1
  assert.equal(spotProblems([point], "foundation.escort", walls([40, 40]))[0].say, "Escort route point 1 is inside a wall, at 40, 40: the beacon can't reach it. Move it onto open tiles.");
});

test("an escort spawn inside a wall is named by team and stage", () => {
  const stage = create("stage", 60, 60, []);
  assert.equal(spotProblems([stage], "foundation.escort", walls([60, 60]))[0].say, "The escort spawn of the Red team for stage 0 is inside a wall, at 60, 60: ships can't appear there. Move it onto open tiles.");
});

test("base placement hints are separate from label warnings", () => {
  const hints = (...labels) => baseHints(labels, "foundation.ctf", {});
  assert.deepEqual(kinds(hints()), ["base_hint"]);
  assert.deepEqual(kinds(hints(flag)), ["base_hint"]);
  assert.deepEqual(hints(...flags), []);
  assert.deepEqual(hints(base, create("base", 40, 40, [base])), []);
  assert.deepEqual(kinds(baseHints([], "foundation.hold-base", {})), ["base_hint"]);
  assert.deepEqual(baseHints([base], "foundation.hold-base", {}), []);
});

test("base hints recognize bundle regions and numbered bases, not Database", () => {
  const region = (name) => ({ kind: "foreign", name });
  assert.deepEqual(baseHints([region("ctf:BaseA"), region("ctf:BaseB")], "foundation.ctf", {}), []);
  for (const name of ["Base_1", "Base1", "hold-base:Base", "North Base"]) {
    assert.deepEqual(baseHints([region(name)], "foundation.hold-base", {}), [], name);
  }
  assert.deepEqual(kinds(baseHints([region("Database")], "foundation.hold-base", {})), ["base_hint"]);
});

test("wizard-drawn bases need no base or flag labels", () => {
  for (const [id, settings, labels] of [
    ["foundation.ctf", { BaseA: "rect:10,10,20,20", BaseB: "rect:40,40,50,50" }, [spawn(0), spawn(1)]],
    ["foundation.hold-base", { Base: "rect:10,10,20,20" }, []],
  ]) {
    const fields = Object.keys(settings).map((key) => ({ key, type: "region", map: true }));
    const map = { regions: [], walls: walls() };
    assert.deepEqual(mapProblems(fields, settings, map), []);
    assert.deepEqual(spotProblems(labels, id, map.walls), []);
    assert.deepEqual(baseHints(labels, id, settings), []);
  }
});
