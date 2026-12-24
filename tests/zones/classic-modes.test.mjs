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

test("Soccer never asks or writes Soccer:Mode (oss-server#572), and its Win by is at least 1", () => {
  const { fields } = classicFields("classic.soccer", [], true);
  assert.ok(!fields.some((f) => [].concat(f.setting).includes("Soccer:Mode")), "no Goals field");
  assert.ok(!Object.hasOwn(classicSettings(), "Soccer:Mode"));
  const winBy = fields.find((f) => f.key === "win_by");
  // points_goal ends a race to a score only when every other team is WinBy behind the leader, the
  // leader counted too: at 0 the default race (-5) would never end
  assert.deepEqual([winBy.min, winBy.default], [1, 1]);
  assert.equal(fields.find((f) => f.key === "points").default, -5);
  assert.match(classicEntries([], true)[0].note, /Goals count only when the zone runs soccer scoring in this arena/);
});

test("each field is narrowed to the zone's type; one owners can't set is said, one the zone types otherwise is sent to All settings", () => {
  const settings = [
    own("Soccer:BallCount", INT(0, 3)),
    own("Soccer:AllowGuns", BOOL),
    own("Soccer:PassDelay", { type: "choice", options: ["short", "long"] }),
    own("Soccer:AllowBombs", INT(0, 1)),
    own("Soccer:SpawnX", INT(0, 1023), "300"),
    // no SpawnY: the ball's spot can't be set, so its point stays with the zone
  ];
  const { fields, elsewhere, retyped, now } = classicFields("classic.soccer", settings);
  assert.deepEqual(keys(fields), ["balls", "guns", "bombs"]);
  assert.deepEqual([fields[0].min, fields[0].max], [1, 3], "the site's at least 1, the zone's at most 3");
  assert.deepEqual(elsewhere, ["Points", "Win by", "Everyone sees where the ball is", "Where the ball appears", "How far from it"]);
  assert.deepEqual(retyped, ["Pass delay"], "a choice of words the wizard can't write a delay into");
  assert.deepEqual(now, { balls: "1", guns: "yes", bombs: "yes" }, "no value in the arena: the mode's own");
  // an int the zone allows 0 to 0 leaves no ball count: to All settings, and no Soccer offered
  assert.deepEqual(classicFields("classic.soccer", [own("Soccer:BallCount", INT(0, 0))]).retyped, ["Balls"]);
  assert.deepEqual(classicFields("classic.soccer", [own("Soccer:SpawnX", BOOL), own("Soccer:SpawnY", INT(0, 1023))]).retyped, ["Where the ball appears"]);
  assert.equal(classicFields("foundation.ctf", settings), null);
});

test("every field starts at the arena's own value: a bool from 0 or 1, a point from its two settings", () => {
  const { fields, now, unset } = classicFields("classic.soccer", [
    own("Soccer:BallCount", INT(0, 8), "2"), own("Soccer:AllowGuns", BOOL, "0"), own("Soccer:AllowBombs", BOOL, "1"),
    own("Soccer:SpawnX", undefined, " 490 "),
  ], true);
  assert.equal(now.balls, "2");
  assert.equal(now.guns, "no");
  assert.equal(now.bombs, "yes");
  assert.equal(now.spawn, "490, 512", "a point's missing half is the mode's own");
  assert.deepEqual(unset, ["points", "win_by", "pass_delay", "seen", "spawn", "spawn_radius"], "what the arena has no value for, a point missing either half");
  assert.equal(fields.find((f) => f.key === "spawn").map, true, "a point is placed on the map");
  assert.deepEqual(modeSteps(fields, { id: "classic.soccer" }).map((s) => s.title), ["Rules", "The ball", "Map"]);
  assert.deepEqual(stepNames(modeSteps(classicFields("classic.flags", [], true).fields, { id: "classic.flags" })), ["Mode", "Flags", "Scoring", "Map", "Review"]);
});

test("Set up writes what the owner changed and what the arena still lacks; a value set meanwhile elsewhere stays", () => {
  const before = [own("Soccer:BallCount", INT(0, 8), "2"), own("Soccer:AllowGuns", BOOL, "1"), own("Soccer:SpawnX", undefined, "512"), own("Soccer:PassDelay", undefined, "20")];
  const start = classicFields("classic.soccer", before, true);
  const { fields } = start;
  const typed = { ...start.now, points: "-3", bombs: "no", spawn: "512, 600" };
  // meanwhile, in All settings or another tab: the pass delay and the ball count changed, and the
  // radius, which the arena didn't have, was set
  const meanwhile = [own("Soccer:BallCount", INT(0, 8), "4"), own("Soccer:AllowGuns", BOOL, "1"), own("Soccer:SpawnX", undefined, "512"),
    own("Soccer:PassDelay", undefined, "50"), own("Soccer:SpawnRadius", undefined, "9")];
  assert.deepEqual(classicChanges(fields, typed, meanwhile, start), [
    { section: "Soccer", key: "CapturePoints", value: "-3" },
    { section: "Soccer", key: "WinBy", value: "1" },
    { section: "Soccer", key: "AllowBombs", value: "0" },
    { section: "Soccer", key: "BallLocation", value: "1" },
    { section: "Soccer", key: "SpawnY", value: "600" },
  ], "untouched: the ball count and pass delay as now set elsewhere, the radius set meanwhile; still unset: win by, seen");
  // the owner's own change wins over one made meanwhile
  assert.deepEqual(classicChanges(fields, { ...typed, balls: "3" }, meanwhile, start)[0], { section: "Soccer", key: "BallCount", value: "3" });
  // once the arena has them all, nothing to write
  const after = settingsAfter(meanwhile, classicChanges(fields, typed, meanwhile, start));
  assert.deepEqual(classicChanges(fields, typed, after, start), []);
  // an empty box is the mode's own; a box whose text isn't a value writes nothing (its form refuses it first)
  assert.deepEqual(classicChanges(fields, { ...typed, spawn_radius: "" }, [], start).find((c) => c.key === "SpawnRadius"), { section: "Soccer", key: "SpawnRadius", value: "20" });
  assert.deepEqual(classicChanges(fields.filter((f) => f.key === "balls" || f.key === "spawn"), { balls: "two", spawn: "512" }, after, start), []);
});

test("website#535: a zone typing the flags as a count, with a range in the arena, keeps the range and still offers the game", () => {
  const settings = [own("Flag:FlagCount", INT(0, 50), "5 - 7"), own("Flag:CarryFlags", undefined, "1")];
  const ranged = classicFields("classic.flags", settings);
  assert.ok(!ranged.fields.some((f) => f.key === "flags"), "not asked: its untouched value would be refused");
  assert.deepEqual(ranged.retyped, ["Flags"]);
  assert.deepEqual(ranged.held, ["flags"]);
  assert.deepEqual(classicEntries(settings).map((e) => e.id), ["classic.flags"],
    "offered: only the arena's own range keeps its core setting from being asked");
  assert.ok(!classicChanges(ranged.fields, ranged.now, settings, ranged).some((c) => c.key === "FlagCount"), "the range stays");
  // a count the zone takes, or no value yet: asked as before
  assert.equal(classicFields("classic.flags", [own("Flag:FlagCount", INT(0, 50), "6")]).fields[0].key, "flags");
  assert.equal(classicFields("classic.flags", [own("Flag:FlagCount", INT(0, 50))]).fields[0].key, "flags");
  // only a range triggers it: another value the zone's int can't read is asked, and its form says so
  const odd = classicFields("classic.flags", [own("Flag:FlagCount", INT(0, 50), "lots")]);
  assert.equal(odd.fields[0].key, "flags");
  assert.deepEqual(odd.held, []);
  // a core setting the zone types otherwise (not for the arena's value) still hides the game
  assert.deepEqual(classicEntries([own("Flag:FlagCount", { type: "choice", options: ["few", "many"] }, "few")]).map((e) => e.id), []);
});

test("website#535: an untouched point with no value writes only the half still without one", () => {
  const start = classicFields("classic.soccer", [], true);
  assert.ok(start.unset.includes("spawn"));
  // meanwhile, the ball's x is set elsewhere
  const meanwhile = [own("Soccer:SpawnX", undefined, "300")];
  const spawn = (changes) => changes.filter((c) => c.key === "SpawnX" || c.key === "SpawnY");
  assert.deepEqual(spawn(classicChanges(start.fields, start.now, meanwhile, start)), [{ section: "Soccer", key: "SpawnY", value: "512" }],
    "the x set elsewhere stays");
  // both set meanwhile: nothing for the point
  assert.deepEqual(spawn(classicChanges(start.fields, start.now, [...meanwhile, own("Soccer:SpawnY", undefined, "40")], start)), []);
  // the owner's own point writes both halves
  assert.deepEqual(spawn(classicChanges(start.fields, { ...start.now, spawn: "100, 200" }, meanwhile, start)),
    [{ section: "Soccer", key: "SpawnX", value: "100" }, { section: "Soccer", key: "SpawnY", value: "200" }]);
});

test("Flags: the arena's own range (5 - 7) is kept untouched, can be typed, and is checked", () => {
  const settings = [own("Flag:FlagCount", undefined, "5 - 7"), own("Flag:CarryFlags", undefined, "1")];
  const start = classicFields("classic.flags", settings, true);
  const flags = start.fields.find((f) => f.key === "flags");
  assert.equal(start.now.flags, "5 - 7");
  assert.equal(flags.max, 255);
  assert.equal(flags.problem("5 - 7"), "", "the arena's own range is a value of the field");
  assert.equal(flags.problem("4-6"), "");
  assert.equal(flags.problem("12"), "");
  assert.equal(flags.problem("7 - 5"), "The smaller number first, like 5 - 7.");
  assert.equal(flags.problem("0"), "From 1 to 255.");
  assert.equal(flags.problem("3 - 300"), "From 1 to 255.");
  assert.equal(flags.problem("five"), "A whole number, like 5, or a range, like 5 - 7.");
  const only = (changes) => changes.filter((c) => c.key === "FlagCount");
  assert.deepEqual(only(classicChanges(start.fields, start.now, settings, start)), [], "untouched: kept");
  assert.deepEqual(only(classicChanges(start.fields, { ...start.now, flags: "4-6" }, settings, start)), [{ section: "Flag", key: "FlagCount", value: "4 - 6" }]);
  assert.deepEqual(only(classicChanges(start.fields, { ...start.now, flags: "6" }, settings, start)), [{ section: "Flag", key: "FlagCount", value: "6" }]);
  // spaced otherwise, it's the same range
  assert.deepEqual(only(classicChanges(start.fields, { ...start.now, flags: "5-7" }, settings, start)), []);
  // a zone typing the count as an int takes counts only: no range check of the site's own
  const typedInt = classicFields("classic.flags", [own("Flag:FlagCount", INT(0, 50))]).fields[0];
  assert.equal(typedInt.max, 50);
  assert.equal(typedInt.problem, undefined);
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
