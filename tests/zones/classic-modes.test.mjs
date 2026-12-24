// Unit tests for the classic modes the game mode wizard sets up from an arena's own settings
// (static/classic-modes.js, website#436): soccer and flag games, offered when the zone lets owners
// set their core setting, each field narrowed to what the zone takes, and written with
// set_arena_settings only where the arena's value differs. Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLASSIC_MODES, isClassic, classicSettings, allowed, classicEntries, classicFields, classicChanges, settingsAfter, classicRefusal,
} from "../../static/classic-modes.js";
import { modeSteps, stepNames } from "../../static/mode-wizard.js";

/** An owner setting as arena_content lists it. */
const own = (id, type = { type: "text", max: 1024 }, value = null) => {
  const [section, key] = id.split(":");
  return { section, key, type, value };
};
const INT = (min, max) => ({ type: "int", min, max });
const BOOL = { type: "bool" };
const ids = (list) => list.map((e) => e.id);
const keys = (fields) => fields.map((f) => f.key);

test("the two classic modes: soccer and flag games, turf rewards left to All settings", () => {
  assert.deepEqual(Object.keys(CLASSIC_MODES), ["classic.soccer", "classic.flags"]);
  assert.equal(isClassic("classic.soccer"), true);
  assert.equal(isClassic("foundation.ctf"), false);
  assert.equal(isClassic("hasOwnProperty"), false);
  const written = Object.keys(classicSettings());
  assert.ok(written.every((id) => /^(Soccer|Flag):/.test(id)), written.join(", "));
  assert.ok(!written.some((id) => id.startsWith("TurfReward:")));
  assert.ok(written.includes("Soccer:SpawnX") && written.includes("Soccer:SpawnY"), "a point writes its X and its Y");
  assert.match(classicSettings()["Soccer:BallCount"], /Soccer mode, its Rules step: Balls/);
});

test("a mode is offered when the zone lets owners set its core setting: listed, or any unlocked one with `all`", () => {
  assert.deepEqual(classicEntries([]), []);
  assert.deepEqual(classicEntries([own("Soccer:BallCount", INT(0, 8))]).map((e) => [e.id, e.name, e.classic]), [["classic.soccer", "Soccer", true]]);
  assert.deepEqual(ids(classicEntries([own("Flag:FlagCount", INT(0, 50))])), ["classic.flags"]);
  assert.deepEqual(ids(classicEntries([own("soccer:ballcount", INT(0, 8))])), ["classic.soccer"], "the zone's spelling, any case");
  assert.deepEqual(ids(classicEntries([], true)), ["classic.soccer", "classic.flags"]);
  // a zone whose type leaves no value the site would write (at most 0 balls) offers no soccer
  assert.deepEqual(ids(classicEntries([own("Soccer:BallCount", INT(0, 0))])), []);
  assert.equal(allowed("Soccer:BallCount", [], true), true);
  assert.equal(allowed("Modules:AttachModules", [], true), false, "a locked section, even with all");
  assert.equal(allowed("Soccer:BallCount", [], false), false);
  assert.ok(classicEntries([], true)[1].note.includes("ask the zone's staff"), "the Review says a flag game needs the zone's");
});

test("each field is narrowed to the zone's type, and what the zone keeps for itself is said, not asked", () => {
  const settings = [
    own("Soccer:BallCount", INT(0, 3)),
    own("Soccer:Mode", { type: "choice", options: ["0", "1", "2"] }),
    own("Soccer:AllowGuns", BOOL),
    own("Soccer:SpawnX", INT(0, 1023), "300"),
    // no SpawnY: the ball's spot can't be set, so its point stays with the zone
  ];
  const { fields, elsewhere, now } = classicFields("classic.soccer", settings);
  assert.deepEqual(keys(fields), ["balls", "goals", "guns"]);
  const [balls, goals] = fields;
  assert.deepEqual([balls.min, balls.max], [1, 3], "the site's at least 1, the zone's at most 3");
  assert.deepEqual(goals.choices, ["0", "1", "2"]);
  assert.deepEqual(elsewhere, ["Points", "Win by", "Pass delay", "The carrier can fire bombs", "Everyone sees where the ball is", "Where the ball appears", "How far from it"]);
  assert.deepEqual(now, { balls: "1", goals: "1", guns: "yes" }, "no value in the arena: the mode's own");
  assert.equal(classicFields("foundation.ctf", settings), null);
});

test("every field starts at the arena's own value: a bool from 0 or 1, a point from its two settings", () => {
  const { fields, now } = classicFields("classic.soccer", [
    own("Soccer:BallCount", INT(0, 8), "2"), own("Soccer:AllowGuns", BOOL, "0"), own("Soccer:AllowBombs", BOOL, "1"),
    own("Soccer:Mode", undefined, "4"), own("Soccer:SpawnX", undefined, " 490 "),
  ], true);
  assert.equal(now.balls, "2");
  assert.equal(now.guns, "no");
  assert.equal(now.bombs, "yes");
  assert.equal(now.goals, "4");
  assert.equal(now.spawn, "490, 512", "a point's missing half is the mode's own");
  assert.deepEqual(classicFields("classic.soccer", [own("Soccer:BallCount", INT(0, 8), "2"), own("Soccer:SpawnX", undefined, "490")], true).unset,
    ["goals", "points", "win_by", "pass_delay", "guns", "bombs", "seen", "spawn", "spawn_radius"], "what the arena has no value for, a point missing either half");
  const spawn = fields.find((f) => f.key === "spawn");
  assert.equal(spawn.map, true, "a point is placed on the map");
  assert.deepEqual(modeSteps(fields, { id: "classic.soccer" }).map((s) => s.title), ["Rules", "The ball", "Map"]);
  assert.deepEqual(stepNames(modeSteps(classicFields("classic.flags", [], true).fields, { id: "classic.flags" })), ["Mode", "Flags", "Scoring", "Map", "Review"]);
});

test("Set up writes only what differs from the arena: an empty box is the mode's own, a point two settings", () => {
  const settings = [own("Soccer:BallCount", INT(0, 8), "2"), own("Soccer:AllowGuns", BOOL, "1"), own("Soccer:SpawnX", undefined, "512")];
  const { fields } = classicFields("classic.soccer", settings, true);
  const typed = { balls: "2", goals: "", points: "-3", win_by: "0", pass_delay: "20", guns: "yes", bombs: "no", seen: "yes", spawn: "512, 600", spawn_radius: "" };
  assert.deepEqual(classicChanges(fields, typed, settings), [
    { section: "Soccer", key: "Mode", value: "1" },
    { section: "Soccer", key: "CapturePoints", value: "-3" },
    { section: "Soccer", key: "WinBy", value: "0" },
    { section: "Soccer", key: "PassDelay", value: "20" },
    { section: "Soccer", key: "AllowBombs", value: "0" },
    { section: "Soccer", key: "BallLocation", value: "1" },
    { section: "Soccer", key: "SpawnY", value: "600" },
    { section: "Soccer", key: "SpawnRadius", value: "20" },
  ]);
  // the same again, once the arena has them: nothing to write
  const after = settingsAfter(settings, classicChanges(fields, typed, settings));
  assert.deepEqual(classicChanges(fields, typed, after), []);
  // a box whose text isn't a value of its type writes nothing (its form refuses it first)
  assert.deepEqual(classicChanges(fields.filter((f) => f.key === "balls" || f.key === "spawn"), { balls: "two", spawn: "512" }, after), []);
});

test("settingsAfter: the changes' values in the arena's settings, a new one added", () => {
  const settings = [own("Flag:FlagCount", INT(0, 9), "5")];
  const out = settingsAfter(settings, [{ section: "flag", key: "flagcount", value: "7" }, { section: "Flag", key: "SpawnX", value: "40" }, { section: "Flag", key: "ResetDelay", value: null }]);
  assert.deepEqual(out.map((s) => [s.section, s.key, s.value]), [["Flag", "FlagCount", "7"], ["Flag", "SpawnX", "40"], ["Flag", "ResetDelay", null]]);
  assert.equal(settings[0].value, "5", "the list given is left as it was");
});

test("a refused setup: a value by its field's label, forbidden in words, the rest as the part says them", () => {
  const { fields } = classicFields("classic.flags", [], true);
  const refusal = (zone_code, detail = {}) => ({ ok: false, error: { code: "zone_error" }, data: { error: { code: "zone_error", zone_code, detail } } });
  const other = () => "other words";
  assert.equal(classicRefusal(refusal("bad_value", { section: "flag", key: "spawny" }), fields, other),
    "The zone did not take the value for Where the flags appear. Check it against what the zone takes, in the arena's All settings.");
  assert.match(classicRefusal(refusal("bad_value", { section: "Flag", key: "Other" }), fields, other), /for Flag:Other\./);
  assert.match(classicRefusal(refusal("forbidden"), fields, other), /doesn't let you change these settings/);
  assert.equal(classicRefusal(refusal("limit_reached", { limit: "per_minute" }), fields, other), "other words");
});
