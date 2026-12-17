// The game mode wizard's coverage of the server's game-design settings (website#377,
// static/mode-coverage.js): every arena setting oss-server documents (its cfghelp list, kept pinned
// in data/oss-server-settings.tsv) is a wizard control or excluded with a reason. A newer list with
// a setting this doesn't place fails here, and so does an entry that names no setting.
// Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FAMILIES, familyOf } from "../../static/owner-settings.js";
import {
  MAPPED, EXCLUDED_KEYS, EXCLUDED_SECTIONS, parseSettings, isArenaSetting, knownPlace, coverageOf, coverageGaps,
} from "../../static/mode-coverage.js";

const LIST = parseSettings(readFileSync(new URL("../../data/oss-server-settings.tsv", import.meta.url), "utf8"));

test("the list is the server's: every row has its eight fields, and most are an arena's own", () => {
  assert.ok(LIST.length > 400, `${LIST.length} settings`);
  for (const r of LIST) assert.ok(r.section && r.key && r.place && r.help !== undefined, JSON.stringify(r));
  const arena = LIST.filter(isArenaSetting);
  assert.ok(arena.length > 400, `${arena.length} arena settings`);
  assert.ok(arena.some((r) => r.section === "Soccer" && r.key === "BallCount"));
  assert.ok(!arena.some((r) => r.section === "Billing"), "a zone's own settings are not an arena's");
});

test("website#377: every arena setting in the server's list is a wizard control or excluded with a reason", () => {
  const { unplaced, stale, places } = coverageGaps(LIST);
  assert.deepEqual(places, [], "a place the list didn't use before: say in static/mode-coverage.js whether it is an arena's");
  assert.deepEqual(unplaced, [], "place each in static/mode-coverage.js: MAPPED, EXCLUDED_KEYS or EXCLUDED_SECTIONS");
  assert.deepEqual(stale, [], "entries in static/mode-coverage.js that name no arena setting in the list");
  for (const r of LIST.filter(isArenaSetting)) {
    const c = coverageOf(r);
    const words = c.how === "control" ? c.where : c.why;
    assert.ok(typeof words === "string" && words.length >= 10, `${r.section}:${r.key} says why`);
  }
});

test("a zone's own settings (Global, a file) are left out as a class: none needs an entry", () => {
  for (const r of LIST.filter((r) => !isArenaSetting(r))) {
    assert.ok(!Object.hasOwn(MAPPED, `${r.section}:${r.key}`) && !Object.hasOwn(EXCLUDED_KEYS, `${r.section}:${r.key}`), `${r.section}:${r.key}`);
  }
  assert.equal(isArenaSetting({ place: "Global/Arena" }), true);
  assert.equal(isArenaSetting({ place: "Global" }), false);
  assert.equal(isArenaSetting({ place: "File: passwd.conf" }), false);
});

test("a place the list didn't use before fails, rather than counting as a zone's own setting", () => {
  for (const p of ["Arena", "Global", "Global/Arena", "File: passwd.conf"]) assert.equal(knownPlace(p), true, p);
  for (const p of ["arena", "Arena ", "Zone", "Zone/Arena", "File:", ""]) assert.equal(knownPlace(p), false, JSON.stringify(p));
  const row = { section: "Hockey", key: "PuckCount", place: "Zone", type: "", range: "", module: "", default: "", help: "" };
  assert.deepEqual(coverageGaps([...LIST, row]).places, ["Hockey:PuckCount (Zone)"]);
});

test("the check fails on a new setting nothing places, and on an entry that names nothing", () => {
  const row = (section, key, place = "Arena") => ({ section, key, place, type: "Integer", range: "", module: "", default: "", help: "" });
  const extra = [...LIST, row("Hockey", "PuckCount"), row("Billing", "Ignored", "Global")];
  assert.deepEqual(coverageGaps(extra).unplaced, ["Hockey:PuckCount"], "a new arena section; a Global one needs nothing");
  const fewer = LIST.filter((r) => r.section !== "Soccer" && !(r.section === "General" && r.key === "Map"));
  assert.deepEqual(coverageGaps(fewer).stale.sort(), ["General:Map", "[Soccer]"]);
});

test("a family a reason names is where All settings shows that setting (owner-settings.js familyOf)", () => {
  // [All] stands for every ship's own section: the editor shows those as Warbird:..., Javelin:...
  const shown = (r) => (r.section === "All" ? { ...r, section: "Warbird" } : r);
  const wrong = [];
  for (const r of LIST.filter(isArenaSetting)) {
    const c = coverageOf(r);
    const named = FAMILIES.filter((f) => c.how === "excluded" && new RegExp(`\\(${f}\\b|under ${f}\\b`).test(c.why));
    if (named.length && !named.includes(familyOf(shown(r)))) wrong.push(`${r.section}:${r.key} is in ${familyOf(shown(r))}, not ${named.join(" or ")}`);
  }
  assert.deepEqual(wrong, []);
});

test("a key's own reason comes before its section's", () => {
  const map = LIST.find((r) => r.section === "General" && r.key === "Map");
  assert.equal(coverageOf(map).why, EXCLUDED_KEYS["General:Map"]);
  const other = LIST.find((r) => r.section === "General" && r.key === "MaxPlaying");
  assert.equal(coverageOf(other).why, EXCLUDED_SECTIONS.General);
});

test("parseSettings reads tab-separated rows and skips a trailing newline", () => {
  assert.deepEqual(parseSettings("Flag\tFlagCount\tArena\tInteger\t0-256\t\t0\tHow many flags.\n"),
    [{ section: "Flag", key: "FlagCount", place: "Arena", type: "Integer", range: "0-256", module: "", default: "0", help: "How many flags." }]);
});
