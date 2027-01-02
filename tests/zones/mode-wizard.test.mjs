// Unit tests for the game mode wizard (static/mode-wizard.js): an arena's owner picks a mode, is
// walked through the settings its publisher lets owners set, group by group, places what it needs
// on the arena's map, has the map checked, reads a plain summary, and installs it. Each of the
// catalogue's modes (capture the flag, duel, hold the base, escort) goes through it here, as
// invented catalogue entries shaped like the Foundation's, and so do the classic modes the arena's
// own settings make, soccer and flag games (website#436). Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { tick, openArenaPage } from "./dom.mjs";
import { mount } from "../../static/my-arenas.js";
import { oldRoute } from "../../static/zones.js";
import {
  EXPERIENCES, modePicture, modeSteps, stepNames, matchingRegion, mapProblems, stopsInstall,
  summaryLine, modeSummary, modeValue, modeText, modeToSave, fillFrom,
} from "../../static/mode-wizard.js";
import { modeProblem } from "../../static/armory-api.js";
import * as ARMORY from "../../static/gamemode-armory.js";
import * as EDITOR from "../../static/gamemode-editor.js";
import { parseRoute, routeHash } from "../../static/zones.js";
import { ownerFields, settingNumber, paceOf, stageStepOf, checkpointCount, lateStages, placedValues } from "../../static/zone-owner-features.js";
import { mapOf, fromB64 } from "../../static/map-place.js";
import { Elvl } from "../../static/map/elvl.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";
const ZONE = { zone_id: ZID, owner: false, online: true, software: "oss-server 0.8.0", ops: [], scopes: ["read", "arenas"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const OPS = ["zone_info", "list_my_arenas", "arena_log", "arena_content", "get_map",
  "install_arena_feature", "set_arena_feature_settings", "remove_arena_feature", "set_arena_settings"];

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
/** A map as base64: `regions` [{name, x, y, w, h}], `spawns` team spawn labels (labels.js) [{team, x, y}]
    (by default the Red and Blue teams', as a map made for two teams has), and a wall from (300, 500)
    to (300, 509). */
const TWO_SPAWNS = [{ team: 0, x: 102, y: 102 }, { team: 1, x: 102, y: 902 }];
function mapB64(regions = [{ name: "North Base", x: 100, y: 100, w: 5, h: 5 }, { name: "South Base", x: 100, y: 900, w: 5, h: 5 }], spawns = TWO_SPAWNS) {
  const labels = spawns.map((s) => ({ name: `Spawn ${s.team}-${s.x}`, tiles: new Set([s.y * 1024 + s.x]), meta: { v: 1, kind: "spawn", team: s.team, x: s.x, y: s.y, r: 3 } }));
  const prefix = Elvl.withRegions(null, [...regions.map((r) => ({ name: r.name, tiles: Elvl.rect(r.x, r.y, r.w, r.h) })), ...labels], { bmp: bmpStub() });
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

/** The arena's map file's SHA-256, as get_map says it (a test's own; "ab" in the older tests,
    which is not a hash, so the wizard keeps no placed values with it). */
const SHA = "c".repeat(64);

/** `account`: the pilot names of the signed-in account (null: /api/me answers 404, no session).
    `saved`: the account's Armory, { id: mode }; a POST is kept in fetch.saved. `arenas`: the owner's
    open arenas. `settings`: the arena's owner settings, as arena_content lists them; `all`: the zone's
    OwnerSettings begins with all. set_arena_settings sets them, or answers `refuse` (an error). */
function fakeSite({ catalogue = MODES, map = mapB64(), installed = [], mapSha = "ab", account = null, saved = {}, arenas = ["duel-pit"], files = [], foundry = [], settings = [], all = false, refuse = null, ownerWrites = ["settings"] } = {}) {
  const calls = [];
  const features = structuredClone(installed);
  const own = structuredClone(settings);
  const answer = (op, a) => {
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ["read", "arenas"], ops: OPS, arenas: {
        mode: "auto", per_player: 1, per_day: 5, archive_after_days: 30, templates: ["default"], owner_writes: ownerWrites,
        owner_may: "listed", owner_list: catalogue.map((m) => m.id), features_max: 5, comods_max: 2, owner_settings_all: all,
      } } }];
      case "list_my_arenas": return [200, { ok: { arenas: arenas.map((n) => ({ name: n, owner: "nova", state: "active", template: "default", pitch: "A pit.", reason: null })), helping: [] } }];
      case "arena_log": return [200, { ok: { events: [] } }];
      case "arena_content": return [200, { ok: { arena: a.name, settings: structuredClone(own), map: null, pending_map: null, files: [], pack: null, features } }];
      case "set_arena_settings": {
        if (refuse) return [409, { error: { code: "zone_error", message: "", ...refuse } }];
        for (const c of a.changes) {
          const s = own.find((x) => x.section === c.section && x.key === c.key);
          if (s) s.value = c.value;
          else own.push({ section: c.section, key: c.key, type: { type: "text", max: 1024 }, value: c.value });
        }
        return [200, { ok: { arena: a.name, settings: a.changes } }];
      }
      case "get_map": return map ? [200, { ok: { map: { name: "duel-pit.lvl", size: 1, sha256: mapSha, data: map } } }] : [409, { error: { code: "zone_error", message: "No map.", zone_code: "not_found", detail: {} } }];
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
    else if (path === "/api/me" && account) res = [200, { id: 1, names: account.map((name) => ({ name, created_at: 1 })) }];
    else if (path === "/api/me/armory" && init.method === "POST") { fetch.saved.push(body); res = [201, { id: `new${fetch.saved.length}`, kind: "mode", ...body }]; }
    else if (/^\/api\/me\/armory\/[^/]+\/share$/.test(path) && init.method === "POST") {
      const id = decodeURIComponent(path.split("/")[4]);
      fetch.shared.push(id);
      res = fetch.shareRefuse ? [429, { error: { code: "share_limit", message: "" } }] : [201, { fid: `F-${id}`, state: "shared", reason: null, shared_at: 1, updated_at: 1 }];
    }
    else if (path === "/api/me/armory" && init.method === "GET") res = account ? [200, { items: [...Object.entries(saved).map(([id, m]) => ({ id, kind: "mode", name: m.name })), ...files], limits: {} }] : [401, { error: { code: "no_session", message: "" } }];
    else if (path.startsWith("/api/foundry?")) {
      // the Foundry: two to a page, of the kind asked for
      const q = new URLSearchParams(path.split("?")[1]);
      const all = foundry.filter((f) => f.kind === q.get("kind")), n = Number(q.get("page") || 1);
      res = [200, { items: all.slice((n - 1) * 2, n * 2), page: n, next: all.length > n * 2 ? n + 1 : null, per_page: 2 }];
    }
    else if (path.startsWith("/api/me/armory/") && init.method === "PUT") {
      const id = decodeURIComponent(path.slice("/api/me/armory/".length));
      if (saved[id]) { saved[id] = body; fetch.replaced.push([id, body]); }
      res = saved[id] ? [200, { id, kind: "mode", name: body.name, made_by: body.made_by, feature: body.feature }] : [404, { error: { code: "no_such_item", message: "" } }];
    }
    else if (path.startsWith("/api/me/armory/") && init.method === "GET") {
      const id = decodeURIComponent(path.slice("/api/me/armory/".length));
      res = saved[id] ? [200, { id, kind: "mode", name: saved[id].name, made_by: saved[id].made_by, feature: saved[id].feature, mode: saved[id] }] : [404, { error: { code: "no_such_item", message: "" } }];
    }
    else res = [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  fetch.saved = [];
  fetch.shared = [];
  fetch.replaced = [];
  fetch.setMap = (m) => { map = m; }; // the owner changed it, as in the map editor
  // a setting changed elsewhere (All settings, a co-mod, another tab)
  fetch.ownSettings = () => own;
  fetch.setSetting = (section, key, value) => {
    const x = own.find((o) => o.section === section && o.key === key);
    if (x) x.value = value; else own.push({ section, key, type: { type: "text", max: 1024 }, value });
  };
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

/** On to the Map step, through the Graphics step when the mode has one. */
async function toMap(part) {
  if (part.button("Next: Graphics")) await press(part, "Next: Graphics");
  await press(part, "Next: Map");
}

/** duel-pit's Game mode tab on My arenas (or the page at `hash`), and its Bundles part. */
async function openFeatures(fetch, hash = `#zone=${ZID}&arena=duel-pit&tab=mode`) {
  const { arena: body } = await openArenaPage(mount, fetch, hash, { settle: 120 });
  return { body, part: group(body, "Bundles") };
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
  const bare = mapOfB64(mapB64([], []));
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
    // stages said by the checkpoint each opens at (Escort's: every AttackerAdvance checkpoints);
    // this fixture's route ends at its one checkpoint, so stage 2 never opens
    "Attacker spawns: 2 stages, stage 1, from the start: a rectangle, tiles 10, 10 to 20, 20 (11 × 11); stage 2, from checkpoint 2: the region North Base. Stage 2 opens at checkpoint 2, but the round ends at checkpoint 1: it is never used.",
    "Checkpoints per attacker stage: 2 (the mode's own)",
  ]);
});

test("where the mode's own help says the last route point ends the round, Review names it", () => {
  const help = "The route points that are checkpoints, counted from 0. The last route point is always one: it ends the round, listed or not.";
  const END = { ...ESCORT, settings: ESCORT.settings.map((x) => (x.key === "Checkpoints" ? { ...x, help } : x)) };
  const steps = modeSteps(ownerFields(END, "0.2.0").fields);
  const line = (texts) => modeSummary(END, steps, { AttackerSpawns: "North Base", ...texts }).parts.at(-1).lines[1];
  const route = "10, 10; 20, 10; 20, 30";
  assert.equal(line({ Route: route, Checkpoints: "1" }), "Checkpoints: point 2 of the path, and point 3, where the round ends");
  assert.equal(line({ Route: route, Checkpoints: "0, 1" }), "Checkpoints: points 1, 2 of the path, and point 3, where the round ends");
  assert.equal(line({ Route: route, Checkpoints: "1, 2" }), "Checkpoints: points 2, 3 of the path", "the last point listed: not named twice");
  assert.equal(line({ Route: route }), "Checkpoints: only point 3, where the round ends");
  assert.equal(line({ Checkpoints: "1" }), "Checkpoints: point 2 of the path", "no route yet: no last point to name");
  assert.equal(line({}), "Checkpoints: not set");
  // Escort's fixture without that help: the plain line, as in the summary above.
  const plain = modeSteps(ownerFields(ESCORT, "0.2.0").fields);
  assert.equal(modeSummary(ESCORT, plain, { Route: route, Checkpoints: "1" }).parts.at(-1).lines[1], "Checkpoints: point 2 of the path");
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
  assert.match(words(part), /1Mode2Teams3Rules4Graphics5Map6Review/, "the steps, named");
  assert.match(words(part), /Who plays against whom\?/);
  await field(part, "First team's name").type_("Lava");
  await press(part, "Next: Rules");
  assert.match(words(part), /How is a round won\?/);
  await field(part, "Captures to win").type_("12");
  await press(part, "Next: Graphics");
  assert.match(words(part), /At most 10/, "the owner's limit, said before moving on");
  assert.doesNotMatch(words(part), /Where on the map\?/);
  await field(part, "Captures to win").type_("5");
  await press(part, "Next: Graphics");
  // The Graphics step: the flag, as the game's own until another is picked.
  assert.match(words(part), /Which pictures does it use\?/);
  assert.match(words(part), /FlagThe flags on the map and on a carrier\.The game's ownThe game's own/);
  await press(part, "Next: Map");
  // The Map step: the arena's own map, placed as the owner form places it.
  assert.match(words(part), /Where on the map\?/);
  assert.match(words(part), /On the map of duel-pit/);
  assert.deepEqual(sent(fetch, "get_map"), [{ arena: "duel-pit" }], "the map body and the Map step share one read");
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
  assert.match(words(part), /Capture the flag 0\.2\.0/, "listed among the arena's bundles");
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
  assert.match(words(part), /1Mode2Teams3Timing4Graphics5Map6Review/);
  await press(part, "Next: Timing");
  await toMap(part);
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
  assert.match(words(part), /Attacker spawns: 2 stages, stage 1, from the start: a rectangle, tiles 640, 780 to 700, 820 \(61 × 41\); stage 2, from checkpoint 2: the region North Base/);
  assert.doesNotMatch(words(part), /Set on the zone, not here/);
  await press(part, "Install Escort in duel-pit");
  assert.deepEqual(sent(fetch, "install_arena_feature")[0].settings, { Route: "290, 505; 310, 505", AttackerSpawns: "rect:640,780,700,820; North Base" });
});

test("a bundle with no map has no Map step, and installs with every setting at its own value", async () => {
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

/* ------------------------------------------------------------ classic modes (website#436) */

const owned = (id, type, value = null) => { const [section, key] = id.split(":"); return { section, key, type, value }; };

test("website#436: Soccer, a step at a time: rules, the ball, the map, a Review of what it sets, then set up with set_arena_settings", async () => {
  const fetch = fakeSite({ all: true, account: ["Nova"], settings: [owned("Soccer:AllowGuns", { type: "bool" }, "0")] });
  const { part } = await openFeatures(fetch);
  assert.match(words(part), /Add a game mode or bundle/);
  assert.match(words(part), /SoccerPowerball: teams carry a ball/, "offered beside the bundles");
  await press(part, "Yes");
  assert.equal(card(part, "Soccer").children[0].getAttribute("src"), "/static/modes/soccer.svg");
  assert.equal(card(part, "Flag game").children[0].getAttribute("src"), "/static/modes/flags.svg");
  assert.match(words(part), /The modes duel-pit can have, from those the zone's operator lists for owners, and the classic ones its settings make\./);
  await card(part, "Soccer").click();
  await settle();
  assert.match(words(part), /1Mode2Rules3The ball4Map5Review/);
  assert.match(words(part), /How is a round won\?/);
  assert.equal(field(part, "Balls").value, "1", "the mode's own, the arena has none");
  assert.equal(field(part, "Goals"), undefined, "no goal layout until oss-server#572");
  assert.equal(field(part, "Win by").value, "1");
  await field(part, "Win by").type_("0");
  await press(part, "Next: The ball");
  assert.match(words(part), /At least 1/, "0 would never end a race to a score");
  await field(part, "Win by").type_("1");
  await field(part, "Balls").type_("9");
  await press(part, "Next: The ball");
  assert.match(words(part), /At most 8/);
  await field(part, "Balls").type_("3");
  await press(part, "Next: The ball");
  assert.match(words(part), /How does the ball play\?/);
  assert.equal(field(part, "The carrier can fire guns").value, "no", "the arena's own value");
  await press(part, "Next: Map");
  assert.match(words(part), /Where on the map\?/);
  assert.equal(field(part, "Where the ball appears").value, "512, 512");
  await field(part, "Where the ball appears").type_("300, 400");
  await press(part, "Next: Review");
  assert.match(words(part), /Ready to set up/);
  assert.match(words(part), /Soccer in duel-pit, with 8 of its settings to set, the rest as the arena has them already\./);
  assert.doesNotMatch(words(part), /Goals:|goal layout|left and right/, "no goal layout said");
  assert.match(words(part), /Balls: 3/);
  assert.match(words(part), /Where the ball appears: tile 300, 400/);
  assert.match(words(part), /The goals are the map's goal tiles/);
  assert.match(words(part), /later in the arena's All settings/);
  assert.ok(!part.button("Save to my Armory"), "a classic mode is the arena's settings, not a saved mode");
  assert.equal(sent(fetch, "set_arena_settings").length, 0, "nothing is sent before Set up");
  await press(part, "Set up Soccer in duel-pit");
  assert.deepEqual(sent(fetch, "set_arena_settings"), [{ name: "duel-pit", changes: [
    { section: "Soccer", key: "BallCount", value: "3" },
    { section: "Soccer", key: "CapturePoints", value: "-5" },
    { section: "Soccer", key: "WinBy", value: "1" },
    { section: "Soccer", key: "PassDelay", value: "20" },
    { section: "Soccer", key: "AllowBombs", value: "1" },
    { section: "Soccer", key: "BallLocation", value: "1" },
    { section: "Soccer", key: "SpawnX", value: "300" },
    { section: "Soccer", key: "SpawnY", value: "400" },
    { section: "Soccer", key: "SpawnRadius", value: "20" },
  ] }], "every setting the arena didn't have, and those changed; the guns as they were");
  assert.equal(sent(fetch, "install_arena_feature").length, 0, "nothing is installed");
  assert.match(words(part), /Set up Soccer in duel-pit\. Goals count only when the zone runs soccer scoring in this arena/);
  // Again: each step starts at what the arena has now, and nothing is left to change.
  await press(part, "Yes");
  await card(part, "Soccer").click();
  await settle();
  assert.equal(field(part, "Balls").value, "3");
  await press(part, "Next: The ball");
  await press(part, "Next: Map");
  assert.equal(field(part, "Where the ball appears").value, "300, 400");
  await press(part, "Next: Review");
  assert.match(words(part), /Soccer in duel-pit, with every setting as the arena has it already\./);
  await press(part, "Set up Soccer in duel-pit");
  assert.equal(sent(fetch, "set_arena_settings").length, 1, "nothing more is sent");
  assert.match(words(part), /duel-pit has these settings already: nothing to change\./);
});

test("website#436: only what the zone lets owners set is asked, the rest said; with no bundles listed, a classic mode is still offered", async () => {
  const fetch = fakeSite({ catalogue: [], settings: [owned("Soccer:BallCount", { type: "int", min: 0, max: 4 }, "2"),
    owned("Soccer:AllowGuns", { type: "choice", options: ["never", "always"] }, "always")] });
  const { part } = await openFeatures(fetch);
  assert.match(words(part), /The zone's operator lists no bundles for owners\./);
  await press(part, "No");
  assert.ok(card(part, "Soccer"));
  assert.equal(card(part, "Flag game"), undefined, "the zone doesn't let owners set the number of flags");
  await card(part, "Soccer").click();
  await settle();
  assert.equal(field(part, "Balls").value, "2", "the arena's own");
  await field(part, "Balls").type_("4");
  await press(part, "Review");
  assert.match(words(part), /Soccer in duel-pit, with 1 of its settings to set\./);
  assert.match(words(part), /Owners can't set these here, so they stay as the zone has them: Points, Win by, Pass delay, The carrier can fire bombs, Everyone sees where the ball is, Where the ball appears, How far from it\./);
  assert.match(words(part), /Set these in the arena's All settings, where the zone says what they take: The carrier can fire guns\./,
    "the zone types it as a choice of its own words");
  await press(part, "Set up Soccer in duel-pit");
  assert.deepEqual(sent(fetch, "set_arena_settings"), [{ name: "duel-pit", changes: [{ section: "Soccer", key: "BallCount", value: "4" }] }]);
});

test("website#436: Set up leaves a setting changed elsewhere meanwhile as it is, and sends only what the owner changed", async () => {
  const fetch = fakeSite({ all: true, settings: [
    owned("Soccer:BallCount", null, "2"), owned("Soccer:CapturePoints", null, "-5"), owned("Soccer:WinBy", null, "1"),
    owned("Soccer:PassDelay", null, "20"), owned("Soccer:AllowGuns", null, "1"), owned("Soccer:AllowBombs", null, "1"),
    owned("Soccer:BallLocation", null, "1"), owned("Soccer:SpawnX", null, "512"), owned("Soccer:SpawnY", null, "512"),
    owned("Soccer:SpawnRadius", null, "20"),
  ] });
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Soccer").click();
  await settle();
  assert.equal(field(part, "Pass delay").value, "20");
  await field(part, "Balls").type_("3");
  // meanwhile, someone sets the pass delay and the ball count in All settings
  fetch.setSetting("Soccer", "PassDelay", "60");
  fetch.setSetting("Soccer", "BallCount", "5");
  await press(part, "Review");
  await press(part, "Set up Soccer in duel-pit");
  assert.deepEqual(sent(fetch, "set_arena_settings"), [{ name: "duel-pit", changes: [{ section: "Soccer", key: "BallCount", value: "3" }] }],
    "the owner's own change, and not the untouched pass delay back to 20");
});

test("website#535: a range the zone can't take as a count: the Flag game is offered, Flags is sent to All settings and kept", async () => {
  const fetch = fakeSite({ all: true, settings: [owned("Flag:FlagCount", { type: "int", min: 0, max: 50 }, "5 - 7"), owned("Flag:CarryFlags", null, "1")] });
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  assert.ok(card(part, "Flag game"), "still offered");
  await card(part, "Flag game").click();
  await settle();
  assert.equal(field(part, "Flags"), undefined, "not asked");
  await press(part, "Next: Scoring");
  await press(part, "Next: Map");
  await press(part, "Next: Review");
  assert.match(words(part), /Set these in the arena's All settings, where the zone says what they take: Flags\./);
  await press(part, "Set up Flag game in duel-pit");
  const [first] = sent(fetch, "set_arena_settings");
  assert.ok(first && first.changes.length, "the other settings are set");
  assert.ok(!first.changes.some((c) => c.key === "FlagCount"), JSON.stringify(first.changes));
});

test("website#535: with nothing to change, the wizard starts again from the arena as it is, and says what changed", async () => {
  const all = [
    owned("Soccer:BallCount", null, "2"), owned("Soccer:CapturePoints", null, "-5"), owned("Soccer:WinBy", null, "1"),
    owned("Soccer:PassDelay", null, "20"), owned("Soccer:AllowGuns", null, "1"), owned("Soccer:AllowBombs", null, "1"),
    owned("Soccer:BallLocation", null, "1"), owned("Soccer:SpawnX", null, "512"), owned("Soccer:SpawnY", null, "512"),
    owned("Soccer:SpawnRadius", null, "20"),
  ];
  const fetch = fakeSite({ all: true, settings: all });
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Soccer").click();
  await settle();
  await press(part, "Review");
  await press(part, "Set up Soccer in duel-pit");
  assert.match(words(part), /duel-pit has these settings already: nothing to change\./);
  // again, with the pass delay changed elsewhere while the form is open
  await press(part, "No");
  await card(part, "Soccer").click();
  await settle();
  assert.equal(field(part, "Pass delay").value, "20");
  fetch.setSetting("Soccer", "PassDelay", "60");
  await press(part, "Review");
  await press(part, "Set up Soccer in duel-pit");
  assert.deepEqual(sent(fetch, "set_arena_settings"), []);
  assert.match(words(part), /Nothing to change: some of these settings were changed elsewhere since you opened Soccer, and stay as they are\. The wizard now starts from duel-pit's settings as they are\./);
  assert.doesNotMatch(words(part), /has these settings already/);
  await press(part, "No");
  await card(part, "Soccer").click();
  await settle();
  assert.equal(field(part, "Pass delay").value, "60", "the wizard starts from the arena as read");
  // a field the zone retypes meanwhile (Balls, now a choice of words) is a change too
  await press(part, "Review");
  fetch.setSetting("Soccer", "BallCount", "2");
  const balls = fetch.ownSettings().find((o) => o.key === "BallCount");
  balls.type = { type: "choice", options: ["one", "two"] };
  balls.value = "two";
  await press(part, "Set up Soccer in duel-pit");
  assert.deepEqual(sent(fetch, "set_arena_settings"), []);
  assert.match(words(part), /Nothing to change: some of these settings were changed elsewhere/);
});

test("website#436: a flag game keeps the arena's own range of flags untouched, and takes a range typed", async () => {
  const fetch = fakeSite({ all: true, settings: [owned("Flag:FlagCount", null, "5 - 7"), owned("Flag:CarryFlags", null, "1")] });
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  await card(part, "Flag game").click();
  await settle();
  assert.equal(field(part, "Flags").value, "5 - 7");
  await press(part, "Next: Scoring");
  assert.match(words(part), /What scores\?/, "the range is a value: on to the next step");
  await press(part, "Next: Map");
  await press(part, "Next: Review");
  assert.match(words(part), /Flags: 5 - 7/);
  await press(part, "Set up Flag game in duel-pit");
  const [first] = sent(fetch, "set_arena_settings");
  assert.ok(!first.changes.some((c) => c.key === "FlagCount" || c.key === "CarryFlags"), JSON.stringify(first.changes));
  // a range typed, and a wrong one said before moving on
  await press(part, "Yes");
  await card(part, "Flag game").click();
  await settle();
  await field(part, "Flags").type_("9 - 4");
  await press(part, "Next: Scoring");
  assert.match(words(part), /The smaller number first, like 5 - 7\./);
  await field(part, "Flags").type_("4-9");
  await press(part, "Next: Scoring");
  await press(part, "Next: Map");
  await press(part, "Next: Review");
  await press(part, "Set up Flag game in duel-pit");
  assert.deepEqual(sent(fetch, "set_arena_settings")[1].changes, [{ section: "Flag", key: "FlagCount", value: "4 - 9" }]);
});

test("website#436: a zone that doesn't let owners write settings from the site offers no classic mode", async () => {
  const fetch = fakeSite({ all: true, ownerWrites: [] });
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  assert.equal(card(part, "Soccer"), undefined);
  assert.equal(card(part, "Flag game"), undefined);
  assert.ok(card(part, "Duel"), "the bundles as before");
});

test("website#436: a refused setup says which setting, by its label", async () => {
  const fetch = fakeSite({ all: true, refuse: { zone_code: "bad_value", detail: { section: "Flag", key: "FlagReward" } } });
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Flag game").click();
  await settle();
  assert.equal(field(part, "Carrying").value, "1");
  assert.equal(field(part, "Reward").value, "5000");
  await press(part, "Review");
  assert.match(words(part), /The flags come out only when the zone runs a flag game in this arena/);
  await press(part, "Set up Flag game in duel-pit");
  assert.equal(sent(fetch, "set_arena_settings").length, 1);
  assert.match(words(part), /The zone did not take the value for Reward\. Check it against what the zone takes, in the arena's All settings\./);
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
  const pick = field(part, "Bundle");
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
  const { part } = await openFeatures(fetch, `#zone=${ZID}&arena=duel-pit&add=foundation.duel`);
  assert.match(words(part), /You picked Duel\./);
  await press(part, "Yes");
  assert.match(words(part), /1Mode2Rules3Map4Review/);
  assert.match(words(part), /How is a round won\?/, "straight to the mode's first step");
});

/* ------------------------------------------- the Armory: save a mode, start from one (#142) */

const saveForm = (part) => part.all().find((e) => e.tagName === "FORM" && e.className.includes("mw-save"));
const duelFields = () => ownerFields(DUEL, DUEL.version).fields;
const SAVED_DUEL = (over = {}) => ({
  format: "foundation.mode/1", name: "Pit duel", made_by: "Nova", feature: { id: "foundation.duel", version: "0.1.0" },
  settings: { Lives: 4 }, placed: { map_sha256: SHA, settings: { SpawnA: "North Base", SpawnB: [640, 780, 700, 820] } }, ...over,
});

test("a setting's text as a mode keeps it, and back", () => {
  const f = (type, extra = {}) => ({ key: "K", type, ...extra });
  assert.equal(modeValue(f("int"), "12"), 12);
  assert.equal(modeValue(f("freq"), "0"), 0);
  assert.equal(modeValue(f("bool"), "no"), false);
  assert.equal(modeValue(f("choice"), "flag"), "flag");
  assert.equal(modeValue(f("region"), "North Base"), "North Base");
  assert.deepEqual(modeValue(f("region"), "rect:10,20,30,40"), [10, 20, 30, 40]);
  assert.deepEqual(modeValue(f("point"), "512, 500"), [512, 500]);
  assert.deepEqual(modeValue(f("path"), "10, 20; 30, 40"), [[10, 20], [30, 40]]);
  assert.deepEqual(modeValue(f("stops"), "0, 3"), [0, 3]);
  assert.equal(modeValue(f("regions"), "A, B"), "A, B", "names stay text");
  for (const [type, text] of [["int", "12"], ["bool", "yes"], ["region", "rect:10,20,30,40"], ["point", "512, 500"], ["path", "10, 20; 30, 40"], ["stops", "0, 3"], ["text", "Lava"]]) {
    assert.equal(modeText(f(type), modeValue(f(type), text)), text, type);
  }
  assert.equal(modeText(f("int"), { a: 1 }), "", "not a value the form can show");
});

test("the mode saved: the settings that differ, the placed ones with the map's hash, and the pilot", () => {
  const typed = { Lives: "3", SpawnA: "North Base", SpawnB: "rect:640,780,700,820" };
  const { mode, unkept } = modeToSave(DUEL, duelFields(), typed, { name: " Pit duel ", madeBy: "Kestrel", mapSha: SHA });
  assert.deepEqual(mode, {
    format: "foundation.mode/1", name: "Pit duel", made_by: "Kestrel", feature: { id: "foundation.duel", version: "0.1.0" },
    settings: {}, placed: { map_sha256: SHA, settings: { SpawnA: "North Base", SpawnB: [640, 780, 700, 820] } },
  }, "Lives at its default is left out");
  assert.deepEqual(unkept, []);
  const blind = modeToSave(DUEL, duelFields(), { ...typed, Lives: "5" }, { name: "x", madeBy: "Nova", mapSha: "" });
  assert.deepEqual(blind.mode.settings, { Lives: 5 });
  assert.equal(blind.mode.placed, undefined, "no map hash, no placed values");
  assert.deepEqual(blind.unkept, ["First player's spawn", "Second player's spawn"]);
});

test("a saved mode fills the form: settings gone from this version are left out, another map's placing asked again", () => {
  const got = fillFrom(SAVED_DUEL({ settings: { lives: 4, Gone: 1 } }), duelFields(), { mapSha: SHA });
  assert.deepEqual(got.now, { Lives: "4", SpawnA: "North Base", SpawnB: "rect:640,780,700,820" });
  assert.deepEqual(got.dropped, ["Gone"]);
  assert.deepEqual(got.again, []);
  const other = fillFrom(SAVED_DUEL(), duelFields(), { mapSha: "d".repeat(64) });
  assert.deepEqual(other.now, { Lives: "4" });
  assert.deepEqual(other.again, ["First player's spawn", "Second player's spawn"]);
  assert.deepEqual(fillFrom(SAVED_DUEL(), duelFields(), { mapSha: "" }).again.length, 2, "an unread map is another map");
});

test("routes: &mode= with &add= goes to My arenas, with or without an arena", () => {
  assert.equal(oldRoute(`#zone=${ZID}&tab=owned&add=foundation.duel&mode=Ab0xY7qLm2pR9sT`),
    `/my-arenas/#zone=${ZID}&add=foundation.duel&mode=Ab0xY7qLm2pR9sT`);
  assert.equal(oldRoute(`#zone=${ZID}&tab=owned&arena=duel-pit&add=foundation.duel&mode=Ab0`),
    `/my-arenas/#zone=${ZID}&arena=duel-pit&add=foundation.duel&mode=Ab0`);
  assert.equal(oldRoute(`#zone=${ZID}&tab=owned&mode=Ab0`), `/zones/#zone=${ZID}&tab=requests`, "a mode goes with its bundle");
  assert.doesNotMatch(oldRoute(`#zone=${ZID}&tab=owned&add=foundation.duel&mode=../x`), /mode=/, "never a path");
  assert.equal(oldRoute(`#zone=${ZID}&tab=features&add=foundation.duel&mode=Ab0`), "", "the Bundles tab stays");
});

test("Save to my Armory: a name and the pilot to credit; the body is the mode, and nothing is installed", async () => {
  const fetch = fakeSite({ mapSha: SHA, account: ["Nova", "Kestrel"] });
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Duel").click();
  await settle();
  await field(part, "Lives").type_("5");
  await field(part, "First player's spawn").type_("North Base");
  await field(part, "Second player's spawn").type_("rect:640,780,700,820");
  await press(part, "Review");
  await press(part, "Save to my Armory");
  assert.equal(field(part, "Name").value, "Duel for duel-pit");
  assert.deepEqual(field(part, "Made by").children.map((o) => o.value), ["Nova", "Kestrel"]);
  field(part, "Name").value = "Five lives";
  field(part, "Made by").value = "Kestrel";
  await saveForm(part).fire("submit");
  await settle();
  assert.deepEqual(fetch.saved, [{
    format: "foundation.mode/1", name: "Five lives", made_by: "Kestrel", feature: { id: "foundation.duel", version: "0.1.0" },
    settings: { Lives: 5 }, placed: { map_sha256: SHA, settings: { SpawnA: "North Base", SpawnB: [640, 780, 700, 820] } },
  }]);
  assert.match(words(part), /Saved Five lives to your Armory\. See My Armory/);
  assert.equal(part.link("See My Armory").href, "/armory/");
  assert.equal(sent(fetch, "install_arena_feature").length, 0, "saving never installs");
  await press(part, "Install Duel in duel-pit");
  assert.equal(fetch.saved.length, 1, "installing never saves");
});

test("without an account session the wizard works as before, with no Save", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Chimes").click();
  await settle();
  await press(part, "Review");
  assert.ok(part.button("Install Chimes in duel-pit"));
  assert.equal(part.button("Save to my Armory"), null);
});

test("one pilot name: no Made by, and an empty name is refused before asking", async () => {
  const fetch = fakeSite({ mapSha: SHA, account: ["Nova"] });
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Chimes").click();
  await settle();
  await press(part, "Review");
  await press(part, "Save to my Armory");
  assert.equal(field(part, "Made by"), undefined);
  field(part, "Name").value = "  ";
  await saveForm(part).fire("submit");
  assert.match(words(part), /A saved mode needs a name\./);
  field(part, "Name").value = "Quiet";
  await saveForm(part).fire("submit");
  await settle();
  assert.deepEqual(fetch.saved, [{ format: "foundation.mode/1", name: "Quiet", made_by: "Nova", feature: { id: "example.chimes", version: "1.0.0" }, settings: {} }]);
});

/** My arenas opened at an Armory link's address (no arena named), on the Bundles part it opens. */
async function openSaved(fetch, mode = "Ab0", add = "foundation.duel") {
  const page = await openArenaPage(mount, fetch, `#zone=${ZID}&add=${add}&mode=${mode}`, { settle: 120 });
  const body = page.arena.hidden ? page.list : page.arena;
  return { body, loc: page.loc, page, part: group(body, "Bundles") };
}

test("starting from a saved mode: the one open arena opens, every step is filled in, and it installs", async () => {
  const fetch = fakeSite({ mapSha: SHA, saved: { Ab0: SAVED_DUEL({ settings: { Lives: 4, Gone: 1 } }) } });
  const { part, loc } = await openSaved(fetch);
  assert.ok(part, "duel-pit's editors opened");
  assert.match(loc.hash, /arena=duel-pit/);
  assert.match(loc.hash, /mode=Ab0/, "a reload starts from the mode again");
  assert.match(words(part), /From your Armory: Pit duel\. Each step is filled in from it/);
  assert.match(words(part), /How is a round won\?/, "straight to the first step");
  assert.equal(field(part, "Lives").value, "4");
  await press(part, "Next: Map");
  assert.equal(field(part, "First player's spawn").value, "North Base");
  assert.equal(field(part, "Second player's spawn").value, "rect:640,780,700,820");
  await press(part, "Next: Review");
  assert.match(words(part), /Not used from Pit duel: Gone\. This version of Duel has no such settings for owners\./);
  await press(part, "Install Duel in duel-pit");
  assert.deepEqual(sent(fetch, "install_arena_feature"), [{ name: "duel-pit", id: "foundation.duel", version: "0.1.0", settings: { Lives: "4", SpawnA: "North Base", SpawnB: "rect:640,780,700,820" } }]);
});

test("a saved mode placed on another map: the Map step asks for its places again", async () => {
  const fetch = fakeSite({ mapSha: "d".repeat(64), saved: { Ab0: SAVED_DUEL() } });
  const { part } = await openSaved(fetch);
  await press(part, "Next: Map");
  assert.match(words(part), /Pit duel was placed on another map, so place First player's spawn, Second player's spawn again on the map of duel-pit\./);
  assert.equal(field(part, "First player's spawn").value, "");
  await press(part, "Next: Review");
  assert.match(words(part), /First player's spawn: Place this on the map, or type it\./, "asked again, as needsPlacing asks");
});

test("a saved mode for a bundle the arena can't take says so, and offers the modes it can", async () => {
  const fetch = fakeSite({ saved: { Ab0: SAVED_DUEL({ name: "Tag", feature: { id: "example.tag", version: "1.0.0" } }) } });
  const { part } = await openSaved(fetch, "Ab0", "example.tag");
  assert.match(words(part), /Tag is a mode for example\.tag, which duel-pit can't take now/);
  assert.match(words(part), /Which game\?/);
  assert.ok(card(part, "Duel"));
});

test("a saved mode that is gone says so", async () => {
  const fetch = fakeSite();
  const { part } = await openSaved(fetch, "Gone1");
  assert.match(words(part), /That game mode is no longer in your Armory/);
});

test("with several open arenas, the owner picks one, and its Edit starts from the mode", async () => {
  const fetch = fakeSite({ mapSha: SHA, saved: { Ab0: SAVED_DUEL() }, arenas: ["duel-pit", "big-pit"] });
  const { body, page } = await openSaved(fetch);
  assert.match(words(body), /Pick the arena to add it to\./);
  const pick = body.all().find((e) => e.tagName === "A" && e._text === "Add it here" && /arena=big-pit/.test(e.href));
  assert.ok(pick, "big-pit has Add it here");
  await page.go(pick.href);
  const part = group(page.arena, "Bundles");
  assert.match(words(part), /From your Armory: Pit duel/);
  assert.equal(field(part, "Lives").value, "4");
});

test("a saved mode where nothing can be added says so, not a broken wizard", async () => {
  const fetch = fakeSite({ catalogue: [DUEL], installed: [entry(DUEL)], saved: { Ab0: SAVED_DUEL() } });
  const { body } = await openSaved(fetch);
  assert.match(words(body), /Your saved mode can't be added here now: the zone may not list its bundle for owners, or the arena may have as many bundles as it allows\./);
  assert.equal(fetch.calls.filter((c) => c.key.startsWith("GET /api/me/armory/")).length, 0);
});

/* ---------------------------------------------------------------- Share to the Foundry (website#143) */

test("Share to the Foundry: saves to the Armory first, then shares; once saved, shares that one", async () => {
  const fetch = fakeSite({ mapSha: SHA, account: ["Nova"] });
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Chimes").click();
  await settle();
  await press(part, "Review");
  await press(part, "Share to the Foundry");
  assert.ok(part.button("Save and share"));
  field(part, "Name").value = "Quiet";
  await saveForm(part).fire("submit");
  await settle();
  assert.equal(fetch.saved.length, 1);
  assert.deepEqual(fetch.shared, ["new1"]);
  assert.match(words(part), /Saved Quiet to your Armory and shared it in the Foundry: everyone can see it now\. See it in the Foundry/);
  assert.equal(part.link("See it in the Foundry").href, "/foundry/#item=F-new1");
  await press(part, "Share to the Foundry");
  await settle();
  assert.equal(fetch.saved.length, 1, "the same mode isn't saved twice");
  assert.deepEqual(fetch.shared, ["new1", "new1"]);
  assert.match(words(part), /Shared Quiet in the Foundry/);
  assert.equal(sent(fetch, "install_arena_feature").length, 0, "sharing never installs");
});

test("Share refused after saving: says it's saved but not shared, with the reason", async () => {
  const fetch = fakeSite({ mapSha: SHA, account: ["Nova"] });
  fetch.shareRefuse = true;
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Chimes").click();
  await settle();
  await press(part, "Review");
  await press(part, "Share to the Foundry");
  field(part, "Name").value = "Quiet";
  await saveForm(part).fire("submit");
  await settle();
  assert.match(words(part), /Saved Quiet to your Armory, but it wasn't shared: You've shared 20 times in the last day/);
});

test("without an account session there's no Share either", async () => {
  const fetch = fakeSite();
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Chimes").click();
  await settle();
  await press(part, "Review");
  assert.equal(part.button("Share to the Foundry"), null);
});

/* ------------------------------------------------------------ the HUD step (website#166) */

const LAYOUTS = [
  { id: "classic", name: "Classic", description: "A panel at the top.", preview: "/static/shots/layouts/foundation.ctf/classic.jpg", thumb: "/static/shots/layouts/foundation.ctf/classic-thumb.jpg" },
  { id: "minimal", name: "Minimal", description: "One small line." },
  { id: "big-score", name: "Big score", description: "The captures large." },
];
/** Capture the flag with HUD layouts its owners may pick (`choices`: which; omitted, all). */
const CTF_HUD = (choices) => ({
  ...CTF,
  pack_settings: { layout: { type: "choice", from: "layouts", choices: LAYOUTS } },
  owner: { settings: { ...CTF.owner.settings, layout: choices ? { choices } : {} } },
});
const radio = (part, name) => {
  const l = part.all().find((e) => e.tagName === "LABEL" && e.className.includes("hl-card") && e.all().some((c) => c._text === name));
  return l && l.all().find((e) => e.tagName === "INPUT");
};
const pickLayout = (part, name) => {
  const r = radio(part, name);
  for (const e of part.all()) if (e.tagName === "INPUT" && e.name === r.name) e.checked = false;
  r.checked = true;
};

test("the HUD step: there when the owner may pick from two layouts or more, before the Map step", () => {
  const f = ownerFields(CTF_HUD(), "0.2.0").fields;
  assert.deepEqual(stepNames(modeSteps(f, CTF_HUD())), ["Mode", "Teams", "Rules", "HUD", "Graphics", "Map", "Review"]);
  const hud = modeSteps(f, CTF_HUD()).find((s) => s.id === "hud");
  assert.equal(hud.question, "How does it look on screen?");
  assert.deepEqual(hud.hud.layouts.map((l) => l.id), ["classic", "minimal", "big-score"]);
  assert.ok(!modeSteps(f, CTF_HUD()).some((s) => s.id !== "hud" && s.fields.some((x) => x.key === "layout")), "the layout is in no other step");
  const one = ownerFields(CTF_HUD(["minimal"]), "0.2.0").fields;
  assert.ok(!stepNames(modeSteps(one, CTF_HUD(["minimal"]))).includes("HUD"), "one layout: nothing to pick");
  assert.ok(!stepNames(modeSteps(ownerFields(CTF, "0.2.0").fields, CTF)).includes("HUD"), "no layouts: no step");
});

test("Capture the flag with layouts: the HUD step's cards, the pick in the review, and installed with it", async () => {
  const fetch = fakeSite({ catalogue: [CTF_HUD(), DUEL] });
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  await card(part, "Capture the flag").click();
  await settle();
  assert.match(words(part), /1Mode2Teams3Rules4HUD5Graphics6Map7Review/);
  await press(part, "Next: Rules");
  await press(part, "Next: HUD");
  assert.match(words(part), /How does it look on screen\?/);
  assert.equal(radio(part, "Classic").checked, true, "the pack's default, picked to start");
  assert.match(words(part), /ClassicA panel at the top\.Default/);
  const img = part.all().find((e) => e.tagName === "IMG" && (e.src || e.getAttribute("src")) === LAYOUTS[0].preview);
  assert.ok(img, "the Hub's still of the layout");
  pickLayout(part, "Big score");
  await toMap(part);
  await clickAt(mapCanvas(part), 102, 101);
  await field(part, "Base of the second team").type_("rect:640,780,700,820");
  await press(part, "Back");
  await press(part, "Back");
  assert.equal(radio(part, "Big score").checked, true, "Back keeps the pick");
  await toMap(part);
  await press(part, "Next: Review");
  assert.match(words(part), /Big score/);
  await press(part, "Install Capture the flag in duel-pit");
  assert.equal(sent(fetch, "install_arena_feature")[0].settings.layout, "big-score");
});

test("the default layout kept is not sent: the arena follows the pack's default", async () => {
  const fetch = fakeSite({ catalogue: [CTF_HUD(), DUEL] });
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Capture the flag").click();
  await settle();
  assert.match(words(part), /How does it look on screen\?/, "on one page too");
  await clickAt(mapCanvas(part), 102, 101);
  await field(part, "Base of the second team").type_("rect:640,780,700,820");
  await press(part, "Review");
  await press(part, "Install Capture the flag in duel-pit");
  assert.ok(!("layout" in sent(fetch, "install_arena_feature")[0].settings));
});

test("a saved mode's layout this version lacks: left at the default, and the review says so", async () => {
  const fields = ownerFields(CTF_HUD(["classic", "minimal"]), "0.2.0").fields;
  const got = fillFrom({ settings: { layout: "big-score", NameA: "Lava" } }, fields);
  assert.deepEqual(got.now, { NameA: "Lava" });
  assert.deepEqual(got.unoffered, [{ key: "layout", label: got.unoffered[0].label, value: "big-score" }]);
  assert.deepEqual(fillFrom({ settings: { layout: "minimal" } }, fields).now, { layout: "minimal" });

  const saved = { Ab0: { format: "foundation.mode/1", name: "Lava flags", made_by: "Nova", feature: { id: "foundation.ctf", version: "0.2.0" }, settings: { layout: "big-score" } } };
  const fetch = fakeSite({ catalogue: [CTF_HUD(["classic", "minimal"]), DUEL], saved });
  const { part } = await openSaved(fetch, "Ab0", "foundation.ctf");
  await press(part, "Next: Rules");
  await press(part, "Next: HUD");
  assert.equal(radio(part, "Classic").checked, true);
  await toMap(part);
  await clickAt(mapCanvas(part), 102, 101);
  await field(part, "Base of the second team").type_("rect:640,780,700,820");
  await press(part, "Next: Review");
  assert.match(words(part), /The big-score HUD layout isn't in Capture the flag 0\.2\.0, so duel-pit uses the default, Classic\./);
});

/* ------------------------------------------------- Escort's path tool (website#37) */

/** Escort as 0.4.0 publishes it: the route, checkpoints (the last route point always one) and both
    sides' spawns for the owner; the beacon's pace and the attackers' stage step are the zone's. */
const ESCORT4 = {
  id: "foundation.escort", version: "0.4.0", name: "Escort", summary: "Escort a beacon along a route.",
  settings: [
    { key: "Route", type: "path", label: "Beacon route", group: "Map", min: 2, max: 64 },
    { key: "Checkpoints", type: "stops", path: "Route", label: "Checkpoints", group: "Map", min: 1, max: 15,
      help: "The route points that are checkpoints, counted from 0. The last route point is always one: it ends the round, listed or not." },
    { key: "AttackerSpawns", type: "staged_regions", label: "Attacker spawns", group: "Map", max: 8 },
    { key: "AttackerAdvance", type: "int", label: "Checkpoints per attacker stage", group: "Map", default: 2, min: 0, max: 16 },
    { key: "DefenderSpawns", type: "staged_regions", label: "Defender spawns", group: "Map", max: 16 },
    { key: "SetupSecs", type: "int", label: "Setup time", group: "Timing", default: 20, min: 0, max: 300, unit: "seconds" },
    { key: "Speed", type: "number", label: "Speed", group: "Beacon", default: 40, min: 1, max: 1000, unit: "pixels/s" },
    { key: "PusherBonus", type: "number", label: "Speed per extra attacker", group: "Beacon", default: 0.25, min: 0, max: 4 },
    { key: "MaxPushers", type: "int", label: "Attackers counted", group: "Beacon", default: 3, min: 1, max: 16 },
  ],
  owner: { settings: { Route: {}, Checkpoints: {}, AttackerSpawns: {}, DefenderSpawns: {}, SetupSecs: { max: 120 } } },
  pack_settings: {}, versions: {},
};

test("Escort's fields carry its pace and each side's stage step, read from the form, the arena or the defaults", () => {
  const { fields, elsewhere } = ownerFields(ESCORT4, "0.4.0");
  const f = (k) => fields.find((x) => x.key === k);
  assert.equal(f("Route").pace.speed.key, "Speed");
  assert.equal(f("Route").pace.bonus.key, "PusherBonus");
  assert.equal(f("Route").pace.most.key, "MaxPushers");
  assert.equal(f("AttackerSpawns").stageStep.key, "AttackerAdvance");
  assert.equal(f("DefenderSpawns").stageStep, 1);
  assert.ok(!fields.some((x) => x.key === "Speed"), "the pace stays the zone's to set");
  assert.deepEqual(elsewhere, []);
  assert.deepEqual(paceOf(f("Route")), { speed: 40, bonus: 0.25, most: 3 }, "the defaults");
  assert.deepEqual(paceOf(f("Route"), {}, { speed: "80", MaxPushers: 2 }), { speed: 80, bonus: 0.25, most: 2 }, "the arena's own, any case");
  assert.equal(stageStepOf(f("AttackerSpawns")), 2);
  assert.equal(stageStepOf(f("AttackerSpawns"), { AttackerAdvance: "3" }), 3, "what is typed wins");
  assert.equal(stageStepOf(f("AttackerSpawns"), {}, { AttackerAdvance: 0 }), 0, "0 keeps the first stage: no step");
  assert.equal(stageStepOf(f("DefenderSpawns")), 1);
  assert.equal(settingNumber(7), 7);
  assert.ok(Number.isNaN(settingNumber(null)));
  // another feature gets none of it
  const other = ownerFields(ESCORT, "0.2.0").fields.find((x) => x.key === "Route");
  assert.equal(other.pace, undefined, "the 0.2.0 fixture has no Speed setting");
  const ctf = ownerFields(CTF, "0.2.0").fields;
  assert.ok(ctf.every((x) => x.pace === undefined && x.stageStep === undefined));
});

test("a round's checkpoints count the end of the route, and stages past them are never used", () => {
  const { fields } = ownerFields(ESCORT4, "0.4.0");
  const v = placedValues(fields, { Route: "10, 10; 20, 10; 30, 10; 40, 10", Checkpoints: "1, 2" });
  assert.equal(checkpointCount(fields, v), 3, "points 2 and 3, and point 4 where the round ends");
  const listed = placedValues(fields, { Route: "10, 10; 20, 10; 30, 10", Checkpoints: "1, 2" });
  assert.equal(checkpointCount(fields, listed), 2, "the last point listed is not counted twice");
  assert.equal(checkpointCount(fields, placedValues(fields, {})), 0, "no route");
  assert.deepEqual(lateStages([["A"], ["B"], ["C"], ["D"]], 1, 3), [{ stage: 4, at: 3 }]);
  assert.deepEqual(lateStages([["A"], ["B"]], 2, 3), []);
  assert.deepEqual(lateStages([["A"], ["B"]], 2, 2), [{ stage: 2, at: 2 }]);
  assert.deepEqual(lateStages([["A"], ["B"]], 0, 3), [], "no step, nothing said");
});

test("the map check: a route beside walls, spawns all wall, and a stage that opens too late", () => {
  const { fields } = ownerFields(ESCORT4, "0.4.0");
  const map = mapOfB64(mapB64([{ name: "North Base", x: 100, y: 100, w: 5, h: 5 }, { name: "Rock", x: 300, y: 500, w: 1, h: 3 }]));
  const kinds = (texts) => mapProblems(fields, texts, map).map((p) => [p.key, p.kind]);
  // the wall runs down x = 300 from y = 500 to 509: a route along x = 301 brushes it
  const beside = mapProblems(fields, { Route: "301, 490; 301, 520", AttackerSpawns: "North Base", DefenderSpawns: "North Base" }, map);
  assert.deepEqual(beside.map((p) => [p.key, p.kind]), [["Route", "near_walls"]]);
  assert.equal(beside[0].say, "Beacon route runs within a tile of 10 wall tiles, first at 300, 500: ships escorting it will scrape them. Move a point to give it room.");
  assert.equal(stopsInstall(beside[0]), false, "a warning: the owner may go on");
  assert.deepEqual(kinds({ Route: "303, 490; 303, 520", AttackerSpawns: "North Base", DefenderSpawns: "North Base" }), [], "two tiles off");
  // a region and a rectangle that are all wall
  const shut = mapProblems(fields, { Route: "303, 490; 303, 520", AttackerSpawns: "North Base, rect:300,500,300,505", DefenderSpawns: "Rock" }, map);
  assert.deepEqual(shut.map((p) => [p.key, p.kind]), [["AttackerSpawns", "no_open"], ["DefenderSpawns", "no_open"]]);
  assert.equal(shut[0].say, "Attacker spawns: stage 1's rectangle, tiles 300, 500 to 300, 505 (1 × 6) is all wall, so no ship can come into play there. Move it onto open tiles.");
  assert.equal(shut[1].say, "Defender spawns: stage 1's region Rock is all wall, so no ship can come into play there. Move it onto open tiles.");
  assert.ok(shut.every(stopsInstall), "no ship could spawn: the install waits");
  // two checkpoints in all (point 2, and the end): defenders' third stage would open as the round ends
  const late = mapProblems(fields, { Route: "303, 490; 303, 500; 303, 520", Checkpoints: "1", AttackerSpawns: "North Base", DefenderSpawns: "North Base; North Base; North Base" }, map);
  assert.deepEqual(late.map((p) => [p.key, p.kind]), [["DefenderSpawns", "late_stage"]]);
  assert.equal(late[0].say, "Defender spawns: Stage 3 opens at checkpoint 2, but the round ends at checkpoint 2: it is never used.");
  assert.equal(stopsInstall(late[0]), false);
});

test("Escort 0.4.0 in the wizard: the push time under the route, each side's stages picked by checkpoint, then installed", async () => {
  const fetch = fakeSite({ catalogue: [ESCORT4] });
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  await card(part, "Escort").click();
  await settle();
  await toMap(part);
  const c = mapCanvas(part);
  // the route: 300 tiles from (320, 200) to (320, 500), checkpoint at its middle point
  await clickAt(c, 320, 200);
  await clickAt(c, 320, 350);
  await clickAt(c, 320, 500);
  assert.equal(field(part, "Beacon route").value, "320, 200; 320, 350; 320, 500");
  assert.match(words(part), /3 points, 300 tiles long\. About 2 min to push with one attacker, 1 min 20 s with 3\./);
  await field(part, "Checkpoints").fire("focus");
  await clickAt(c, 320, 350);
  assert.equal(field(part, "Checkpoints").value, "2");
  // defenders: the first stage from the start, then a new one from checkpoint 1
  await field(part, "Defender spawns").fire("focus");
  await clickAt(c, 102, 102);
  const defPick = part.all().find((e) => e.id && e.id.endsWith("-DefenderSpawns-stage"));
  assert.ok(defPick, "a stage picker under the spawns");
  const dOpts = () => defPick.children.map((o) => o._text);
  assert.deepEqual(dOpts(), ["Stage 1, from the start", "A new stage, from checkpoint 1"], "two checkpoints in all: one more stage can open");
  defPick.value = "1";
  await defPick.fire("change");
  await settle();
  await dragFrom(c, [600, 400], [620, 420]);
  assert.equal(field(part, "Defender spawns").value, "North Base; rect:600,400,620,420");
  assert.match(words(part), /Stage 1, from the start: the region North Base; stage 2, from checkpoint 1: a rectangle, tiles 600, 400 to 620, 420/);
  // attackers move on every 2 checkpoints, so with two in all they keep their first stage
  await field(part, "Attacker spawns").fire("focus");
  await clickAt(c, 101, 901);
  await clickAt(c, 101, 101);
  const atkPick = part.all().find((e) => e.id && e.id.endsWith("-AttackerSpawns-stage"));
  assert.deepEqual(atkPick.children.map((o) => o._text), ["Stage 1, from the start"], "no checkpoint left for a second stage");
  await press(part, "Next: Review");
  assert.match(words(part), /Beacon route: 3 points, 300 tiles long\. About 2 min to push with one attacker, 1 min 20 s with 3\./);
  assert.match(words(part), /Defender spawns: 2 stages, stage 1, from the start: the region North Base; stage 2, from checkpoint 1: a rectangle/);
  await press(part, "Install Escort in duel-pit");
  assert.deepEqual(sent(fetch, "install_arena_feature")[0].settings, {
    Route: "320, 200; 320, 350; 320, 500", Checkpoints: "1",
    AttackerSpawns: "South Base, North Base", DefenderSpawns: "North Base; rect:600,400,620,420",
  });
});

test("a new stage further on: the stages between keep the last one's spawns", async () => {
  const fetch = fakeSite({ catalogue: [ESCORT4] });
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  await card(part, "Escort").click();
  await settle();
  await toMap(part);
  const c = mapCanvas(part);
  for (const y of [200, 300, 400, 500]) await clickAt(c, 320, y);
  await field(part, "Checkpoints").fire("focus");
  await clickAt(c, 320, 300);
  await clickAt(c, 320, 400);
  await field(part, "Defender spawns").fire("focus");
  await clickAt(c, 102, 102);
  const defPick = part.all().find((e) => e.id && e.id.endsWith("-DefenderSpawns-stage"));
  assert.deepEqual(defPick.children.map((o) => o._text), [
    "Stage 1, from the start",
    "A new stage, from checkpoint 1",
    "A new stage, from checkpoint 2 (stage 2 keeps the last one's spawns)",
  ]);
  defPick.value = "2";
  await defPick.fire("change");
  await settle();
  await clickAt(c, 102, 902);
  assert.equal(field(part, "Defender spawns").value, "North Base; North Base; South Base");
});

/* ------------------------------------------------------------ the Graphics step (website#315) */

const FILES = [
  { id: "GoldFlag00000001", kind: "graphic", sheet: "flag", name: "Gold flag" },
  { id: "RedBall000000002", kind: "graphic", sheet: "powerb", name: "Red ball" },
  { id: "Beacon0000000003", kind: "mapobject", name: "Spinning beacon" },
];
const SHARED = [
  { fid: "F1", kind: "graphic", sheet: "flag", name: "Pirate flag", made_by: "Kestrel" },
  { fid: "F2", kind: "graphic", sheet: "bullets", name: "Green bullets", made_by: "Kestrel" },
  { fid: "F3", kind: "graphic", sheet: "flag", name: "Checkered flag", made_by: "Vega" },
  { fid: "F4", kind: "mapobject", name: "Crystal beacon", made_by: "Vega" },
];
const choices = (part) => part.all().filter((e) => e.tagName === "BUTTON" && e.className.includes("mg-choice")).map((b) => b.textContent);
const slotCard = (part, id) => part.all().find((e) => e.dataset && e.dataset.slot === id);

test("the Graphics step is there for bundles with graphics slots, between the HUD and the Map", () => {
  const ctf = ownerFields(CTF, CTF.version).fields;
  assert.deepEqual(stepNames(modeSteps(ctf, CTF)), ["Mode", "Teams", "Rules", "Graphics", "Map", "Review"]);
  assert.deepEqual(stepNames(modeSteps(ctf)), ["Mode", "Teams", "Rules", "Map", "Review"], "no entry: no slots known");
  assert.deepEqual(stepNames(modeSteps(duelFields(), DUEL)), ["Mode", "Rules", "Map", "Review"], "Duel has none");
  const g = modeSteps(ctf, CTF).find((s) => s.graphics);
  assert.deepEqual([g.id, g.fields, g.map], ["graphics", [], false]);
});

test("the mode saved keeps its picks when one isn't stock, and a saved mode's picks come back", () => {
  const ctf = ownerFields(CTF, CTF.version).fields;
  const base = { name: "Lava flags", madeBy: "Nova" };
  assert.equal(modeToSave(CTF, ctf, {}, { ...base, graphics: { flag: { from: "stock" } } }).mode.graphics, undefined);
  assert.equal(modeToSave(CTF, ctf, {}, base).mode.graphics, undefined);
  const { mode } = modeToSave(CTF, ctf, {}, { ...base, graphics: { flag: { from: "mine", id: "GoldFlag00000001", name: "Gold flag" }, beacon: { from: "foundry", id: "F4" } } });
  assert.deepEqual(mode.graphics, { flag: { from: "mine", id: "GoldFlag00000001", name: "Gold flag" } }, "only the bundle's own slots");
  assert.equal(modeProblem(mode), "");
  assert.deepEqual(fillFrom(mode, ctf).graphics, mode.graphics);
  assert.deepEqual(fillFrom({ settings: {} }, ctf).graphics, {});
});

test("Capture the flag's flag: picked from my Armory, then the Foundry, saved with the mode", async () => {
  const fetch = fakeSite({ mapSha: SHA, account: ["Nova"], files: FILES, foundry: SHARED });
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  await card(part, "Capture the flag").click();
  await settle();
  await press(part, "Next: Rules");
  await press(part, "Next: Graphics");
  const flag = slotCard(part, "flag");
  assert.match(words(flag), /The game's own/);
  assert.equal(flag.button("Use the game's own"), null, "already the game's own");
  await press(flag, "Change…");
  assert.equal(flag.button("Change…").getAttribute("aria-expanded"), "true");
  await press(flag, "My Armory");
  assert.deepEqual(choices(flag), ["Gold flag"], "only a graphic made for the flag sheet");
  await press(flag, "Gold flag");
  assert.match(words(flag), /Gold flag, from your Armory/);
  const img = flag.all().find((e) => e.tagName === "IMG");
  assert.equal(img.getAttribute("src"), "/api/me/armory/GoldFlag00000001/file");
  await press(flag, "Change…");
  await press(flag, "The Foundry");
  assert.deepEqual(choices(flag), ["Pirate flagby Kestrel"], "two to a page: the bullets don't fit");
  await press(flag, "More from the Foundry");
  assert.deepEqual(choices(flag), ["Pirate flagby Kestrel", "Checkered flagby Vega"]);
  await press(flag, "Checkered flag");
  assert.match(words(flag), /Checkered flag, from the Foundry/);
  await toMap(part);
  await clickAt(mapCanvas(part), 102, 101);
  await field(part, "Base of the second team").type_("rect:640,780,700,820");
  await press(part, "Next: Review");
  assert.match(words(part), /GraphicsFlag: Checkered flag, from the FoundryKept with the mode when you save it to your Armory\. The arena keeps the game's own pictures for now\./);
  await press(part, "Save to my Armory");
  await saveForm(part).fire("submit");
  await settle();
  assert.deepEqual(fetch.saved[0].graphics, { flag: { from: "foundry", id: "F3", name: "Checkered flag" } });
  await press(part, "Install Capture the flag in duel-pit");
  assert.deepEqual(Object.keys(sent(fetch, "install_arena_feature")[0].settings).sort(), ["BaseA", "BaseB"], "the picks aren't sent to the zone");
});

test("Use the game's own puts a pick back; Escort's beacon has a stock picture", async () => {
  const fetch = fakeSite({ account: ["Nova"], files: FILES, foundry: SHARED });
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Capture the flag").click();
  await settle();
  const flag = slotCard(part, "flag");
  await press(flag, "Change…");
  await press(flag, "My Armory");
  await press(flag, "Gold flag");
  await press(flag, "Use the game's own");
  assert.match(words(flag), /The game's own/);
  assert.equal(flag.all().find((e) => e.tagName === "IMG"), undefined);
  await card(part, "Escort").click();
  await settle();
  const beacon = slotCard(part, "beacon");
  assert.match(words(beacon), /The stock one/);
  assert.equal(beacon.all().find((e) => e.tagName === "IMG").getAttribute("src"), "/static/gamemode-art/escort-beacon.bmp");
  await press(beacon, "Change…");
  await press(beacon, "My Armory");
  assert.deepEqual(choices(beacon), ["Spinning beacon"], "map objects only");
  await press(beacon, "Spinning beacon");
  assert.ok(beacon.button("Use the stock one"));
  await press(beacon, "Change…");
  await press(beacon, "Stock");
  await press(beacon, "The stock one");
  assert.match(words(beacon), /The stock one/);
});

test("without an account session, the Armory tab says to sign in; the Foundry still lists", async () => {
  const fetch = fakeSite({ foundry: SHARED });
  const { part } = await openFeatures(fetch);
  await press(part, "No");
  await card(part, "Capture the flag").click();
  await settle();
  const flag = slotCard(part, "flag");
  await press(flag, "Change…");
  await press(flag, "My Armory");
  assert.match(words(flag), /Sign in to pick from your Armory\./);
  assert.equal(fetch.calls.filter((c) => c.key === "GET /api/me/armory").length, 0, "the Armory isn't asked");
  await press(flag, "The Foundry");
  assert.deepEqual(choices(flag), ["Pirate flagby Kestrel"]);
});

test("a saved mode's picks fill the Graphics step", async () => {
  const saved = { Ab0: { format: "foundation.mode/1", name: "Lava flags", made_by: "Nova", feature: { id: "foundation.ctf", version: "0.2.0" }, settings: {}, graphics: { flag: { from: "mine", id: "GoldFlag00000001", name: "Gold flag" } } } };
  const fetch = fakeSite({ saved, account: ["Nova"], files: FILES });
  const { part } = await openSaved(fetch, "Ab0", "foundation.ctf");
  await press(part, "Next: Rules");
  await press(part, "Next: Graphics");
  assert.match(words(slotCard(part, "flag")), /Gold flag, from your Armory/);
});

test("the Map step links to the map editor on this arena's map, and checks the map again on coming back (#240)", async () => {
  const fetch = fakeSite();
  const win = fakeWindow();
  globalThis.window = win;
  try {
    const { part } = await openFeatures(fetch);
    await press(part, "Yes");
    await card(part, "Duel").click();
    await settle();
    await toMap(part);
    const link = part.all().find((e) => e.tagName === "A" && e._text === "Open this map in the map editor");
    assert.ok(link, "the link is on the Map step");
    const back = `/my-arenas/#zone=${ZID}&arena=duel-pit&add=foundation.duel`;
    assert.equal(link.getAttribute("href"), `/create/map/?${new URLSearchParams({ zone: ZID, arena: "duel-pit", return: back })}`);
    assert.equal(link.getAttribute("target"), "_blank", "a tab of its own: what is typed here stays");
    field(part, "First player's spawn").value = "East Base";
    await field(part, "First player's spawn").fire("input");
    field(part, "Second player's spawn").value = "North Base";
    await field(part, "Second player's spawn").fire("input");
    await press(part, "Next: Review");
    assert.match(words(part), /First player's spawn: this map has no region called East Base\./);
    assert.equal(win.on.focus, undefined, "nothing to check before the editor is opened");
    await link.fire("click");
    // in the editor, the owner adds East Base and puts the map on; back here, the wizard reads it again
    fetch.setMap(mapB64([{ name: "North Base", x: 100, y: 100, w: 5, h: 5 }, { name: "East Base", x: 900, y: 500, w: 5, h: 5 }]));
    const reads = sent(fetch, "get_map").length;
    await win.focus();
    assert.equal(sent(fetch, "get_map").length, reads + 1, "read again");
    assert.doesNotMatch(words(part), /no region called East Base/);
    assert.equal(field(part, "First player's spawn").value, "East Base", "what was typed stays");
  } finally {
    delete globalThis.window;
  }
});

/** A window that keeps its listeners, for the wizard's return from the map editor. */
function fakeWindow() {
  const on = {};
  return {
    on,
    addEventListener: (type, f) => { (on[type] ||= new Set()).add(f); },
    removeEventListener: (type, f) => { on[type]?.delete(f); },
    focus: async () => { await Promise.all([...(on.focus || [])].map((f) => f())); await settle(); },
  };
}
const editorLinkOf = (part) => part.all().find((e) => e.tagName === "A" && e._text === "Open this map in the map editor");
/** Capture the flag, both bases placed, on to the Map step's check (Next: Review pressed once). */
async function ctfToCheck(part) {
  await press(part, "Yes");
  await card(part, "Capture the flag").click();
  await settle();
  await press(part, "Next: Rules");
  await toMap(part);
  await field(part, "Base of the first team").type_("North Base");
  await field(part, "Base of the second team").type_("South Base");
  await press(part, "Next: Review");
}

test("Capture the flag on a map with a spawn missing: the Map step lists it, and the next press goes on (#240)", async () => {
  const fetch = fakeSite({ map: mapB64(undefined, [{ team: 0, x: 102, y: 102 }, { team: 2, x: 600, y: 600 }]) });
  const { part } = await openFeatures(fetch);
  await ctfToCheck(part);
  const spots = part.all().filter((e) => e.tagName === "LI" && e.className.includes("mw-spot")).map((e) => e.textContent);
  assert.deepEqual(spots, [
    "No spawn for the Blue team: Capture the flag plays 2 teams, and without one its ships appear anywhere on the map. Add a Team spawn for Blue in the map editor.",
    "A spawn for the Green team, which Capture the flag doesn't play: its 2 teams are Red and Blue.",
  ]);
  assert.match(words(part), /You can go on as it is; the zone checks it again\. Press the button again to go on\./);
  assert.doesNotMatch(words(part), /Ready to add|Capture the flag in duel-pit, with/);
  await press(part, "Next: Review");
  assert.match(words(part), /Capture the flag in duel-pit/, "the second press goes on: they are warnings");
});

test("a spawn in a wall is listed with the mode's own problems; a stop still stops (#240)", async () => {
  const fetch = fakeSite({ map: mapB64(undefined, [{ team: 0, x: 300, y: 505 }, { team: 1, x: 102, y: 902 }]) });
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  await card(part, "Capture the flag").click();
  await settle();
  await press(part, "Next: Rules");
  await toMap(part);
  await field(part, "Base of the first team").type_("North Base");
  await press(part, "Next: Review");
  assert.match(words(part), /The Red team spawn is inside a wall, at 300, 505: ships can't appear there\./);
  assert.match(words(part), /Base of the second team: Place this on the map, or type it\./);
  await press(part, "Next: Review");
  assert.doesNotMatch(words(part), /Capture the flag in duel-pit/, "the unplaced base still stops it");
});

test("back from the editor: no read once the Map step is left; two quick returns end on the newest map (#240)", async () => {
  const fetch = fakeSite({ map: mapB64(undefined, [{ team: 0, x: 102, y: 102 }]) });
  const win = fakeWindow();
  globalThis.window = win;
  try {
    const { part } = await openFeatures(fetch);
    await ctfToCheck(part);
    assert.match(words(part), /No spawn for the Blue team/);
    await editorLinkOf(part).fire("click");
    assert.equal(editorLinkOf(part).getAttribute("rel"), "opener", "the editor can come back to this tab");
    // twice, quickly: the first map fixes nothing, the second adds Blue's spawn
    fetch.setMap(mapB64(undefined, [{ team: 0, x: 102, y: 102 }]));
    const first = win.focus();
    fetch.setMap(mapB64());
    await Promise.all([first, win.focus()]);
    assert.doesNotMatch(words(part), /No spawn for the Blue team/);
    assert.match(words(part), /The map's spawns and spots fit this mode\./);
    // the Map step is left for the review; in the editor, still open, the owner takes Blue's spawn
    // away again: coming back reads nothing yet, but the Map step reads it when next drawn
    await press(part, "Next: Review");
    assert.match(words(part), /Capture the flag in duel-pit/);
    const reads = sent(fetch, "get_map").length;
    fetch.setMap(mapB64(undefined, [{ team: 0, x: 102, y: 102 }]));
    await win.focus();
    assert.equal(sent(fetch, "get_map").length, reads, "nothing to check on the review");
    assert.equal(win.on.focus.size, 1, "still listening: the editor's tab is still open");
    await press(part, "Back");
    assert.equal(sent(fetch, "get_map").length, reads + 1, "read again on the Map step");
    await press(part, "Next: Review");
    assert.match(words(part), /No spawn for the Blue team/, "the map as it is now, not as it was");
  } finally {
    delete globalThis.window;
  }
});

test("on one page, a return from the editor after Review leaves the review as it is (#240)", async () => {
  const fetch = fakeSite();
  const win = fakeWindow();
  globalThis.window = win;
  try {
    const { part } = await openFeatures(fetch);
    await press(part, "No");
    await card(part, "Capture the flag").click();
    await settle();
    await editorLinkOf(part).fire("click");
    await field(part, "Base of the first team").type_("North Base");
    await field(part, "Base of the second team").type_("South Base");
    await press(part, "Review");
    assert.match(words(part), /Ready to add/);
    const reads = sent(fetch, "get_map").length;
    fetch.setMap(mapB64(undefined, []));
    await win.focus();
    assert.equal(sent(fetch, "get_map").length, reads, "not read under the review");
    assert.match(words(part), /Ready to add/);
    assert.doesNotMatch(words(part), /No spawn for/);
  } finally {
    delete globalThis.window;
  }
});

test("once the wizard is closed, a return from the editor reads nothing and stops listening (#240)", async () => {
  const fetch = fakeSite({ map: mapB64(undefined, [{ team: 0, x: 102, y: 102 }]) }); // a warning: it stays on the Map step
  const win = fakeWindow();
  globalThis.window = win;
  try {
    const { part } = await openFeatures(fetch);
    await ctfToCheck(part);
    await editorLinkOf(part).fire("click");
    const wizard = part.all().find((e) => e.className === "mw");
    assert.ok(wizard, "the wizard's box");
    wizard.isConnected = false; // closed: taken off the page
    const reads = sent(fetch, "get_map").length;
    await win.focus();
    assert.equal(sent(fetch, "get_map").length, reads);
    assert.equal(win.on.focus.size, 0);
  } finally {
    delete globalThis.window;
  }
});

test("website#339: Make your own opens the game mode editor in the wizard's place, and Apply writes only the owner settings", async () => {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => kept.set(k, v) };
  try {
    const fetch = fakeSite({ settings: [owned("Team:DesiredTeams", { type: "int", min: 1, max: 8 }, "1")] });
    const { part } = await openFeatures(fetch);
    await press(part, "Yes");
    const own = part.all().find((e) => e.tagName === "BUTTON" && e.className.includes("mw-own"));
    assert.ok(own, "the mode step ends with Make your own");
    await own.click();
    await settle();
    assert.equal(part.all().find((e) => e.className === "mw"), undefined, "the editor took the wizard's place");
    await press(part, "Make a game mode");
    await part.byText("Classic CTF").parent.click();
    await settle();
    await press(part, "I know what I'm doing");
    await press(part, "Make it");
    await press(part, "Apply to duel-pit…");
    const writes = sent(fetch, "set_arena_settings");
    assert.ok(writes.length >= 1, "asked the zone");
    for (const w of writes) assert.deepEqual(w.changes.map((c) => `${c.section}:${c.key}`), ["Team:DesiredTeams"], "nothing the zone doesn't offer");
    assert.equal(writes[0].dry_run, true, "a dry run first");
    await press(part, "Back to the game modes list");
    assert.ok(part.all().find((e) => e.className === "mw"), "back to the wizard");
  } finally {
    delete globalThis.localStorage;
  }
});

test("website#577: without owner settings to write, the mode step offers no Make your own", async () => {
  const fetch = fakeSite({ ownerWrites: ["map"] });
  const { part } = await openFeatures(fetch);
  await press(part, "Yes");
  assert.equal(part.all().find((e) => e.tagName === "BUTTON" && e.className.includes("mw-own")), undefined);
});

test("website#577: the editor checks the arena's own map for what the objective needs, with a link to the map editor", async () => {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => kept.set(k, v) };
  try {
    const fetch = fakeSite({ settings: [owned("Team:DesiredTeams", { type: "int", min: 1, max: 8 }, "1")] });
    const { part } = await openFeatures(fetch);
    await press(part, "Yes");
    await part.all().find((e) => e.tagName === "BUTTON" && e.className.includes("mw-own")).click();
    await settle();
    await press(part, "Make a game mode");
    await part.byText("Classic CTF").parent.click();
    await settle();
    await press(part, "I know what I'm doing");
    await press(part, "Make it");
    await settle();
    const note = part.all().find((e) => e.className && e.className.split(" ").includes("gm-map"));
    assert.ok(note, "the map check is shown on Objective");
    assert.match(note.textContent, /Capture the flag needs/);
    const fix = note.all ? note.all().find((e) => e.tagName === "A") : part.all().find((e) => e.tagName === "A" && e.textContent === "Fix the map");
    assert.ok(fix && /arena=duel-pit/.test(fix.href || fix.getAttribute("href")), "links to the map editor for this arena");
  } finally {
    delete globalThis.localStorage;
  }
});

test("website#576: an Armory link to a game mode editor mode opens the editor with it, and Save to my Armory saves it in place", async () => {
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => kept.set(k, v) };
  try {
    const turf = EDITOR.newData("turf", "expert");
    const fetch = fakeSite({ account: ["Nova"], settings: [owned("Team:DesiredTeams", { type: "int", min: 1, max: 8 }, "1")], saved: { Ed1: ARMORY.toArmory("Turf night", turf, "Nova") } });
    const { part } = await openSaved(fetch, "Ed1", "classic.custom");
    await settle();
    assert.equal(part.all().find((e) => e.className === "mw"), undefined, "the editor took the wizard's place");
    const pick = part.querySelector(".gm-pick");
    assert.ok(pick, "the game mode editor is open");
    assert.equal(pick.children.find((o) => o.value === pick.value).textContent, "Turf night");
    assert.match(words(part), /Kept in this browser and your Armory\./);
    assert.equal(fetch.calls.filter((c) => c.key === "GET /api/me/armory/Ed1").length, 1);
    await press(part, "Save to my Armory");
    await settle();
    assert.equal(fetch.replaced.length, 1);
    assert.equal(fetch.replaced[0][0], "Ed1");
    assert.deepEqual(fetch.replaced[0][1].feature, { id: "classic.custom", version: "1.0.0" });
    assert.equal(fetch.replaced[0][1].settings["game.objective"], "turf");
  } finally {
    delete globalThis.localStorage;
  }
});

test("website#576: an editor mode's link where the arena offers no editor says so", async () => {
  const fetch = fakeSite({ account: ["Nova"], ownerWrites: ["map"], saved: { Ed1: ARMORY.toArmory("Turf night", EDITOR.newData("turf", "expert"), "Nova") } });
  const { part } = await openSaved(fetch, "Ed1", "classic.custom");
  assert.match(words(part), /Turf night was made in the game mode editor, which duel-pit doesn't offer: the zone doesn't let owners write the settings it sets\./);
  assert.equal(part.querySelector(".gm-pick"), null);
});
