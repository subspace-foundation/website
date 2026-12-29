// Unit tests for My zones' Features tab (static/zone-features.js). Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { page, router, tick } from "./dom.mjs";
import { mount } from "../../static/zones.js";
import {
  SETTING_TYPES, MAP_BOUND, defaultText, parseSetting, readForm, formLayout, clickText, mapHint,
  usesLines, packLine, unmetWords, stateWords, whereWords, isPublicArena, placeArgs, readEvents,
  streamOp, zoneProblem, problemLines, outcomeWords, installMessage, STAGES, rangeWords, settingsSummary,
} from "../../static/zone-features.js";

const ok = (s, text, ctx) => {
  const r = parseSetting(s, text, ctx);
  assert.equal(r.error, null, `${s.type} ${JSON.stringify(text)}: ${r.error}`);
  return r.value;
};
const no = (s, text, ctx, says) => {
  const r = parseSetting(s, text, ctx);
  assert.notEqual(r.error, null, `${s.type} ${JSON.stringify(text)} should be refused`);
  if (says) assert.match(r.error, says);
};

/* ------------------------------------------------------------ every setting type */

test("every setting type of the spec is known, and the map-bound ones are marked", () => {
  assert.deepEqual([...SETTING_TYPES].sort(), ["bool", "choice", "freq", "int", "number", "path", "point", "region", "regions", "staged_regions", "stops", "text"]);
  assert.deepEqual([...MAP_BOUND].sort(), ["path", "point", "region", "regions", "staged_regions", "stops"]);
  for (const t of MAP_BOUND) assert.ok(mapHint({ type: t }), `a map hint for ${t}`);
});

test("int: whole numbers within min and max (or the 32-bit range), with the unit in the message", () => {
  const s = { type: "int", min: 60, max: 3600, unit: "s" };
  assert.equal(ok(s, " 300 "), 300);
  assert.equal(ok(s, "60"), 60);
  no(s, "59", {}, /At least 60 s\./);
  no(s, "3601", {}, /At most 3600 s\./);
  no(s, "2.5", {}, /whole number/);
  no(s, "", {}, /whole number/);
  assert.equal(ok({ type: "int" }, "-2147483648"), -2147483648);
  no({ type: "int" }, "2147483648", {}, /At most 2147483647/);
});

test("number: decimals, within ±1000000000 by default", () => {
  assert.equal(ok({ type: "number" }, "-2.75"), -2.75);
  assert.equal(ok({ type: "number", min: 0, max: 1 }, "1"), 1);
  no({ type: "number", min: 0, max: 1 }, "1.5", {}, /At most 1\./);
  no({ type: "number" }, "1e3", {}, /A number/);
  no({ type: "number" }, ".5");
  no({ type: "number" }, "1000000001", {}, /At most 1000000000/);
});

test("bool: the words the zone reads, any case", () => {
  for (const t of ["1", "yes", "TRUE", "On"]) assert.equal(ok({ type: "bool" }, t), true);
  for (const t of ["0", "no", "False", "OFF"]) assert.equal(ok({ type: "bool" }, t), false);
  no({ type: "bool" }, "maybe", {}, /Yes or no/);
});

test("choice: one of the choices, any case, given back as the manifest spells it", () => {
  const s = { type: "choice", choices: ["Tag", "Race"] };
  assert.equal(ok(s, "race"), "Race");
  no(s, "relay", {}, /One of: Tag, Race\./);
});

test("text: at most max bytes of UTF-8 (64 by default)", () => {
  assert.equal(ok({ type: "text", max: 4 }, "abcd"), "abcd");
  no({ type: "text", max: 4 }, "åbcd", {}, /At most 4 bytes; this is 5/);
  assert.equal(ok({ type: "text" }, "x".repeat(64)).length, 64);
  no({ type: "text" }, "x".repeat(65));
});

test("freq: 0 to 9999", () => {
  assert.equal(ok({ type: "freq" }, "9999"), 9999);
  no({ type: "freq" }, "10000", {}, /0 to 9999/);
  no({ type: "freq" }, "-1");
});

test("region and regions: names on the map, none twice, counted within min and max", () => {
  const regions = new Set(["Base", "Spawn", "Gate"]);
  assert.equal(ok({ type: "region" }, "Base", { regions }), "Base");
  no({ type: "region" }, "Moon", { regions }, /no region “Moon”/);
  assert.equal(ok({ type: "region" }, "Moon"), "Moon", "with no map known, the zone checks the name");
  assert.deepEqual(ok({ type: "regions" }, "Base, Gate", { regions }), ["Base", "Gate"]);
  no({ type: "regions" }, "Base, Base", { regions }, /twice/);
  no({ type: "regions" }, "", { regions }, /at least one/);
  no({ type: "regions", min: 2 }, "Base", { regions }, /at least 2/);
  no({ type: "regions", max: 1 }, "Base, Gate", { regions }, /At most 1 region\./);
  no({ type: "regions" }, "Base,,Gate", { regions }, /separated by commas/);
});

test("staged_regions: stages split by ';', each one to eight names", () => {
  const regions = new Set(["A", "B", "C"]);
  assert.deepEqual(ok({ type: "staged_regions" }, "A, B; C", { regions }), [["A", "B"], ["C"]]);
  no({ type: "staged_regions" }, "A; A, A", { regions }, /Stage 2: .*twice/);
  no({ type: "staged_regions" }, "A; D", { regions }, /Stage 2: The map has no region “D”/);
  no({ type: "staged_regions", max: 1 }, "A; B", { regions }, /At most 1 stage/);
  no({ type: "staged_regions" }, "A, B, C, A1, A2, A3, A4, A5, A6", {}, /At most 8 regions/);
});

test("point and path: tiles 0 to 1023; a path has 2 to 64 points by default", () => {
  assert.deepEqual(ok({ type: "point" }, "512 , 7"), [512, 7]);
  no({ type: "point" }, "1024, 0", {}, /0 to 1023/);
  no({ type: "point" }, "5", {}, /A tile/);
  assert.deepEqual(ok({ type: "path" }, "1, 2; 3, 4"), [[1, 2], [3, 4]]);
  no({ type: "path" }, "1, 2", {}, /At least 2 points/);
  no({ type: "path", max: 2 }, "1, 2; 3, 4; 5, 6", {}, /At most 2 points/);
  no({ type: "path" }, "1, 2; x", {}, /separated by semicolons/);
});

test("stops: increasing point numbers of its path", () => {
  const s = { type: "stops", path: "Route", max: 2 };
  const values = { Route: [[1, 1], [2, 2], [3, 3]] };
  assert.deepEqual(ok(s, "0, 2", { values }), [0, 2]);
  assert.deepEqual(ok(s, "", { values }), [], "no stops is allowed by default");
  no(s, "2, 1", { values }, /increasing/);
  no(s, "0, 3", { values }, /points 0 to 2/);
  no(s, "0, 1, 2", { values }, /At most 2 stops/);
  no(s, "1", { values: {} }, /path first/);
  no({ ...s, min: 1 }, "", { values }, /At least 1 stop/);
});

test("an unknown type is left to the zone", () => {
  no({ type: "colour" }, "red", {}, /zone checks it/);
});

test("defaults in their text form, for every type", () => {
  const d = (type, def) => defaultText({ type, default: def });
  assert.equal(d("int", 300), "300");
  assert.equal(d("number", 2.5), "2.5");
  assert.equal(d("bool", true), "yes");
  assert.equal(d("bool", false), "no");
  assert.equal(d("choice", "Tag"), "Tag");
  assert.equal(d("text", "hi"), "hi");
  assert.equal(d("freq", 0), "0");
  assert.equal(d("region", "Base"), "Base");
  assert.equal(d("regions", ["A", "B"]), "A, B");
  assert.equal(d("staged_regions", [["A", "B"], ["C"]]), "A, B; C");
  assert.equal(d("point", [5, 6]), "5, 6");
  assert.equal(d("path", [[1, 2], [3, 4]]), "1, 2; 3, 4");
  assert.equal(d("stops", [0, 2]), "0, 2");
  assert.equal(defaultText({ type: "path" }), "", "a map-bound setting may have none");
  // Each default's text reads back as the default.
  for (const [type, def] of [["int", 3], ["bool", true], ["regions", ["A"]], ["staged_regions", [["A"]]], ["point", [1, 2]], ["path", [[1, 2], [3, 4]]]]) {
    assert.deepEqual(parseSetting({ type }, defaultText({ type, default: def })).value, def, type);
  }
});

/* ------------------------------------------------------------ the form */

const SCHEMA = [
  { key: "RoundSecs", type: "int", label: "Round length", unit: "s", min: 60, max: 3600, default: 300, group: "Rounds" },
  { key: "Mode", type: "choice", label: "Mode", choices: ["Tag", "Race"], default: "Tag", group: "Rounds" },
  { key: "Laps", type: "int", label: "Laps", min: 1, max: 9, default: 3, group: "Rounds", show_if: { key: "Mode", equals: "Race" } },
  { key: "LapBonus", type: "int", label: "Lap bonus", default: 10, group: "Rounds", show_if: { key: "Laps", equals: 3 } },
  { key: "Route", type: "path", label: "Runner route", group: "Map", help: "Where the runner goes." },
  { key: "Stops", type: "stops", label: "Stops", path: "Route", group: "Map" },
  { key: "Debug", type: "bool", label: "Debug log", default: false, advanced: true, group: "Rounds" },
];

test("the form: defaults are not sent, changes are, and an empty field means the default", () => {
  const f = readForm(SCHEMA, { RoundSecs: "", Mode: "tag", Route: "1, 1; 9, 9", Stops: "1" });
  assert.deepEqual(f.errors, {});
  assert.deepEqual(f.send, { Mode: "tag", Route: "1, 1; 9, 9", Stops: "1" });
  assert.equal(f.values.RoundSecs, 300);
  assert.deepEqual(f.values.Stops, [1], "stops are read after their path");
  const g = readForm(SCHEMA, { RoundSecs: "300", Mode: "Tag" });
  assert.deepEqual(g.send, {}, "a value equal to its default text is not sent");
  assert.match(g.errors.Route, /no default/, "a map-bound setting without a default needs a value");
});

test("the form: show_if hides a setting while its condition is false, and a chain of them", () => {
  const tag = readForm(SCHEMA, { Route: "1, 1; 2, 2", Laps: "99" });
  assert.equal(tag.shown.has("Laps"), false);
  assert.equal(tag.shown.has("LapBonus"), false, "its controlling setting is hidden");
  assert.equal(tag.errors.Laps, undefined, "a hidden setting's value is not checked");
  assert.equal(tag.send.Laps, undefined, "and not sent: it keeps its default");
  const race = readForm(SCHEMA, { Mode: "Race", Route: "1, 1; 2, 2" });
  assert.ok(race.shown.has("Laps"));
  assert.ok(race.shown.has("LapBonus"), "Laps is 3 by default");
  assert.equal(readForm(SCHEMA, { Mode: "Race", Laps: "4", Route: "1, 1; 2, 2" }).shown.has("LapBonus"), false);
  assert.match(readForm(SCHEMA, { Mode: "Race", Laps: "99", Route: "1, 1; 2, 2" }).errors.Laps, /At most 9/);
});

test("the form: a map-bound default that the map does not have is said", () => {
  const s = [{ key: "Home", type: "region", label: "Home", default: "Base" }];
  assert.match(readForm(s, {}, new Set(["Spawn"])).errors.Home, /default does not fit here: The map has no region “Base”/);
  assert.deepEqual(readForm(s, {}, new Set(["Base"])).errors, {});
});

test("a hidden setting that needs a value still needs one; other hidden errors are dropped", () => {
  const schema = [
    { key: "Mode", type: "choice", choices: ["Tag", "Race"], default: "Tag" },
    { key: "Finish", type: "region", show_if: { key: "Mode", equals: "Race" } },
    { key: "Laps", type: "int", default: 3, max: 9, show_if: { key: "Mode", equals: "Race" } },
  ];
  const f = readForm(schema, { Laps: "99" });
  assert.equal(f.shown.has("Finish"), false);
  assert.match(f.errors.Finish, /Needs a value/, "the zone reads it whether shown or not");
  assert.equal(f.errors.Laps, undefined, "a bad value in a hidden setting is not sent, so it is not an error");
  assert.deepEqual(readForm(schema, { Finish: "Gate" }, new Set(["Gate"])).errors, {});
});

test("what an install changes, by label, with units, paths summarised", () => {
  const f = readForm(SCHEMA, { RoundSecs: "240", Mode: "Race", Route: "1, 1; 2, 2; 3, 3", Stops: "0, 2", Debug: "yes" });
  assert.deepEqual(settingsSummary(SCHEMA, f.send, f.values), [
    "Round length: 240 s", "Mode: Race", "Runner route: 3 points", "Stops: 2 stops", "Debug log: On",
  ]);
  const more = [
    { key: "T", type: "freq", label: "Team" }, { key: "R", type: "regions", label: "Bases" },
    { key: "S", type: "staged_regions", label: "Waves" }, { key: "P", type: "point", label: "Spot" },
    { key: "X", type: "text", label: "Banner" },
  ];
  const g = readForm(more, { T: "3", R: "A, B", S: "A; B", P: "4, 5", X: "Go" });
  assert.deepEqual(settingsSummary(more, g.send, g.values), ["Team: team 3", "Bases: A, B", "Waves: 2 stages", "Spot: tile 4, 5", "Banner: Go"]);
  assert.deepEqual(settingsSummary(SCHEMA, {}, {}), []);
});

test("the form's layout: groups in order, advanced settings folded apart", () => {
  const l = formLayout(SCHEMA);
  assert.deepEqual(l.map((g) => g.group), ["Rounds", "Map"]);
  assert.deepEqual(l[0].basic.map((s) => s.key), ["RoundSecs", "Mode", "Laps", "LapBonus"]);
  assert.deepEqual(l[0].advanced.map((s) => s.key), ["Debug"]);
  assert.deepEqual(formLayout([{ key: "x", type: "int" }]).map((g) => g.group), [""]);
});

test("clicks on the map change map-bound fields", () => {
  const regionAt = (x) => (x < 100 ? "West" : x < 200 ? "East" : "");
  assert.equal(clickText({ type: "point" }, "1, 1", 40, 50), "40, 50");
  assert.equal(clickText({ type: "path" }, "", 1, 2), "1, 2");
  assert.equal(clickText({ type: "path" }, "1, 2", 3, 4), "1, 2; 3, 4");
  const values = { Route: [[10, 10], [50, 50], [90, 90]] };
  assert.equal(clickText({ type: "stops", path: "Route" }, "", 52, 49, { values }), "1");
  assert.equal(clickText({ type: "stops", path: "Route" }, "0, 1", 51, 51, { values }), "0", "a second click undoes it");
  assert.equal(clickText({ type: "stops", path: "Route" }, "2", 11, 9, { values }), "0, 2", "kept in order");
  assert.equal(clickText({ type: "stops", path: "Route" }, "2", 500, 500, { values }), "2", "far from every point");
  assert.equal(clickText({ type: "region" }, "", 50, 0, { regionAt }), "West");
  assert.equal(clickText({ type: "regions" }, "West", 150, 0, { regionAt }), "West, East");
  assert.equal(clickText({ type: "regions" }, "West, East", 50, 0, { regionAt }), "East");
  assert.equal(clickText({ type: "regions" }, "West", 500, 0, { regionAt }), "West", "no region there");
  assert.equal(clickText({ type: "staged_regions" }, "West; ", 150, 0, { regionAt }), "West; East");
});

/* ------------------------------------------------------------ in words */

test("what a bundle may do, in the Hub's words", () => {
  assert.deepEqual(usesLines({ ledger: { earn_per_player_hour: 1500, spend_per_player_hour: 0, items: ["badge"], items_per_player_hour: 1 }, store: "module", scope: ["arena"] }), [
    "Can pay each player up to 1,500 an hour from the zone’s ledger.",
    "Never takes anything from players’ balances.",
    "Can give or take the items badge, at most 1 item per player an hour.",
    "Keeps its own saved data in the zone.",
    "In the arenas you choose.",
  ]);
  assert.deepEqual(usesLines(undefined), [
    "Never touches players’ balances or items in the zone’s ledger.",
    "Keeps no saved data.",
    "In the whole zone, or in the arenas you choose.",
  ]);
  assert.match(packLine({ size: 2048, cosmetic: true }), /2 KB\. It is cosmetic/);
  assert.match(packLine({ size: 10, cosmetic: false }), /part of how the bundle plays/);
  assert.match(packLine(null), /Nothing to download/);
});

test("version ranges in words", () => {
  assert.equal(rangeWords(">=0.7"), "0.7 or later");
  assert.equal(rangeWords(">=0.4, <1"), "0.4 or later, before 1");
  assert.equal(rangeWords(">1.0, <=2"), "later than 1.0, 2 or earlier");
  assert.equal(rangeWords("=1.2.0"), "1.2.0");
  assert.equal(rangeWords(""), "any version");
});

test("why a bundle cannot run, in plain words, for every kind of unmet condition", () => {
  assert.equal(unmetWords({ kind: "server_api", need: ">=0.7", have: "0.6.0" }), "Needs a newer zone server (0.7 or later; this zone runs 0.6.0).");
  assert.equal(unmetWords({ kind: "server_api", need: ">=0.4, <1", have: "1.2.0" }), "Needs another version of the zone server (0.4 or later, before 1; this zone runs 1.2.0).");
  assert.equal(unmetWords({ kind: "module_api", need: ">=0.5", have: null }), "Needs newer scripting support on the zone server (0.5 or later).");
  assert.match(unmetWords({ kind: "module_taken", name: "round_mode", have: "example.other" }), /already uses the name round_mode for its scripts \(example\.other\)/);
  assert.match(unmetWords({ kind: "module_changed", name: "b", have: "a" }), /removed and added again/);
  assert.equal(unmetWords({ kind: "capability", name: "ledger", need: ">=1", have: null }), "Needs the zone’s money and items system (this zone doesn’t have it).");
  assert.equal(unmetWords({ kind: "capability", name: "ledger", need: ">=2", have: "1" }), "Needs a newer version of the zone’s money and items system (2 or later; this zone has 1).");
  assert.match(unmetWords({ kind: "capability", name: "teams", need: ">=1", have: null }), /the zone part “teams”/);
  assert.equal(unmetWords({ kind: "feature", name: "example.teams", need: ">=0.1" }), "Needs the bundle example.teams added first (0.1 or later).");
  assert.match(unmetWords({ kind: "scope", need: "zone" }), /only run in the whole zone/);
  assert.match(unmetWords({ kind: "new_kind", name: "x", need: "y" }), /x y/);
  for (const k of ["server_api", "module_api", "capability", "feature"]) {
    assert.doesNotMatch(unmetWords({ kind: k, name: "ledger", need: ">=1", have: "0.9" }), />=|API/, `${k} says no operators or jargon`);
  }
});

test("installed: state per arena, where it runs, public arenas", () => {
  assert.deepEqual(stateWords({ arena: "duel", state: "running", error: null }), { kind: "ok", text: "Running" });
  assert.match(stateWords({ state: "stopped" }).text, /arena is not running/);
  assert.equal(stateWords({ state: "failed", error: "main.lua:3: boom" }).text, "Stopped with an error: main.lua:3: boom");
  assert.match(stateWords({ state: "failed", error: null }).text, /scripts are not running/);
  assert.equal(whereWords({ scope: "zone", arenas: [] }), "The whole zone");
  assert.equal(whereWords({ scope: "arena", arenas: ["a", "b"] }), "a, b");
  assert.ok(isPublicArena("0"));
  assert.ok(!isPublicArena("duel"));
});

test("where it runs: arguments, and Required only in arenas that are not public", () => {
  assert.deepEqual(placeArgs({ scope: "zone", arenas: ["x"], required: true }), { args: { scope: "zone" } });
  assert.deepEqual(placeArgs({ scope: "arena", arenas: new Set(["duel"]) }), { args: { scope: "arena", arenas: ["duel"] } });
  assert.deepEqual(placeArgs({ scope: "arena", arenas: ["duel"], required: true }), { args: { scope: "arena", arenas: ["duel"], pack_required: true } });
  assert.match(placeArgs({ scope: "arena", arenas: ["duel", "0"], required: true }).error, /public arena never requires/);
  assert.match(placeArgs({ scope: "arena", arenas: [] }).error, /at least one arena/);
  assert.match(placeArgs({ scope: "zone" }, ["arena"]).error, /Pick where/);
});

test("a zone's errors: the spec's members, the lines that explain them, and what was changed", () => {
  const e = { code: "zone_error", message: "bad", zone_code: "bad_settings", detail: { stage: "checking", rolled_back: false, settings: [{ arena: "duel", key: "Route", problem: "unbound" }, { arena: null, key: "Colour", problem: "unknown" }] } };
  const p = zoneProblem(e);
  assert.equal(p.code, "bad_settings");
  assert.deepEqual(problemLines(p), ["Route in duel needs a value that fits this arena’s map.", "Colour is not a setting of this bundle."]);
  assert.equal(outcomeWords(e), "Nothing in the zone was changed.");
  assert.match(outcomeWords({ zone_code: "start_failed", detail: { rolled_back: true } }), /undid what it had done: nothing in the zone was changed/);
  assert.match(outcomeWords({ zone_code: "rollback_failed", detail: { rolled_back: false } }), /could not undo/);
  assert.match(outcomeWords({ code: "zone_timeout" }), /may still finish/);
  // "Nothing changed" only when the zone said what it did; every other failure may still finish.
  const later = /^It may still finish; check the installed list in a minute\.$/;
  for (const code of ["zone_timeout", "zone_offline", "network", "stream_ended", "internal", "something_new"]) {
    assert.match(outcomeWords({ code }), later, code);
  }
  assert.match(outcomeWords({ code: "zone_error", zone_code: "start_failed", message: "x", detail: { omitted: true } }), later, "detail omitted");
  assert.match(outcomeWords({ code: "zone_error", zone_code: "start_failed", message: "x", detail: { stage: "starting" } }), later, "rolled_back unknown");
  assert.match(outcomeWords({ code: "zone_error", zone_code: "start_failed", message: "x" }), later, "no detail");
  assert.match(outcomeWords(undefined), later);
  assert.equal(outcomeWords({ zone_code: "bad_settings", detail: { rolled_back: false } }), "Nothing in the zone was changed.");
  assert.match(outcomeWords({ zone_code: "rollback_failed", detail: { rolled_back: true } }), /could not undo/);
  const zm = () => "zone words";
  for (const code of ["zone_timeout", "zone_offline", "network", "stream_ended"]) {
    const m = installMessage({ error: { code } }, zm);
    assert.match(m, /check the installed list before trying again/, code);
    assert.doesNotMatch(m, /try again in a/i, code);
  }
  assert.equal(installMessage({ error: { code: "zone_error" } }, zm), "zone words");
  assert.deepEqual(problemLines({ settings: [null, 3, { problem: "invalid" }, { key: "Mode", problem: "invalid" }] }), ["Mode is not a valid value."], "bad entries are skipped");
  assert.equal(zoneProblem({ code: "zone_offline" }), null, "the site's own errors are not the zone's");
  assert.deepEqual(problemLines(zoneProblem({ zone_code: "x", detail: { omitted: true } })), [], "an omitted detail adds nothing");
  assert.deepEqual(problemLines({ check: { code: "syntax", where: "server/main.lua", message: "does not compile" }, by: ["example.b"], arena: "duel" }),
    ["server/main.lua: does not compile", "Installed bundles need it: example.b.", "In the arena duel."]);
  assert.deepEqual(STAGES.map(([k]) => k), ["fetching", "checking", "installing", "starting"]);
});

test("server-sent events, split across chunks", () => {
  const a = readEvents('event: progress\ndata: {"stage":"fetching"}\n\nevent: prog');
  assert.deepEqual(a.events, [{ event: "progress", data: { stage: "fetching" } }]);
  const b = readEvents(`${a.rest}ress\ndata: {"stage":"checking"}\r\n\r\n: a comment\n\nevent: done\ndata: not json\n\n`);
  assert.deepEqual(b.events, [{ event: "progress", data: { stage: "checking" } }, { event: "done", data: null }]);
  assert.equal(b.rest, "");
});

/** A response whose body streams `chunks` (strings). */
function stream(chunks) {
  const enc = new TextEncoder();
  let i = 0;
  return {
    ok: true, status: 200,
    headers: { get: (h) => (h.toLowerCase() === "content-type" ? "text/event-stream" : null) },
    body: { getReader: () => ({ read: async () => (i < chunks.length ? { value: enc.encode(chunks[i++]), done: false } : { value: undefined, done: true }) }) },
  };
}

test("streamOp: stages as they come, then the result or the failure; a refusal before the stream is JSON", async () => {
  const seen = [];
  const r = await streamOp(async () => stream(['event: progress\ndata: {"stage":"fetching"}\n\n', 'event: progress\ndata: {"stage":"checking"}\n\nevent: done\ndata: {"ok":{"feature":{"id":"x"}}}\n\n']), "/p", {}, (s) => seen.push(s));
  assert.deepEqual(seen, ["fetching", "checking"]);
  assert.deepEqual(r, { ok: true, status: 200, data: { feature: { id: "x" } }, error: null });
  const f = await streamOp(async () => stream(['event: failed\ndata: {"error":{"code":"zone_error","zone_code":"unmet","message":"no"}}\n\n']), "/p", {});
  assert.equal(f.ok, false);
  assert.equal(f.data.error.zone_code, "unmet");
  const cut = await streamOp(async () => stream(['event: progress\ndata: {"stage":"fetching"}\n\n']), "/p", {});
  assert.equal(cut.error.code, "stream_ended");
  const refused = await streamOp(async () => ({ ok: false, status: 404, headers: { get: () => "application/json" }, json: async () => ({ error: { code: "not_official", message: "x" } }) }), "/p", {});
  assert.deepEqual(refused.error, { code: "not_official", message: "x" });
  const down = await streamOp(async () => { throw new Error("offline"); }, "/p", {});
  assert.equal(down.error.code, "network");
});

/* ------------------------------------------------------------ the tab */

const ZONE = { zone_id: "z0011223344556677", owner: true, online: true, software: "oss-server 0.6.0", ops: [], scopes: ["read", "features"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const LVL = Buffer.from([10, 0xa0, 0, 1]).toString("base64"); // one wall tile

const ENTRY = {
  id: "example.tag-run", version: "0.3.0", name: "Tag run", summary: "Tag the runner <b>now</b>.",
  uses: { ledger: null, store: "module", scope: ["zone", "arena"] },
  pack: { id: "example.tag-hud", version: "0.1.0", sha256: "a".repeat(64), cosmetic: false, size: 992 },
  settings: SCHEMA, installed: null, runnable: true, unmet: [], reason: null,
};
const BLOCKED = {
  id: "example.shop", version: "1.0.0", name: "Shop", summary: "Buy things.", uses: {}, pack: null, settings: [],
  installed: null, runnable: false, reason: "The zone does not have what it needs.",
  unmet: [{ kind: "capability", name: "ledger", need: ">=1", have: null }],
};
const INSTALLED = {
  id: "example.teams", version: "0.2.0", name: "Teams <i>", module: "teams", pack: null, scope: "arena", arenas: ["duel", "pub"],
  status: [{ arena: "duel", state: "failed", error: "<script>alert(1)</script>" }, { arena: "pub", state: "running", error: null }],
};

function features(over = {}) {
  const calls = [];
  const ops = {
    list_features: { features: [INSTALLED], blocked: false },
    list_arenas: { arenas: [{ name: "0", live: true, players: 1, map: { name: "pub.lvl", size: 4 } }, { name: "duel", live: true, players: 0, map: null }] },
    get_map: { map: { name: "pub.lvl", size: 4, sha256: "cd", data: LVL } },
    check_feature: { installable: true, problem: null },
    ...over.ops,
  };
  const base = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`GET /api/me/zones/${ZONE.zone_id}/catalogue`]: [200, "catalogueBody" in over ? over.catalogueBody : { features: over.catalogue || [ENTRY, BLOCKED], blocked: false, installed_known: true }],
    [`POST /api/me/zones/${ZONE.zone_id}/ops`]: [200, (b) => ({ ok: ops[b.op] })],
    [`GET /api/arenas?zone=${ZONE.zone_id}&limit=24`]: [200, { arenas: [
      { zone: { id: ZONE.zone_id, name: "Z" }, arena: "duel", owner: "nova", join: "https://play.example.org/w?arena=duel" },
      { zone: { id: ZONE.zone_id, name: "Z" }, arena: "0", owner: "staff", join: "https://play.example.org/w?arena=0" },
    ], next: null }],
  });
  const fetch = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ path, method: init.method, body, accept: init.headers.Accept });
    if (body && body.op === "install_feature") return stream(over.install || []);
    return base(path, init);
  };
  fetch.calls = calls;
  return fetch;
}

async function settle(n = 20) { for (let i = 0; i < n; i++) await tick(); }

async function openTab(fetch, extra = "") {
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: `#zone=${ZONE.zone_id}&tab=features${extra}` }, window: {} });
  await settle();
  return { doc, root, body: root.querySelector("#zone-body") };
}

test("the Bundles tab: installed bundles with each arena's state, and the catalogue with why not", async () => {
  const fetch = features();
  const { body } = await openTab(fetch);
  const text = body.textContent;
  assert.match(text, /Teams <i>/, "a bundle's name is text, never markup");
  assert.match(text, /Stopped with an error: <script>alert\(1\)<\/script>/, "a zone's error is text, never markup");
  assert.match(text, /pubRunning/);
  assert.match(text, /duel, pub/);
  assert.match(text, /Tag the runner <b>now<\/b>\./);
  assert.match(text, /Can run here/);
  assert.match(text, /The zone does not have what it needs\./, "bundles that cannot run are shown, with why");
  assert.match(text, /Needs the zone’s money and items system \(this zone doesn’t have it\)\./);
  const adds = body.querySelectorAll("button").filter((b) => b.textContent === "Add");
  assert.deepEqual(adds.map((b) => b.disabled), [false, true]);
  const tabs = body.querySelector(".mz-tabs");
  assert.equal(tabs.children[1].getAttribute("aria-current"), "page");
  const ops = fetch.calls.filter((c) => c.body).map((c) => c.body.op);
  assert.deepEqual(ops, ["zone_info", "list_features", "list_arenas", "list_zone_packs"]);
  assert.ok(fetch.calls.some((c) => c.path === `/api/me/zones/${ZONE.zone_id}/catalogue` && c.method === "GET"));
});

test("the Bundles tab: a blocked zone says so and offers no Add", async () => {
  const fetch = features({ ops: { list_features: { features: [], blocked: true } } });
  const { body } = await openTab(fetch);
  assert.match(body.textContent, /This zone is blocked/);
  assert.match(body.textContent, /No bundles installed\./);
  assert.ok(body.querySelectorAll("button").filter((b) => b.textContent === "Add").every((b) => b.disabled));
});

/** Walks the Add flow to the Install step; answers the body and the fetch. */
async function toInstall(fetch) {
  const t = await openTab(fetch);
  const { body } = t;
  await body.querySelectorAll("button").find((b) => b.textContent === "Add").click();
  await settle();
  assert.match(body.textContent, /What it may do/);
  assert.match(body.textContent, /Keeps its own saved data in the zone\./);
  assert.match(body.textContent, /A pack, 992 bytes\. It is part of how the bundle plays\./);
  await body.button("Next").click();
  await settle();

  // Step 2: a field per setting, made from the schema.
  for (const k of ["RoundSecs", "Mode", "Laps", "LapBonus", "Route", "Stops", "Debug"]) assert.ok(body.querySelector(`#fx-set-${k}`), k);
  assert.equal(body.querySelector("#fx-set-Mode").tagName, "SELECT");
  assert.equal(body.querySelector("#fx-set-Debug").type, "checkbox");
  assert.ok(body.querySelector(".fx-advanced").querySelector("#fx-set-Debug"), "advanced settings are folded away");
  assert.equal(body.querySelector("#fx-set-RoundSecs").getAttribute("placeholder"), "300");
  const row = (k) => body.querySelectorAll(".fx-field").find((r) => r.querySelector(`#fx-set-${k}`));
  assert.equal(row("Laps").hidden, true, "shown only when Mode is Race");
  assert.match(body.textContent, /Where the runner goes\. Click the map to add points, in order\./);
  assert.match(body.textContent, /Region names are checked against the map of 0\./);

  const secs = body.querySelector("#fx-set-RoundSecs");
  await secs.type_("5");
  assert.equal(row("RoundSecs").querySelector(".fieldmsg").textContent, "At least 60 s.");
  assert.equal(secs.getAttribute("aria-invalid"), "true");
  await body.button("Next").click();
  assert.match(body.textContent, /Fix 2 settings marked above first\./, "the bad number and the route with no default");
  await secs.type_("120");
  const mode = body.querySelector("#fx-set-Mode");
  mode.value = "Race";
  await mode.fire("change");
  assert.equal(row("Laps").hidden, false);
  await body.querySelector("#fx-set-Route").type_("10, 10; 20, 20");
  await body.querySelector("#fx-set-Stops").type_("1");
  assert.equal(row("Stops").querySelector(".fieldmsg").textContent, "");
  await body.button("Next").click();
  await settle();

  // Step 3: where.
  assert.match(body.textContent, /Where it runs/);
  const scope = body.querySelectorAll("input").find((i) => i.name === "fx-scope" && i.value === "arena");
  await scope.fire("change");
  const required = body.querySelector(".fx-required").querySelector("input");
  const tickArena = async (name) => {
    const box = body.querySelectorAll("input").find((i) => i.type === "checkbox" && i.value === name);
    box.checked = !box.checked;
    await box.fire("change");
  };
  await tickArena("0");
  assert.equal(required.disabled, true, "a public arena never requires the pack");
  assert.match(body.textContent, /The arena 0 is public/);
  await tickArena("0");
  await tickArena("duel");
  assert.equal(required.disabled, false);
  assert.match(body.textContent, /classic clients, which cannot load packs, then cannot enter/);
  required.checked = true;
  await required.fire("change");
  await body.button("Next").click();
  await settle();
  return t;
}

const ARGS = {
  id: "example.tag-run", version: "0.3.0",
  settings: { RoundSecs: "120", Mode: "Race", Route: "10, 10; 20, 20", Stops: "1" },
  scope: "arena", arenas: ["duel"], pack_required: true,
};

test("Add: what it does, a settings form checked as you type, where, the zone's check, then install with progress", async () => {
  const fetch = features({
    install: [
      'event: progress\ndata: {"stage":"fetching"}\n\n',
      'event: progress\ndata: {"stage":"checking"}\n\nevent: progress\ndata: {"stage":"installing"}\n\n',
      'event: progress\ndata: {"stage":"starting"}\n\nevent: done\ndata: {"ok":{"feature":{"id":"example.tag-run","scope":"arena","arenas":["duel"]}}}\n\n',
    ],
  });
  const { body } = await toInstall(fetch);
  const check = fetch.calls.find((c) => c.body && c.body.op === "check_feature");
  assert.deepEqual(check.body.args, ARGS, "the zone's check runs with what Install will send");
  assert.match(body.textContent, /The zone checked it: it can be installed\./);
  assert.match(body.textContent, /Round length: 120 sMode: RaceRunner route: 2 pointsStops: 1 stop/, "labels and units, paths summarised");
  assert.doesNotMatch(body.textContent, /RoundSecs/);
  assert.match(body.textContent, /Required to enter/);
  const install = body.button("Install");
  assert.equal(install.disabled, false);
  let during = null;
  const clicked = install.click();
  during = body.querySelector(".fx-acts").hidden; // the handler has run up to its first wait
  await clicked;
  await settle();
  assert.equal(during, true, "nothing to press while the zone installs");
  assert.ok(body.button("Done"), "Done after success");
  assert.equal(body.button("Check again"), null);
  const sent = fetch.calls.find((c) => c.body && c.body.op === "install_feature");
  assert.deepEqual(sent.body.args, ARGS);
  assert.equal(sent.accept, "text/event-stream");
  const rows = body.querySelector(".fx-progress").children;
  assert.deepEqual(rows.map((d) => d.className), Array(4).fill("check check-ok"));
  assert.match(body.textContent, /Tag run is installed\./);
  assert.match(body.textContent, /It runs in: duel\./);
  // where it runs now (#114): Edit, Play in its arena from the directory, the zone's arenas
  const where = body.querySelector(".fx-where");
  assert.equal(where.link("Edit Tag run").href, `#zone=${ZONE.zone_id}&tab=features&manage=example.tag-run`);
  assert.equal(where.link("Play duel").href, "https://play.example.org/w?arena=duel");
  assert.equal(where.link("Play 0"), null, "only the arenas it runs in");
  assert.equal(where.link("The zone's arenas").href, `/arenas/?zone=${ZONE.zone_id}`);
  assert.equal(fetch.calls.filter((c) => c.body && c.body.op === "list_features").length, 2, "the installed list is read again");
  assert.equal(fetch.calls.filter((c) => c.path.endsWith("/catalogue")).length, 2, "and the catalogue, so it says what is installed now");
});

test("Add: a failed install shows the stage, the zone's message and that nothing was changed", async () => {
  const fetch = features({
    install: [
      'event: progress\ndata: {"stage":"fetching"}\n\nevent: progress\ndata: {"stage":"checking"}\n\nevent: progress\ndata: {"stage":"installing"}\n\nevent: progress\ndata: {"stage":"starting"}\n\n',
      'event: failed\ndata: {"error":{"code":"zone_error","message":"main.lua:3: <boom>","zone_code":"start_failed","detail":{"stage":"starting","rolled_back":true,"arena":"duel"}}}\n\n',
    ],
  });
  const { body } = await toInstall(fetch);
  await body.button("Install").click();
  await settle();
  const rows = body.querySelector(".fx-progress").children;
  assert.deepEqual(rows.map((d) => d.className), ["check check-ok", "check check-ok", "check check-ok", "check check-err"]);
  const text = body.textContent;
  assert.match(text, /Stopped at “Start the bundle”: The zone said: main\.lua:3: <boom>/);
  assert.match(text, /In the arena duel\./);
  assert.match(text, /The zone undid what it had done: nothing in the zone was changed\./);
  assert.equal(body.button("Back").disabled, false);
});

test("Add: when the zone's check refuses, Install stays off and the problems are listed", async () => {
  const fetch = features({ ops: { check_feature: { installable: false, problem: { code: "bad_settings", message: "Settings are not valid.", stage: "checking", rolled_back: false, settings: [{ arena: "duel", key: "Route", problem: "invalid" }] } } } });
  const { body } = await toInstall(fetch);
  assert.match(body.textContent, /The zone’s check stopped at “Check it works on this zone”: Settings are not valid\./);
  assert.match(body.textContent, /Route in duel is not a valid value\./);
  assert.match(body.textContent, /Nothing in the zone was changed\./);
  assert.equal(body.button("Install").disabled, true);
});

/* ------------------------------------------------------------ opened from a feature's page */

test("&add=<id> (Add to my zone on a bundle's page) opens that bundle's Add at once", async () => {
  const { body } = await openTab(features(), "&add=example.tag-run");
  assert.match(body.textContent, /Add Tag run/);
  assert.match(body.textContent, /What it may do/);
  assert.ok(body.button("Next"), "the Add's first step, the same as from the catalogue's Add button");
});

test("&add=<id> of a bundle that cannot run, or that the catalogue lacks, leaves the catalogue, which says why", async () => {
  for (const id of ["example.shop", "example.nothing"]) {
    const { body } = await openTab(features(), `&add=${id}`);
    assert.match(body.textContent, /Add a bundle/);
    assert.doesNotMatch(body.textContent, /What it may do/);
    assert.match(body.textContent, /The zone does not have what it needs\./);
  }
});

test("&add=<id> in a blocked zone opens nothing", async () => {
  const { body } = await openTab(features({ ops: { list_features: { features: [], blocked: true } } }), "&add=example.tag-run");
  assert.match(body.textContent, /This zone is blocked/);
  assert.doesNotMatch(body.textContent, /What it may do/);
});

test("&update=<id> opens the Update of an installed bundle the catalogue has newer", async () => {
  const newer = { ...ENTRY, id: "example.teams", name: "Teams", version: "0.3.0", installed: "0.2.0", settings: [], migrate: {}, changelog: "", versions: {} };
  const { body } = await openTab(features({ catalogue: [newer] }), "&update=example.teams");
  assert.match(body.textContent, /Update Teams <i> to 0\.3\.0/);
  const same = { ...newer, version: "0.2.0" };
  const t2 = await openTab(features({ catalogue: [same] }), "&update=example.teams");
  assert.doesNotMatch(t2.body.textContent, /Update Teams <i> to/, "nothing newer: nothing opens");
});

test("a catalogue answer without a body says it could not be read, and &add= opens nothing", async () => {
  const { body } = await openTab(features({ catalogueBody: null }), "&add=example.tag-run");
  assert.match(body.textContent, /The catalogue could not be read\./);
  assert.doesNotMatch(body.textContent, /What it may do/);
  assert.match(body.textContent, /Teams <i>/, "the installed list still shows");
});

/* ------------------------------------------------------------ the Look editor for staff (website#208) */

const HUD_LOOK = {
  variants: [
    { set: "banner", id: "classic", name: "Classic", description: null, dir: "b/classic", preview: null },
    { set: "banner", id: "neon", name: "Neon", description: null, dir: "b/neon", preview: null },
  ],
  settings: [
    { key: "banner", type: "variant", name: "Banner style", group: "Banners", help: null, player: false, per_team: null, from: "banner", default: "classic", show_if: null },
    { key: "accent", type: "color", name: "Accent", group: "Colours", help: null, player: false, per_team: null, palette: null, default: "#46E0EE", show_if: null },
  ],
};
const HUD_ENTRY = { ...ENTRY, id: "example.ctf-hud", version: "2.0.0", name: "CTF HUD", settings: [], look: HUD_LOOK, owner: null };
const HUD_INSTALLED = {
  id: "example.ctf-hud", version: "2.0.0", name: "CTF HUD", module: null, pack: null, scope: "arena", arenas: ["duel", "pub"],
  settings: { zone: { "look.accent": "#112233" }, duel: { "look.banner": "neon" } },
  status: [{ arena: "duel", state: "running", error: null }, { arena: "pub", state: "running", error: null }],
};

test("staff open a bundle's Look per arena, the zone previews the change, and Apply writes it", async () => {
  const fetch = features({ catalogue: [HUD_ENTRY, ENTRY], ops: {
    list_features: { features: [INSTALLED, HUD_INSTALLED], blocked: false },
    configure_feature: { changes: [{ key: "look.accent", old: null, new: "#000000" }] },
  } });
  const { body } = await openTab(fetch);
  const lookB = body.querySelectorAll("button").filter((b) => b.textContent === "Look");
  assert.deepEqual(lookB.map((b) => b.getAttribute("aria-label")), ["Look of CTF HUD"], "only the bundle whose pack has a look");
  await lookB[0].click();
  await settle();
  const box = body.querySelector(".lk");
  assert.ok(box);
  assert.ok(body.querySelector("#fx-look-target"), "a target per arena it runs in");
  const row = (k) => box.all().find((e) => e.dataset.key === k);
  assert.equal(row("banner").all().find((e) => e.type === "radio" && e.checked).value, "neon", "duel's own");
  assert.equal(row("accent").all().find((e) => e.className.includes("lk-hex")).value, "#112233", "else the zone's");
  assert.ok(!box.all().some((e) => /lk-locked/.test(e.className)), "nothing locked for staff");
  await row("accent").all().find((e) => e.className.includes("lk-hex")).type_("#000000");
  await box.button("Save…").click();
  await settle();
  const cf = () => fetch.calls.filter((c) => c.body && c.body.op === "configure_feature").map((c) => c.body.args);
  assert.deepEqual(cf(), [{ id: "example.ctf-hud", target: "duel", settings: { "look.accent": "#000000" }, preview: true }]);
  assert.match(box.textContent, /The zone checked these and would take them/);
  assert.match(box.textContent, /Accent: #112233 \(the zone's value\) → #000000/);
  await box.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(cf()[1], { id: "example.ctf-hud", target: "duel", settings: { "look.accent": "#000000" } });
  assert.match(body.textContent, /Applied\. Players in the arena see the new look now\./);
});

test("staff: after Apply the Look reads the installed bundles again, and another arena shows the new values", async () => {
  const list = { features: [INSTALLED, HUD_INSTALLED], blocked: false };
  const fetch = features({ catalogue: [HUD_ENTRY, ENTRY], ops: {
    list_features: list,
    configure_feature: { changes: [{ key: "look.accent", old: null, new: "#000000" }] },
  } });
  const { body } = await openTab(fetch);
  await body.querySelectorAll("button").find((b) => b.textContent === "Look").click();
  await settle();
  const box = () => body.querySelector(".lk");
  const row = (k) => box().all().find((e) => e.dataset.key === k);
  const hex = () => row("accent").all().find((e) => e.className.includes("lk-hex"));
  const banner = () => row("banner").all().find((e) => e.type === "radio" && e.checked).value;
  const pick = async (t) => { const p = body.querySelector("#fx-look-target"); p.value = t; await p.fire("change"); await settle(); };
  const apply = async () => {
    await box().button("Save…").click();
    await settle();
    await box().querySelector(".lk-review").button("Apply").click();
    await settle();
  };
  const lists = () => fetch.calls.filter((c) => c.body && c.body.op === "list_features").length;
  // the zone's record after the write: a new zone value, and pub's own banner
  list.features = [INSTALLED, { ...HUD_INSTALLED, settings: { zone: { "look.accent": "#445566" }, pub: { "look.banner": "neon" } } }];
  const before = lists();
  await hex().type_("#000000");
  await apply();
  assert.equal(lists(), before + 1, "Apply reads the installed bundles again");
  await pick("pub");
  assert.equal(banner(), "neon", "pub's own value, as re-read");
  assert.equal(hex().value, "#445566", "the zone's value, as re-read");
  // a record with no settings at all: no values of its own, as the zone said
  list.features = [INSTALLED, { ...HUD_INSTALLED, settings: undefined }];
  await hex().type_("#000000");
  await apply();
  await pick("duel");
  assert.equal(banner(), "classic", "duel has none of its own now");
  assert.equal(hex().value, "#46E0EE", "nor a zone value: the pack's default");
});
