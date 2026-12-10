// Unit tests for an arena's own features on My zones' Owned arenas tab (static/zone-owner-features.js,
// zone-link 0.5.0 "Owner features", and 0.10.0 for co-moderators): an owner adds a feature the zone
// lists for owners, changes the settings its [owner] allows within their limits, picks its layout,
// and removes it; a co-moderator changes the settings only. And the layout among the Features tab's
// settings (static/zone-features.js). Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { page, tick } from "./dom.mjs";
import { mount } from "../../static/zones.js";
import {
  zoneHasOwnerFeatures, featuresMax, ownerList, ownerOf, ownerFields, installable, settingsArgs,
  installArgs, fieldProblem, valueWords, stateWords, featureRefusal, FEATURES_DEFAULT,
} from "../../static/zone-owner-features.js";
import { schemaFor, packChoiceSettings } from "../../static/zone-features.js";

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
const entry = (f, settings = {}, state = "running") => ({ id: f.id, version: f.version, sha256: "a".repeat(64), name: f.name, module: "m", pack: null, settings, state, error: null });

/** The site and a zone where Nova owns duel-pit (Round mode installed) and helps with race. */
function fakeSite({ refuse = {}, more = {}, ops = OPS, installed = [entry(ROUND, { RoundSecs: "300" })] } = {}) {
  const calls = [];
  let features = structuredClone(installed);
  const zoneError = (zone_code, detail = {}) => [409, { error: { code: "zone_error", message: "The zone said no.", zone_code, detail } }];
  const answer = (op, a) => {
    if (refuse[op]) return zoneError(...refuse[op]);
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ["read", "arenas"], ops, arenas: policy(more) } }];
      case "list_my_arenas": return [200, { ok: { arenas: [rec("duel-pit", "nova")], helping: [rec("race", "vega", ["nova"])] } }];
      case "arena_log": return [200, { ok: { events: [] } }];
      case "arena_content": return [200, { ok: { arena: a.name, settings: [], map: null, pending_map: null, files: [], pack: null, features } }];
      case "set_arena_feature_settings": {
        const f = features.find((x) => x.id === a.id);
        const changes = [];
        for (const [k, v] of Object.entries(a.settings)) {
          changes.push({ key: k, old: f.settings[k] ?? null, new: v });
          if (v === null) delete f.settings[k]; else f.settings[k] = v;
        }
        return [200, { ok: { arena: a.name, changes, feature: f } }];
      }
      case "install_arena_feature": {
        const cat = [ROUND, FLAG].find((x) => x.id === a.id);
        const f = entry(cat, a.settings || {});
        features.push(f);
        return [200, { ok: { arena: a.name, feature: f } }];
      }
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
    else if (path === `/api/me/zones/${ZID}/ops`) res = answer(body.op, body.args || {});
    else if (path === `/api/me/zones/${ZID}/catalogue`) res = [200, { features: [FLAG, ROUND, STAFF], blocked: false, installed_known: false }];
    else res = [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  return fetch;
}

async function openTab(fetch) {
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: `#zone=${ZID}&tab=owned` }, window: {} });
  await settle();
  return root.querySelector("#zone-body");
}
const sent = (fetch, op) => fetch.calls.filter((c) => c.key.endsWith("/ops") && c.body.op === op).map((c) => c.body.args);
const group = (node, title) => node.all().find((e) => e.getAttribute("role") === "group" && e.children[0] && e.children[0]._text === title);
const byLabel = (node, label) => node.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === label);
const field = (node, label) => {
  const l = node.all().find((e) => e.tagName === "LABEL" && e._text === label);
  return (l && node.all().find((e) => e.id === l.getAttribute("for"))) || undefined;
};
const words = (node) => node.textContent;
async function openFeatures(fetch, button = "Change duel-pit") {
  const body = await openTab(fetch);
  await body.button(button).click();
  await settle();
  return { body, part: group(body, "Features") };
}

/* ------------------------------------------------------------ pure parts */

test("a zone has owner features when zone_info lists all three ops; its limit and list", () => {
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
  assert.deepEqual(Object.keys(by), ["RoundSecs", "Mode", "Greeting", "layout"], "matched without regard to case, spelled as the module does");
  assert.deepEqual([by.RoundSecs.min, by.RoundSecs.max], [60, 900]);
  assert.deepEqual(by.Mode.choices, ["solo", "teams"]);
  assert.equal(by.Greeting.max, 20);
  assert.deepEqual(by.layout.choices, ["classic", "big-score"]);
  assert.equal(by.layout.choice_names["big-score"], "Big score");
  assert.deepEqual(elsewhere, ["Base"], "a map-bound setting is set on the zone");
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
    { Mode: "solo", Greeting: "Hi" }, "defaults are left to the feature");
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

test("each owner feature refusal has its own plain sentence", () => {
  const zr = (zone_code, detail = {}) => ({ ok: false, error: { code: "zone_error", message: "x" }, data: { error: { code: "zone_error", zone_code, detail, message: "x" } } });
  const fallback = () => "FALLBACK";
  assert.match(featureRefusal(zr("not_for_owners"), fallback), /only the zone's staff/);
  assert.match(featureRefusal(zr("forbidden"), fallback), /operator lists which features/);
  assert.match(featureRefusal(zr("wrong_version"), fallback), /another version/);
  assert.match(featureRefusal(zr("limit_reached", { limit: "features" }), fallback), /as many features as the zone allows/);
  assert.match(featureRefusal(zr("limit_reached", { limit: "arenas" }), fallback), /as many arenas/);
  assert.match(featureRefusal(zr("limit_reached", { limit: "per_minute" }), fallback), /in a minute/);
  assert.match(featureRefusal(zr("bad_settings", { settings: [{ key: "roundsecs", problem: "invalid" }] }), fallback, { roundsecs: "Round length" }),
    /did not take the value for Round length/);
  assert.match(featureRefusal(zr("in_use"), fallback), /needs this one/);
  assert.match(featureRefusal(zr("not_installed"), fallback), /brought up to date/);
  assert.match(featureRefusal({ ok: false, error: { code: "not_official" } }, fallback), /catalogue/);
  assert.equal(featureRefusal({ ok: false, error: { code: "zone_offline" } }, fallback), "FALLBACK");
});

test("the Features tab's forms have the layout, by name, with the pack's first as default", () => {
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

test("an owner sees the arena's features and changes their settings within the limits", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  assert.ok(part, "a Features part");
  assert.match(words(part), /Round mode 0\.2\.0/);
  assert.match(words(part), /Running/);
  assert.match(words(part), /1 of the 2 features the zone allows/);
  await part.button("Settings of Round mode").click();
  await settle();
  assert.match(words(part), /Set on the zone, not here: Base/);
  const round = field(part, "Round length");
  assert.equal(round.value, "300", "the arena's own value");
  const layout = field(part, "Layout");
  assert.equal(layout.tagName, "SELECT");
  const opts = layout.children.map((o) => [o.value, o._text]);
  assert.deepEqual(opts, [["", "Default (Classic)"], ["classic", "Classic"], ["big-score", "Big score"]]);
  // Out of the owner's range: said here, the zone is not asked.
  await round.type_("1000");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.match(words(part), /Round length: At most 900 seconds/);
  assert.equal(sent(fetch, "set_arena_feature_settings").length, 0);
  await round.type_("450");
  layout.value = "big-score";
  await layout.fire("change");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [
    { name: "duel-pit", id: "example.round-mode", settings: { RoundSecs: "450", layout: "big-score" } },
  ]);
  assert.match(words(part), /Saved\. Round length: 450 seconds; Layout: Big score\./);
});

test("an owner adds a listed feature with its settings, and the count says the arena is full", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  const pick = field(part, "Feature");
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
  assert.match(words(part), /duel-pit has as many features as the zone allows: 2\. Remove one/);
});

test("an owner removes a feature after saying so twice", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  await byLabel(part, "Remove Round mode").click();
  await settle();
  assert.equal(sent(fetch, "remove_arena_feature").length, 0, "one click only asks");
  assert.match(words(part), /Remove Round mode from duel-pit\? Its settings here go with it\./);
  await part.button("Remove Round mode").click();
  await settle();
  assert.deepEqual(sent(fetch, "remove_arena_feature"), [{ name: "duel-pit", id: "example.round-mode" }]);
  assert.match(words(part), /No features in your arena yet\./);
  assert.match(words(part), /Removed Round mode from duel-pit\./);
});

test("a refusal is said in plain words, and a feature that is gone is read again", async () => {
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
  assert.match(words(p2), /does not have this feature/);
  assert.equal(sent(gone, "arena_content").length, before + 1, "the arena is read again");
});

test("a co-moderator changes a feature's settings, and neither adds nor removes", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch, "Change race");
  assert.ok(part, "a Features part for the arena they help with");
  assert.equal(byLabel(part, "Remove Round mode"), undefined);
  assert.equal(field(part, "Feature"), undefined, "no Add");
  await part.button("Settings of Round mode").click();
  await settle();
  const mode = field(part, "Mode");
  mode.value = "solo";
  await mode.fire("change");
  await part.querySelector("form").fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "set_arena_feature_settings"), [{ name: "race", id: "example.round-mode", settings: { Mode: "solo" } }]);
});

test("a feature taken off the operator's list keeps running and can only be removed", async () => {
  const fetch = fakeSite({ more: { owner_list: ["example.flag-run"] } });
  const { part } = await openFeatures(fetch);
  assert.equal(part.button("Settings of Round mode"), null);
  assert.match(words(part), /no longer lists it for owners: it keeps running, and you can still remove it/);
  assert.ok(byLabel(part, "Remove Round mode"));
});

test("a zone without the owner feature ops shows no Features part; one listing none says so", async () => {
  const fetch = fakeSite({ ops: OPS.filter((o) => !o.includes("feature")) });
  const body = await openTab(fetch);
  await body.button("Change duel-pit").click();
  await settle();
  assert.equal(group(body, "Features"), undefined);
  assert.equal(fetch.calls.filter((c) => c.key.endsWith("/catalogue")).length, 0, "the catalogue is not read");

  const none = fakeSite({ more: { owner_may: "none", owner_list: [] } });
  const { part } = await openFeatures(none);
  assert.match(words(part), /lists no features for owners/);
});

test("with no settings editor allowed, the Features part still opens the editors", async () => {
  const fetch = fakeSite({ more: { owner_writes: [] } });
  const { body, part } = await openFeatures(fetch);
  assert.ok(part);
  assert.equal(group(body, "Settings"), undefined, "the zone allows no settings writes");
});
