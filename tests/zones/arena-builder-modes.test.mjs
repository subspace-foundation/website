// Unit tests for the arena builder's Map and modes part (static/arena-builder/modes.js,
// website#475): a game mode's checklist of the spots it needs, read from the map's labels, and the
// order of the Add game mode list. The labels are the one place a spot lives (map/labels.js,
// website#472) and a mode's map settings follow from them (mode-wizard.js labelTexts), so these run
// on that real mapping: no second store, and nothing here re-implements it. Run:
// node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El } from "./dom.mjs";
import {
  modeChecklist, modeFit, modesTheMapFits, modeOfFields, needsWords, placedWords, readsLabels, isGameMode, showChecklist,
} from "../../static/arena-builder/modes.js";
import { ownerFields } from "../../static/zone-owner-features.js";
import { fromRegions } from "../../static/map/labels.js";

/* ------------------------------------------------------------ catalogue entries, shaped like the
   Foundation's: each bundle's feature.toml names the [owner] settings, and the catalogue gives each
   one its type, label and bounds. Each map-bound setting is one the site places on the arena's map. */

const ESCORT = {
  id: "foundation.escort", version: "0.4.0", name: "Escort", summary: "Escort a beacon along a route.",
  settings: [
    { key: "Route", type: "path", label: "Route", min: 2, max: 8 },
    { key: "Checkpoints", type: "stops", label: "Checkpoints", path: "Route", max: 4 },
    { key: "AttackerSpawns", type: "staged_regions", label: "Attacker spawns" },
    { key: "DefenderSpawns", type: "staged_regions", label: "Defender spawns" },
    { key: "RoundSecs", type: "int", label: "Round length", min: 60, max: 1800, default: 600 },
  ],
  owner: { settings: { Route: {}, Checkpoints: {}, AttackerSpawns: {}, DefenderSpawns: {}, RoundSecs: { max: 1800 } } },
  pack_settings: {}, versions: {},
};
/** Capture the flag as features/ctf/feature.toml has it: [owner] names BaseA and BaseB (each a
    region, or a rectangle the owner draws) and the round's numbers; no flag spot is the owner's. */
const CTF = {
  id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", summary: "Two teams, a flag each.",
  settings: [
    { key: "BaseA", type: "region", label: "Team A's base" }, { key: "BaseB", type: "region", label: "Team B's base" },
    { key: "CapturesToWin", type: "int", label: "Captures to win", min: 1, max: 20, default: 3 },
    { key: "RoundSecs", type: "int", label: "Round length", min: 60, max: 3600, default: 600 },
  ],
  owner: { settings: { BaseA: {}, BaseB: {}, CapturesToWin: { min: 1, max: 10 }, RoundSecs: { min: 60, max: 1800 } } },
  pack_settings: {}, versions: {},
};
/** Base duel: a game mode whose spots #472's mapping does not read yet. */
const BASE_DUEL = {
  id: "foundation.base-duel", version: "0.1.0", name: "Base duel", summary: "Break into the other base.",
  settings: [{ key: "BaseA", type: "region", label: "First base" }, { key: "BaseB", type: "region", label: "Second base" }],
  owner: { settings: { BaseA: {}, BaseB: {} } }, pack_settings: {}, versions: {},
};
const DUEL = {
  id: "foundation.duel", version: "0.1.0", name: "Duel", summary: "One against one.",
  settings: [
    { key: "Lives", type: "int", label: "Lives", min: 1, max: 20, default: 3 },
    { key: "SpawnA", type: "region", label: "First spawn" }, { key: "SpawnB", type: "region", label: "Second spawn" },
  ],
  owner: { settings: { Lives: { max: 9 }, SpawnA: {}, SpawnB: {} } }, pack_settings: {}, versions: {},
};
const HOLD = {
  id: "foundation.hold-base", version: "0.2.1", name: "Hold the base", summary: "Hold one base.",
  settings: [{ key: "Base", type: "region", label: "Base" }, { key: "HoldSecs", type: "int", label: "Seconds to hold", min: 10, max: 900, default: 120 }],
  owner: { settings: { Base: {}, HoldSecs: { min: 30, max: 600 } } }, pack_settings: {}, versions: {},
};
/** A bundle with no map-bound setting: the map has everything it needs, and has nothing to say. */
const PLAIN = {
  id: "example.flag-run", version: "1.0.0", name: "Flag run", summary: "Carry the flag home.",
  settings: [{ key: "Captures", type: "int", label: "Captures to win", min: 1, max: 20, default: 3 }],
  owner: { settings: { Captures: { max: 10 } } }, pack_settings: {}, versions: {},
};
/** A bundle whose spots #472's mapping does not read: no branch for its id in labelTexts. */
const TRIAL = {
  id: "example.time-trial", version: "1.0.0", name: "Time trial", summary: "Around the course.",
  settings: [
    { key: "Start", type: "point", label: "Start" }, { key: "Gates", type: "path", label: "Gates", min: 2, max: 2 },
    { key: "Finish", type: "point", label: "Finish" }, { key: "LimitSecs", type: "int", label: "Time limit", default: 600 },
  ],
  owner: { settings: { Start: {}, Gates: {}, Finish: {}, LimitSecs: {} } }, pack_settings: {}, versions: {},
};
/** A bundle only staff install: no [owner], so the catalogue says nothing an owner may place. */
const STAFF = { id: "example.staff-only", version: "1.0.0", name: "Staff only", settings: [], owner: null, pack_settings: {}, versions: {} };

const fieldsOf = (entry) => ownerFields(entry, entry.version).fields;
const mapFields = (entry) => fieldsOf(entry).filter((f) => f.map);

/** The labels of a map's regions (labels.js fromRegions), as the map editor writes them. */
const rect = (x, y, w, h) => new Set(Array.from({ length: w * h }, (_, i) => (y + Math.floor(i / w)) * 1024 + x + (i % w)));
const region = (name, meta, tiles) => ({ name, meta: { v: 1, ...meta }, tiles });

/* ------------------------------------------------------------ the checklist */

test("a mode's checklist reads the map's labels: Escort's route, its checkpoints and its stages", () => {
  const fields = mapFields(ESCORT);
  assert.deepEqual(fields.map((f) => f.key), ["Route", "Checkpoints", "AttackerSpawns", "DefenderSpawns"],
    "the map-bound settings, in the bundle's own order");
  const labels = [
    { kind: "route", points: [[10, 10], [20, 20], [30, 30]], stops: [1] },
    { kind: "stage", team: 0, index: 0, name: "Attacker start" },
    { kind: "stage", team: 0, index: 1, name: "Attacker push" },
    { kind: "stage", team: 1, index: 0, name: "Defender hold" },
  ];
  const rows = modeChecklist(fields, labels, "foundation.escort");
  assert.deepEqual(rows.map((r) => [r.key, r.ok, r.say]), [
    ["Route", true, "Route: 3 points, on the map"],
    ["Checkpoints", true, "Checkpoints: 1 checkpoint, on the map"],
    ["AttackerSpawns", true, "Attacker spawns: 2 stages, on the map"],
    ["DefenderSpawns", true, "Defender spawns: 1 stage, on the map"],
  ]);
  assert.ok(rows.every((r) => !r.place), "nothing to place");
  assert.equal(needsWords(rows), "", "the map has them all, so nothing is asked for");
});

test("adding Escort on a random Escort map shows the route and the stages as placed, and asks for neither", () => {
  // A random map writes one route label with all its points, an initial attacker spawn and numbered
  // defender rooms instead of stage labels (mode-wizard.js labelTexts reads those too).
  const labels = [
    { kind: "route", points: [[40, 40], [80, 60], [120, 90]] },
    { kind: "spawn", team: 0, x: 30, y: 30, name: "Attacker start" },
    { kind: "area", name: "Defenders stage 1" },
    { kind: "area", name: "Defenders stage 2" },
    { kind: "area", name: "Defenders stage 3" },
  ];
  const rows = modeChecklist(mapFields(ESCORT), labels, "foundation.escort");
  assert.deepEqual(rows.map((r) => [r.key, r.ok]), [["Route", true], ["AttackerSpawns", true], ["DefenderSpawns", true]],
    "the route and both sides' stages are on the map; the checkpoints are not asked for");
  assert.equal(needsWords(rows), "");
  assert.ok(rows.every((r) => r.say.endsWith("on the map")));
});

test("a mode's checklist says ● what the map has not, with Place it on each spot the mode needs", () => {
  const rows = modeChecklist(mapFields(CTF), [], "foundation.ctf");
  assert.deepEqual(rows.map((r) => [r.key, r.ok, r.say, r.place]), [
    ["BaseA", false, "Team A's base: not on the map", true],
    ["BaseB", false, "Team B's base: not on the map", true],
  ]);
  assert.equal(needsWords(rows), "needs Team A's base, Team B's base");
});

test("a map that could not be read (labels null) has no checklist and no ordering", () => {
  assert.deepEqual(modeChecklist(mapFields(CTF), null, "foundation.ctf"), [], "nothing is said to be missing");
  assert.deepEqual(modeChecklist(mapFields(DUEL), null, "foundation.duel", { SpawnA: "North" }), []);
  assert.equal(modesTheMapFits([CTF, DUEL, HOLD], null), null, "the caller keeps the catalogue's order");
  // An empty map is not an unread one: there every spot is still to place.
  assert.equal(modeChecklist(mapFields(CTF), [], "foundation.ctf").length, 2);
});

test("a spot set in the installed bundle's settings is placed, whatever the labels say", () => {
  const rows = modeChecklist(mapFields(DUEL), [], "foundation.duel", { spawna: "rect:10,10,20,20", SpawnB: "" });
  assert.deepEqual(rows.map((r) => [r.key, r.ok, r.say, r.place]), [
    ["SpawnA", true, "First spawn: set in this arena's settings", false],
    ["SpawnB", false, "Second spawn: not on the map", true],
  ], "matched without regard to case; an empty value places nothing");
  assert.equal(needsWords(rows), "needs Second spawn");
  // The arena runs with its own setting; where the map's label says another spot, the line says so,
  // with Use it for the map's (website#503: the settings may still be an old map's).
  const both = modeChecklist(mapFields(DUEL), [{ kind: "spawn", team: 0, x: 1, y: 1, name: "North" }], "foundation.duel", { SpawnA: "South" });
  assert.deepEqual([both[0].ok, both[0].say, both[0].use, both[0].was, both[0].held], [true, "First spawn: set in this arena's settings to another spot than the map's", "North", "South", true]);
  const agree = modeChecklist(mapFields(DUEL), [{ kind: "spawn", team: 0, x: 1, y: 1, name: "North" }], "foundation.duel", { SpawnA: " north " });
  assert.equal(agree[0].say, "First spawn: set in this arena's settings", "case and spaces aside, the map's own");
  assert.equal(agree[0].use, undefined);
});

test("a held spot in rock, or a region the map hasn't, is not on this map: Use it offers the map's (website#503)", () => {
  // a map of rock but for row 5, x 0..20; a region "Gate" on it
  const walls = new Set();
  for (let y = 0; y < 12; y++) for (let x = 0; x < 30; x++) if (y !== 5 || x > 20) walls.add(y * 1024 + x);
  const map = { tiles: [], walls, regions: [{ name: "Gate", tiles: new Set([5 * 1024 + 3]) }] };
  const fields = [
    { key: "SpawnA", label: "First spawn", type: "point", map: true, required: true },
    { key: "BaseA", label: "Team A's base", type: "region", map: true, required: true },
  ];
  const labels = [{ kind: "spawn", team: 0, x: 4, y: 5, name: "spawn" }];
  const rock = modeChecklist(fields, labels, "foundation.duel", { SpawnA: [10, 2] }, map);
  assert.deepEqual([rock[0].ok, rock[0].say, rock[0].use, rock[0].was], [false, "First spawn: set in this arena's settings to a spot in rock on this map", "4, 5", "10, 2"]);
  const open = modeChecklist(fields, labels, "foundation.duel", { SpawnA: [4, 5] }, map);
  assert.equal(open[0].say, "First spawn: set in this arena's settings", "open, and the map's own");
  // no map to look at: only the label's spot is compared
  assert.equal(modeChecklist(fields, labels, "foundation.duel", { SpawnA: [10, 2] })[0].ok, true);
  // a region by a name the map hasn't (a CTF base, the only reader of BaseA)
  const ctf = modeChecklist([fields[1]], [], "foundation.ctf", { BaseA: "Red base" }, map);
  assert.deepEqual([ctf[0].ok, ctf[0].say, ctf[0].place], [false, "Team A's base: set in this arena's settings to a region this map doesn't have", true]);
  assert.equal(modeChecklist([fields[1]], [], "foundation.ctf", { BaseA: "Gate" }, map)[0].ok, true);
});

test("Capture the flag: BaseA and BaseB, read from a map's regions", () => {
  assert.deepEqual(mapFields(CTF).map((f) => f.key), ["BaseA", "BaseB"], "the real bundle's map-bound settings");
  const labels = fromRegions([
    region("North Base", { kind: "base", team: 0 }, rect(100, 100, 5, 5)),
    region("South Base", { kind: "base", team: 1 }, rect(100, 900, 5, 5)),
  ]);
  const rows = modeChecklist(mapFields(CTF), labels, "foundation.ctf");
  assert.deepEqual(rows.map((r) => [r.ok, r.say]), [
    [true, "Team A's base: North Base, on the map"],
    [true, "Team B's base: South Base, on the map"],
  ]);
  assert.equal(needsWords(rows), "");
});

test("Capture the flag on a map with flag spots only: each base is its team's flag spot, both ticked", () => {
  // mode-wizard.js labelTexts falls back to a team's flag spot for its base when the map has no base.
  const labels = fromRegions([
    region("Red flag spot", { kind: "flagspot", team: 0, x: 120, y: 120 }, rect(120, 120, 1, 1)),
    region("Blue flag spot", { kind: "flagspot", team: 1, x: 900, y: 120 }, rect(900, 120, 1, 1)),
  ]);
  assert.deepEqual(labels.map((l) => l.kind), ["flagspot", "flagspot"], "no base label on this map");
  const rows = modeChecklist(mapFields(CTF), labels, "foundation.ctf");
  assert.deepEqual(rows.map((r) => [r.key, r.ok, r.say, r.place]), [
    ["BaseA", true, "Team A's base: Red flag spot, on the map", false],
    ["BaseB", true, "Team B's base: Blue flag spot, on the map", false],
  ]);
  assert.equal(needsWords(rows), "", "nothing left to place");
});

test("Hold the base: its base, by name from the map", () => {
  const fields = mapFields(HOLD);
  assert.deepEqual(fields.map((f) => f.key), ["Base"], "the seconds to hold are not on the map");
  assert.deepEqual(modeChecklist(fields, [{ kind: "base", name: "Middle" }], "foundation.hold-base")
    .map((r) => [r.ok, r.say]), [[true, "Base: Middle, on the map"]]);
  assert.deepEqual(modeChecklist(fields, [], "foundation.hold-base").map((r) => [r.ok, r.place]), [[false, true]]);
});

test("Duel: the two spawns, each its own team's", () => {
  const fields = mapFields(DUEL);
  const both = [
    { kind: "spawn", team: 0, x: 100, y: 100, name: "North" },
    { kind: "spawn", team: 1, x: 900, y: 900, name: "South" },
  ];
  assert.deepEqual(modeChecklist(fields, both, "foundation.duel").map((r) => [r.key, r.ok, r.say]), [
    ["SpawnA", true, "First spawn: North, on the map"],
    ["SpawnB", true, "Second spawn: South, on the map"],
  ]);
  // One team's spawn on the map: the other is still missing, and another team's does not stand in.
  const one = modeChecklist(fields, [both[1]], "foundation.duel");
  assert.deepEqual(one.map((r) => [r.key, r.ok]), [["SpawnA", false], ["SpawnB", true]]);
  assert.equal(needsWords(one), "needs First spawn");
});

test("team spawns: a checklist called without the mode's id reads the mode from the fields", () => {
  const labels = [
    { kind: "spawn", team: 0, x: 100, y: 100, name: "Red start" },
    { kind: "spawn", team: 1, x: 900, y: 900, name: "Blue start" },
    { kind: "base", team: 0, name: "North Base" }, { kind: "base", team: 1, name: "South Base" },
    { kind: "flagspot", team: 0, x: 120, y: 120 }, { kind: "flagspot", team: 1, x: 900, y: 120 },
  ];
  // modeChecklist(fields, labels), as the issue names it: the fields' keys say which mode they are.
  assert.equal(modeOfFields(mapFields(DUEL)), "foundation.duel");
  assert.equal(modeOfFields(mapFields(CTF)), "foundation.ctf");
  assert.equal(modeOfFields(mapFields(ESCORT)), "foundation.escort");
  assert.equal(modeOfFields(mapFields(HOLD)), "foundation.hold-base");
  assert.equal(modeOfFields(mapFields(PLAIN)), "", "a bundle with no map-bound setting says nothing");
  assert.equal(modeOfFields(mapFields(TRIAL)), "", "nor one whose keys no mode's settings use");
  assert.deepEqual(modeChecklist(mapFields(DUEL), labels).map((r) => r.say),
    ["First spawn: Red start, on the map", "Second spawn: Blue start, on the map"]);
  assert.deepEqual(modeChecklist(mapFields(CTF), labels).map((r) => [r.ok, r.say]), [
    [true, "Team A's base: North Base, on the map"],
    [true, "Team B's base: South Base, on the map"],
  ]);
});

test("a map-bound field the bundle gives a default for is not asked for", () => {
  // A start tile with a default: the mode runs without it, so the labels need not fill it.
  const fields = [
    { key: "Base", type: "region", label: "Base", map: true },
    { key: "Start", type: "point", label: "Start", default: [512, 512], map: true },
  ];
  const withMap = modeChecklist(fields, [{ kind: "base", name: "Middle" }], "foundation.hold-base");
  assert.deepEqual(withMap.map((r) => [r.key, r.ok]), [["Base", true]]);
  const without = modeChecklist(fields, [], "foundation.hold-base");
  assert.deepEqual(without.map((r) => [r.key, r.ok, r.place]), [["Base", false, true]]);
});

test("a bundle #472's mapping does not read has no checklist, and is ordered by the spots it needs", () => {
  const labels = [{ kind: "base", name: "Middle" }, { kind: "spawn", team: 0, x: 1, y: 1, name: "Start" }];
  assert.equal(readsLabels("foundation.ctf"), true);
  assert.equal(readsLabels("example.time-trial"), false);
  assert.equal(readsLabels(""), false);
  assert.deepEqual(modeChecklist(mapFields(TRIAL), labels, "example.time-trial"), [],
    "the site cannot say where its spots are, so it does not claim they are missing");
  const fit = modeFit(TRIAL, labels);
  assert.deepEqual(fit.rows, []);
  assert.equal(fit.missing, 3, "the three spots it needs to run: Start, Gates and Finish");
  assert.equal(fit.needs, "");
  assert.equal(fit.fits, false);
});

test("what is a game mode is its own list, not the modes whose labels the site reads", () => {
  for (const id of ["foundation.ctf", "foundation.duel", "foundation.hold-base", "foundation.escort", "foundation.base-duel", "foundation.time-trial"]) {
    assert.equal(isGameMode(id), true, id);
  }
  assert.equal(readsLabels("foundation.base-duel"), false, "Base duel's spots are not read from the labels yet");
  assert.equal(readsLabels("foundation.time-trial"), false);
  for (const id of ["example.flag-run", "foundation.round-hud", "foundation.ctf-hud", "", null]) assert.equal(isGameMode(id), false, String(id));
  assert.deepEqual(modeChecklist(mapFields(BASE_DUEL), [], "foundation.base-duel"), [], "a game mode without a checklist");
});

test("a mode with no map-bound setting has an empty checklist", () => {
  assert.deepEqual(modeChecklist(fieldsOf(PLAIN), [], "example.flag-run"), []);
  assert.deepEqual(modeChecklist([], [], "foundation.ctf"), []);
  assert.deepEqual(modeChecklist(null, null, ""), []);
});

test("placed words: a path's points, a stage's stages, a point's tiles, a region's name", () => {
  assert.equal(placedWords({ type: "path" }, "1, 1; 2, 2; 3, 3"), "3 points");
  assert.equal(placedWords({ type: "path" }, "1, 1"), "1 point");
  assert.equal(placedWords({ type: "staged_regions" }, "Red; Blue"), "2 stages");
  assert.equal(placedWords({ type: "stops" }, "0, 1, 2"), "3 checkpoints");
  assert.equal(placedWords({ type: "stops" }, "0"), "1 checkpoint");
  assert.equal(placedWords({ type: "point" }, "10, 20"), "at 10, 20");
  assert.equal(placedWords({ type: "region" }, "North Base"), "North Base");
  assert.equal(placedWords({ type: "region" }, "  "), "");
});

/* ------------------------------------------------------------ the Add game mode list */

test("modesTheMapFits lists the modes the map already fits first, each with what it still needs", () => {
  const labels = fromRegions([
    region("North Base", { kind: "base", team: 0 }, rect(100, 100, 5, 5)),
    region("South Base", { kind: "base", team: 1 }, rect(100, 900, 5, 5)),
  ]);
  const fits = modesTheMapFits([CTF, DUEL, HOLD, ESCORT, STAFF], labels);
  assert.deepEqual(fits.map((f) => [f.entry.id, f.missing, f.needs]), [
    // Capture the flag and Hold the base have their bases, in the catalogue's own order; Duel still
    // needs its two spawns; Escort its route and both sides' spawns.
    ["foundation.ctf", 0, ""],
    ["foundation.hold-base", 0, ""],
    ["foundation.duel", 2, "needs First spawn, Second spawn"],
    ["foundation.escort", 3, "needs Route, Attacker spawns, Defender spawns"],
    // no game mode, and no [owner]: the catalogue says nothing, so it can't be added and goes last
    ["example.staff-only", Infinity, ""],
  ]);
  assert.deepEqual(fits.map((f) => f.fits), [true, true, false, false, false]);
  assert.deepEqual(fits[1].rows.map((r) => [r.key, r.ok, r.say]), [["Base", true, "Base: North Base, on the map"]]);
});

test("modesTheMapFits keeps the catalogue's order among modes the map fits the same", () => {
  const labels = [
    { kind: "route", points: [[10, 10], [20, 20]] },
    { kind: "spawn", team: 0, x: 5, y: 5, name: "Attacker start" },
    { kind: "area", name: "Defenders stage 1" },
    { kind: "base", name: "Middle" },
  ];
  const fits = modesTheMapFits([PLAIN, CTF, DUEL, HOLD, ESCORT], labels);
  assert.deepEqual(fits.map((f) => [f.entry.id, f.missing]), [
    // the game modes with nothing left to place, in the catalogue's own order; then the rest of
    // them, fewest first; then the bundle that is no game mode, though it has no spot to place
    ["foundation.hold-base", 0],
    ["foundation.escort", 0],
    ["foundation.duel", 1],
    ["foundation.ctf", 2],
    ["example.flag-run", 0],
  ]);
  assert.equal(fits[1].needs, "", "Escort's route and stages are on the map");
  assert.deepEqual(modesTheMapFits([PLAIN, BASE_DUEL], []).map((f) => [f.entry.id, f.missing]),
    [["foundation.base-duel", 2], ["example.flag-run", 0]], "Base duel is a game mode: ahead of a bundle with no map spot");
  assert.deepEqual(modesTheMapFits([], labels), []);
  assert.deepEqual(modesTheMapFits(null, []), []);
  assert.deepEqual(modesTheMapFits([null, { name: "no id" }], labels), [], "nothing to add");
});

test("modeFit says what a bundle's map still needs, and nothing for one the catalogue says nothing about", () => {
  const plain = modeFit(PLAIN, []);
  assert.deepEqual(plain.rows, []);
  assert.equal(plain.missing, 0, "no map-bound setting: the map has everything it needs");
  assert.equal(plain.needs, "");
  assert.equal(plain.fits, true);
  const staff = modeFit(STAFF, []);
  assert.equal(staff.missing, Infinity);
  assert.equal(staff.fits, false);
  assert.deepEqual(staff.rows, []);
  assert.equal(staff.entry, STAFF);
});

/* ------------------------------------------------------------ the part that draws */

/** The page's element and button makers, as my-arenas.js and zone-owner.js build them. */
function stub() {
  const doc = { createElement: (t) => new El(t, doc) };
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const button = (words, cls = "btn btn-secondary btn-sm") => { const b = el("button", cls, words); b.type = "button"; return b; };
  return { el, button };
}

test("a checklist is drawn ✓ and ● with its words, and Place it on each missing spot the mode needs", async () => {
  const { el, button } = stub();
  const host = el("div");
  const placed = [];
  const rows = [
    { key: "Route", label: "Route", type: "path", ok: true, say: "Route: 9 points, on the map", place: false },
    { key: "SpawnB", label: "Second spawn", type: "region", ok: false, say: "Second spawn: not on the map", place: true },
    { key: "BaseA", label: "Team A's base", type: "region", ok: false, say: "Team A's base: not on the map", place: false },
    { key: "Nope", label: "Nothing", type: "region", say: "" },
  ];
  const ul = showChecklist(host, rows, { el, button, place: (r) => placed.push(r.key) });
  assert.equal(host.children.length, 1, "the list, and nothing else");
  assert.equal(ul.className, "ab-need");
  assert.deepEqual(ul.children.map((li) => li.className), ["ab-ok", "ab-miss", "ab-miss"]);
  assert.equal(ul.children[0].children[0].className, "ok");
  assert.equal(ul.children[0].children[0]._text, "✓");
  assert.equal(ul.children[1].children[0].className, "miss");
  assert.equal(ul.children[1].children[0]._text, "●");
  assert.deepEqual(ul.children.map((li) => li.children[1]._text),
    ["Route: 9 points, on the map", "Second spawn: not on the map", "Team A's base: not on the map"],
    "the line's words, set as text");
  const place = ul.children[1].button("Place it");
  assert.ok(place, "the missing spot the mode needs carries Place it");
  assert.equal(place.getAttribute("aria-label"), "Place it: Second spawn");
  assert.equal(ul.children[2].button("Place it"), null, "a spot the mode does not need to run has none");
  await place.click();
  assert.deepEqual(placed, ["SpawnB"], "website#476 wires it to placing the spot on the map");
});

test("a checklist with no lines draws nothing", () => {
  const { el, button } = stub();
  const host = el("div");
  assert.equal(showChecklist(host, [], { el, button, place: () => {} }), null);
  assert.equal(showChecklist(host, null, { el, button }), null);
  assert.equal(showChecklist(host, [{ key: "x", say: "" }], { el, button }), null);
  assert.equal(host.children.length, 0);
});

test("a checklist drawn without a place hook has no buttons", () => {
  const { el, button } = stub();
  const host = el("div");
  const ul = showChecklist(host, [{ key: "Base", label: "Base", ok: false, say: "Base: not on the map", place: true }], { el, button });
  assert.equal(ul.children[0].button("Place it"), null, "nothing to wire it to yet");
  assert.equal(ul.children[0].children[1]._text, "Base: not on the map");
  assert.equal(host.textContent, "●Base: not on the map");
});
test("showChecklist: a spot on the map the mode's settings don't hold says the mode isn't using it, with Use it", async () => {
  const el = (t, c, x) => { const e = new El(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
  const button = (w) => el("button", "", w);
  const rows = [{ key: "BaseA", label: "Team A's base", ok: true, say: "Team A's base: Red base, on the map", use: "Red base" },
    { key: "BaseB", label: "Team B's base", ok: true, say: "Team B's base: set in this arena's settings" }];
  const used = [];
  const host = el("div");
  showChecklist(host, rows, { el, button, name: "Capture the flag", use: (r) => used.push(r.use) });
  assert.match(host.textContent, /Team A's base: Red base, on the map, but Capture the flag isn't using it/);
  const b = host.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Use it: Team A's base");
  await b.click();
  assert.deepEqual(used, ["Red base"]);
  const plain = el("div");
  showChecklist(plain, rows, { el, button, name: "Capture the flag" });
  assert.doesNotMatch(plain.textContent, /isn't using it/, "no Use it given: just on the map");
});
