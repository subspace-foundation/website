// Unit tests for the game mode wizard (static/mode-wizard.js): an arena's owner picks a mode, is
// walked through the settings its publisher lets owners set, group by group, places what it needs
// on the arena's map, has the map checked, reads a plain summary, and installs it. Each of the
// catalogue's modes (capture the flag, duel, hold the base, escort) goes through it here, as
// invented catalogue entries shaped like the Foundation's. Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { page, tick } from "./dom.mjs";
import { mount } from "../../static/zones.js";
import {
  EXPERIENCES, modePicture, modeSteps, stepNames, matchingRegion, mapProblems, stopsInstall,
  summaryLine, modeSummary,
} from "../../static/mode-wizard.js";
import { ownerFields } from "../../static/zone-owner-features.js";
import { mapOf, fromB64 } from "../../static/map-place.js";
import { Elvl } from "../../static/map/elvl.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";
const ZONE = { zone_id: ZID, owner: false, online: true, software: "oss-server 0.8.0", ops: [], scopes: ["read", "arenas"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const OPS = ["zone_info", "list_my_arenas", "arena_log", "arena_content", "get_map",
  "install_arena_feature", "set_arena_feature_settings", "remove_arena_feature"];

/* ------------------------------------------------------------ the catalogue */

const CTF = {
  id: "foundation.ctf", version: "0.2.0", name: "Capture the flag", summary: "Two teams, a flag each: bring theirs home to score.",
  settings: [
    { key: "BaseA", type: "region", label: "Base of the first team", group: "Map" },
    { key: "BaseB", type: "region", label: "Base of the second team", group: "Map" },
    { key: "NameA", type: "text", label: "First team's name", group: "Teams", default: "Red", max: 16 },
    { key: "NameB", type: "text", label: "Second team's name", group: "Teams", default: "Blue", max: 16 },
    { key: "CapturesToWin", type: "int", label: "Captures to win", group: "Rules", default: 3, min: 1, max: 20 },
    { key: "RoundSecs", type: "int", label: "Round length", group: "Rules", default: 600, min: 60, max: 3600, unit: "seconds" },
    { key: "OverSecs", type: "int", label: "Pause between rounds", group: "Rules", default: 10, min: 0, max: 120, unit: "seconds", advanced: true },
  ],
  owner: { settings: { BaseA: {}, BaseB: {}, NameA: {}, NameB: {}, CapturesToWin: { max: 10 }, RoundSecs: {}, OverSecs: {} } },
  pack_settings: {}, versions: {},
};
const DUEL = {
  id: "foundation.duel", version: "0.1.0", name: "Duel", summary: "One against one, a few lives each.",
  settings: [
    { key: "Lives", type: "int", label: "Lives", group: "Rules", default: 3, min: 1, max: 20 },
    { key: "SpawnA", type: "region", label: "First player's spawn", group: "Map" },
    { key: "SpawnB", type: "region", label: "Second player's spawn", group: "Map" },
  ],
  owner: { settings: { Lives: { max: 9 }, SpawnA: {}, SpawnB: {} } }, pack_settings: {}, versions: {},
};
const BASE_DUEL = {
  id: "foundation.base-duel", version: "0.1.0", name: "Base duel", summary: "Break into the other base.",
  settings: [
    { key: "SpawnA", type: "region", label: "First team's spawn", group: "Map" },
    { key: "SpawnB", type: "region", label: "Second team's spawn", group: "Map" },
    { key: "GoalA", type: "region", label: "First team's win point", group: "Map", default: "base-duel:SpawnB" },
    { key: "GoalB", type: "region", label: "Second team's win point", group: "Map", default: "base-duel:SpawnA" },
    { key: "WinBy", type: "choice", label: "Reaching the win point", group: "Map", choices: ["touch", "flag"], default: "touch" },
    { key: "TeamA", type: "freq", label: "First team's frequency", group: "Teams", default: 0 },
    { key: "Respawn", type: "bool", label: "Respawn", group: "Rules", default: true },
    { key: "WinsNeeded", type: "int", label: "Round wins for the match", group: "Rules", default: 2, min: 1, max: 9 },
  ],
  owner: { settings: { SpawnA: {}, SpawnB: {}, GoalA: {}, GoalB: {}, WinBy: {}, Respawn: {}, WinsNeeded: { max: 5 } } },
  pack_settings: {}, versions: {},
};
const HOLD = {
  id: "foundation.hold-base", version: "0.1.0", name: "Hold the base", summary: "Keep one base clear of the other team.",
  settings: [
    { key: "Base", type: "region", label: "The base", group: "Map" },
    { key: "HoldSecs", type: "int", label: "Seconds to win", group: "Rules", default: 120, min: 10, max: 900, unit: "seconds" },
  ],
  owner: { settings: { Base: {}, HoldSecs: { min: 30, max: 600 } } }, pack_settings: {}, versions: {},
};
const ESCORT = {
  id: "foundation.escort", version: "0.2.0", name: "Escort", summary: "Move the beacon along its route.",
  settings: [
    { key: "Route", type: "path", label: "Beacon route", group: "Map", min: 2, max: 32 },
    { key: "Checkpoints", type: "stops", path: "Route", label: "Checkpoints", group: "Map", max: 8 },
    { key: "AttackerSpawns", type: "staged_regions", label: "Attacker spawns", group: "Map" },
    { key: "AttackerAdvance", type: "int", label: "Checkpoints per attacker stage", group: "Map", default: 2, min: 1, max: 8 },
    { key: "SwapSides", type: "bool", label: "Swap sides each round", group: "Teams", default: true },
    { key: "SetupSecs", type: "int", label: "Setup time", group: "Timing", default: 20, min: 5, max: 120, unit: "seconds" },
  ],
  owner: { settings: { Route: {}, Checkpoints: {}, AttackerSpawns: {}, AttackerAdvance: {}, SwapSides: {}, SetupSecs: {} } },
  pack_settings: {}, versions: {},
};
/** A feature with no map at all, and no groups. */
const CHIMES = {
  id: "example.chimes", version: "1.0.0", name: "Chimes", summary: "A chime on each kill.",
  settings: [{ key: "Volume", type: "int", label: "Volume", default: 5, min: 0, max: 10 }],
  owner: { settings: { Volume: {} } }, pack_settings: {}, versions: {},
};
const MODES = [CTF, DUEL, HOLD, ESCORT, CHIMES];

/* ------------------------------------------------------------ the map */

function bmpStub() {
  const b = new Uint8Array(54 + 1024 + 4); b[0] = 0x42; b[1] = 0x4d; new DataView(b.buffer).setUint32(2, b.length, true);
  new DataView(b.buffer).setUint32(10, 54 + 1024, true); return b;
}
/** A map as base64: `regions` [{name, x, y, w, h}], and a wall from (300, 500) to (300, 509). */
function mapB64(regions = [{ name: "North Base", x: 100, y: 100, w: 5, h: 5 }, { name: "South Base", x: 100, y: 900, w: 5, h: 5 }]) {
  const prefix = Elvl.withRegions(null, regions.map((r) => ({ name: r.name, tiles: Elvl.rect(r.x, r.y, r.w, r.h) })), { bmp: bmpStub() });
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
const mapOfB64 = (b64) => mapOf(fromB64(b64));

/* ------------------------------------------------------------ the site */

const entry = (f, settings = {}) => ({ id: f.id, version: f.version, sha256: "a".repeat(64), name: f.name, module: "m", pack: null, settings, state: "running", error: null });

function fakeSite({ catalogue = MODES, map = mapB64(), installed = [] } = {}) {
  const calls = [];
  const features = structuredClone(installed);
  const answer = (op, a) => {
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ["read", "arenas"], ops: OPS, arenas: {
        mode: "auto", per_player: 1, per_day: 5, archive_after_days: 30, templates: ["default"], owner_writes: ["settings"],
        owner_may: "listed", owner_list: catalogue.map((m) => m.id), features_max: 5, comods_max: 2,
      } } }];
      case "list_my_arenas": return [200, { ok: { arenas: [{ name: "duel-pit", owner: "nova", state: "active", template: "default", pitch: "A pit.", reason: null }], helping: [] } }];
      case "arena_log": return [200, { ok: { events: [] } }];
      case "arena_content": return [200, { ok: { arena: a.name, settings: [], map: null, pending_map: null, files: [], pack: null, features } }];
      case "get_map": return map ? [200, { ok: { map: { name: "duel-pit.lvl", size: 1, sha256: "ab", data: map } } }] : [409, { error: { code: "zone_error", message: "No map.", zone_code: "not_found", detail: {} } }];
      case "install_arena_feature": {
        const f = entry(catalogue.find((x) => x.id === a.id), a.settings || {});
        features.push(f);
        return [200, { ok: { arena: a.name, feature: f } }];
      }
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ key: `${init.method} ${path}`, body });
    let res;
    if (path === "/api/me/zones") res = [200, { zones: [ZONE] }];
    else if (path === `/api/me/zones/${ZID}/ops`) res = answer(body.op, body.args || {});
    else if (path === `/api/me/zones/${ZID}/catalogue`) res = [200, { features: catalogue, blocked: false, installed_known: false }];
    else res = [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  return fetch;
}

const sent = (fetch, op) => fetch.calls.filter((c) => c.key.endsWith("/ops") && c.body.op === op).map((c) => c.body.args);
const group = (node, title) => node.all().find((e) => e.getAttribute("role") === "group" && e.children[0] && e.children[0]._text === title);
const field = (node, label) => {
  const l = node.all().find((e) => e.tagName === "LABEL" && e._text === label);
  return (l && node.all().find((e) => e.id === l.getAttribute("for"))) || undefined;
};
const words = (node) => node.textContent;
const card = (part, name) => part.all().find((e) => e.tagName === "BUTTON" && e.className.includes("mw-card") && e.children.some((c) => c._text === name));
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
const press = async (part, text) => {
  const b = part.button(text);
  assert.ok(b, `a button "${text}" in: ${words(part).slice(0, 400)}`);
  await b.click();
  await settle();
};

async function openFeatures(fetch, hash = `#zone=${ZID}&tab=owned`) {
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash }, window: {} });
  await settle();
  const body = root.querySelector("#zone-body");
  if (!hash.includes("arena=")) { await body.link("Edit duel-pit").click(); await settle(); }
  return { body, part: group(body, "Features") };
}

/* ------------------------------------------------------------ pure parts */

test("the first question has three answers, and each mode has a picture of its own or the plain one", () => {
  assert.deepEqual(EXPERIENCES.map((x) => x.label), ["Yes", "No", "I know what I'm doing"]);
  assert.equal(modePicture("foundation.ctf"), "/static/modes/ctf.svg");
  assert.equal(modePicture("foundation.hold-base"), "/static/modes/hold-base.svg");
  assert.equal(modePicture("example.chimes"), "/static/modes/mode.svg");
});

test("each mode's steps: a step per group in the module's order, the Map step last and only with map settings", () => {
  const steps = (m) => modeSteps(ownerFields(m, m.version).fields).map((s) => [s.title, s.fields.map((f) => f.key)]);
  assert.deepEqual(steps(CTF), [
    ["Teams", ["NameA", "NameB"]],
    ["Rules", ["CapturesToWin", "RoundSecs", "OverSecs"]],
    ["Map", ["BaseA", "BaseB"]],
  ]);
  assert.deepEqual(steps(DUEL), [["Rules", ["Lives"]], ["Map", ["SpawnA", "SpawnB"]]]);
  assert.deepEqual(steps(HOLD), [["Rules", ["HoldSecs"]], ["Map", ["Base"]]]);
  // Base duel's Map step asks for both spawns and both win points; the zone keeps the teams.
  assert.deepEqual(steps(BASE_DUEL), [
    ["Rules", ["Respawn", "WinsNeeded"]],
    ["Map", ["SpawnA", "SpawnB", "GoalA", "GoalB", "WinBy"]],
  ]);
  // Escort's spawns are placed with its route; its "Map" group's number goes with the map.
  assert.deepEqual(steps(ESCORT), [
    ["Teams", ["SwapSides"]],
    ["Timing", ["SetupSecs"]],
    ["Map", ["Route", "Checkpoints", "AttackerSpawns", "AttackerAdvance"]],
  ]);
  assert.deepEqual(steps(CHIMES), [["Settings", ["Volume"]]], "no groups, no map: one step and no Map");
  assert.deepEqual(stepNames(modeSteps(ownerFields(HOLD, "0.1.0").fields)), ["Mode", "Rules", "Map", "Review"]);
  assert.deepEqual(stepNames(null), ["Mode", "Settings", "Review"]);
  // Advanced settings come last in their step, and questions come from the group's name.
  const adv = modeSteps([{ key: "A", group: "Rules", advanced: true }, { key: "B", group: "Rules" }]);
  assert.deepEqual(adv[0].fields.map((f) => f.key), ["B", "A"]);
  assert.equal(adv[0].question, "How is a round won?");
  assert.equal(modeSteps([{ key: "A", group: "Weather" }])[0].question, "Weather");
});

test("the map check: a base with no region and no rectangle, a name the map lacks, a route through walls", () => {
  const map = mapOfB64(mapB64());
  const ctf = ownerFields(CTF, "0.2.0").fields;
  let p = mapProblems(ctf, { BaseA: "North Base", BaseB: "" }, map);
  assert.deepEqual(p.map((x) => [x.key, x.kind]), [["BaseB", "unplaced"]]);
  assert.match(p[0].say, /Base of the second team is not set, and no region of this map is picked for it\. Click one, or drag a rectangle/);
  assert.equal(stopsInstall(p[0]), true);
  p = mapProblems(ctf, { BaseA: "East Base", BaseB: "rect:10,10,20,20" }, map);
  assert.deepEqual(p.map((x) => [x.key, x.kind]), [["BaseA", "no_region"]]);
  assert.match(p[0].say, /this map has no region called East Base/);
  assert.deepEqual(mapProblems(ctf, { BaseA: "north base", BaseB: "rect:10,10,20,20" }, map), [], "any case, and a rectangle needs no region");
  // A map with no regions says so; one with a region named like the setting offers it.
  const bare = mapOfB64(mapB64([]));
  assert.match(mapProblems(ctf, {}, bare)[0].say, /this map has no regions\. Drag a rectangle on the map to mark it\./);
  const hold = ownerFields(HOLD, "0.1.0").fields;
  const named = mapOfB64(mapB64([{ name: "the base", x: 400, y: 400, w: 9, h: 9 }]));
  assert.equal(matchingRegion(hold[0], named).name, "the base");
  p = mapProblems(hold, {}, named);
  assert.equal(p[0].region, "the base");
  assert.match(p[0].say, /This map has a region called the base: use it, or drag a rectangle/);
  // A route through the wall at x 300 is said where, and does not stop the install.
  const esc = ownerFields(ESCORT, "0.2.0").fields;
  p = mapProblems(esc, { Route: "290, 505; 310, 505", AttackerSpawns: "North Base" }, map);
  assert.deepEqual(p.map((x) => [x.key, x.kind]), [["Route", "walls"]]);
  assert.match(p[0].say, /Beacon route crosses 1 wall tile, first at 300, 505: ships can't fly through\./);
  assert.equal(stopsInstall(p[0]), false);
  // Spawns in stages: needed, and each name a region of the map unless it is a rectangle.
  p = mapProblems(esc, { Route: "290, 400; 310, 400" }, map);
  assert.deepEqual(p.map((x) => [x.key, x.kind]), [["AttackerSpawns", "unplaced"]]);
  assert.match(p[0].say, /Attacker spawns is not set\. Click regions or drag rectangles on the map, a stage at a time\./);
  assert.equal(stopsInstall(p[0]), true);
  p = mapProblems(esc, { Route: "290, 400; 310, 400", AttackerSpawns: "rect:10,10,20,20, North Base; Moon" }, map);
  assert.deepEqual(p.map((x) => [x.key, x.kind]), [["AttackerSpawns", "no_region"]]);
  assert.match(p[0].say, /Attacker spawns: this map has no region called Moon\./);
  assert.deepEqual(mapProblems(esc, { Route: "290, 400; 310, 400", AttackerSpawns: "rect:10,10,20,20; south base" }, map), []);
  // A tile on a wall.
  const start = [{ key: "Start", type: "point", label: "Start", map: true }];
  assert.match(mapProblems(start, { Start: "300, 502" }, map)[0].say, /Start is on a wall tile, at 300, 502/);
  // No map: nothing to check here; the zone checks.
  assert.deepEqual(mapProblems(ctf, {}, null), []);
});

test("the summary says each setting in words, the mode's own values as such", () => {
  const [, rules, mapStep] = modeSteps(ownerFields(CTF, "0.2.0").fields);
  assert.equal(summaryLine(rules.fields[0], "5", undefined), "Captures to win: 5");
  assert.equal(summaryLine(rules.fields[1], "", undefined), "Round length: 600 seconds (the mode's own)");
  assert.equal(summaryLine(mapStep.fields[0], "North Base", "North Base"), "Base of the first team: the region North Base");
  assert.equal(summaryLine(mapStep.fields[1], "rect:640,780,700,820", [640, 780, 700, 820]), "Base of the second team: a rectangle, tiles 640, 780 to 700, 820 (61 × 41)");
  const steps = modeSteps(ownerFields(CTF, "0.2.0").fields);
  const s = modeSummary(CTF, steps, { BaseA: "North Base", BaseB: "South Base", CapturesToWin: "5", NameA: "Red" }, { arena: "duel-pit" });
  assert.equal(s.changed, 3, "Red is the mode's own name, so it is not a change");
  assert.equal(s.lead, "Capture the flag in duel-pit, with 3 settings of yours, the rest at the mode's own values. Two teams, a flag each: bring theirs home to score.");
  assert.deepEqual(s.parts.map((p) => p.title), ["Teams", "Rules", "Map"]);
  assert.deepEqual(s.parts[0].lines, ["First team's name: Red", "Second team's name: Blue (the mode's own)"]);
  const esc = modeSteps(ownerFields(ESCORT, "0.2.0").fields);
  const e = modeSummary(ESCORT, esc, { Route: "10, 10; 20, 10; 20, 30", Checkpoints: "1", AttackerSpawns: "rect:10,10,20,20; North Base" });
  assert.deepEqual(e.parts.at(-1).lines, [
    "Beacon route: 3 points, 30 tiles long.",
    "Checkpoints: point 2 of the path",
    "Attacker spawns: 2 stages, stage 1: a rectangle, tiles 10, 10 to 20, 20 (11 × 11); stage 2: the region North Base",
    "Checkpoints per attacker stage: 2 (the mode's own)",
  ]);
});

/* ------------------------------------------------------------ the wizard, step by step */

test("Capture the flag, one step at a time: teams, rules, the map checked, a summary, then installed", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  assert.match(words(part), /First time adding a game mode\?/);
  await press(part, "Yes");
  // Step 1: the modes the arena may take, a picture and a line each.
  assert.match(words(part), /Which game\?/);
  assert.match(words(part), /1Mode2Settings3Review/, "a mode's own steps are named once it is picked");
  for (const m of MODES) assert.ok(card(part, m.name), m.name);
  assert.equal(card(part, "Duel").children[0].getAttribute("src"), "/static/modes/duel.svg");
  assert.match(words(part), /Two teams, a flag each: bring theirs home to score\./);
  await card(part, "Capture the flag").click();
  await settle();
  assert.match(words(part), /1Mode2Teams3Rules4Map5Review/, "the steps, named");
  assert.match(words(part), /Who plays against whom\?/);
  await field(part, "First team's name").type_("Lava");
  await press(part, "Next: Rules");
  assert.match(words(part), /How is a round won\?/);
  await field(part, "Captures to win").type_("12");
  await press(part, "Next: Map");
  assert.match(words(part), /At most 10/, "the owner's limit, said before moving on");
  assert.doesNotMatch(words(part), /Where on the map\?/);
  await field(part, "Captures to win").type_("5");
  await press(part, "Next: Map");
  // The Map step: the arena's own map, placed as the owner form places it.
  assert.match(words(part), /Where on the map\?/);
  assert.match(words(part), /On the map of duel-pit/);
  assert.deepEqual(sent(fetch, "get_map"), [{ arena: "duel-pit" }]);
  await clickAt(mapCanvas(part), 102, 101);
  assert.equal(field(part, "Base of the first team").value, "North Base");
  // The second base is missing: the map check says so and offers to draw it.
  await press(part, "Next: Review");
  assert.match(words(part), /Base of the second team: Place this on the map, or type it\./);
  await field(part, "Base of the second team").type_("East Base");
  await press(part, "Next: Review");
  assert.match(words(part), /Base of the second team: this map has no region called East Base\./);
  assert.match(words(part), /Base of the second team: this map has no region called East Base\. Pick one of its regions, or drag a rectangle\./);
  await press(part, "Draw it on the map");
  assert.match(words(part), /Clicks set: Base of the second team/, "the map's clicks now set it");
  assert.match(words(part), /Drag a rectangle on the map for Base of the second team, or click one of its regions, then go on\./);
  assert.doesNotMatch(words(part), /no region called East Base\. Pick one/, "the complaint gives way to what to do");
  await dragFrom(mapCanvas(part), [700, 820], [640, 780]);
  assert.equal(field(part, "Base of the second team").value, "rect:640,780,700,820");
  await press(part, "Next: Review");
  // The review: a plain summary, then Install.
  assert.match(words(part), /Ready to add/);
  assert.match(words(part), /Capture the flag in duel-pit, with 4 settings of yours/);
  assert.match(words(part), /First team's name: Lava/);
  assert.match(words(part), /Captures to win: 5/);
  assert.match(words(part), /Round length: 600 seconds \(the mode's own\)/);
  assert.match(words(part), /Base of the second team: a rectangle, tiles 640, 780 to 700, 820 \(61 × 41\)/);
  assert.equal(sent(fetch, "install_arena_feature").length, 0, "nothing is sent before Install");
  // Back keeps what was typed.
  await press(part, "Back");
  assert.equal(field(part, "Base of the second team").value, "rect:640,780,700,820");
  await press(part, "Next: Review");
  await press(part, "Install Capture the flag in duel-pit");
  assert.deepEqual(sent(fetch, "install_arena_feature"), [{
    name: "duel-pit", id: "foundation.ctf", version: "0.2.0",
    settings: { NameA: "Lava", CapturesToWin: "5", BaseA: "North Base", BaseB: "rect:640,780,700,820" },
  }]);
  assert.match(words(part), /Added Capture the flag to duel-pit\./);
  assert.match(words(part), /Capture the flag 0\.2\.0/, "listed among the arena's features");
});

test("Hold the base: a region named like the base is offered by the map check", async () => {
  const fetch = fakeSite({ map: mapB64([{ name: "The base", x: 400, y: 400, w: 9, h: 9 }]) });
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  await card(part, "Hold the base").click();
  await settle();
  assert.match(words(part), /1Mode2Rules3Map4Review/);
  await press(part, "Next: Map");
  // Not placed: the map check finds the region named like it and offers it.
  await press(part, "Next: Review");
  assert.match(words(part), /The base: Place this on the map, or type it\./);
  assert.match(words(part), /The base is not set\. This map has a region called The base: use it, or drag a rectangle on the map\./);
  // A name the map lacks is said, with a way to draw one.
  await field(part, "The base").type_("Middle");
  await press(part, "Next: Review");
  assert.match(words(part), /The base: this map has no region called Middle\./);
  assert.ok(part.button("Draw it on the map"));
  await field(part, "The base").type_("");
  await press(part, "Next: Review");
  await press(part, "Use The base");
  assert.equal(field(part, "The base").value, "The base");
  await press(part, "Next: Review");
  assert.match(words(part), /The base: the region The base/);
  await press(part, "Install Hold the base in duel-pit");
  assert.deepEqual(sent(fetch, "install_arena_feature"), [{ name: "duel-pit", id: "foundation.hold-base", version: "0.1.0", settings: { Base: "The base" } }]);
});

test("Duel on one page: every step at once, then the review and install", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Duel").click();
  await settle();
  assert.equal(card(part, "Duel").getAttribute("aria-pressed"), "true");
  assert.match(words(part), /How is a round won\?.*Where on the map\?/s, "both steps on the page");
  assert.ok(field(part, "Lives") && field(part, "First player's spawn"));
  await field(part, "Lives").type_("5");
  const c = mapCanvas(part);
  await clickAt(c, 101, 901);
  assert.equal(field(part, "First player's spawn").value, "South Base");
  await press(part, "Review");
  assert.match(words(part), /Second player's spawn: Place this on the map, or type it\./);
  await field(part, "Second player's spawn").fire("focus");
  await clickAt(c, 102, 102);
  await press(part, "Review");
  assert.match(words(part), /Duel in duel-pit, with 3 settings of yours/);
  assert.match(words(part), /Lives: 5/);
  await press(part, "Install Duel in duel-pit");
  assert.deepEqual(sent(fetch, "install_arena_feature"), [{ name: "duel-pit", id: "foundation.duel", version: "0.1.0", settings: { Lives: "5", SpawnA: "South Base", SpawnB: "North Base" } }]);
});

test("Escort: the route laid on the map; a leg through a wall is said where, and the owner may go on", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  await card(part, "Escort").click();
  await settle();
  assert.match(words(part), /1Mode2Teams3Timing4Map5Review/);
  await press(part, "Next: Timing");
  await press(part, "Next: Map");
  assert.match(words(part), /Set on the zone, not here|Beacon route/);
  const c = mapCanvas(part);
  await clickAt(c, 290, 505);
  await clickAt(c, 310, 505);
  assert.equal(field(part, "Beacon route").value, "290, 505; 310, 505");
  // the attackers' spawns: a rectangle first, then a region of the map
  await field(part, "Attacker spawns").fire("focus");
  await dragFrom(c, [640, 780], [700, 820]);
  await press(part, "Next stage");
  await clickAt(c, 102, 101);
  assert.equal(field(part, "Attacker spawns").value, "rect:640,780,700,820; North Base");
  await press(part, "Next: Review");
  assert.match(words(part), /Beacon route crosses 1 wall tile, first at 300, 505: ships can't fly through\./);
  assert.match(words(part), /You can go on as it is; the zone checks it again\./);
  assert.doesNotMatch(words(part), /Ready to add/, "said first, on the Map step");
  assert.ok(part.button("Move Beacon route"));
  await press(part, "Next: Review");
  assert.match(words(part), /Ready to add/, "walls do not stop the review");
  assert.match(words(part), /Beacon route: 2 points, 20 tiles long\. It crosses 1 wall tile, first at 300, 505/, "and the summary says it again");
  assert.match(words(part), /Attacker spawns: 2 stages, stage 1: a rectangle, tiles 640, 780 to 700, 820 \(61 × 41\); stage 2: the region North Base/);
  assert.doesNotMatch(words(part), /Set on the zone, not here/);
  await press(part, "Install Escort in duel-pit");
  assert.deepEqual(sent(fetch, "install_arena_feature")[0].settings, { Route: "290, 505; 310, 505", AttackerSpawns: "rect:640,780,700,820; North Base" });
});

test("a feature with no map has no Map step, and installs with every setting at its own value", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  await card(part, "Chimes").click();
  await settle();
  assert.match(words(part), /1Mode2Settings3Review/);
  assert.equal(mapCanvas(part), undefined);
  await press(part, "Next: Review");
  assert.match(words(part), /Chimes in duel-pit, with every setting at the mode's own value\./);
  await press(part, "Install Chimes in duel-pit");
  assert.deepEqual(sent(fetch, "install_arena_feature"), [{ name: "duel-pit", id: "example.chimes", version: "1.0.0" }]);
});

test("the way can be changed as you go, and the full form keeps the picked mode", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  await card(part, "Hold the base").click();
  await settle();
  await press(part, "on one page");
  assert.match(words(part), /How is a round won\?.*Where on the map\?/s);
  await press(part, "as the full form");
  const pick = field(part, "Feature");
  assert.equal(pick.value, "foundation.hold-base");
  assert.ok(part.button("Add Hold the base to duel-pit"));
  await press(part, "a step at a time");
  assert.match(words(part), /How is a round won\?/);
  // Back from the first step's question goes to the mode cards, and from there to the question.
  await press(part, "Back");
  assert.match(words(part), /Which game\?/);
  await press(part, "Back");
  assert.match(words(part), /First time adding a game mode\?/);
});

test("an address naming a mode opens the wizard on it", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch, `#zone=${ZID}&tab=owned&arena=duel-pit&edit=features&add=foundation.duel`);
  assert.match(words(part), /You picked Duel\./);
  await press(part, "Yes");
  assert.match(words(part), /1Mode2Rules3Map4Review/);
  assert.match(words(part), /How is a round won\?/, "straight to the mode's first step");
});
