// The game mode wizard's coverage of the server's game-design settings (website#377,
// static/mode-coverage.js): every arena setting oss-server documents (its cfghelp list) is a wizard
// control or excluded with a reason. A newer list with a setting this doesn't place fails here, and
// so does an entry that names no setting.
//
// The list is read from an oss-server checkout, never copied here (it is GPL-2.0-or-later): the
// folder OSS_SERVER_DIR names, else ../oss-server beside this repository. CI checks out oss-server's
// main there. Without one, the tests that need the list skip, saying so; under CI they fail instead.
// Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FAMILIES, familyOf } from "../../static/owner-settings.js";
import {
  MAPPED, EXCLUDED_KEYS, EXCLUDED_SECTIONS, parseSettings, isArenaSetting, knownPlace, coverageOf, coverageGaps,
} from "../../static/mode-coverage.js";
import { CLASSIC_MODES, classicSettings } from "../../static/classic-modes.js";

/** Where oss-server keeps the list, in its repository. */
const SETTINGS_TSV = "crates/oss-server/src/modules/cfghelp/settings.tsv";
const SERVER = process.env.OSS_SERVER_DIR || fileURLToPath(new URL("../../../oss-server", import.meta.url));
const FILE = join(SERVER, SETTINGS_TSV);
const HAVE = existsSync(FILE);
const SKIP = HAVE ? false : `no oss-server checkout with ${SETTINGS_TSV} at ${SERVER}: clone subspace-foundation/oss-server there, or set OSS_SERVER_DIR`;
const LIST = HAVE ? parseSettings(readFileSync(FILE, "utf8")) : [];
/** A test that needs the server's list: skipped without a checkout, except under CI. */
const listTest = (name, fn) => test(name, { skip: process.env.CI ? false : SKIP }, fn);

test("the server's list is read from an oss-server checkout (never skipped under CI)", { skip: process.env.CI ? false : SKIP }, () => {
  assert.ok(HAVE, SKIP || "");
});

listTest("the list is the server's: every row has its eight fields, and most are an arena's own", () => {
  assert.ok(LIST.length > 400, `${LIST.length} settings`);
  for (const r of LIST) assert.ok(r.section && r.key && r.place && r.help !== undefined, JSON.stringify(r));
  const arena = LIST.filter(isArenaSetting);
  assert.ok(arena.length > 400, `${arena.length} arena settings`);
  assert.ok(arena.some((r) => r.section === "Soccer" && r.key === "BallCount"));
  assert.ok(!arena.some((r) => r.section === "Billing"), "a zone's own settings are not an arena's");
});

/** What oss-server's list says of each setting `ids` names ("Section:Key"): its module and help, so
    a failure says what a new setting is without opening the server's repository. */
function described(ids) {
  return ids.map((id) => {
    const r = LIST.find((x) => `${x.section}:${x.key}` === id);
    return r ? `  ${id} [${r.place}${r.module ? `, module ${r.module}` : ""}]: ${r.help || "(no help text)"}` : `  ${id}`;
  }).join("\n");
}

listTest("website#377: every arena setting in the server's list is a wizard control or excluded with a reason", () => {
  const { unplaced, stale, places } = coverageGaps(LIST);
  assert.deepEqual(places, [], "a place the list didn't use before: say in static/mode-coverage.js whether it is an arena's");
  assert.deepEqual(unplaced, [], `oss-server's settings list (${FILE}) has ${unplaced.length === 1 ? "an arena setting" : `${unplaced.length} arena settings`} this site doesn't place:\n${described(unplaced)}\nPlace each in static/mode-coverage.js: MAPPED (a wizard control), EXCLUDED_KEYS or EXCLUDED_SECTIONS (left out, with the reason; name the oss-server PR that added it).`);
  assert.deepEqual(stale, [], "entries in static/mode-coverage.js that name no arena setting in the list");
  for (const r of LIST.filter(isArenaSetting)) {
    const c = coverageOf(r);
    const words = c.how === "control" ? c.where : c.why;
    assert.ok(typeof words === "string" && words.length >= 10, `${r.section}:${r.key} says why`);
  }
});

listTest("a zone's own settings (Global, a file) are left out as a class: none needs an entry", () => {
  for (const r of LIST.filter((r) => !isArenaSetting(r))) {
    assert.ok(!Object.hasOwn(MAPPED, `${r.section}:${r.key}`) && !Object.hasOwn(EXCLUDED_KEYS, `${r.section}:${r.key}`), `${r.section}:${r.key}`);
  }
  assert.equal(isArenaSetting({ place: "Global/Arena" }), true);
  assert.equal(isArenaSetting({ place: "Global" }), false);
  assert.equal(isArenaSetting({ place: "File: passwd.conf" }), false);
});

listTest("a place the list didn't use before fails, rather than counting as a zone's own setting", () => {
  for (const p of ["Arena", "Global", "Global/Arena", "File: passwd.conf"]) assert.equal(knownPlace(p), true, p);
  for (const p of ["arena", "Arena ", "Zone", "Zone/Arena", "File:", ""]) assert.equal(knownPlace(p), false, JSON.stringify(p));
  const row = { section: "Hockey", key: "PuckCount", place: "Zone", type: "", range: "", module: "", default: "", help: "" };
  assert.deepEqual(coverageGaps([...LIST, row]).places, ["Hockey:PuckCount (Zone)"]);
});

listTest("the check fails on a new setting nothing places, and on an entry that names nothing", () => {
  const row = (section, key, place = "Arena") => ({ section, key, place, type: "Integer", range: "", module: "", default: "", help: "" });
  const extra = [...LIST, row("Hockey", "PuckCount"), row("Billing", "Ignored", "Global")];
  // what the list has today and nothing places is the coverage test's to name, not this one's
  const today = new Set(coverageGaps(LIST).unplaced);
  assert.deepEqual(coverageGaps(extra).unplaced.filter((id) => !today.has(id)), ["Hockey:PuckCount"], "a new arena section; a Global one needs nothing");
  // a new key in a section placed key by key (Rpg: only EntryFlag) fails too
  assert.deepEqual(coverageGaps([...LIST, row("Rpg", "StartLevel")]).unplaced.filter((id) => !today.has(id)), ["Rpg:StartLevel"]);
  const fewer = LIST.filter((r) => r.section !== "TurfReward" && !(r.section === "General" && r.key === "Map"));
  assert.deepEqual(coverageGaps(fewer).stale.sort(), ["General:Map", "[TurfReward]"]);
  // a mapped setting the list no longer has is stale too
  const gone = LIST.filter((r) => !(r.section === "Soccer" && r.key === "WinBy"));
  assert.deepEqual(coverageGaps(gone).stale, ["Soccer:WinBy"]);
});

listTest("website#436: the wizard's soccer and flag settings are its controls; the rest of their sections and turf rewards are excluded", () => {
  const row = (id) => LIST.find((r) => `${r.section}:${r.key}` === id);
  for (const id of Object.keys(MAPPED)) {
    const r = row(id);
    assert.ok(r && isArenaSetting(r), `${id} is an arena setting in the server's list`);
    assert.equal(coverageOf(r).how, "control", id);
  }
  for (const id of ["Soccer:BallCount", "Soccer:SpawnX", "Soccer:SpawnY", "Flag:FlagCount", "Flag:CarryFlags", "Flag:SpawnX"]) {
    assert.equal(coverageOf(row(id)).how, "control", id);
  }
  assert.match(coverageOf(row("Flag:FlagCount")).where, /Flag game mode, its Flags step: Flags/);
  // Soccer:Mode waits for oss-server#572: the clients and the server's scoring read it differently
  assert.match(coverageOf(row("Soccer:Mode")).why, /oss-server#572/);
  for (const id of ["Soccer:Mode", "Soccer:SendTime", "Soccer:BallBounce", "Flag:FlaggerOnRadar", "Flag:DropOwned", "Flag:FriendlyTransfer "]) {
    assert.equal(coverageOf(row(id)).how, "excluded", id);
  }
  for (const r of LIST.filter((x) => x.section === "TurfReward")) assert.equal(coverageOf(r).how, "excluded", `${r.section}:${r.key}`);
  // every int field's site bounds sit inside the range the server's list gives the setting, where it gives one
  for (const m of Object.values(CLASSIC_MODES)) {
    for (const f of m.fields.filter((x) => x.type === "int")) {
      const range = /^(-?\d+)-(-?\d+)$/.exec(row(f.setting).range || "");
      if (range) assert.ok(f.min >= Number(range[1]) && f.max <= Number(range[2]), `${f.setting} ${f.min}..${f.max} within ${row(f.setting).range}`);
    }
  }
});

listTest("a family a reason names is where All settings shows that setting (owner-settings.js familyOf)", () => {
  // [All] stands for every ship's own section: the editor shows those as Warbird:..., Javelin:...
  const shown = (r) => (r.section === "All" ? { ...r, section: "Warbird" } : r);
  const wrong = [];
  let checked = 0;
  for (const r of LIST.filter(isArenaSetting)) {
    const c = coverageOf(r);
    if (!c) continue; // a setting nothing places: the coverage test above names it
    const named = FAMILIES.filter((f) => c.how === "excluded" && new RegExp(`\\(${f}\\b|under ${f}\\b`).test(c.why));
    if (named.length) checked++;
    if (named.length && !named.includes(familyOf(shown(r)))) wrong.push(`${r.section}:${r.key} is in ${familyOf(shown(r))}, not ${named.join(" or ")}`);
  }
  assert.deepEqual(wrong, []);
  // 398 today: every arena setting but the not-game-design and Npc ones names its family
  assert.ok(checked > 350, `only ${checked} rows named a family: has the reasons' wording changed?`);
});

listTest("a key's own reason comes before its section's", () => {
  const map = LIST.find((r) => r.section === "General" && r.key === "Map");
  assert.equal(coverageOf(map).why, EXCLUDED_KEYS["General:Map"]);
  const other = LIST.find((r) => r.section === "General" && r.key === "MaxPlaying");
  assert.equal(coverageOf(other).why, EXCLUDED_SECTIONS.General);
});

test("the mapped settings are the classic modes' own, each with where the wizard sets it", () => {
  assert.deepEqual(Object.keys(MAPPED).sort(), Object.keys(classicSettings()).sort());
  assert.ok(Object.isFrozen(MAPPED));
  for (const [id, where] of Object.entries(MAPPED)) assert.match(where, /^the wizard's (Soccer|Flag game) mode, its .+ step: .+/, id);
  assert.ok(!Object.keys(MAPPED).some((id) => Object.hasOwn(EXCLUDED_KEYS, id)), "a mapped setting is never also excluded by its key");
});

test("parseSettings reads tab-separated rows and skips a trailing newline", () => {
  assert.deepEqual(parseSettings("Flag\tFlagCount\tArena\tInteger\t0-256\t\t0\tHow many flags.\n"),
    [{ section: "Flag", key: "FlagCount", place: "Arena", type: "Integer", range: "0-256", module: "", default: "0", help: "How many flags." }]);
});
