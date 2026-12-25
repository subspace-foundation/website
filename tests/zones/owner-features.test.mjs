// Unit tests for an arena's own features on its page on My arenas (static/zone-owner-features.js,
// zone-link 0.5.0 "Owner features", and 0.10.0 for co-moderators): an owner adds a feature the zone
// lists for owners, changes the settings its [owner] allows within their limits, picks its layout,
// and removes it; a co-moderator changes the settings only. And the layout among the Features tab's
// settings (static/zone-features.js). Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { tick } from "./dom.mjs";
import { ownerEditors } from "./editors.mjs";
import {
  zoneHasOwnerFeatures, featuresMax, ownerList, ownerOf, ownerFields, installable, settingsArgs,
  installArgs, fieldProblem, valueWords, stateWords, featureRefusal, FEATURES_DEFAULT,
  placedValues, placedWords, needsPlacing, SPOTS_NOTE, DRY_RUN_GAP, zonePacksOf, packsUnknown, zonePackRefusal,
} from "../../static/zone-owner-features.js";
import { schemaFor, packChoiceSettings, packChoiceLabel, readForm, needsValue } from "../../static/zone-features.js";
import { Elvl } from "../../static/map/elvl.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";
const ZONE = { zone_id: ZID, owner: false, online: true, software: "oss-server 0.7.0", ops: [], scopes: ["read", "arenas"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const OPS = ["zone_info", "list_my_arenas", "arena_log", "arena_content", "add_arena_comod", "remove_arena_comod",
  "install_arena_feature", "set_arena_feature_settings", "remove_arena_feature"];
const policy = (more = {}) => ({
  mode: "auto", per_player: 1, per_day: 5, archive_after_days: 30, templates: ["default"],
  owner_writes: ["settings"], owner_may: "listed", owner_list: ["example.flag-run", "example.round-mode"],
  features_max: 2, comods_max: 2, ...more,
});
const rec = (name, owner, comods = []) => {
  const r = { name, owner, state: "active", template: "default", pitch: `${name} pitch.`, reason: null };
  if (comods.length) r.comods = comods;
  return r;
};

const LAYOUTS = [
  { id: "classic", name: "Classic", description: "Score at the top." },
  { id: "big-score", name: "Big score", description: "The score large." },
  { id: "minimal", name: "Minimal", description: "Only the clock." },
];
/** Round mode: a module with settings, an [owner] that narrows them, and a layout to pick. */
const ROUND = {
  id: "example.round-mode", version: "0.2.0", name: "Round mode", summary: "Rounds against the clock.",
  settings: [
    { key: "RoundSecs", type: "int", label: "Round length", min: 10, max: 3600, default: 600, unit: "seconds" },
    { key: "Mode", type: "choice", label: "Mode", choices: ["solo", "teams", "chaos"], default: "teams" },
    { key: "Greeting", type: "text", label: "Greeting", max: 40, default: "Go!" },
    { key: "Base", type: "region", label: "Base" },
    { key: "Secret", type: "int", label: "Secret", default: 1 },
  ],
  owner: { settings: { roundsecs: { min: 60, max: 900 }, Mode: { choices: ["solo", "teams"] }, Greeting: { max: 20 }, Base: {}, layout: { choices: ["classic", "big-score"] } } },
  pack_settings: { layout: { type: "choice", from: "layouts", choices: LAYOUTS } },
  versions: {},
};
const FLAG = { id: "example.flag-run", version: "1.0.0", name: "Flag run", summary: "Carry the flag home.", settings: [{ key: "Captures", type: "int", label: "Captures to win", min: 1, max: 20, default: 3 }], owner: { settings: { Captures: { max: 10 } } }, pack_settings: {}, versions: {} };
const STAFF = { id: "example.staff-only", version: "1.0.0", name: "Staff only", settings: [], owner: null, pack_settings: {}, versions: {} };
/** The three game modes whose map settings owners place: invented catalogue entries shaped like the
    Foundation's (bases and spawns are regions an owner may also draw as rectangles). */
const CTF = {
  id: "foundation.ctf", version: "0.2.0", name: "Capture the flag", summary: "Two teams, a flag each.",
  settings: [
    { key: "BaseA", type: "region", label: "Team A's base" }, { key: "BaseB", type: "region", label: "Team B's base" },
    { key: "CapturesToWin", type: "int", label: "Captures to win", min: 1, max: 20, default: 3 },
  ],
  owner: { settings: { BaseA: {}, BaseB: {}, CapturesToWin: { max: 10 } } }, pack_settings: {}, versions: {},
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
  id: "foundation.hold-base", version: "0.1.0", name: "Hold the base", summary: "Hold one base.",
  settings: [{ key: "Base", type: "region", label: "Base" }, { key: "HoldSecs", type: "int", label: "Seconds to hold", min: 10, max: 900, default: 120 }],
  owner: { settings: { Base: {}, HoldSecs: { min: 30, max: 600 } } }, pack_settings: {}, versions: {},
};
/** A race whose route an owner lays, with stops on it, and a start tile. */
const RACE = {
  id: "example.race", version: "1.0.0", name: "Race", summary: "Around the route.",
  settings: [
    { key: "Start", type: "point", label: "Start", default: [512, 512] },
    { key: "Route", type: "path", label: "Route", min: 2, max: 8 },
    { key: "Stops", type: "stops", label: "Checkpoints", path: "Route", max: 4 },
    { key: "Stages", type: "staged_regions", label: "Stages" },
  ],
  owner: { settings: { Start: {}, Route: {}, Stops: {}, Stages: {} } }, pack_settings: {}, versions: {},
};
const MODES = [CTF, DUEL, HOLD, RACE];

/** A 1024-pixel tileset stub, as the map editor's tests make one. */
function bmpStub() {
  const b = new Uint8Array(54 + 1024 + 4); b[0] = 0x42; b[1] = 0x4d; new DataView(b.buffer).setUint32(2, b.length, true);
  new DataView(b.buffer).setUint32(10, 54 + 1024, true); return b;
}
/** The arena's map, as base64: the regions North Base (tiles 100-104, 100-104) and South Base
    (tiles 100-104, 900-904), and a wall from (300, 500) to (300, 509). */
function arenaMap() {
  const prefix = Elvl.withRegions(null, [
    { name: "North Base", tiles: Elvl.rect(100, 100, 5, 5) },
    { name: "South Base", tiles: Elvl.rect(100, 900, 5, 5) },
  ], { bmp: bmpStub() });
  const walls = [];
  for (let y = 500; y < 510; y++) {
    const v = (300 | (y << 12) | (1 << 24)) >>> 0;
    walls.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, v >>> 24);
  }
  const out = new Uint8Array(prefix.length + walls.length);
  out.set(prefix, 0);
  out.set(walls, prefix.length);
  return Buffer.from(out).toString("base64");
}

/** The arena's map with the labels the map editor writes (website#472): a Red base and a Blue base,
    and an Escort route of three points with a checkpoint on the second (labels.js fromRegions). */
function labelledMap() {
  const prefix = Elvl.withRegions(null, [
    { name: "Red base", tiles: Elvl.rect(100, 100, 5, 5), meta: { v: 1, kind: "base", team: 0 } },
    { name: "Blue base", tiles: Elvl.rect(100, 900, 5, 5), meta: { v: 1, kind: "base", team: 1 } },
    {
      name: "Route 1", tiles: new Set([500 * 1024 + 300, 505 * 1024 + 300, 510 * 1024 + 300]),
      meta: { v: 1, kind: "route", points: [[300, 500], [300, 505], [300, 510]], stops: [1] },
    },
  ], { bmp: bmpStub() });
  return Buffer.from(prefix).toString("base64");
}

/** The SHA-256 of the fake arena's map, as get_map and arena_content both say it. */
const MAP_SHA = "cd".repeat(32);
const entry = (f, settings = {}, state = "running") => ({ id: f.id, version: f.version, sha256: "a".repeat(64), name: f.name, module: "m", pack: null, settings, state, error: null });

/** The site and a zone where Nova owns duel-pit (Round mode installed) and helps with race. */
/** `dry`: how the zone answers set_arena_feature_settings' dry_run (zone-link 0.30.0): a list of the
    problems it would refuse (default none), or "old", a zone before 0.30.0 that answers bad_request.
    `refuse` is for the writes alone, as a zone whose state changed after the dry run. */
function fakeSite({ refuse = {}, more = {}, ops = OPS, installed = [entry(ROUND, { RoundSecs: "300" })], catalogue = [FLAG, ROUND, STAFF], map = arenaMap(), zoneFeats = [], pending = null, mapMeta = null, getMap = null, dry = [], settings = [], zonePacks = null, packDry = [], packsRefuse = null } = {}) {
  const calls = [];
  let features = structuredClone(installed);
  const zoneError = (zone_code, detail = {}) => [409, { error: { code: "zone_error", message: "The zone said no.", zone_code, detail } }];
  // zonePacks (website#549): arena_zone_packs' packs, or null for a site that doesn't relay it
  // (unknown_op); packDry: the problems set_arena_zone_pack's dry run finds
  const packs = zonePacks ? structuredClone(zonePacks) : null;
  const answer = (op, a) => {
    if (op === "arena_zone_packs" && packsRefuse) return packsRefuse;
    if (op === "arena_zone_packs") return packs ? [200, { ok: { arena: a.name, packs: structuredClone(packs) } }] : [400, { error: { code: "unknown_op", message: "" } }];
    if (op === "set_arena_zone_pack") {
      const p = packs && packs.find((x) => x.pack_id === a.pack_id);
      if (!p) return zoneError("no_such_pack");
      const bad = new Set(packDry.map((x) => x.key.toLowerCase()));
      const changes = Object.entries(a.settings).sort(([x], [y]) => (x < y ? -1 : 1))
        .filter(([k, v]) => !bad.has(k.toLowerCase()) && (p.arena[k] ?? null) !== v)
        .map(([k, v]) => ({ key: k, old: p.arena[k] ?? null, new: v }));
      if (a.dry_run) return [200, { ok: { arena: a.name, pack_id: a.pack_id, dry_run: true, changes, refused: structuredClone(packDry) } }];
      for (const [k, v] of Object.entries(a.settings)) { if (v === null) delete p.arena[k]; else p.arena[k] = v; }
      return [200, { ok: { arena: a.name, changes, pack: structuredClone(p) } }];
    }
    if (op === "set_arena_feature_settings" && a.dry_run !== undefined) {
      if (dry === "old") return zoneError("bad_request");
      const f = features.find((x) => x.id === a.id);
      const bad = new Set(dry.map((p) => p.key.toLowerCase()));
      const changes = Object.entries(a.settings).sort(([x], [y]) => (x < y ? -1 : 1))
        .filter(([k, v]) => !bad.has(k.toLowerCase()) && (f.settings[k] ?? null) !== v)
        .map(([k, v]) => ({ key: k, old: f.settings[k] ?? null, new: v }));
      return [200, { ok: { arena: a.name, id: a.id, dry_run: true, changes, refused: structuredClone(dry) } }];
    }
    if (refuse[op]) return zoneError(...refuse[op]);
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ["read", "arenas"], ops, arenas: policy(more) } }];
      case "list_my_arenas": return [200, { ok: { arenas: [rec("duel-pit", "nova")], helping: [rec("race", "vega", ["nova"])] } }];
      case "arena_log": return [200, { ok: { events: [] } }];
      case "arena_content": return [200, { ok: { arena: a.name, settings: structuredClone(settings), map: mapMeta ? mapMeta() : map ? { name: "duel-pit.lvl", size: 1, sha256: MAP_SHA } : null, pending_map: pending, files: [], pack: null, features: structuredClone(features) } }];
      case "set_arena_feature_settings": {
        const f = features.find((x) => x.id === a.id);
        const changes = [];
        for (const [k, v] of Object.entries(a.settings)) {
          changes.push({ key: k, old: f.settings[k] ?? null, new: v });
          if (v === null) delete f.settings[k]; else f.settings[k] = v;
        }
        return [200, { ok: { arena: a.name, changes, feature: structuredClone(f) } }];
      }
      case "install_arena_feature": {
        const cat = catalogue.find((x) => x.id === a.id);
        const f = entry(cat, a.settings || {});
        features.push(f);
        return [200, { ok: { arena: a.name, feature: f } }];
      }
      case "get_map":
        if (getMap) return getMap();
        return map ? [200, { ok: { map: { name: "duel-pit.lvl", size: 1, sha256: MAP_SHA, data: map } } }] : zoneError("not_found");
      case "list_features":
        return [200, { ok: { features: zoneFeats, blocked: false } }];
      case "remove_arena_feature":
        features = features.filter((x) => x.id !== a.id);
        return [200, { ok: { arena: a.name, removed: a.id } }];
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ key: `${init.method} ${path}`, body });
    let res;
    if (path === "/api/me/zones") res = [200, { zones: [ZONE] }];
    else if (path === `/api/me/zones/${ZID}/ops`) res = await answer(body.op, body.args || {});
    else if (path === `/api/me/zones/${ZID}/catalogue`) res = [200, { features: catalogue, blocked: false, installed_known: false }];
    else res = [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  return fetch;
}

/** The editors of duel-pit (or, as a co-moderator, race), as its page on My arenas shows them. */
async function openTab(fetch, arena = "duel-pit") {
  const box = await ownerEditors(fetch, ZID, { arena, comod: arena === "race" });
  await settle();
  return box;
}
const sent = (fetch, op) => fetch.calls.filter((c) => c.key.endsWith("/ops") && c.body.op === op).map((c) => c.body.args);
/** The set_arena_feature_settings writes, without the Look editor's dry runs. */
const writes = (fetch) => sent(fetch, "set_arena_feature_settings").filter((a) => a.dry_run === undefined);
const dryRuns = (fetch) => sent(fetch, "set_arena_feature_settings").filter((a) => a.dry_run === true);
const group = (node, title) => node.all().find((e) => e.getAttribute("role") === "group" && e.children[0] && e.children[0]._text === title);
const byLabel = (node, label) => node.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === label);
const field = (node, label) => {
  const l = node.all().find((e) => e.tagName === "LABEL" && e._text === label);
  return (l && node.all().find((e) => e.id === l.getAttribute("for"))) || undefined;
};
const words = (node) => node.textContent;
/** Answers the wizard's first question with "I know what I'm doing": the full Add form. */
async function fullForm(part) {
  await part.button("I know what I'm doing").click();
  await settle();
}
async function openFeatures(fetch, button = "Edit duel-pit") {
  const body = await openTab(fetch, button.replace(/^Edit /, ""));
  return {
    body, part: group(body, "Bundles"),
    modes: group(body, "Game modes"), here: group(body, "Bundles running here"),
  };
}

/* ------------------------------------------------------------ pure parts */

test("a zone has owner bundles when zone_info lists all three ops; its limit and list", () => {
  assert.equal(zoneHasOwnerFeatures({ ops: OPS }), true);
  assert.equal(zoneHasOwnerFeatures({ ops: ["install_arena_feature", "remove_arena_feature"] }), false);
  assert.equal(zoneHasOwnerFeatures(null), false);
  assert.equal(featuresMax({ features_max: 0 }), 0);
  assert.equal(featuresMax({ features_max: 3 }), 3);
  assert.equal(featuresMax({}), FEATURES_DEFAULT);
  assert.deepEqual([...ownerList(policy())], ["example.flag-run", "example.round-mode"]);
  assert.deepEqual([...ownerList(policy({ owner_may: "none" }))], [], "none: the list does not count");
  assert.deepEqual([...ownerList(null)], []);
});

test("an owner's fields are the settings [owner] names, narrowed to its limits, the layout among them", () => {
  const { fields, elsewhere } = ownerFields(ROUND, "0.2.0");
  const by = Object.fromEntries(fields.map((f) => [f.key, f]));
  assert.deepEqual(Object.keys(by), ["RoundSecs", "Mode", "Greeting", "Base", "layout"], "matched without regard to case, spelled as the module does");
  assert.deepEqual([by.RoundSecs.min, by.RoundSecs.max], [60, 900]);
  assert.deepEqual(by.Mode.choices, ["solo", "teams"]);
  assert.equal(by.Greeting.max, 20);
  assert.deepEqual(by.layout.choices, ["classic", "big-score"]);
  assert.equal(by.layout.choice_names["big-score"], "Big score");
  assert.equal(by.Base.map, true, "a map-bound setting is placed on the arena's map");
  assert.deepEqual(elsewhere, [], "nothing is left to the zone");
  assert.ok(!("Secret" in by), "a setting [owner] does not name is not offered");
  assert.equal(ownerFields(STAFF, "1.0.0"), null);
  assert.equal(ownerFields(ROUND, "0.1.0"), null, "the catalogue lacks that version");
  // An owner's limit never widens the module's own.
  const wide = { ...FLAG, owner: { settings: { Captures: { min: 0, max: 50 } } } };
  const [c] = ownerFields(wide, "1.0.0").fields;
  assert.deepEqual([c.min, c.max], [1, 20]);
});

test("an older version gives its own [owner] and layouts", () => {
  const e = { ...ROUND, version: "0.3.0", versions: { "0.2.0": { settings: ROUND.settings, migrate: {}, owner: { settings: { RoundSecs: { max: 120 } } }, pack_settings: {} } } };
  assert.deepEqual(ownerOf(e, "0.2.0"), { settings: { RoundSecs: { max: 120 } } });
  const { fields } = ownerFields(e, "0.2.0");
  assert.deepEqual(fields.map((f) => [f.key, f.max]), [["RoundSecs", 120]]);
});

test("what an owner may add: listed, made for owners, and not in the arena yet", () => {
  const listed = policy({ owner_list: ["example.flag-run", "example.round-mode", "example.staff-only"] });
  assert.deepEqual(installable([FLAG, ROUND, STAFF], listed, ["example.round-mode"]).map((e) => e.id), ["example.flag-run"]);
  assert.deepEqual(installable([FLAG, ROUND], policy({ owner_list: ["example.round-mode"] }), []).map((e) => e.id), ["example.round-mode"]);
  assert.deepEqual(installable([FLAG], policy({ owner_may: "none" }), []), []);
});

test("the settings sent: what changed, an emptied box back to the default, nothing else", () => {
  const { fields } = ownerFields(ROUND, "0.2.0");
  const now = { roundsecs: "300", Mode: "solo", Secret: "7" };
  assert.deepEqual(settingsArgs(now, { RoundSecs: "450", Mode: "solo", Greeting: "", layout: "big-score" }, fields),
    { RoundSecs: "450", layout: "big-score" });
  assert.deepEqual(settingsArgs(now, { RoundSecs: "", Mode: "TEAMS" }, fields), { Mode: "teams", RoundSecs: null },
    "a choice is sent as the setting spells it; Secret, not an owner setting, is never touched");
  assert.deepEqual(settingsArgs(now, { RoundSecs: "300" }, fields), {});
  assert.deepEqual(installArgs({ RoundSecs: "600", Mode: "solo", layout: "classic", Greeting: " Hi " }, fields),
    { Mode: "solo", Greeting: "Hi" }, "defaults are left to the bundle");
});

test("values are checked against the owner's limits, and said in words", () => {
  const { fields } = ownerFields(ROUND, "0.2.0");
  const by = Object.fromEntries(fields.map((f) => [f.key, f]));
  assert.equal(fieldProblem(by.RoundSecs, "120"), "");
  assert.equal(fieldProblem(by.RoundSecs, ""), "", "empty is the default");
  assert.match(fieldProblem(by.RoundSecs, "30"), /At least 60 seconds/);
  assert.match(fieldProblem(by.RoundSecs, "1000"), /At most 900 seconds/);
  assert.match(fieldProblem(by.RoundSecs, "ten"), /whole number/);
  assert.match(fieldProblem(by.Mode, "chaos"), /One of: solo, teams/);
  assert.match(fieldProblem(by.Greeting, "x".repeat(21)), /At most 20 bytes/);
  assert.match(fieldProblem(by.layout, "minimal"), /One of: classic, big-score/);
  assert.equal(valueWords(by.layout, "big-score"), "Big score");
  assert.equal(valueWords(by.RoundSecs, "300"), "300 seconds");
  assert.equal(valueWords(by.RoundSecs, null), "its default");
  assert.equal(stateWords({ state: "failed", error: "boom" }), "Failed: boom");
  assert.match(stateWords({ state: "stopped" }), /not running/);
});

test("each owner bundle refusal has its own plain sentence", () => {
  const zr = (zone_code, detail = {}) => ({ ok: false, error: { code: "zone_error", message: "x" }, data: { error: { code: "zone_error", zone_code, detail, message: "x" } } });
  const fallback = () => "FALLBACK";
  assert.match(featureRefusal(zr("not_for_owners"), fallback), /only the zone's staff/);
  assert.match(featureRefusal(zr("forbidden"), fallback), /operator lists which bundles/);
  assert.match(featureRefusal(zr("wrong_version"), fallback), /another version/);
  assert.match(featureRefusal(zr("limit_reached", { limit: "features" }), fallback), /as many bundles as the zone allows/);
  assert.match(featureRefusal(zr("limit_reached", { limit: "arenas" }), fallback), /as many arenas/);
  assert.match(featureRefusal(zr("limit_reached", { limit: "per_minute" }), fallback), /in a minute/);
  assert.match(featureRefusal(zr("bad_settings", { settings: [{ key: "roundsecs", problem: "invalid" }] }), fallback, { roundsecs: "Round length" }),
    /did not take the value for Round length/);
  assert.match(featureRefusal(zr("in_use"), fallback), /needs this one/);
  assert.match(featureRefusal(zr("not_installed"), fallback), /brought up to date/);
  assert.equal(featureRefusal(zr("unmet", { unmet: [{ kind: "module_taken", name: "ctf", need: "foundation.ctf", have: "dare.ctf" }] }), fallback),
    "The zone does not have what this bundle needs. Its staff can fix this; tell them: Another bundle on this zone already uses the name ctf for its scripts (dare.ctf).");
  const two = featureRefusal(zr("unmet", { unmet: [{ kind: "module_taken", name: "ctf", need: "foundation.ctf" }, { kind: "server_api", need: ">=0.8", have: "0.7.0" }] }), fallback);
  assert.match(two, /uses the name ctf for its scripts\. Needs a newer zone server .*this zone runs 0\.7\.0/);
  assert.match(featureRefusal(zr("unmet"), fallback), /does not have what this bundle needs\. Its staff can tell you why\./);
  assert.match(featureRefusal(zr("unmet", { unmet: "junk" }), fallback), /Its staff can tell you why/);
  assert.match(featureRefusal({ ok: false, error: { code: "not_official" } }, fallback), /catalogue/);
  assert.equal(featureRefusal({ ok: false, error: { code: "zone_offline" } }, fallback), "FALLBACK");
});

test("the Bundles tab's forms have the layout, by name, with the pack's first as default", () => {
  const [s] = packChoiceSettings(ROUND.pack_settings);
  assert.equal(s.key, "layout");
  assert.equal(s.label, "Layout");
  assert.equal(s.type, "choice");
  assert.equal(s.default, "classic");
  assert.deepEqual(s.choices, ["classic", "big-score", "minimal"]);
  assert.equal(s.choice_names.minimal, "Minimal");
  assert.deepEqual(packChoiceSettings({}), []);
  assert.deepEqual(packChoiceSettings({ layout: { type: "choice", from: "layouts", choices: [] } }), []);
  const keys = schemaFor(ROUND, "0.2.0").map((x) => x.key);
  assert.deepEqual(keys, ["RoundSecs", "Mode", "Greeting", "Base", "Secret", "layout"]);
  assert.deepEqual(schemaFor(FLAG, "1.0.0").map((x) => x.key), ["Captures"]);
});

/* ------------------------------------------------------------ the part */

test("an owner sees the arena's bundles and changes their settings within the limits", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  assert.ok(part, "a Bundles part");
  assert.match(words(part), /Round mode 0\.2\.0/);
  assert.match(words(part), /Running/);
  assert.match(words(part), /1 other bundle here\. With the game modes above, 1 of the 2 the zone allows in one arena\./);
  await part.button("Settings of Round mode").click();
  await settle();
  assert.doesNotMatch(words(part), /Set on the zone/);
  assert.ok(field(part, "Base"), "the base is placed here");
  const round = field(part, "Round length");
  assert.equal(round.value, "300", "the arena's own value");
  assert.equal(field(part, "Layout"), undefined, "the layout is picked from its cards, not here");
  // Out of the owner's range: said here, the zone is not asked.
  await round.type_("1000");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.match(words(part), /Round length: At most 900 seconds/);
  assert.equal(sent(fetch, "set_arena_feature_settings").length, 0);
  await round.type_("450");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [
    { name: "duel-pit", id: "example.round-mode", settings: { RoundSecs: "450" } },
  ]);
  assert.match(words(part), /Saved\. Round length: 450 seconds\./);
});

test("an owner adds a listed bundle with its settings, and the count says the arena is full", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  await fullForm(part);
  const pick = field(part, "Bundle");
  assert.deepEqual(pick.children.map((o) => o.value), ["example.flag-run"], "listed, for owners, and not there yet; the staff-only one is not offered");
  const caps = field(part, "Captures to win");
  await caps.type_("12");
  await part.button("Add Flag run to duel-pit").click();
  await settle();
  assert.match(words(part), /At most 10/);
  assert.equal(sent(fetch, "install_arena_feature").length, 0);
  await caps.type_("5");
  await part.button("Add Flag run to duel-pit").click();
  await settle();
  assert.deepEqual(sent(fetch, "install_arena_feature"), [
    { name: "duel-pit", id: "example.flag-run", version: "1.0.0", settings: { Captures: "5" } },
  ]);
  assert.match(words(part), /Added Flag run to duel-pit\./);
  assert.match(words(part), /Flag run 1\.0\.0/);
  assert.match(words(part), /duel-pit has as many bundles as the zone allows: 2\. Remove one/);
});

test("an owner removes a bundle after saying so twice", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  await byLabel(part, "Remove Round mode").click();
  await settle();
  assert.equal(sent(fetch, "remove_arena_feature").length, 0, "one click only asks");
  assert.match(words(part), /Remove Round mode from duel-pit\? Its settings here go with it\./);
  await part.button("Remove Round mode").click();
  await settle();
  assert.deepEqual(sent(fetch, "remove_arena_feature"), [{ name: "duel-pit", id: "example.round-mode" }]);
  assert.match(words(part), /No bundles in your arena yet\./);
  assert.match(words(part), /Removed Round mode from duel-pit\./);
});

test("a refusal is said in plain words, and a bundle that is gone is read again", async () => {
  const fetch = fakeSite({ refuse: { set_arena_feature_settings: ["bad_settings", { settings: [{ key: "RoundSecs", problem: "invalid" }] }] } });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Round mode").click();
  await settle();
  await field(part, "Round length").type_("120");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.match(words(part), /The zone did not take the value for Round length/);

  const gone = fakeSite({ refuse: { remove_arena_feature: ["not_installed"] } });
  const { part: p2 } = await openFeatures(gone);
  const before = sent(gone, "arena_content").length;
  await byLabel(p2, "Remove Round mode").click();
  await settle();
  await p2.button("Remove Round mode").click();
  await settle();
  assert.match(words(p2), /does not have this bundle/);
  assert.equal(sent(gone, "arena_content").length, before + 1, "the arena is read again");
});

test("a co-moderator changes a bundle's settings, and neither adds nor removes", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch, "Edit race");
  assert.ok(part, "a Bundles part for the arena they help with");
  assert.equal(byLabel(part, "Remove Round mode"), undefined);
  assert.equal(field(part, "Bundle"), undefined, "no Add");
  await part.button("Settings of Round mode").click();
  await settle();
  const mode = field(part, "Mode");
  mode.value = "solo";
  await mode.fire("change");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{ name: "race", id: "example.round-mode", settings: { Mode: "solo" } }]);
});

test("a bundle taken off the operator's list keeps running and can only be removed", async () => {
  const fetch = fakeSite({ more: { owner_list: ["example.flag-run"] } });
  const { part } = await openFeatures(fetch);
  assert.equal(part.button("Settings of Round mode"), null);
  assert.match(words(part), /no longer lists it for owners: it keeps running, and you can still remove it/);
  assert.ok(byLabel(part, "Remove Round mode"));
});

test("a zone without the owner bundle ops shows no Bundles part; one listing none says so", async () => {
  const fetch = fakeSite({ ops: OPS.filter((o) => !o.includes("feature")) });
  const body = await openTab(fetch);
  assert.equal(group(body, "Bundles"), undefined);
  assert.equal(fetch.calls.filter((c) => c.key.endsWith("/catalogue")).length, 0, "the catalogue is not read");

  const none = fakeSite({ more: { owner_may: "none", owner_list: [] } });
  const { part } = await openFeatures(none);
  assert.match(words(part), /lists no bundles for owners/);
});

test("with no settings editor allowed, the Bundles part still opens the editors", async () => {
  const fetch = fakeSite({ more: { owner_writes: [] } });
  const { body, part } = await openFeatures(fetch);
  assert.ok(part);
  assert.equal(group(body, "Settings"), undefined, "the zone allows no settings writes");
});

/* ------------------------------------------------------------ map-bound settings */

const MODE_LIST = { owner_list: MODES.map((m) => m.id), features_max: 3 };
/** The arena's map canvas in `part`, measured as the whole map at one pixel a tile. */
function mapCanvas(part) {
  const c = part.all().find((e) => e.tagName === "CANVAS");
  if (c) c.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1024, height: 1024 });
  return c;
}
const clickAt = async (c, x, y) => { await c.fire("pointerdown", { clientX: x, clientY: y }); await c.fire("click", { clientX: x, clientY: y }); await settle(); };
const dragFrom = async (c, [ax, ay], [bx, by]) => {
  await c.fire("pointerdown", { clientX: ax, clientY: ay });
  await c.fire("pointermove", { clientX: bx, clientY: by });
  await c.fire("click", { clientX: bx, clientY: by });
  await settle();
};
const addPick = async (part, id) => {
  if (!field(part, "Bundle")) await fullForm(part);
  const p = field(part, "Bundle"); p.value = id; await p.fire("change"); await settle();
};

test("map-bound settings an owner may set are fields placed on the map, staged regions with rectangles in their stages", () => {
  const { fields, elsewhere } = ownerFields(RACE, "1.0.0");
  assert.deepEqual(fields.map((f) => [f.key, f.map]), [["Start", true], ["Route", true], ["Stops", true], ["Stages", true]]);
  assert.deepEqual(elsewhere, []);
  // Each name in a stage is a region of the map or a rectangle (zone-link 0.13.0).
  const stages = fields[3];
  const two = new Set(["North Base", "South Base"]);
  assert.equal(fieldProblem(stages, "rect:1,1,4,4, North Base; South Base", { regions: two }), "");
  assert.match(fieldProblem(stages, "rect:1,1,4,4; Moon", { regions: two }), /Stage 2: the map has no region “Moon”/);
  assert.match(fieldProblem(stages, "rect:1,1,4,4, rect:1,1,4,4"), /Stage 1: a name is there twice/);
  assert.match(fieldProblem(stages, "rect:1,2,3"), /Stage 1: a rectangle is rect:/);
  assert.match(fieldProblem(stages, "North Base;; South Base"), /Stage 2: a name is missing/);
  assert.equal(valueWords(stages, "rect:1,1,4,4, North Base; South Base"),
    "stage 1: a rectangle, tiles 1, 1 to 4, 4 (4 × 4) and the region North Base; stage 2: the region South Base");
  assert.deepEqual(placedValues([stages], { Stages: "rect:1,1,4,4, North Base; South Base" }).Stages, [[[1, 1, 4, 4], "North Base"], ["South Base"]]);
  assert.equal(placedWords(stages, [["North Base"]]), "Stage 1: the region North Base.");
  const by = Object.fromEntries(ownerFields(CTF, "0.2.0").fields.map((f) => [f.key, f]));
  assert.equal(needsPlacing(by.BaseA), true, "a base has no default: a mode needs it");
  assert.equal(needsPlacing(by.CapturesToWin), false);
  assert.equal(needsPlacing(fields[0]), false, "a start with a default does not");
  // A region may be one of the map's or a rectangle, as the spec writes it.
  const regions = new Set(["North Base"]);
  assert.equal(fieldProblem(by.BaseA, "North Base", { regions }), "");
  assert.match(fieldProblem(by.BaseA, "Moon Base", { regions }), /no region “Moon Base”/);
  assert.equal(fieldProblem(by.BaseA, "rect:10,20,30,40", { regions }), "");
  for (const bad of ["rect:30,20,10,40", "rect:1,2,3", "rect: 1,2,3,4", "rect:01,2,3,4", "rect:1,2,3,1024"]) {
    assert.match(fieldProblem(by.BaseA, bad), /A rectangle is rect:/, bad);
  }
  assert.equal(fieldProblem(by.BaseA, ""), "", "empty is fine while changing settings");
  assert.match(fieldProblem(by.BaseA, "", {}, { required: true }), /Place this on the map/, "but not when adding the mode");
  assert.equal(valueWords(by.BaseA, "rect:10,20,30,40"), "a rectangle, tiles 10, 20 to 30, 40 (21 × 21)");
});

/** A pack-only time trial whose course is the pack's choices (feature-bundle 0.7.0). */
const TRIAL = {
  id: "example.trial", version: "1.0.0", name: "Trial", summary: "Against the clock.", settings: [],
  owner: { settings: { gates: { max: 6 }, start: {}, finish: {} } },
  pack_settings: {
    finish: { type: "path", min: 2, max: 2 },
    gates: { type: "path", min: 2, max: 32 },
    start: { type: "path", min: 2, max: 2 },
    spot: { type: "point" },
  },
  versions: {},
};

test("a pack's point and path choices are map fields an owner places, none of them needed", () => {
  const all = packChoiceSettings(TRIAL.pack_settings);
  assert.deepEqual(all.map((s) => [s.key, s.type, s.label, s.min, s.max]), [
    ["finish", "path", "Finish", 2, 2], ["gates", "path", "Gates", 2, 32],
    ["spot", "point", "Spot", undefined, undefined], ["start", "path", "Start", 2, 2],
  ]);
  assert.equal(packChoiceLabel("start_line"), "Start line");
  const { fields, elsewhere } = ownerFields(TRIAL, "1.0.0");
  assert.deepEqual(fields.map((f) => [f.key, f.map, f.max]), [["finish", true, 2], ["gates", true, 6], ["start", true, 2]],
    "the ones [owner] names, a path's max narrowed to the owner's");
  assert.deepEqual(elsewhere, []);
  const by = Object.fromEntries(fields.map((f) => [f.key, f]));
  assert.equal(needsPlacing(by.start), false, "unset, the pack uses its own");
  assert.equal(fieldProblem(by.start, "", {}, { required: true }), "");
  assert.equal(fieldProblem(by.start, "495, 470; 501, 470"), "");
  assert.notEqual(fieldProblem(by.start, "495, 470"), "", "a line is two tiles");
  assert.notEqual(fieldProblem(by.gates, "1, 1; 2, 2; 3, 3; 4, 4; 5, 5; 6, 6; 7, 7"), "", "more than the owner's 6");
  assert.notEqual(fieldProblem(by.start, "495, 470; 501, 1024"), "", "off the map");
  // the zone-wide form: an empty choice is unset, neither an error nor sent
  const r = readForm(packChoiceSettings(TRIAL.pack_settings), { gates: "10, 20; 30, 40" });
  assert.deepEqual(r.errors, {});
  assert.deepEqual(r.send, { gates: "10, 20; 30, 40" });
  assert.equal(needsValue(all[3], ""), false);
});

test("placed values: a rectangle read, a path's stops against the arena's own path, and words for them", () => {
  const { fields } = ownerFields(CTF, "0.2.0");
  const v = placedValues(fields, { BaseA: "rect:1,2,3,4", BaseB: "North Base" });
  assert.deepEqual(v.BaseA, [1, 2, 3, 4]);
  assert.equal(v.BaseB, "North Base");
  assert.equal(placedWords(fields[0], v.BaseA), "A rectangle: tiles 1, 2 to 3, 4 (3 × 3).");
  // An owner who may set the stops but not the route: the route is the arena's own.
  const stopsOnly = { ...RACE, owner: { settings: { Stops: {} } } };
  const [stops] = ownerFields(stopsOnly, "1.0.0").fields;
  assert.equal(stops.pathSetting.key, "Route");
  const w = placedValues([stops], { Stops: "0, 1" }, { route: "10, 10; 20, 10" });
  assert.deepEqual(w.Route, [[10, 10], [20, 10]]);
  assert.deepEqual(w.Stops, [0, 1]);
  const walls = new Set([10 * 1024 + 15]);
  const [, route] = ownerFields(RACE, "1.0.0").fields;
  assert.equal(placedWords(route, [[10, 10], [20, 10]], walls), "2 points, 10 tiles long. It crosses 1 wall tile, first at 15, 10: ships can't fly through.");
});

test("an owner adds Capture the flag, placing one base on a region and dragging the other", async () => {
  const fetch = fakeSite({ installed: [], catalogue: [...MODES], more: MODE_LIST });
  const { part } = await openFeatures(fetch);
  await addPick(part, "foundation.ctf");
  assert.match(words(part), /Place what the bundle needs on the arena's map/);
  assert.match(words(part), /On the map of duel-pit/, "the map comes up with the mode");
  assert.match(words(part), /Regions on this map: North Base, South Base/);
  assert.deepEqual(sent(fetch, "get_map"), [{ arena: "duel-pit" }]);
  // Both bases are needed: the zone is not asked without them.
  await part.button("Add Capture the flag to duel-pit").click();
  await settle();
  assert.match(words(part), /Team A's base: Place this on the map, or type it\./);
  assert.equal(sent(fetch, "install_arena_feature").length, 0);
  const c = mapCanvas(part);
  assert.match(words(part), /Clicks set: Team A's base/, "the first map field takes clicks");
  await clickAt(c, 102, 101);
  assert.equal(field(part, "Team A's base").value, "North Base");
  await field(part, "Team B's base").fire("focus");
  await dragFrom(c, [700, 820], [640, 780]);
  assert.equal(field(part, "Team B's base").value, "rect:640,780,700,820", "dragged either way, written top left first");
  assert.match(words(part), /A rectangle: tiles 640, 780 to 700, 820 \(61 × 41\)\./);
  await part.button("Add Capture the flag to duel-pit").click();
  await settle();
  assert.deepEqual(sent(fetch, "install_arena_feature"), [{
    name: "duel-pit", id: "foundation.ctf", version: "0.2.0",
    settings: { BaseA: "North Base", BaseB: "rect:640,780,700,820" },
  }]);
  assert.match(words(part), /Added Capture the flag to duel-pit\./);
});

test("an owner sets Duel's spawns by typing them, and moves one by dragging", async () => {
  const fetch = fakeSite({ installed: [entry(DUEL, { SpawnA: "South Base", SpawnB: "rect:10,10,20,20" })], catalogue: [...MODES], more: MODE_LIST });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Duel").click();
  await settle();
  assert.equal(field(part, "First spawn").value, "South Base");
  assert.match(words(part), /A rectangle: tiles 10, 10 to 20, 20 \(11 × 11\)\./);
  // Typed, as a keyboard user would; a broken rectangle is said at once.
  const a = field(part, "First spawn");
  await a.type_("rect:5,5,1,1");
  assert.match(words(part), /A rectangle is rect:/);
  await a.type_("rect:1,1,5,5");
  await field(part, "Second spawn").fire("focus");
  await dragFrom(mapCanvas(part), [900, 100], [950, 150]);
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{
    name: "duel-pit", id: "foundation.duel", settings: { SpawnA: "rect:1,1,5,5", SpawnB: "rect:900,100,950,150" },
  }]);
  assert.match(words(part), /Saved\. First spawn: a rectangle, tiles 1, 1 to 5, 5 \(5 × 5\); Second spawn: a rectangle, tiles 900, 100 to 950, 150 \(51 × 51\)\./);
});

test("an owner sets Hold the base's base by clicking a region of the map", async () => {
  const fetch = fakeSite({ installed: [entry(HOLD, {})], catalogue: [...MODES], more: MODE_LIST });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Hold the base").click();
  await settle();
  await clickAt(mapCanvas(part), 103, 903);
  assert.equal(field(part, "Base").value, "South Base");
  await clickAt(mapCanvas(part), 600, 600);
  assert.equal(field(part, "Base").value, "South Base", "a click off every region leaves it");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{ name: "duel-pit", id: "foundation.hold-base", settings: { Base: "South Base" } }]);
});

test("a route is laid on the map tile by tile, its length shown and walls under it flagged; stops picked on it; stages of regions and rectangles", async () => {
  const fetch = fakeSite({ installed: [entry(RACE, {})], catalogue: [...MODES], more: MODE_LIST });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Race").click();
  await settle();
  assert.doesNotMatch(words(part), /Set on the zone, not here/, "staged regions are the owner's too");
  const c = mapCanvas(part);
  await field(part, "Route").fire("focus");
  await clickAt(c, 290, 505);
  await clickAt(c, 310, 505);
  await clickAt(c, 310, 600);
  assert.equal(field(part, "Route").value, "290, 505; 310, 505; 310, 600");
  assert.match(words(part), /3 points, 115 tiles long\. It crosses 1 wall tile, first at 300, 505: ships can't fly through\./);
  await field(part, "Checkpoints").fire("focus");
  await clickAt(c, 311, 601);
  await clickAt(c, 309, 504);
  assert.equal(field(part, "Checkpoints").value, "2, 3", "in path order, whatever the click order, numbered from 1");
  assert.match(words(part), /The route points that are checkpoints, numbered from 1 along the route, start to end\. At most 4\./);
  // Typed, numbered from 1 too, and checked in the owner's numbering.
  const stops = field(part, "Checkpoints");
  for (const [typed, problem] of [["4", /The path has points 1 to 3\./], ["0, 2", /Point numbers from 1, separated by commas, like 1, 4\./]]) {
    stops.value = typed;
    await stops.fire("input");
    assert.match(words(part), problem, typed);
  }
  stops.value = "3, 2";
  await stops.fire("input");
  assert.match(words(part), /In increasing order, each once\./);
  stops.value = "2, 3";
  await stops.fire("input");
  await clickAt(c, 290, 505);
  assert.equal(stops.value, "1, 2, 3", "a click on the first point adds point 1");
  await clickAt(c, 290, 505);
  assert.equal(stops.value, "2, 3", "and a second click takes it away");
  // Stages: a dragged rectangle and a region in the first, a region in the next.
  await field(part, "Stages").fire("focus");
  await dragFrom(c, [700, 820], [640, 780]);
  await clickAt(c, 102, 101);
  assert.equal(field(part, "Stages").value, "rect:640,780,700,820, North Base");
  await part.button("Next stage").click();
  await settle();
  await clickAt(c, 103, 903);
  assert.equal(field(part, "Stages").value, "rect:640,780,700,820, North Base; South Base");
  assert.match(words(part), /Stage 1: a rectangle, tiles 640, 780 to 700, 820 \(61 × 41\) and the region North Base; stage 2: the region South Base\./);
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{
    name: "duel-pit", id: "example.race",
    settings: { Route: "290, 505; 310, 505; 310, 600", Stops: "1, 2", Stages: "rect:640,780,700,820, North Base; South Base" },
  }], "the zone gets the stops numbered from 0");
  assert.match(words(part), /Checkpoints: points 2, 3 of the path/, "and the owner reads them from 1");
});

test("an arena's own stops open numbered from 1, and are sent back as they were", async () => {
  const fetch = fakeSite({ installed: [entry(RACE, { Route: "10, 10; 20, 10; 30, 10", Stops: "0, 2" })], catalogue: [...MODES], more: MODE_LIST });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Race").click();
  await settle();
  assert.equal(field(part, "Checkpoints").value, "1, 3");
  assert.equal(field(part, "Route").value, "10, 10; 20, 10; 30, 10");
  await field(part, "Route").type_("10, 10; 20, 10; 30, 10; 40, 10");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{
    name: "duel-pit", id: "example.race", settings: { Route: "10, 10; 20, 10; 30, 10; 40, 10" },
  }], "the stops unchanged: not sent");
});

test("where the mode's help says the last route point ends the round, the box and Saved say so too", async () => {
  const help = "The route points that are checkpoints, counted from 0. The last route point is always one: it ends the round.";
  const END = { ...RACE, settings: RACE.settings.map((x) => (x.key === "Stops" ? { ...x, help } : x)) };
  const fetch = fakeSite({ installed: [entry(END, { Route: "10, 10; 20, 10; 30, 10" })], catalogue: [END], more: MODE_LIST });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Race").click();
  await settle();
  assert.match(words(part), /The route points that are checkpoints, numbered from 1 along the route, start to end\. The last point always ends the round, listed or not\. At most 4\./);
  assert.doesNotMatch(words(part), /counted from 0/, "the site's words, not the module's");
  await field(part, "Checkpoints").type_("1");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{ name: "duel-pit", id: "example.race", settings: { Stops: "0" } }],
    "only what the owner typed, numbered from 0");
  assert.match(words(part), /Saved\. Checkpoints: point 1 of the path, and point 3, where the round ends\./);
});

test("with no map to read, map settings are typed and the zone checks them", async () => {
  const fetch = fakeSite({ installed: [entry(HOLD, {})], catalogue: [...MODES], more: MODE_LIST, map: null });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Hold the base").click();
  await settle();
  assert.match(words(part), /The zone has no such arena|could not be read|Type the values/);
  await field(part, "Base").type_("Anything");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{ name: "duel-pit", id: "foundation.hold-base", settings: { Base: "Anything" } }],
    "region names are not checked without the map");
});

/* ------------------------------------------------------------ the HUD layout picker (website#164) */

const pickerOf = (part, id = "example.round-mode") => part.all().find((e) => e.className === "hl" && e.dataset.layoutsOf === id);
const card = (box, id) => box.all().find((e) => e.tagName === "INPUT" && e.type === "radio" && e.value === id);
const pick = async (box, id) => {
  for (const e of box.all()) if (e.tagName === "INPUT" && e.type === "radio") e.checked = e.value === id;
  await card(box, id).fire("change");
};
const tagsOf = (box, id) => {
  const l = box.all().find((e) => e.tagName === "LABEL" && e.getAttribute("for") === card(box, id).id);
  return l.all().filter((e) => /\bhl-tag\b/.test(e.className)).map((e) => e._text);
};
const foot = (box) => box.all().find((e) => e.className === "hl-foot");

test("an owner picks a mode's HUD layout from its cards, and the default is sent as null", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  const box = pickerOf(part);
  assert.ok(box, "a HUD layout box under the mode");
  assert.match(words(box), /HUD layout/);
  assert.deepEqual(box.all().filter((e) => e.tagName === "INPUT" && e.type === "radio").map((e) => e.value), ["classic", "big-score"],
    "the layouts [owner] allows, in the pack's order");
  assert.match(words(box), /The score large\./, "each with its description");
  assert.equal(card(box, "classic").checked, true, "unset: the pack's default is in use");
  assert.deepEqual(tagsOf(box, "classic"), ["Default", "In use"]);
  assert.deepEqual(tagsOf(box, "big-score"), []);
  assert.equal(foot(box).hidden, true, "nothing to save");

  await pick(box, "big-score");
  assert.equal(foot(box).hidden, false);
  assert.ok(box.button("Use Big score"));
  assert.match(words(box), /Not saved: players see Classic until you do\./);
  await box.button("Use Big score").click();
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{ name: "duel-pit", id: "example.round-mode", settings: { layout: "big-score" } }]);
  assert.deepEqual(tagsOf(box, "big-score"), ["In use"]);
  assert.deepEqual(tagsOf(box, "classic"), ["Default"]);
  assert.equal(foot(box).hidden, true);
  assert.match(words(box), /Round mode now uses the Big score layout\./);

  await pick(box, "classic");
  await box.button("Use Classic").click();
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings")[1].settings, { layout: null }, "back to the pack's default");
  assert.deepEqual(tagsOf(box, "classic"), ["Default", "In use"]);
});

test("the arena's own layout is in use, and the zone's refusal is said in words", async () => {
  const fetch = fakeSite({ installed: [entry(ROUND, { layout: "big-score" })], refuse: { set_arena_feature_settings: ["bad_settings", { settings: [{ arena: "duel-pit", key: "layout", problem: "invalid" }] }] } });
  const { part } = await openFeatures(fetch);
  const box = pickerOf(part);
  assert.equal(card(box, "big-score").checked, true);
  assert.deepEqual(tagsOf(box, "big-score"), ["In use"]);
  await pick(box, "classic");
  await box.button("Use Classic").click();
  await settle();
  assert.match(words(box), /The zone did not take the value for the HUD layout\./);
  assert.deepEqual(tagsOf(box, "big-score"), ["In use"], "nothing moved");
});

test("no picker for fewer than two layouts, a bundle no longer listed, or one without layouts", async () => {
  const one = { ...ROUND, owner: { settings: { ...ROUND.owner.settings, layout: { choices: ["classic"] } } } };
  let { part } = await openFeatures(fakeSite({ catalogue: [FLAG, one, STAFF] }));
  assert.equal(pickerOf(part), undefined);
  await part.button("Settings of Round mode").click();
  await settle();
  assert.ok(field(part, "Layout"), "a single layout stays a setting, as before");

  ({ part } = await openFeatures(fakeSite({ more: { owner_list: ["example.flag-run"] } })));
  assert.equal(pickerOf(part), undefined, "not listed for owners: not changed from here");

  ({ part } = await openFeatures(fakeSite({ installed: [entry(FLAG)] })));
  assert.equal(pickerOf(part, "example.flag-run"), undefined);
});

test("a co-moderator picks the layout too", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch, "Edit race");
  const box = pickerOf(part);
  assert.ok(box);
  await pick(box, "big-score");
  await box.button("Use Big score").click();
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{ name: "race", id: "example.round-mode", settings: { layout: "big-score" } }]);
});

test("a layout with a still shows it", async () => {
  const withPics = { ...ROUND, pack_settings: { layout: { ...ROUND.pack_settings.layout, choices: LAYOUTS.map((l) => ({ ...l, preview: `/static/shots/layouts/example.round-mode/${l.id}.jpg` })) } } };
  const { part } = await openFeatures(fakeSite({ catalogue: [FLAG, withPics, STAFF] }));
  const imgs = pickerOf(part).all().filter((e) => e.tagName === "IMG");
  assert.deepEqual(imgs.map((i) => i.src), ["/static/shots/layouts/example.round-mode/classic.jpg", "/static/shots/layouts/example.round-mode/big-score.jpg"]);
  assert.ok(imgs.every((i) => i.alt === ""), "the name says what it is");
});

test("the Game mode tab says Find more on Bundles and lists what the zone lets owners add, each with Add", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  const more = part.all().find((e) => e.tagName === "A" && e._text === "Bundles");
  assert.ok(more, "a link to Bundles");
  assert.equal(more.href, "/bundles/");
  assert.match(words(part), /Find more on Bundles\./);
  const offer = part.all().find((e) => e.getAttribute("aria-label") === "Bundles you can add to duel-pit");
  assert.ok(offer, "the owner-addable bundles are listed");
  assert.deepEqual(offer.children.map((li) => li.children[0].children[0]._text), ["Flag run"],
    "listed, for owners, and not in the arena yet");
  await byLabel(part, "Add Flag run").click();
  await settle();
  assert.match(words(part), /You picked Flag run\./, "Add starts the wizard on that bundle");
  assert.equal(sent(fetch, "install_arena_feature").length, 0, "nothing is installed until the wizard's own Add");
});

/* ------------------------------------------- the map's labels, read for each bundle (website#475) */

/** The site with Hold the base and Duel installed on a map labelled with two bases and a route. */
const labelledSite = (installed, more = {}) => fakeSite({
  map: labelledMap(), catalogue: [CTF, DUEL, HOLD, FLAG], installed,
  more: { owner_list: ["foundation.ctf", "foundation.duel", "foundation.hold-base", "example.flag-run"], features_max: 8, ...more },
});
const checklists = (part) => part.all().filter((e) => e.className === "ab-need");
const lines = (ul) => ul.children.map((li) => li.all().find((e) => e.className === "grow")._text);

test("a bundle's line lists the spots its mode needs from the map, ✓ for the ones it has and ● with Place it for the ones it lacks", async () => {
  const fetch = labelledSite([entry(HOLD, {}), entry(DUEL, {})]);
  const { body, part } = await openFeatures(fetch);
  const lists = checklists(part);
  assert.equal(lists.length, 2, "one checklist under each bundle whose mode the map's labels say something about");
  assert.deepEqual(lines(lists[0]), ["Base: Red base, on the map, but Hold the base isn't using it"], "Hold the base's base is the map's first base, not yet in its settings: Use it");
  assert.equal(lists[0].children[0].className, "ab-unused", "marked apart from a spot in use");
  assert.deepEqual(lines(lists[1]), ["First spawn: not on the map", "Second spawn: not on the map"],
    "Duel's two spawns are not on the map");
  assert.equal(lists[1].children[0].className, "ab-miss");
  const place = byLabel(part, "Place it: First spawn");
  assert.ok(place, "a Place it button on each spot the map lacks and the mode needs");
  assert.equal(byLabel(part, "Place it: Base"), undefined, "none for a spot the map already has");
  await place.click();
  await settle();
  assert.ok(body.all().find((e) => e._text === "Settings of Duel"), "Place it opens the bundle's settings, whose map form places it");
  assert.equal(sent(fetch, "get_map").length, 1, "the map is read once for every checklist and the Add list");
});

test("the Add list puts the modes the map already fits first, and says what each still needs", async () => {
  const { part } = await openFeatures(labelledSite([entry(HOLD, {})]));
  const offer = part.all().find((e) => e.getAttribute("aria-label") === "Bundles you can add to duel-pit");
  assert.deepEqual(offer.children.map((li) => li.children[0].children[0]._text), ["Capture the flag", "Duel", "Flag run"],
    "the game modes first, the one the map fits ahead; Flag run, no game mode, after them though it needs no spot");
  const has = (e, c) => String((e && e.className) || "").split(" ").includes(c);
  const need = offer.children[1].all().find((e) => has(e, "of-offer-need"));
  assert.ok(need && need._text === "needs First spawn, Second spawn", "what the map still needs, said beside the bundle");
  const note = part.all().find((e) => has(e, "of-offer-note"));
  assert.ok(note && note.hidden === false, "and the list says how it is ordered");
});

test("with no readable map, no checklist is drawn and the Add list keeps the catalogue's order", async () => {
  const fetch = fakeSite({
    map: null, catalogue: [CTF, DUEL, HOLD, FLAG], installed: [entry(HOLD, {}), entry(DUEL, {})],
    more: { owner_list: ["foundation.ctf", "foundation.duel", "foundation.hold-base", "example.flag-run"], features_max: 8 },
  });
  const { part, modes } = await openFeatures(fetch);
  assert.deepEqual(checklists(part), [], "nothing is said to be missing from a map the site could not read");
  assert.doesNotMatch(words(part), /not on the map/);
  assert.match(words(modes), /Hold the base 0\.1\.0/, "the modes still draw");
  const offer = part.all().find((e) => e.getAttribute("aria-label") === "Bundles you can add to duel-pit");
  assert.deepEqual(offer.children.map((li) => li.children[0].children[0]._text), ["Capture the flag", "Flag run"],
    "the catalogue's own order");
  const has = (e, c) => String((e && e.className) || "").split(" ").includes(c);
  assert.equal(part.all().find((e) => has(e, "of-offer-need")), undefined, "and nothing said of what the map needs");
  assert.equal(part.all().find((e) => has(e, "of-offer-note")).hidden, true, "nor how the list is ordered");
  assert.equal(sent(fetch, "get_map").length, 1);
});

test("a spot set in the installed bundle's settings is placed: Place it, then Save, turns the line to a tick", async () => {
  const fetch = labelledSite([entry(DUEL, { SpawnA: "rect:10,10,20,20" })]);
  const { part } = await openFeatures(fetch);
  let [list] = checklists(part);
  assert.deepEqual(lines(list), ["First spawn: set in this arena's settings", "Second spawn: not on the map"],
    "the arena's own setting counts as placed, whatever the map's labels say");
  assert.equal(list.children[0].className, "ab-ok");
  await byLabel(part, "Place it: Second spawn").click();
  await settle();
  await field(part, "Second spawn").type_("rect:30,30,40,40");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings").map((a) => a.settings), [{ SpawnB: "rect:30,30,40,40" }]);
  [list] = checklists(part);
  assert.deepEqual(lines(list), ["First spawn: set in this arena's settings", "Second spawn: set in this arena's settings"]);
  assert.deepEqual(list.children.map((li) => li.className), ["ab-ok", "ab-ok"], "both ticks");
  assert.equal(byLabel(part, "Place it: Second spawn"), undefined, "nothing left to place");
});

test("Base duel and Time Trial are game modes, though the site reads neither's spots from the labels yet", async () => {
  const BASE_DUEL = {
    id: "foundation.base-duel", version: "0.1.0", name: "Base duel", summary: "Break into the other base.",
    settings: [{ key: "BaseA", type: "region", label: "First base" }, { key: "BaseB", type: "region", label: "Second base" }],
    owner: { settings: { BaseA: {}, BaseB: {} } }, pack_settings: {}, versions: {},
  };
  const TRIAL = {
    id: "foundation.time-trial", version: "1.0.1", name: "Time Trial", summary: "Race the clock.",
    settings: [{ key: "start", type: "path", label: "Start line", min: 2, max: 2 }],
    owner: { settings: { start: {} } }, pack_settings: {}, versions: {},
  };
  const fetch = fakeSite({
    map: labelledMap(), catalogue: [BASE_DUEL, TRIAL, FLAG], installed: [entry(BASE_DUEL, {}), entry(TRIAL, {}), entry(FLAG, {})],
    more: { owner_list: ["foundation.base-duel", "foundation.time-trial", "example.flag-run"], features_max: 8 },
  });
  const { modes, here } = await openFeatures(fetch);
  assert.match(words(modes), /Base duel 0\.1\.0/, "Base duel is under Game modes");
  assert.match(words(modes), /Time Trial 1\.0\.1/, "and so is Time Trial");
  assert.doesNotMatch(words(here), /Base duel|Time Trial/, "neither is under Bundles running here");
  assert.match(words(here), /Flag run 1\.0\.0/);
  assert.deepEqual(checklists(modes), [], "no checklist for a mode whose spots the site does not read");
  assert.match(words(here), /1 other bundle here\. With the game modes above, 3 of the 8/);
  // The intro promises a checklist only where the site reads a mode's spots, not for every mode.
  assert.ok(words(modes).includes(`The game modes for your arena. ${SPOTS_NOTE}`), "the intro, as drawn");
  assert.doesNotMatch(words(modes), /each with the spots its mode needs/);
  assert.match(SPOTS_NOTE, /^Where the site can read a mode's spots from the map/);
  // a held spot that isn't the map's (website#503) has its marks said too
  assert.match(SPOTS_NOTE, /◐ on the map but not in use yet, or set to another spot than the map's; ● still to place, or set to a spot that isn't on this map\./);
});

test("Bundles running here says nothing of zone-wide bundles to a player list_features shows none", async () => {
  const { here } = await openFeatures(fakeSite());
  assert.doesNotMatch(words(here), /whole zone/);
  const race = await openFeatures(fakeSite(), "Edit race");
  assert.doesNotMatch(words(race.here), /whole zone/);
  const zoneFeats = [{ id: "example.zone-hud", version: "1.0.0", name: "Zone HUD", scope: "zone", state: "running", error: null }];
  const seen = await openFeatures(fakeSite({ zoneFeats }));
  assert.match(words(seen.here), /The other bundles for your arena, and the ones the zone's operator runs across the whole zone\./);
});

test("a co-moderator gets no Add list; a zone listing none still points to Bundles", async () => {
  const { part } = await openFeatures(fakeSite(), "Edit race");
  assert.equal(part.all().find((e) => e.getAttribute("aria-label") === "Bundles you can add to race"), undefined);
  const { part: none } = await openFeatures(fakeSite({ more: { owner_may: "none", owner_list: [] } }));
  assert.match(words(none), /lists no bundles for owners, so none can be added from here\.Find more on Bundles\./);
});

/* --------------------------------- two parts: Game modes, and Bundles running here (website#475) */

test("the game modes draw in Game modes with the Add box; the other bundles draw in Bundles running here", async () => {
  const fetch = labelledSite([entry(DUEL, {}), entry(FLAG, { Captures: "5" })]);
  const { body, modes, here } = await openFeatures(fetch);
  assert.ok(modes && here, "two parts inside the Bundles part");
  assert.match(words(modes), /Duel 0\.1\.0/, "the mode's own line is under Game modes");
  assert.doesNotMatch(words(modes), /Flag run/);
  assert.match(words(here), /Flag run 1\.0\.0/, "the other bundle's line is under Bundles running here");
  assert.doesNotMatch(words(here), /Duel 0\.1\.0/);
  assert.match(words(here), /1 other bundle here\. With the game modes above, 2 of the 8 the zone allows in one arena\./,
    "the count is of the bundles listed here, not of the game mode above them");
  assert.ok(modes.all().find((e) => e.className === "of-add"), "the Add box is with the game modes");
  assert.equal(here.all().find((e) => e.className === "of-add"), undefined);
  // A bundle that is no game mode draws under Bundles running here, whatever its settings.
  const plain = await openFeatures(fakeSite());
  assert.match(words(plain.modes), /No game modes in your arena yet\./);
  assert.match(words(plain.here), /Round mode 0\.2\.0/);
  assert.ok(plain.modes.all().find((e) => e.className === "of-add"));
  // A co-moderator adds nothing, so no Add box with the modes.
  const race = await openFeatures(fakeSite(), "Edit race");
  assert.equal(race.modes.all().find((e) => e.className === "of-add"), undefined);
  assert.match(words(race.modes), /The game modes the arena's owner added/);
  assert.match(words(race.here), /The other bundles the arena's owner added/);
});

test("the zone's own bundles draw under Bundles running here, read-only, with the zone said", async () => {
  const zoneFeats = [
    { id: "example.zone-hud", version: "1.0.0", name: "Zone HUD", scope: "zone", state: "running", error: null },
    { id: "example.zone-pause", version: "0.1.0", name: "Zone pause", scope: "zone", state: "stopped", error: null },
    { id: "example.arena-only", version: "1.0.0", name: "Arena only", scope: "arena", state: "running", error: null },
  ];
  const { body, here } = await openFeatures(fakeSite({ zoneFeats }));
  const zoneBox = here.all().find((e) => e.className === "of-zone");
  assert.ok(zoneBox && zoneBox.hidden === false);
  assert.match(words(zoneBox), /The zone runs these across the whole zone, in every arena:/);
  assert.match(words(zoneBox), /Zone HUD 1\.0\.0/);
  assert.match(words(zoneBox), /Zone pause 0\.1\.0/);
  assert.match(words(zoneBox), /The whole zone: only the zone's operator changes it, not here\./);
  assert.equal(zoneBox.all().filter((e) => e.tagName === "BUTTON").length, 0, "read-only: no button in the zone's rows");
  assert.doesNotMatch(words(body), /Arena only/, "an entry of another scope is not the zone's");
  assert.match(words(here), /Round mode 0\.2\.0/, "the arena's own bundles are still listed");
});

test("a zone that does not answer list_features shows only the arena's bundles, and is told nothing of the asking", async () => {
  const fetch = fakeSite({
    installed: [entry(DUEL, {})], catalogue: [...MODES], more: MODE_LIST,
    refuse: { list_features: ["forbidden"] },
    zoneFeats: [{ id: "example.zone-hud", version: "1.0.0", name: "Zone HUD", scope: "zone", state: "running" }],
  });
  const { body, here } = await openFeatures(fetch);
  assert.match(words(body), /Duel 0\.1\.0/, "the arena's own bundles still draw");
  assert.doesNotMatch(words(body), /Zone HUD/);
  assert.doesNotMatch(words(body), /said no/);
  assert.equal(here.all().find((e) => e.className === "of-zone").hidden, true);
  assert.equal(sent(fetch, "get_map").length, 1, "the map is read once, for the checklist and the Add list");
});

/* ------------------------------------------------------------ the Look editor (website#208) */

/** An invented HUD bundle without a module: its pack's look, three settings of which [owner] names
    two, and a text one. */
const HUD_LOOK = {
  variants: [
    { set: "banner", id: "classic", name: "Classic", description: null, dir: "b/classic", preview: null },
    { set: "banner", id: "neon", name: "Neon", description: null, dir: "b/neon", preview: null },
  ],
  settings: [
    { key: "banner", type: "variant", name: "Banner style", group: "Banners", help: null, player: false, per_team: null, from: "banner", default: "classic", show_if: null },
    { key: "capture_text", type: "text", name: "Capture text", group: "Banners", help: null, player: false, per_team: null, max: 32, tokens: ["team"], default: "{team} CAPTURES!", show_if: null },
    { key: "team_colors", type: "color", name: "Team colours", group: "Colours", help: null, player: true, per_team: 2, palette: null, default: ["#F5D04A", "#4AA8F5"], show_if: null },
  ],
};
const HUD = {
  id: "example.ctf-hud", version: "2.0.0", name: "CTF HUD", summary: "A HUD for capture the flag.", settings: [],
  owner: { settings: { "look.banner": {}, "look.capture_text": {} } }, pack_settings: {}, look: HUD_LOOK, versions: {},
};
const hudSite = (more = {}, installed = [entry(HUD, { "look.banner": "neon" }), entry(ROUND, {})]) =>
  fakeSite({ catalogue: [FLAG, ROUND, HUD], installed, more: { owner_list: ["example.flag-run", "example.round-mode", "example.ctf-hud"], ...more } });
const lookBox = (part) => part.all().find((e) => e.className === "lk");
const lookRow = (box, key) => box.all().find((e) => e.dataset.key === key);

test("an owner opens a bundle's Look, sets what [owner] allows, and applies it through the zone", async () => {
  const fetch = hudSite();
  const { part } = await openFeatures(fetch);
  assert.ok(byLabel(part, "Look of CTF HUD"), "a Look button for the bundle whose pack has a look");
  assert.equal(byLabel(part, "Look of Round mode"), undefined, "none for one without");
  assert.ok(part.button("Settings of Round mode"), "its settings as before");
  assert.ok(pickerOf(part), "and its layout picker as before");
  await byLabel(part, "Look of CTF HUD").click();
  await settle();
  const box = lookBox(part);
  assert.ok(box);
  assert.match(words(box), /Look of CTF HUD/);
  assert.equal(lookRow(box, "banner").all().find((e) => e.type === "radio" && e.checked).value, "neon", "the arena's own");
  assert.match(lookRow(box, "team_colors").className, /lk-locked/, "[owner] doesn't name it");
  assert.match(words(lookRow(box, "team_colors")), /Set by the zone/);
  await lookRow(box, "capture_text").querySelector("input").type_("{team} SCORES");
  await box.button("Save…").click();
  await settle();
  assert.equal(writes(fetch).length, 0, "Save… only reviews");
  assert.deepEqual(dryRuns(fetch), [{ name: "duel-pit", id: "example.ctf-hud", settings: { "look.capture_text": "{team} SCORES" }, dry_run: true }],
    "it asks the zone first (website#508)");
  assert.match(words(box), /The zone checked these and would take them/);
  assert.match(words(box), /Capture text: the zone's look → “\{team\} SCORES”/);
  await box.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(writes(fetch), [{ name: "duel-pit", id: "example.ctf-hud", settings: { "look.capture_text": "{team} SCORES" } }]);
  assert.match(words(box), /Applied\. Players in the arena see the new look now\./);
  // the zone's answer is the arena's settings now: Reset takes both away
  await box.button("Reset to the zone's look").click();
  await settle();
  await box.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(writes(fetch)[1].settings, { "look.banner": null, "look.capture_text": null });
});

test("website#526: a dry run overtaken while it waits its turn isn't sent, and doesn't delay the next (real clock, about 2 s)", async () => {
  const fetch = hudSite();
  const { part } = await openFeatures(fetch);
  await byLabel(part, "Look of CTF HUD").click();
  await settle();
  const box = lookBox(part);
  const until = async (cond, ms = 6000) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await tick(); };
  const text = lookRow(box, "capture_text").querySelector("input");
  await text.type_("{team} SCORES");
  await box.button("Save…").click();
  await until(() => dryRuns(fetch).length === 1 && !box.button("Save…").disabled); // after any earlier test's gap
  assert.equal(dryRuns(fetch).length, 1);
  await text.type_("{team} WINS");
  void box.button("Save…").click();
  await settle();
  assert.equal(dryRuns(fetch).length, 1, "the second waits its turn, a gap after the first");
  await text.type_("{team} TAKES IT"); // overtaken while it waits
  await until(() => !box.button("Save…").disabled, DRY_RUN_GAP + 3000);
  assert.equal(dryRuns(fetch).length, 1, "the overtaken check is never sent");
  void box.button("Save…").click();
  await settle();
  assert.equal(dryRuns(fetch).length, 2, "the next goes at once: the gap since the last sent has passed");
  assert.deepEqual(dryRuns(fetch)[1].settings, { "look.capture_text": "{team} TAKES IT" });
});

test("the zone's dry run refuses a look value: it shows on its control with what would still change, and nothing is written (website#508)", async () => {
  const fetch = fakeSite({
    catalogue: [HUD], installed: [entry(HUD, {})], more: { owner_list: ["example.ctf-hud"] },
    dry: [{ arena: "duel-pit", key: "look.banner", problem: "not_allowed" }],
  });
  const { part } = await openFeatures(fetch);
  await byLabel(part, "Look of CTF HUD").click();
  await settle();
  const box = lookBox(part);
  const neon = lookRow(box, "banner").all().find((e) => e.type === "radio" && e.value === "neon");
  for (const r of lookRow(box, "banner").all().filter((e) => e.type === "radio")) r.checked = r === neon;
  await neon.fire("change");
  await lookRow(box, "capture_text").querySelector("input").type_("{team} SCORES");
  await box.button("Save…").click();
  await settle();
  assert.equal(dryRuns(fetch).length, 1);
  assert.equal(writes(fetch).length, 0, "a dry run writes nothing");
  assert.match(words(lookRow(box, "banner")), /The zone did not take this value in duel-pit\./);
  assert.match(words(box), /The zone did not take one setting; it is marked above\./);
  const review = box.querySelector(".lk-review");
  assert.equal(review.hidden, false);
  assert.match(words(review), /What the zone would take/);
  assert.match(words(review), /Capture text: the zone's look → “\{team\} SCORES”/);
  assert.doesNotMatch(words(review), /Banner style/, "the refused key is not among the changes");
  assert.equal(review.button("Apply"), null, "nothing applies until the owner reviews again");
});

test("a zone before 0.30.0 answers the dry run bad_request: the editor's own checks, and it isn't asked again (website#508)", async () => {
  const fetch = fakeSite({ catalogue: [HUD], installed: [entry(HUD, {})], more: { owner_list: ["example.ctf-hud"] }, dry: "old" });
  const { part } = await openFeatures(fetch);
  await byLabel(part, "Look of CTF HUD").click();
  await settle();
  const box = lookBox(part);
  await lookRow(box, "capture_text").querySelector("input").type_("{team} SCORES");
  await box.button("Save…").click();
  await settle();
  assert.match(words(box), /This zone can't check changes before they are made/);
  assert.match(words(box), /Capture text: the zone's look → “\{team\} SCORES”/);
  await box.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(writes(fetch), [{ name: "duel-pit", id: "example.ctf-hud", settings: { "look.capture_text": "{team} SCORES" } }]);
  await lookRow(box, "capture_text").querySelector("input").type_("{team} WINS");
  await box.button("Save…").click();
  await settle();
  assert.equal(dryRuns(fetch).length, 1, "asked once; the second review uses the editor's own checks");
  assert.match(words(box), /This zone can't check changes before they are made/);
});

test("with the zone's OwnerLookText off, text is locked; the zone's own look of the pack comes first", async () => {
  const zoneLook = { ...HUD_LOOK, settings: HUD_LOOK.settings.filter((s) => s.key !== "banner") };
  const f = { ...entry(HUD, {}), look: zoneLook };
  const { part } = await openFeatures(hudSite({ owner_look_text: "off" }, [f]));
  await byLabel(part, "Look of CTF HUD").click();
  await settle();
  const box = lookBox(part);
  assert.equal(lookRow(box, "banner"), undefined, "the installed pack's look, from the zone");
  assert.match(lookRow(box, "capture_text").className, /lk-locked/);
  assert.match(words(lookRow(box, "capture_text")), /doesn't let owners change text/);
});

test("the zone's refusal of a look value is shown on its control", async () => {
  const fetch = fakeSite({
    catalogue: [HUD], installed: [entry(HUD, {})], more: { owner_list: ["example.ctf-hud"] },
    refuse: { set_arena_feature_settings: ["bad_settings", { settings: [{ arena: "duel-pit", key: "look.banner", problem: "invalid" }] }] },
  });
  const { part } = await openFeatures(fetch);
  await byLabel(part, "Look of CTF HUD").click();
  await settle();
  const box = lookBox(part);
  const neon = lookRow(box, "banner").all().find((e) => e.type === "radio" && e.value === "neon");
  for (const r of lookRow(box, "banner").all().filter((e) => e.type === "radio")) r.checked = r === neon;
  await neon.fire("change");
  await box.button("Save…").click();
  await settle();
  await box.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.match(words(lookRow(box, "banner")), /The zone did not take this value in duel-pit\./);
  assert.match(words(box), /The zone did not take one setting; it is marked above\./);
});

test("a co-moderator sets the look too; a bundle no longer listed has no Look", async () => {
  const { part } = await openFeatures(hudSite(), "Edit race");
  assert.ok(byLabel(part, "Look of CTF HUD"));
  const { part: gone } = await openFeatures(hudSite({ owner_list: ["example.round-mode"] }));
  assert.equal(byLabel(gone, "Look of CTF HUD"), undefined);
});

test("My zones: while a new map is pending, a spot on the map now is marked as on the map it replaces, with no Use it", async () => {
  const fetch = fakeSite({
    map: labelledMap(), catalogue: [CTF, DUEL, HOLD, FLAG], installed: [entry(HOLD, {})],
    more: { owner_list: ["foundation.ctf", "foundation.duel", "foundation.hold-base", "example.flag-run"], features_max: 8 },
    pending: { name: "next.lvl", size: 10, sha256: "bb" },
  });
  const { part } = await openFeatures(fetch);
  const [list] = checklists(part);
  assert.deepEqual(lines(list), ["Base: Red base, on the map now, until next.lvl goes in"]);
  assert.equal(list.children[0].className, "ab-going", "not a tick");
  assert.equal(part.all().find((e) => e.getAttribute && /^Use it/.test(e.getAttribute("aria-label") || "")), undefined, "no Use it on a map about to go");
});

test("My zones: Use it after the map changed elsewhere writes nothing, and the old lines can't write it while the map is read again (website#503)", async () => {
  // the arena plays map ab…; then another is put on elsewhere (cd…), and this tab hears nothing
  const st = { sha: "ab".repeat(32), hold: false, gates: [] };
  const served = () => [200, { ok: { map: { name: "duel-pit.lvl", size: 1, sha256: st.sha, data: labelledMap() } } }];
  const fetch = fakeSite({
    map: labelledMap(), catalogue: [CTF, DUEL, HOLD, FLAG], installed: [entry(HOLD, {})],
    more: { owner_list: ["foundation.ctf", "foundation.duel", "foundation.hold-base", "example.flag-run"], features_max: 8 },
    mapMeta: () => ({ name: "duel-pit.lvl", size: 1, sha256: st.sha }),
    getMap: () => (st.hold ? new Promise((r) => st.gates.push(() => r(served()))) : served()),
  });
  const { part } = await openFeatures(fetch);
  const use = part.all().find((e) => e.getAttribute && /^Use it/.test(e.getAttribute("aria-label") || ""));
  assert.ok(use, "the line drawn from map ab offers Use it");
  st.sha = "cd".repeat(32);
  st.hold = true;
  await use.click();
  for (let i = 0; i < 6; i++) await settle();
  assert.match(words(part), /duel-pit's map has changed since this page read it: nothing was set\./);
  assert.ok(st.gates.length >= 1, "the map is being read again");
  assert.equal(part.all().find((e) => e.getAttribute && /^Use it/.test(e.getAttribute("aria-label") || "")), undefined, "no Use it while it is read");
  // the old button, pressed again while get_map is held: still the old map's line
  const second = use.click();
  for (let i = 0; i < 6; i++) await settle();
  // the read comes back: the old line's press still writes nothing
  st.hold = false;
  for (const g of st.gates.splice(0)) g();
  await second;
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(sent(fetch, "set_arena_feature_settings").length, 0, "the old spot never written");
  // and the lines are the new map's: their Use it writes
  const again = part.all().find((e) => e.getAttribute && /^Use it/.test(e.getAttribute("aria-label") || ""));
  assert.ok(again, "the new map's line offers Use it");
  await again.click();
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(sent(fetch, "set_arena_feature_settings").length, 1, "the new map's spot written");
});

test("My zones: when the map can't be read again after a refusal, the lines say so rather than stay empty (website#503 note)", async () => {
  const st = { sha: "ab".repeat(32), fail: false };
  const fetch = fakeSite({
    map: labelledMap(), catalogue: [CTF, DUEL, HOLD, FLAG], installed: [entry(HOLD, {})],
    more: { owner_list: ["foundation.ctf", "foundation.duel", "foundation.hold-base", "example.flag-run"], features_max: 8 },
    mapMeta: () => ({ name: "duel-pit.lvl", size: 1, sha256: st.sha }),
    getMap: () => (st.fail
      ? [409, { error: { code: "zone_error", message: "The zone said no.", zone_code: "internal", detail: {} } }]
      : [200, { ok: { map: { name: "duel-pit.lvl", size: 1, sha256: st.sha, data: labelledMap() } } }]),
  });
  const { part } = await openFeatures(fetch);
  const use = part.all().find((e) => e.getAttribute && /^Use it/.test(e.getAttribute("aria-label") || ""));
  assert.ok(use);
  st.sha = "cd".repeat(32);
  st.fail = true;
  await use.click();
  for (let i = 0; i < 8; i++) await settle();
  assert.match(words(part), /duel-pit's map could not be read again, so its spots aren't listed here\./);
  assert.doesNotMatch(words(part), /Reading duel-pit's map again/, "not left reading");
  assert.equal(sent(fetch, "set_arena_feature_settings").length, 0);
});

/** My zones (no builder), website#506: Duel's form, its map read (ab…); then `change` on the zone,
    which this tab hears nothing of, and Save with Lives and First spawn changed. */
async function saveAfter(change) {
  const st = { sha: "ab".repeat(32), pending: null, fail: false };
  const fetch = fakeSite({
    map: labelledMap(), catalogue: [...MODES], more: MODE_LIST, installed: [entry(DUEL, { SpawnA: "Red base" })],
    mapMeta: () => ({ name: "duel-pit.lvl", size: 1, sha256: st.sha }),
    getMap: () => [200, { ok: { map: { name: "duel-pit.lvl", size: 1, sha256: st.sha, data: labelledMap() } } }],
  });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Duel").click();
  await settle();
  const reads = sent(fetch, "get_map").length;
  change(st, fetch);
  await field(part, "Lives").type_("5");
  await field(part, "First spawn").type_("Blue base");
  await part.querySelector("form").fire("submit");
  for (let i = 0; i < 6; i++) await settle();
  return { fetch, part, reads };
}

test("Settings Save: on the map the form read, map-placed values and the rest are written (website#506)", async () => {
  const { fetch, part } = await saveAfter(() => {});
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{ name: "duel-pit", id: "foundation.duel", settings: { Lives: "5", SpawnA: "Blue base" } }]);
  assert.match(words(part), /Saved\./);
  assert.equal(part.querySelector("form"), null, "the form closes");
});

test("Settings Save: after the map changed on the zone with no focus here, no map-placed value is written; the rest is, and the map is read again (website#506)", async () => {
  const { fetch, part, reads } = await saveAfter((st) => { st.sha = "cd".repeat(32); });
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{ name: "duel-pit", id: "foundation.duel", settings: { Lives: "5" } }]);
  assert.match(words(part), /Saved\. Lives: 5\. duel-pit's map has changed since this form read it, so First spawn wasn't saved\. The map here is read again: place it on it, then save again\./);
  assert.ok(part.querySelector("form"), "the form stays open, to place it again");
  assert.ok(sent(fetch, "get_map").length > reads, "the map is read again");
});

test("Settings Save: only map-placed values changed, on a changed map: nothing is written, and it says so (website#506)", async () => {
  const st = { sha: "ab".repeat(32) };
  const fetch = fakeSite({
    map: labelledMap(), catalogue: [...MODES], more: MODE_LIST, installed: [entry(DUEL, { SpawnA: "Red base" })],
    mapMeta: () => ({ name: "duel-pit.lvl", size: 1, sha256: st.sha }),
    getMap: () => [200, { ok: { map: { name: "duel-pit.lvl", size: 1, sha256: st.sha, data: labelledMap() } } }],
  });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Duel").click();
  await settle();
  st.sha = "cd".repeat(32);
  await field(part, "First spawn").type_("Blue base");
  await field(part, "Second spawn").type_("Red base");
  await part.querySelector("form").fire("submit");
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(sent(fetch, "set_arena_feature_settings").length, 0);
  assert.match(words(part), /duel-pit's map has changed since this form read it, so First spawn, Second spawn weren't saved\. The map here is read again: place them on it, then save again\./);
  assert.equal(part.button("Save settings").disabled, false, "Save can be pressed again");
});

test("Settings Save: with a map pending, or the arena not read, no map-placed value is written (website#506)", async () => {
  const pending = fakeSite({
    map: labelledMap(), catalogue: [...MODES], more: MODE_LIST, installed: [entry(DUEL, { SpawnA: "Red base" })],
    pending: { name: "next.lvl", size: 10, sha256: "bb".repeat(32) },
  });
  const one = await openFeatures(pending);
  await one.part.button("Settings of Duel").click();
  await settle();
  await field(one.part, "First spawn").type_("Blue base");
  await one.part.querySelector("form").fire("submit");
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(sent(pending, "set_arena_feature_settings").length, 0);
  assert.match(words(one.part), /A map is pending for duel-pit, so First spawn wasn't saved: the spots placed here may not be on it\. Place it again once it's in\./);
  // the arena can't be read for the check: nothing at all is written
  const st = { fail: false };
  const broken = fakeSite({
    map: labelledMap(), catalogue: [...MODES], more: MODE_LIST, installed: [entry(DUEL, { SpawnA: "Red base" })],
    refuse: new Proxy({}, { get: (_, op) => (op === "arena_content" && st.fail ? ["zone_error", "The zone is busy."] : undefined) }),
  });
  const two = await openFeatures(broken);
  await two.part.button("Settings of Duel").click();
  await settle();
  st.fail = true;
  await field(two.part, "Lives").type_("5");
  await field(two.part, "First spawn").type_("Blue base");
  await two.part.querySelector("form").fire("submit");
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(sent(broken, "set_arena_feature_settings").length, 0);
  assert.match(words(two.part), /Nothing was saved, as the arena couldn't be read to check its map:/);
});

/** Duel's form on My zones, Lives 3 and First spawn Red base, on the arena's map `st.sha`; `st.content`
    is the map arena_content names (null: none, for an arena without a folder of its own), and
    `st.fail` makes get_map fail. */
async function duelForm(st) {
  const served = () => (st.fail ? zoneError503() : [200, { ok: { map: { name: "duel-pit.lvl", size: 1, sha256: st.sha, data: labelledMap() } } }]);
  const fetch = fakeSite({
    map: labelledMap(), catalogue: [...MODES], more: MODE_LIST, installed: [entry(DUEL, { Lives: "3", SpawnA: "Red base", ...(st.spawnB ? { SpawnB: st.spawnB } : {}) })],
    mapMeta: () => (st.content === null ? null : { name: "duel-pit.lvl", size: 1, sha256: st.content || st.sha }),
    getMap: served,
  });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Duel").click();
  await settle();
  const submit = async () => { await part.querySelector("form").fire("submit"); for (let i = 0; i < 8; i++) await settle(); };
  return { fetch, part, submit };
}
const zoneError503 = () => [503, { error: { code: "zone_offline", message: "The zone is offline." } }];

test("Settings Save: after a save that held a spot, the form's baseline is the saved one: setting Lives back is sent; the held spot isn't, by a plain Save (website#509 review)", async () => {
  const st = { sha: "ab".repeat(32) };
  const { fetch, part, submit } = await duelForm(st);
  st.sha = "cd".repeat(32);
  await field(part, "Lives").type_("5");
  await field(part, "First spawn").type_("Blue base");
  await submit();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings").map((x) => x.settings), [{ Lives: "5" }]);
  assert.equal(field(part, "First spawn").value, "Red base", "the held box is back to the arena's value");
  // Lives set back to what it was: sent, not dropped as "nothing has changed"
  await field(part, "Lives").type_("3");
  await submit();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings").map((x) => x.settings), [{ Lives: "5" }, { Lives: "3" }], "the revert, and no spot");
  // placed again on the map read again (the form, closed by that Save, opened again): written
  await part.button("Settings of Duel").click();
  await settle();
  await field(part, "First spawn").type_("Blue base");
  await submit();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings").at(-1).settings, { SpawnA: "Blue base" });
});

test("Settings Save: when the map can't be read again after a hold, the spot is still held on the next Save (website#509 review)", async () => {
  const st = { sha: "ab".repeat(32), fail: false };
  const { fetch, part, submit } = await duelForm(st);
  st.sha = "cd".repeat(32);
  st.fail = true;
  await field(part, "First spawn").type_("Blue base");
  await submit();
  assert.match(words(part), /First spawn wasn't saved/);
  await field(part, "First spawn").type_("Blue base");
  await submit();
  assert.equal(sent(fetch, "set_arena_feature_settings").length, 0, "the old map's spot never written");
  assert.match(words(part), /duel-pit's map has changed since this form read it, so First spawn wasn't saved/);
});

test("Settings Save: an arena whose arena_content names no map (no folder of its own) checks the map get_map serves (website#509 review)", async () => {
  const st = { sha: "ab".repeat(32), content: null };
  const { fetch, part, submit } = await duelForm(st);
  await field(part, "First spawn").type_("Blue base");
  await submit();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings").map((x) => x.settings), [{ SpawnA: "Blue base" }], "the same map served: written");
  await part.button("Settings of Duel").click();
  await settle();
  st.sha = "cd".repeat(32);
  await field(part, "First spawn").type_("Red base");
  await submit();
  assert.equal(sent(fetch, "set_arena_feature_settings").length, 1, "another map served: held");
  assert.match(words(part), /duel-pit's map has changed since this form read it, so First spawn wasn't saved/);
  // and served none at all: held, saying the map couldn't be read
  st.fail = true;
  await field(part, "First spawn").type_("Red base");
  await submit();
  assert.equal(sent(fetch, "set_arena_feature_settings").length, 1);
  assert.match(words(part), /duel-pit's map couldn't be read to check it is still the one this form drew, so First spawn wasn't saved:/);
});

test("website#436: the classic modes the arena's settings make are offered beside the bundles, also with no room for another bundle", async () => {
  const BALLS = [{ section: "Soccer", key: "BallCount", type: { type: "int", min: 0, max: 8 }, value: null }];
  // without an owner setting for them: the Add part as before
  const plain = await openFeatures(fakeSite());
  assert.match(words(plain.part), /Add a bundle/);
  assert.equal(byLabel(plain.part, "Add Soccer"), undefined);
  // with one: offered after the bundles
  const { part } = await openFeatures(fakeSite({ settings: BALLS }));
  assert.match(words(part), /Add a game mode or bundle/);
  const offer = part.all().find((e) => e.tagName === "UL" && e.getAttribute("aria-label") === "Game modes and bundles you can add to duel-pit");
  assert.ok(offer, "the list says it holds game modes too");
  assert.deepEqual(offer.children.map((li) => li.children[0].children[0]._text), ["Flag run", "Soccer"]);
  // with no bundle to offer, the map's fit says nothing over the classic modes
  const only = await openFeatures(fakeSite({ settings: BALLS, catalogue: [] }));
  assert.ok(byLabel(only.part, "Add Soccer"));
  const note = only.part.all().find((e) => e.className === "hint of-offer-note");
  assert.ok(note && note.hidden, "no note that modes the map fits come first");
  assert.equal(byLabel(part, "Add Flag game"), undefined, "the zone doesn't let owners set the number of flags");
  // the arena has as many bundles as the zone allows: a classic mode is still offered, as it installs nothing
  const full = await openFeatures(fakeSite({ settings: BALLS, installed: [entry(ROUND, {}), entry(FLAG, {})] }));
  assert.match(words(full.part), /duel-pit has as many bundles as the zone allows: 2\. Remove one to add another\./);
  assert.ok(byLabel(full.part, "Add Soccer"));
  assert.equal(byLabel(full.part, "Add Flag run"), undefined);
  // "I know what I'm doing" lists bundles only, and says where a classic mode is set up
  await fullForm(full.part);
  assert.match(words(full.part), /Soccer and flag games are set up a step at a time, or setting by setting in the arena's All settings\./);
  // a co-mod adds nothing
  const race = await openFeatures(fakeSite({ settings: BALLS }), "Edit race");
  assert.equal(byLabel(race.part, "Add Soccer"), undefined);
});

test("website#436: rights: without arena_settings, no classic mode is offered", async () => {
  const BALLS = [{ section: "Soccer", key: "BallCount", type: { type: "int", min: 0, max: 8 }, value: null }];
  const ar = (caps) => ({ group: "g", level: "smod", from: "staff", record: null, caps: new Set(caps), bundles: new Set(caps) });
  const without = await ownerEditors(fakeSite({ settings: BALLS }), ZID, { parts: ["features"], rights: ar(["arena_features"]) });
  assert.equal(byLabel(without, "Add Soccer"), undefined);
  assert.ok(byLabel(without, "Add Flag run"), "the bundles as before");
  const withIt = await ownerEditors(fakeSite({ settings: BALLS }), ZID, { parts: ["features"], rights: ar(["arena_features", "arena_settings"]) });
  assert.ok(byLabel(withIt, "Add Soccer"));
  // zonelink_features gives a bundle's settings (`bundles`), but not set_arena_settings: no classic mode
  const zoneWide = { ...ar(["arena_features"]), bundles: new Set(["arena_features", "arena_settings"]) };
  const features = await ownerEditors(fakeSite({ settings: BALLS }), ZID, { parts: ["features"], rights: zoneWide });
  assert.equal(byLabel(features, "Add Soccer"), undefined);
  assert.ok(byLabel(features, "Add Flag run"));
});

test("rights: arena_features without arena_settings: no Settings, Look, Place it or Use it (website#509 review)", async () => {
  const ar = (caps) => ({ group: "g", level: "smod", from: "staff", record: null, caps: new Set(caps), bundles: new Set(caps) });
  const byAria = (box, re) => box.all().find((e) => e.getAttribute && re.test(e.getAttribute("aria-label") || ""));
  const hud = await ownerEditors(hudSite(), ZID, { parts: ["features"], rights: ar(["arena_features"]) });
  assert.equal(byAria(hud, /^Look of /), undefined, "no Look");
  assert.equal(hud.all().find((e) => e.tagName === "BUTTON" && /^Settings of /.test(e.textContent)), undefined, "no Settings");
  const both = await ownerEditors(hudSite(), ZID, { parts: ["features"], rights: ar(["arena_features", "arena_settings"]) });
  assert.ok(byAria(both, /^Look of CTF HUD$/), "Look with arena_settings");
  const spots = await ownerEditors(labelledSite([entry(HOLD, {}), entry(DUEL, {})]), ZID, { parts: ["features"], rights: ar(["arena_features"]) });
  assert.equal(byAria(spots, /^Place it/), undefined, "no Place it");
  assert.equal(byAria(spots, /^Use it/), undefined, "no Use it");
  const all = await ownerEditors(labelledSite([entry(HOLD, {}), entry(DUEL, {})]), ZID, { parts: ["features"], rights: ar(["arena_features", "arena_settings"]) });
  assert.ok(byAria(all, /^Place it/) && byAria(all, /^Use it/), "both with arena_settings");
});

test("Settings Save: boxes the player didn't edit follow what the arena now runs with, so a re-Save sends only the re-placed spot (website#509 review 2)", async () => {
  for (const withLives of [true, false]) {
    const st = { sha: "ab".repeat(32), spawnB: "rect:10,10,20,20" };
    const { fetch, part, submit } = await duelForm(st);
    // elsewhere: another map, and Second spawn set on it
    st.sha = "cd".repeat(32);
    await fetch(`/api/me/zones/${ZID}/ops`, { method: "POST", headers: {}, body: JSON.stringify({ op: "set_arena_feature_settings", args: { name: "duel-pit", id: "foundation.duel", settings: { SpawnB: "rect:30,30,40,40" } } }) });
    const before = sent(fetch, "set_arena_feature_settings").length;
    if (withLives) await field(part, "Lives").type_("5");
    await field(part, "First spawn").type_("Blue base");
    await submit();
    assert.match(words(part), /First spawn wasn't saved/);
    assert.equal(field(part, "Second spawn").value, "rect:30,30,40,40", "the box no one edited here shows the arena's value now");
    // First spawn placed again on the map read again, and Save
    await field(part, "First spawn").type_("Blue base");
    await submit();
    const after = sent(fetch, "set_arena_feature_settings").slice(before).map((x) => x.settings);
    assert.deepEqual(after, withLives ? [{ Lives: "5" }, { SpawnA: "Blue base" }] : [{ SpawnA: "Blue base" }], "only the re-placed key, never the old Second spawn");
  }
});

test("Settings Save: a box the player edits while the Save is under way keeps their text (website#509 review 2)", async () => {
  const st = { sha: "ab".repeat(32), spawnB: "rect:10,10,20,20" };
  const { part } = await duelForm(st);
  st.sha = "cd".repeat(32);
  await field(part, "Lives").type_("5");
  await field(part, "First spawn").type_("Blue base");
  const saving = part.querySelector("form").fire("submit");
  await field(part, "Second spawn").type_("rect:50,50,60,60");
  await saving;
  for (let i = 0; i < 8; i++) await settle();
  assert.match(words(part), /First spawn wasn't saved/);
  assert.equal(field(part, "Second spawn").value, "rect:50,50,60,60", "not put back to the arena's value");
});

// the words of the option a select shows
const shownWords = (s) => (s.children.find((o) => o.value === s.value) || { textContent: "" }).textContent;

test("a choice the owner may no longer pick shows as an option of its own and is kept: a Save sends no null for it until it's picked (website#509 note, website#511)", async () => {
  const fetch = fakeSite({ installed: [entry(ROUND, { RoundSecs: "300", Mode: "chaos" })] });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Round mode").click();
  await settle();
  const mode = field(part, "Mode");
  assert.match(shownWords(mode), /chaos.*can't pick it/, "chaos isn't among the owner's choices: the box shows it, saying so");
  assert.match(mode.children[0].textContent, /^Default/, "Default stays first, a pick of its own");
  await field(part, "Round length").type_("450");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings").map((a) => a.settings), [{ RoundSecs: "450" }], "Mode is left as the arena has it");
  // opened again, the box still keeps chaos: a Save of nothing changed sends nothing
  if (!part.querySelector("form")) { await part.button("Settings of Round mode").click(); await settle(); }
  const again = field(part, "Mode");
  assert.match(shownWords(again), /chaos/);
  await part.querySelector("form").fire("submit");
  await settle();
  assert.equal(sent(fetch, "set_arena_feature_settings").length, 1);
  assert.match(words(part), /Nothing has changed/);
  // picking the default on purpose changes the box (in a browser, a change event), and sends it
  again.value = "";
  assert.equal(again.value, "", "Default is an option the box can change to");
  await again.fire("change");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings")[1].settings, { Mode: null }, "picked: back to the default");
});

test("a kept choice follows the arena: changed elsewhere while the form is open, a later Save still leaves it alone (website#509 note)", async () => {
  // Duel with a Mode the owner may pick only two of; the arena runs a third
  const DUELM = { ...DUEL, settings: [...DUEL.settings, { key: "Mode", type: "choice", label: "Mode", choices: ["one", "two", "three", "four"] }], owner: { settings: { ...DUEL.owner.settings, Mode: { choices: ["one", "two"] } } } };
  const st = { sha: "ab".repeat(32) };
  const fetch = fakeSite({
    map: labelledMap(), catalogue: [CTF, DUELM, HOLD, RACE], more: MODE_LIST, installed: [entry(DUELM, { Lives: "3", SpawnA: "Red base", Mode: "three" })],
    mapMeta: () => ({ name: "duel-pit.lvl", size: 1, sha256: st.sha }),
    getMap: () => [200, { ok: { map: { name: "duel-pit.lvl", size: 1, sha256: st.sha, data: labelledMap() } } }],
  });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Duel").click();
  await settle();
  const submit = async () => { await part.querySelector("form").fire("submit"); for (let i = 0; i < 8; i++) await settle(); };
  assert.match(shownWords(field(part, "Mode")), /^three/);
  // elsewhere: the map changes, and the arena's Mode becomes another the owner can't pick
  st.sha = "cd".repeat(32);
  await fetch(`/api/me/zones/${ZID}/ops`, { method: "POST", headers: {}, body: JSON.stringify({ op: "set_arena_feature_settings", args: { name: "duel-pit", id: "foundation.duel", settings: { Mode: "four" } } }) });
  // a Save that holds the spot keeps the form open, and its boxes follow the arena
  await field(part, "Lives").type_("5");
  await field(part, "First spawn").type_("Blue base");
  await submit();
  assert.match(words(part), /First spawn wasn't saved/);
  assert.match(shownWords(field(part, "Mode")), /^four.*can't pick it/, "the box follows the arena to four");
  assert.equal(field(part, "Mode").children.filter((x) => /can't pick it/.test(x.textContent)).length, 1, "one such option, not three's too");
  const before = sent(fetch, "set_arena_feature_settings").length;
  await field(part, "Lives").type_("4");
  await submit();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings").slice(before).map((x) => x.settings), [{ Lives: "4" }],
    "Mode, four on the arena now, is neither sent back as three nor cleared");
});

/** Duel with a Mode the owner may pick only one or two of, the arena running `mode`, its map
    replaceable (st.sha), opened at its Settings. */
async function keptForm(mode) {
  const DUELM = { ...DUEL, settings: [...DUEL.settings, { key: "Mode", type: "choice", label: "Mode", choices: ["one", "two", "three", "four"] }], owner: { settings: { ...DUEL.owner.settings, Mode: { choices: ["one", "two"] } } } };
  const st = { sha: "ab".repeat(32) };
  const fetch = fakeSite({
    map: labelledMap(), catalogue: [CTF, DUELM, HOLD, RACE], more: MODE_LIST, installed: [entry(DUELM, { Lives: "3", SpawnA: "Red base", Mode: mode })],
    mapMeta: () => ({ name: "duel-pit.lvl", size: 1, sha256: st.sha }),
    getMap: () => [200, { ok: { map: { name: "duel-pit.lvl", size: 1, sha256: st.sha, data: labelledMap() } } }],
  });
  const { part } = await openFeatures(fetch);
  await part.button("Settings of Duel").click();
  await settle();
  const submit = async () => { await part.querySelector("form").fire("submit"); for (let i = 0; i < 8; i++) await settle(); };
  const elsewhere = (settings) => fetch(`/api/me/zones/${ZID}/ops`, { method: "POST", headers: {}, body: JSON.stringify({ op: "set_arena_feature_settings", args: { name: "duel-pit", id: "foundation.duel", settings } }) });
  const cantPick = () => field(part, "Mode").children.filter((x) => /can't pick it/.test(x.textContent)).map((x) => x.textContent);
  return { fetch, part, st, submit, elsewhere, cantPick };
}

test("a picked box drops the arena's old unpickable value once its Save moves the arena on: picked again, it can't be sent (website#512 review)", async () => {
  const { fetch, part, st, submit, cantPick } = await keptForm("three");
  const mode = field(part, "Mode");
  mode.value = "one";
  await mode.fire("change");
  st.sha = "cd".repeat(32); // the map is replaced: the spot placed now is held
  await field(part, "First spawn").type_("Blue base");
  await submit();
  assert.match(words(part), /First spawn wasn't saved/);
  assert.deepEqual(sent(fetch, "set_arena_feature_settings").map((x) => x.settings), [{ Mode: "one" }]);
  assert.equal(field(part, "Mode").value, "one", "the player's pick stays");
  assert.deepEqual(cantPick(), [], "three is the arena's no more, and is no longer offered");
  await field(part, "Lives").type_("4");
  await submit();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings").at(-1).settings, { Lives: "4" }, "Mode one, as the arena has it: not sent");
});

test("a picked box's option for the arena's value follows it to another unpickable value; picked, it sends nothing", async () => {
  const { fetch, part, st, submit, elsewhere, cantPick } = await keptForm("three");
  const mode = field(part, "Mode");
  mode.value = "two";
  await mode.fire("change");
  await elsewhere({ Mode: "four" });
  st.sha = "cd".repeat(32);
  await field(part, "Lives").type_("5");
  await field(part, "First spawn").type_("Blue base");
  await submit();
  assert.match(words(part), /First spawn wasn't saved/);
  // the Save wrote two over four; held, the form follows: the arena has two, the box shows two
  assert.equal(field(part, "Mode").value, "two");
  assert.deepEqual(cantPick(), []);
});

test("a kept option goes once the arena's value is one the owner can pick, changed elsewhere while the form is open", async () => {
  const { fetch, part, st, submit, elsewhere, cantPick } = await keptForm("three");
  assert.equal(cantPick().length, 1);
  await elsewhere({ Mode: "two" });
  st.sha = "cd".repeat(32);
  await field(part, "Lives").type_("5");
  await field(part, "First spawn").type_("Blue base");
  await submit();
  assert.match(words(part), /First spawn wasn't saved/);
  assert.equal(field(part, "Mode").value, "two", "the untouched box follows the arena");
  assert.deepEqual(cantPick(), [], "no option for three, which the arena no longer has");
  const before = sent(fetch, "set_arena_feature_settings").length;
  await field(part, "Lives").type_("4");
  await submit();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings").slice(before).map((x) => x.settings), [{ Lives: "4" }]);
});

/* ------------------------------------------------- the zone's own packs' look (website#549) */

/** An invented zone HUD pack with HUD_LOOK; the zone set its team colours, the arena its banner. */
const ZONE_HUD = (more = {}) => ({
  pack_id: "example.zone-hud", version: "1.0.0", sha256: "b".repeat(64), required: true, feature: false,
  zone: { "look.team_colors": "#112233;#445566" }, arena: { "look.banner": "neon" }, look: HUD_LOOK, ...more,
});
const packSite = (packs = [ZONE_HUD()], more = {}, extra = {}) => fakeSite({ zonePacks: packs, more: { owner_writes: ["settings", "look"], ...more }, ...extra });
const packWrites = (fetch) => sent(fetch, "set_arena_zone_pack").filter((a) => !a.dry_run);
const packDryRuns = (fetch) => sent(fetch, "set_arena_zone_pack").filter((a) => a.dry_run === true);
const until = async (cond, ms = DRY_RUN_GAP + 3000) => { const end = Date.now() + ms; while (!cond() && Date.now() < end) await tick(); };

test("website#549: zonePacksOf reads arena_zone_packs, leaving out packs without a look and any refusal", () => {
  const r = { ok: true, data: { ok: { arena: "duel-pit", packs: [ZONE_HUD(), { pack_id: "example.bare", version: "1.0.0", look: null }, { pack_id: "", look: HUD_LOOK }] } } };
  const list = zonePacksOf(r);
  assert.deepEqual(list.map((p) => p.pack_id), ["example.zone-hud"]);
  assert.deepEqual(list[0].arena, { "look.banner": "neon" });
  assert.deepEqual(list[0].zone, { "look.team_colors": "#112233;#445566" });
  assert.equal(list[0].required, true);
  assert.equal(list[0].feature, false);
  assert.deepEqual(zonePacksOf({ ok: false, data: { error: { code: "unknown_op" } } }), []);
  assert.deepEqual(zonePacksOf(null), []);
});

test("website#549: an owner opens a zone pack's Look for the arena, the zone's values beneath, checked then applied with set_arena_zone_pack", async () => {
  const fetch = packSite();
  const { part } = await openFeatures(fetch);
  assert.deepEqual(sent(fetch, "arena_zone_packs"), [{ name: "duel-pit" }], "the arena's zone packs asked once");
  const zp = group(part, "Zone packs");
  assert.ok(zp, "a Zone packs part");
  assert.match(words(zp), /example\.zone-hud 1\.0\.0/);
  assert.match(words(zp), /Required/);
  await byLabel(zp, "Look of example.zone-hud").click();
  await settle();
  const box = lookBox(zp);
  assert.ok(box, "the Look editor, in the Zone packs part");
  assert.equal(lookRow(box, "banner").all().find((e) => e.type === "radio" && e.checked).value, "neon", "the arena's own value");
  assert.deepEqual(lookRow(box, "team_colors").all().filter((e) => e.className.includes("lk-hex")).map((e) => e.value), ["#112233", "#445566"], "else the zone's");
  assert.ok(!box.all().some((e) => /lk-locked/.test(e.className)), "every look setting is the owner's: a zone pack has no [owner]");
  await lookRow(box, "capture_text").querySelector("input").type_("{team} SCORES");
  await box.button("Save…").click();
  await until(() => packDryRuns(fetch).length === 1 && !box.button("Save…").disabled);
  assert.deepEqual(packDryRuns(fetch), [{ name: "duel-pit", pack_id: "example.zone-hud", settings: { "look.capture_text": "{team} SCORES" }, dry_run: true }], "the zone checks first");
  assert.equal(packWrites(fetch).length, 0, "Save… only reviews");
  assert.match(words(box), /The zone checked these and would take them/);
  await box.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(packWrites(fetch), [{ name: "duel-pit", pack_id: "example.zone-hud", settings: { "look.capture_text": "{team} SCORES" } }]);
  assert.match(words(box), /Applied\. Players in the arena see the new look now\./);
  assert.equal(writes(fetch).length, 0, "no bundle's settings are written");
  // the zone's answer is the arena's values now: the reset takes both away
  await box.button("Reset to the zone's look").click();
  await settle();
  await box.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(packWrites(fetch)[1].settings, { "look.banner": null, "look.capture_text": null });
});

test("website#549: the zone's dry run refuses a value: it shows on its control and nothing is written", async () => {
  const fetch = packSite([ZONE_HUD()], {}, { packDry: [{ arena: "duel-pit", key: "look.banner", problem: "invalid" }] });
  const { part } = await openFeatures(fetch);
  const zp = group(part, "Zone packs");
  await byLabel(zp, "Look of example.zone-hud").click();
  await settle();
  const box = lookBox(zp);
  const classic = lookRow(box, "banner").all().find((e) => e.type === "radio" && e.value === "classic");
  for (const r of lookRow(box, "banner").all().filter((e) => e.type === "radio")) r.checked = r === classic;
  await classic.fire("change");
  await box.button("Save…").click();
  await until(() => packDryRuns(fetch).length === 1 && !box.button("Save…").disabled);
  assert.match(words(lookRow(box, "banner")), /The zone did not take this value in duel-pit\./);
  assert.equal(packWrites(fetch).length, 0);
});

test("website#549: a pack a bundle running here carries, a zone that doesn't let owners set looks, and no rights: no Look button, and why", async () => {
  const cases = [
    [packSite([ZONE_HUD({ feature: true })]), {}, /its look comes from that bundle's Look/],
    [packSite([ZONE_HUD()], { owner_writes: ["settings"] }), {}, /doesn't let owners change looks/],
    [packSite(), { rights: { caps: new Set(["arena_bots"]), bundles: new Set() } }, /Your rights in this arena don't include its looks/],
  ];
  for (const [fetch, opts, why] of cases) {
    const body = await ownerEditors(fetch, ZID, { arena: "duel-pit", ...opts });
    await settle();
    const zp = group(group(body, "Bundles"), "Zone packs");
    assert.ok(zp, `the part is shown: ${why}`);
    assert.equal(byLabel(zp, "Look of example.zone-hud"), undefined, `no Look: ${why}`);
    assert.match(words(zp), why);
  }
});

test("website#549: no Zone packs part for a site or zone that doesn't know arena_zone_packs, or for none with a look", async () => {
  const older = [409, { error: { code: "zone_error", message: "", zone_code: "unknown_op", detail: {} } }];
  for (const [fetch, why] of [[fakeSite(), "the site's unknown_op"], [fakeSite({ packsRefuse: older }), "an older zone's unknown_op"], [packSite([]), "no packs"]]) {
    const { part, here } = await openFeatures(fetch);
    assert.equal(group(part, "Zone packs"), undefined, why);
    assert.ok(here, `the rest as before: ${why}`);
  }
});

test("website#549 review: any other refusal of arena_zone_packs shows the Zone packs part, saying why, not nothing", async () => {
  const cases = [
    [[503, { error: { code: "zone_busy", message: "" } }], /The zone is busy with other requests\. Try again in a moment\./],
    [[504, { error: { code: "zone_timeout", message: "" } }], /The zone did not answer in time\. Try again in a moment\./],
    [[409, { error: { code: "zone_error", message: "", zone_code: "forbidden", detail: {} } }], /Your rights in this zone don't let you see this arena's zone packs\./],
  ];
  for (const [refusal, why] of cases) {
    const { part, here } = await openFeatures(packSite([ZONE_HUD()], {}, { packsRefuse: refusal }));
    const zp = group(part, "Zone packs");
    assert.ok(zp, `the part is shown: ${why}`);
    assert.match(words(zp), why);
    assert.equal(byLabel(zp, "Look of example.zone-hud"), undefined, "and no Look");
    assert.ok(here, "the rest as before");
  }
});

test("website#549 review: packsUnknown and a zone pack refusal's words", () => {
  const zoneErr = (zone_code) => ({ ok: false, status: 409, data: { error: { code: "zone_error", zone_code, detail: {} } }, error: { code: "zone_error", message: "" } });
  assert.equal(packsUnknown({ ok: false, status: 400, data: null, error: { code: "unknown_op", message: "" } }), true);
  assert.equal(packsUnknown(zoneErr("unknown_op")), true);
  for (const r of [zoneErr("forbidden"), { ok: false, error: { code: "zone_busy" } }, { ok: false, error: { code: "network" } }, null, { ok: true, data: { ok: { packs: [] } } }]) {
    assert.equal(packsUnknown(r), false, JSON.stringify(r));
  }
  const zm = () => "the zone's words";
  assert.equal(zonePackRefusal(zoneErr("name_refused"), zm), "Zone pack looks can't be set in a numbered arena.");
  assert.match(zonePackRefusal(zoneErr("no_such_pack"), zm), /The zone no longer has that pack\./);
  assert.match(zonePackRefusal(zoneErr("forbidden"), zm), /zone pack looks/);
  assert.equal(zonePackRefusal(zoneErr("forbidden"), zm, {}, { read: true }), "Your rights in this zone don't let you see this arena's zone packs.", "arena_zone_packs is a read: its forbidden is the rights, not the operator (website#549 review)");
  assert.doesNotMatch(zonePackRefusal(zoneErr("forbidden"), zm, {}, { read: true }), /operator/);
  assert.equal(featureRefusal(zoneErr("name_refused"), zm), "Zone pack looks can't be set in a numbered arena.");
  assert.match(featureRefusal(zoneErr("forbidden"), zm), /bundles owners may add/, "a bundle's forbidden keeps its words");
});

test("website#549: with the zone's OwnerLookText off, text is locked for an owner, but not for zonelink_features staff", async () => {
  for (const [rights, locked] of [[undefined, true], [{ caps: new Set(["arena_settings", "zonelink_features"]), bundles: new Set(["arena_settings"]) }, false]]) {
    const fetch = packSite([ZONE_HUD()], { owner_look_text: "off" });
    const body = await ownerEditors(fetch, ZID, { arena: "duel-pit", ...(rights ? { rights } : {}) });
    await settle();
    const zp = group(group(body, "Bundles"), "Zone packs");
    await byLabel(zp, "Look of example.zone-hud").click();
    await settle();
    const row = lookRow(lookBox(zp), "capture_text");
    assert.equal(/lk-locked/.test(row.className), locked, rights ? "staff" : "an owner");
    assert.equal(/lk-locked/.test(lookRow(lookBox(zp), "banner").className), false, "other settings stay the owner's");
  }
});
