// Unit tests for My arenas (static/my-arenas.js): the list of every arena a player may change, and
// one page per arena with tabs, against a stubbed site service and zone. Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, router, tick } from "./dom.mjs";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  mount, parseArenaRoute, arenaHash, arenaRows, matchRows, roleOf, roleNote, stateWords, mayStart, TABS, PART_GUIDES, hasOwnTiles, STUDIOS, loadStudioWith, zoneArenaKind, zoneSaysRecords,
} from "../../static/my-arenas.js";
import { SCRIPT_OPS as SCRIPT_OPS_FOR_TESTS } from "../../static/script.js";
import { arenaLimit, fullWords, noRoomWords, policyLines } from "../../static/zone-arenas.js";
import { Lvl } from "../../static/map/lvl.js";
import { prefixWith, fromRegions, spawnSettings } from "../../static/map/labels.js";
import { Elvl } from "../../static/map/elvl.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };
/** The SHA-256 (hex) of a map's base64 bytes: what arena_content says of the map get_map serves. */
const shaB64 = (b64) => createHash("sha256").update(Buffer.from(b64, "base64")).digest("hex");
const ZID = "z0011223344556677";
const ZONE = { zone_id: ZID, owner: false, online: true, software: "oss-server 0.9.0", ops: [], scopes: ["read", "arenas"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const rec = (name, owner, state = "active") => ({ name, owner, state, template: "default", pitch: `${name}.`, reason: null });

/** The page's skeleton as templates/account/my-arenas.html has it. */
function page() {
  const doc = { createElement: (t) => new El(t, doc) };
  const mk = (tag, id, hidden = false) => { const e = new El(tag, doc); if (id) e.id = id; e.hidden = hidden; return e; };
  const root = mk("div");
  root.dataset.myArenas = "";
  root.append(mk("p", "ma-state"), mk("div", "ma-list"), mk("div", "ma-arena", true));
  const top = mk("body");
  top.append(root);
  doc.querySelector = (s) => top.querySelector(s);
  return { doc, root };
}

/** The site and a zone where Nova owns duel-pit, helps with race, and (as staff) may change pub. */
function fakeSite({ rights, writes = ["settings", "map", "files", "pack", "bots"], ops = ["zone_info", "list_arenas", "list_bots", "set_bots", "install_arena_feature", "set_arena_feature_settings", "remove_arena_feature"], controls = ["privacy", "restart", "messages"], perPlayer = 1, perDay = 5, myLimit, limits = [], mineRecs = [rec("duel-pit", "nova")], refuseLimits = "", map = null, catalogue = [], ownerList = [], ownerScripts, scriptOp = null, directory = [
  { arena: "duel-pit", zone: { id: ZID, name: "Test Zone" }, join: "https://play.example/duel-pit" },
  { arena: "race", zone: { id: ZID, name: "Test Zone" }, join: "javascript:alert(1)" },
] } = {}) {
  const answer = (b) => {
    const a = b.args || {};
    // the script ops (website#492): `scriptOp(op, args)` answers them, or undefined for the rest
    const s = scriptOp ? scriptOp(b.op, a) : undefined;
    if (s !== undefined) return s;
    switch (b.op) {
      case "zone_info": return { ok: { name: "Test Zone", scopes: ["read", "arenas"], ops, arenas: { mode: "auto", per_player: perPlayer, per_day: perDay, templates: ["default"], owner_writes: writes, owner_controls: controls, owner_may: "listed", owner_list: ownerList, ...(ownerScripts !== undefined ? { owner_scripts: ownerScripts } : {}) } } };
      case "list_my_arenas": return { ok: { arenas: mineRecs, helping: [rec("race", "vega")], ...(myLimit !== undefined ? { per_player: myLimit } : {}) } };
      case "create_arena":
        if (a.name === "taken-one") return { refuse: [409, { error: { code: "zone_error", message: "Taken.", zone_code: "name_taken" } }] };
        if (a.name === "no-staff") return { refuse: [409, { error: { code: "zone_error", message: "No.", zone_code: "forbidden" } }] };
        if (a.to === "Nobody") return { refuse: [409, { error: { code: "zone_error", message: "Who?", zone_code: "unknown_player" } }] };
        return { ok: { arena: rec(a.name, (a.to || "nova").toLowerCase()) } };
      case "list_arena_limits": return { ok: { limits } };
      case "set_arena_limit": {
        if (refuseLimits) return { refuse: [409, { error: { code: "zone_error", message: "No.", zone_code: refuseLimits } }] };
        const rest = limits.filter((l) => l.player !== a.player.toLowerCase());
        limits = a.per_player === null ? rest : [...rest, { player: a.player.toLowerCase(), per_player: a.per_player }].sort((x, y) => x.player.localeCompare(y.player));
        return { ok: { player: a.player.toLowerCase(), per_player: a.per_player } };
      }
      case "request_arena": return { ok: { arena: rec(a.name, "nova") } };
      case "list_arenas": return { ok: { arenas: [
        { name: "pub", live: true, players: 5, may_edit: true, map: null },
        { name: "duel-pit", live: true, players: 2, may_edit: true, map: null },
        { name: "race", live: false, players: 0, may_edit: true, map: null },
        { name: "jackpot", live: true, players: 1, may_edit: false, map: null },
      ] } };
      case "arena_content": return { ok: { arena: a.name, settings: [{ section: "Team", key: "MaxPerTeam", type: { type: "int", min: 0, max: 32 }, value: "8" }], map: { name: "duel-pit.lvl", size: 2048, sha256: map ? shaB64(map.data) : "aa" }, pending_map: null, files: [], pack: null, features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: {} }] } };
      case "arena_controls": return { ok: { arena: a.name, privacy: "open", invited: [], restart_at: null, greeting: null, timed: [] } };
      case "get_map": return { ok: { arena: a.arena, map } };
      case "get_settings": return { ok: { settings: [{ section: "Team", key: "MaxPerTeam", value: "8" }] } };
      case "list_bots": return { ok: { arena: a.name, bots: [], matches: [], max: 8, limits: { arena: 8, zone: 32, player: 8 }, zone_bots: 0, your_bots: 0 } };
      default: return { ok: {} };
    }
  };
  const inner = router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZID}/ops`]: [200, answer],
    "GET /api/arenas?limit=100": [200, { arenas: directory, next: null }],
    [`GET /api/me/zones/${ZID}/catalogue`]: [200, { features: catalogue, blocked: false, installed_known: false }],
    "GET /api/me/uploads": [200, { uploads: [] }],
    // what the zone says Nova may do (website#501); left out, the route isn't there: not known
    // (a function answers it when it likes: `() => Promise<{ ok }>`)
    ...(rights !== undefined ? { [`GET /api/me/zones/${ZID}/rights`]: [200, typeof rights === "function" ? rights : { ok: rights }] } : {}),
  });
  // an answer `{ refuse: [status, body] }` is the site's refusal of a relayed op
  const f = async (path, init) => {
    const res = await inner(path, init);
    const body = await res.json();
    if (body && body.refuse) return { ...res, ok: false, status: body.refuse[0], json: async () => body.refuse[1] };
    return { ...res, json: async () => body };
  };
  f.calls = inner.calls;
  return f;
}

async function open(hash, fetch = fakeSite(), { history, loadStudio, window = {} } = {}) {
  const { doc, root } = page();
  // the document's own events (visibilitychange), fired by hand
  doc.listeners = {}; doc.addEventListener = (t, f) => { (doc.listeners[t] ||= []).push(f); }; doc.removeEventListener = () => {};
  doc.fire = async (t, e = {}) => { for (const f of doc.listeners[t] || []) await f(e); };
  const loc = { hash, assign(u) { this.assigned = u; } };
  const ui = mount(doc, { fetch, location: loc, window, history, loadStudio });
  await settle();
  return { root, loc, ui, fetch, doc };
}
const ops = (fetch, op) => fetch.calls.filter((c) => c.body && c.body.op === op).map((c) => c.body.args);

/* ------------------------------------------------------------ pure parts */

test("parseArenaRoute: the list, a zone's list, an arena and its tab", () => {
  assert.deepEqual(parseArenaRoute(""), { zone: "", zoneName: "", arena: "", tab: "", add: "", mode: "" });
  assert.equal(parseArenaRoute(`#zone=${ZID}`).zone, ZID);
  assert.deepEqual(parseArenaRoute(`#zone=${ZID}&arena=Duel-Pit`), { zone: ZID, zoneName: "", arena: "duel-pit", tab: "overview", add: "", mode: "" });
  assert.equal(parseArenaRoute(`#zone=${ZID}&arena=duel-pit&tab=bots`).tab, "bots");
  assert.equal(parseArenaRoute(`#zone=${ZID}&arena=duel-pit&tab=nope`).tab, "overview");
  assert.equal(parseArenaRoute(`#zone=${ZID}&tab=bots`).tab, "bots", "a zone's one arena's Bots tab");
  assert.equal(parseArenaRoute(`#zone=${ZID}&tab=map`).tab, "", "only Bots without an arena");
  assert.equal(arenaHash({ zone: ZID, tab: "bots" }), `#zone=${ZID}&tab=bots`);
  assert.equal(parseArenaRoute("#zone=bad zone&arena=x").zone, "", "an id the site never gives is ignored");
  assert.equal(parseArenaRoute(`#zone=${ZID}&arena=<b>`).arena, "");
  assert.equal(parseArenaRoute("#zone-name=Wormhole&arena=duel-pit").zoneName, "Wormhole");
});

test("parseArenaRoute: every menu key, and the old names that alias to Map and modes", () => {
  for (const k of ["overview", "map", "look", "settings", "timers", "scripts", "bots", "crew", "make"]) {
    assert.equal(parseArenaRoute(`#zone=${ZID}&arena=duel-pit&tab=${k}`).tab, k, k);
  }
  for (const old of ["mode", "features", "bundles"]) {
    assert.equal(parseArenaRoute(`#zone=${ZID}&arena=duel-pit&tab=${old}`).tab, "map", `${old} is on Map and modes`);
  }
  assert.equal(parseArenaRoute(`#zone=${ZID}&arena=duel-pit&tab=nope`).tab, "overview");
});

test("parseArenaRoute: an add opens the wizard on Map and modes; a mode only with an add", () => {
  const r = parseArenaRoute(`#zone=${ZID}&arena=duel-pit&add=foundation.ctf&mode=abcDEF_12-x`);
  assert.equal(r.tab, "map");
  assert.equal(r.add, "foundation.ctf");
  assert.equal(r.mode, "abcDEF_12-x");
  assert.equal(parseArenaRoute(`#zone=${ZID}&mode=abc`).mode, "");
  assert.equal(parseArenaRoute(`#zone=${ZID}&add=Bad!`).add, "");
});

test("arenaHash: the inverse of parseArenaRoute, for every key", () => {
  for (const v of [
    { zone: ZID, arena: "duel-pit", tab: "overview" },
    { zone: ZID, arena: "duel-pit", tab: "map" },
    { zone: ZID, arena: "duel-pit", tab: "look" },
    { zone: ZID, arena: "duel-pit", tab: "settings" },
    { zone: ZID, arena: "duel-pit", tab: "timers" },
    { zone: ZID, arena: "duel-pit", tab: "scripts" },
    { zone: ZID, arena: "duel-pit", tab: "bots" },
    { zone: ZID, arena: "duel-pit", tab: "crew" },
    { zone: ZID, arena: "duel-pit", tab: "make" },
    { zone: ZID, arena: "duel-pit", add: "foundation.ctf", mode: "m1" },
    { zoneName: "Wormhole", arena: "race", tab: "settings" },
  ]) {
    const back = parseArenaRoute(arenaHash(v));
    assert.equal(back.arena, v.arena);
    assert.equal(back.tab, v.add ? "map" : v.tab);
    assert.equal(back.add, v.add || "");
  }
  assert.equal(arenaHash({ zone: ZID, arena: "a", tab: "overview" }), `#zone=${ZID}&arena=a`);
  assert.equal(arenaHash({}), "");
});

test("arenaRows: owner, then co-mod, then staff-only arenas; one role each; not the ones you may not edit", () => {
  const rows = arenaRows(ZID,
    { arenas: [rec("duel-pit", "nova")], helping: [rec("race", "vega"), rec("Duel-Pit", "x")] },
    { arenas: [{ name: "pub", live: true, players: 5, may_edit: true }, { name: "duel-pit", live: true, players: 2, may_edit: true }, { name: "jackpot", may_edit: false }] });
  assert.deepEqual(rows.map((r) => [r.arena, r.role]), [["duel-pit", "owner"], ["race", "comod"], ["pub", "staff"]]);
  assert.equal(rows[0].players, 2);
  assert.equal(rows[0].live, true);
  assert.equal(rows[1].live, false, "an arena list_arenas leaves out is not running");
  assert.equal(rows[1].owner, "vega");
  assert.deepEqual(arenaRows(ZID, null, null), []);
});

test("matchRows: words in any order over arena, zone name and role; a zone filter", () => {
  const rows = [
    { zone: "a", arena: "duel-pit", role: "owner" },
    { zone: "b", arena: "race", role: "comod" },
    { zone: "b", arena: "pub", role: "staff" },
  ];
  const names = new Map([["a", "Wormhole"], ["b", "Vega"]]);
  assert.deepEqual(matchRows(rows, "pit duel", "", names).map((r) => r.arena), ["duel-pit"]);
  assert.deepEqual(matchRows(rows, "vega", "", names).map((r) => r.arena), ["race", "pub"]);
  assert.deepEqual(matchRows(rows, "staff", "", names).map((r) => r.arena), ["pub"]);
  assert.deepEqual(matchRows(rows, "", "a", names).map((r) => r.arena), ["duel-pit"]);
});

test("roleOf, roleNote, stateWords, mayStart", () => {
  const rows = [{ zone: "a", arena: "x", role: "comod" }];
  assert.equal(roleOf(rows, "a", "x"), "comod");
  assert.equal(roleOf(rows, "a", "y"), "read");
  assert.match(roleNote("comod", "map"), /Only the arena's owner can change its map/);
  assert.equal(roleNote("owner", "map"), "");
  assert.equal(roleNote("staff", "look"), "");
  assert.match(roleNote("read", "settings"), /not change it/);
  assert.equal(stateWords("active"), "Open");
  assert.equal(stateWords("archived"), "Closed");
  assert.equal(mayStart({ per_player: 1 }, 1), false);
  assert.equal(mayStart({ per_player: 2 }, 1), true);
  assert.equal(mayStart(null, 0), true);
  // zone-link 0.21.0: list_my_arenas says the player's own limit, or null when none applies (staff)
  assert.equal(mayStart({ per_player: 1 }, 5, { per_player: null }), true, "staff have no limit");
  assert.equal(mayStart({ per_player: 1 }, 1, { per_player: 3 }), true, "a player's own limit replaces the zone's");
  assert.equal(mayStart({ per_player: 3 }, 1, { per_player: 1 }), false, "a lowered limit too");
  assert.equal(mayStart({ per_player: 1 }, 1, {}), false, "a zone before 0.21.0 says nothing: the policy's");
});

test("arenaLimit and fullWords: the limit that applies, and why there is no form", () => {
  assert.equal(arenaLimit({ per_player: 2 }, null), 2);
  assert.equal(arenaLimit(null, null), 1, "the spec's default");
  assert.equal(arenaLimit({ per_player: 2 }, { per_player: null }), Infinity);
  assert.equal(arenaLimit({ per_player: 2 }, { per_player: 0 }), 0);
  assert.equal(arenaLimit({ per_player: 2 }, { per_player: "x" }), 2, "a value that isn't a count is ignored");
  assert.equal(fullWords("Wormhole", ["ctf"], 1, true),
    "You own ctf on Wormhole: the most it allows you is 1. The zone's staff can raise your limit.");
  assert.equal(fullWords("Wormhole", ["ctf", "duel"], 2, true),
    "You own ctf and duel on Wormhole: the most it allows you is 2. The zone's staff can raise your limit.");
  assert.equal(fullWords("Wormhole", ["a", "b", "c"], 3), "You own a, b and c on Wormhole: the most it allows you is 3.",
    "staff are named only where the zone lets them set a player's limit");
  assert.equal(fullWords("Wormhole", [], 0, true), "Wormhole lets you own no arenas now. The zone's staff can raise your limit.");
});

test("noRoomWords: one line for a zone without room, on My arenas and on Arena requests", () => {
  const off = "Wormhole is not taking arena requests now.";
  assert.equal(noRoomWords("Wormhole", [], { per_player: 0, per_day: 5 }, null), off);
  assert.equal(noRoomWords("Wormhole", [], { per_player: 1, per_day: 0 }, { per_player: 0 }, true), off, "no requests: no word on staff");
  assert.equal(noRoomWords("Wormhole", ["ctf"], { per_player: 1, per_day: 5 }, null),
    "You own ctf on Wormhole: the most it allows you is 1.");
  assert.equal(noRoomWords("Wormhole", ["ctf"], { per_player: 1, per_day: 5 }, { per_player: 1 }, true),
    "You own ctf on Wormhole: the most it allows you is 1. The zone's staff can raise your limit.");
  assert.equal(noRoomWords("Wormhole", [], { per_player: 1, per_day: 5 }, { per_player: 0 }), "Wormhole lets you own no arenas now.",
    "a limit of 0 staff set is theirs, not the zone's: the zone takes requests");
  // the policy's own sentence is the same words
  assert.deepEqual(policyLines({ per_player: 0, per_day: 5 }), ["This zone is not taking arena requests now."]);
});

test("TABS: the arena builder's menu, Overview first", () => {
  assert.deepEqual(TABS.map(([k]) => k), ["overview", "map", "look", "settings", "timers", "scripts", "bots", "crew", "make"]);
});

/* ------------------------------------------------------------ the page */

test("mount: the list has your arenas with roles, staff-only ones folded, and Play only for an http(s) link", async () => {
  const { root } = await open("");
  const list = root.querySelector("#ma-list");
  assert.equal(list.hidden, false);
  const text = list.textContent;
  assert.match(text, /duel-pit/);
  assert.match(text, /Owner/);
  assert.match(text, /Co-mod/);
  assert.ok(!/jackpot/.test(text), "an arena you may not edit is not listed");
  const fold = list.querySelector("details");
  assert.ok(fold, "staff-only arenas are folded");
  assert.match(fold.textContent, /As Test Zone's staff \(1 arena\)/);
  assert.match(fold.textContent, /pub/);
  const plays = list.all().filter((e) => e.tagName === "A" && e._text === "Play");
  assert.deepEqual(plays.map((a) => a.href), ["https://play.example/duel-pit"]);
  const openLink = list.link("duel-pit");
  assert.equal(openLink.href, `/my-arenas/#zone=${ZID}&arena=duel-pit`);
});

test("mount: the join link matches the directory entry's arena name, which the API gives as `arena`, in any case", async () => {
  const { root } = await open("", fakeSite({
    directory: [{ arena: "Duel-Pit", zone: { id: ZID, name: "Test Zone" }, owner: "nova", join: "https://play.example/duel-pit" }],
  }));
  const plays = root.querySelector("#ma-list").all().filter((e) => e.tagName === "A" && e._text === "Play");
  assert.deepEqual(plays.map((a) => a.href), ["https://play.example/duel-pit"], "the row for duel-pit, matched in lower case");
});

test("mount: a directory entry without an http(s) join gets no Play link", async () => {
  const { root } = await open("", fakeSite({
    directory: [
      { arena: "duel-pit", zone: { id: ZID, name: "Test Zone" }, owner: "nova", join: "https://play.example/duel-pit" },
      { arena: "race", zone: { id: ZID, name: "Test Zone" }, owner: "vega", join: null },
      { arena: "pub", zone: { id: ZID, name: "Test Zone" }, owner: "orion", join: "javascript:alert(1)" },
    ],
  }));
  const plays = root.querySelector("#ma-list").all().filter((e) => e.tagName === "A" && e._text === "Play");
  assert.deepEqual(plays.map((a) => a.href), ["https://play.example/duel-pit"], "only the arena with a join link gets one");
});

test("mount: Start an arena only where the zone has room for another of yours", async () => {
  const full = await open("");
  const fullText = full.root.querySelector("#ma-list").textContent;
  assert.match(fullText, /You own duel-pit on Test Zone: the most it allows you is 1\./,
    "a full zone says which arenas and the limit, not nothing");
  assert.doesNotMatch(fullText, /staff can raise/, "a zone before 0.21.0: staff can't set a limit from here");
  assert.doesNotMatch(fullText, /None of your zones has room/);
  assert.equal(full.root.querySelectorAll(".ma-start-zone").length, 0);
  const fetch = fakeSite({ perPlayer: 2 });
  const room = await open("", fetch);
  const list = room.root.querySelector("#ma-list");
  const d = list.querySelectorAll(".ma-start-zone")[0];
  assert.ok(d, "a folded form for the zone");
  assert.equal(d.children[0].textContent, "Start an arena in Test Zone");
  const form = d.querySelector("form");
  const [name, pitch] = d.all().filter((e) => e.tagName === "INPUT");
  await name.type_("sky-hall");
  await pitch.type_("High up.");
  await form.fire("submit");
  await settle();
  assert.deepEqual(ops(fetch, "request_arena"), [{ name: "sky-hall", pitch: "High up." }]);
  assert.match(d.textContent, /sky-hall is open/);
});

test("mount: a full zone that lets staff set limits says they can raise yours", async () => {
  const { root } = await open("", fakeSite({ myLimit: 1, ops: ["zone_info", "list_arenas", "set_arena_limit", "list_arena_limits"] }));
  assert.match(root.querySelector("#ma-list").textContent, /the most it allows you is 1\. The zone's staff can raise your limit\./);
});

test("mount: archived arenas count towards the limit and declined requests don't (spec zone-link Policy)", async () => {
  const archived = await open("", fakeSite({ perPlayer: 2, mineRecs: [rec("duel-pit", "nova"), rec("old-hall", "nova", "archived")] }));
  assert.equal(archived.root.querySelectorAll(".ma-start-zone").length, 0, "the zone would refuse a third");
  assert.match(archived.root.querySelector("#ma-list").textContent, /You own duel-pit and old-hall on Test Zone: the most it allows you is 2\./);
  const declined = await open("", fakeSite({ perPlayer: 2, mineRecs: [rec("duel-pit", "nova"), rec("nope", "nova", "declined")] }));
  assert.equal(declined.root.querySelectorAll(".ma-start-zone").length, 1);
});

test("mount: a zone whose policy takes no requests says so", async () => {
  const { root } = await open("", fakeSite({ perPlayer: 0 }));
  assert.match(root.querySelector("#ma-list").textContent, /Test Zone is not taking arena requests now\./);
  assert.doesNotMatch(root.querySelector("#ma-list").textContent, /the most it allows you/);
});

test("mount: a player's own limit, from list_my_arenas, opens the form on a zone whose default is full", async () => {
  const { root } = await open("", fakeSite({ myLimit: 3 }));
  assert.equal(root.querySelectorAll(".ma-start-zone").length, 1);
  assert.doesNotMatch(root.querySelector("#ma-list").textContent, /the most it allows you/);
});

test("mount: staff (per_player null) have no limit, and get Make an arena and Players' limits on the Staff desk (website#480)", async () => {
  const fetch = fakeSite({ myLimit: null, ops: ["zone_info", "list_arenas", "create_arena", "set_arena_limit", "list_arena_limits"], limits: [{ player: "vega", per_player: 3 }] });
  const { root, loc, ui } = await open("", fetch);
  const list = root.querySelector("#ma-list");
  assert.equal(list.querySelectorAll(".ma-start-zone").length, 1, "the request form, though the zone's default is 1");
  assert.equal(list.querySelector(".ma-make-zone"), null, "Make an arena is on the Staff desk now");
  assert.equal(list.querySelector(".ma-limits-zone"), null, "and so are Players' limits");
  assert.equal(list.querySelector(".ma-desk-zone").link("Staff desk for Test Zone").href, `/my-arenas/#zone=${ZID}&tab=staff`, "a link to it in their place");
  loc.hash = `#zone=${ZID}&tab=staff`; ui.route();
  await settle();
  const desk = () => root.querySelector("#ma-arena");
  // Make an arena: for another player, past every limit
  const makePart = () => desk().all().find((e) => e.dataset && e.dataset.desk === "make");
  assert.ok(makePart(), "a staff form to make an arena");
  assert.match(makePart().children[0].textContent, /Make an arena for someone/);
  const fill = async (n, o, pt) => {
    const [name, owner, pitch] = makePart().all().filter((e) => e.tagName === "INPUT");
    await name.type_(n);
    await owner.type_(o);
    await pitch.type_(pt);
    await makePart().querySelector("form").fire("submit");
    await settle();
  };
  const listed = () => ops(fetch, "list_my_arenas").length;
  const before = listed();
  await fill("Sky-Hall", "Vega", "");
  assert.deepEqual(ops(fetch, "create_arena"), [{ name: "sky-hall", to: "Vega" }], "pitch left out when not given");
  assert.ok(listed() > before, "the list is read again");
  assert.match(root.querySelector("#ma-state").textContent, /sky-hall is open\. vega owns it\./, "the answer outlives the redraw");
  await fill("mine", "", "Mine.");
  assert.deepEqual(ops(fetch, "create_arena")[1], { name: "mine", pitch: "Mine." }, "owner left out: the staff member");
  assert.match(root.querySelector("#ma-state").textContent, /mine is open\. It is yours\./);
  await fill("taken-one", "", "");
  assert.match(makePart().textContent, /That name is taken/);
  await fill("odd-one", "Nobody", "");
  assert.match(makePart().textContent, /The zone knows no player called Nobody/);
  const sent = ops(fetch, "create_arena").length;
  await fill("bad9", "", "");
  assert.equal(ops(fetch, "create_arena").length, sent, "a bad name is never sent");
  const nameIn = makePart().all().find((e) => e.tagName === "INPUT");
  assert.equal(nameIn.getAttribute("aria-invalid"), "true");
  // Players' limits: the list, set one, and put one back to the zone's
  const lim = desk().all().find((e) => e.dataset && e.dataset.desk === "limits");
  assert.ok(lim, "a staff part for players' limits");
  assert.ok(ops(fetch, "list_arena_limits").length >= 1, "asked for with the desk");
  assert.match(lim.textContent, /vega/);
  assert.match(lim.textContent, /may own 3 arenas/);
  const [who, count] = lim.all().filter((e) => e.tagName === "INPUT");
  const limForm = lim.querySelector("form");
  await who.type_("Orion");
  await count.type_("70000");
  await limForm.fire("submit");
  await settle();
  assert.equal(ops(fetch, "set_arena_limit").length, 0, "a count out of range is never sent");
  assert.match(lim.textContent, /Give a whole number from 0 to 65535\./);
  assert.equal(count.getAttribute("aria-invalid"), "true");
  await count.type_("4");
  await limForm.fire("submit");
  await settle();
  assert.deepEqual(ops(fetch, "set_arena_limit")[0], { player: "Orion", per_player: 4 });
  assert.match(lim.textContent, /Orion may now own 4 arenas here\./);
  assert.match(lim.querySelector(".ar-limits-list").textContent, /orion/);
  const back = lim.all().find((e) => e.tagName === "BUTTON" && /Back to the zone's/.test(e.textContent) && /vega/i.test(e.getAttribute("aria-label") || ""));
  assert.ok(back, "a way back to the zone's limit for each player");
  await back.fire("click");
  await settle();
  assert.deepEqual(ops(fetch, "set_arena_limit")[1], { player: "vega", per_player: null });
  assert.doesNotMatch(lim.querySelector(".ar-limits-list").textContent, /vega/);
});

test("mount: staff can ask on a zone that takes no requests from players, and the form says why", async () => {
  const fetch = fakeSite({ myLimit: null, perDay: 0 });
  const { root } = await open("", fetch);
  const d = root.querySelector(".ma-start-zone");
  assert.ok(d, "the form, for staff");
  assert.match(d.textContent, /You are the zone's staff: no limit applies to you\./);
  assert.doesNotMatch(d.textContent, /not taking arena requests/);
  const go = d.all().find((e) => e.tagName === "BUTTON");
  assert.equal(go.disabled, false, "a form staff can use, not a dead one");
});

test("mount: a player's own limit applies where the zone's PerPlayer is 0, and PerDay still does", async () => {
  const own = await open("", fakeSite({ myLimit: 2, perPlayer: 0 }));
  const d = own.root.querySelector(".ma-start-zone");
  assert.ok(d);
  assert.match(d.textContent, /You may own 2 arenas here: the zone's staff set your limit\./);
  assert.equal(d.all().find((e) => e.tagName === "BUTTON").disabled, false);
  const noDay = await open("", fakeSite({ myLimit: 2, perDay: 0 }));
  const d2 = noDay.root.querySelector(".ma-start-zone");
  assert.match(d2.textContent, /not taking arena requests/);
  assert.equal(d2.all().find((e) => e.tagName === "BUTTON").disabled, true, "PerDay 0 still stops players");
});

test("mount: the request form's answer stays after the list is drawn again", async () => {
  const { root } = await open("", fakeSite({ perPlayer: 2 }));
  const d = root.querySelector(".ma-start-zone");
  const [name, pitch] = d.all().filter((e) => e.tagName === "INPUT");
  await name.type_("sky-hall");
  await pitch.type_("High up.");
  await d.querySelector("form").fire("submit");
  await settle();
  assert.match(root.querySelector("#ma-state").textContent, /sky-hall is open\./);
});

test("mount: Players' limits says the zone's refusal in words", async () => {
  const limitsOf = (root) => root.querySelector("#ma-arena").all().find((e) => e.dataset && e.dataset.desk === "limits");
  const fetch = fakeSite({ myLimit: null, ops: ["zone_info", "list_arenas", "set_arena_limit", "list_arena_limits"], refuseLimits: "forbidden" });
  const { root } = await open(`#zone=${ZID}&tab=staff`, fetch);
  const lim = limitsOf(root);
  const [who, count] = lim.all().filter((e) => e.tagName === "INPUT");
  await who.type_("Orion");
  await count.type_("2");
  await lim.querySelector("form").fire("submit");
  await settle();
  assert.match(lim.textContent, /Only the zone's staff who look after its arenas can set a player's limit\./);
  const unknown = await open(`#zone=${ZID}&tab=staff`, fakeSite({ myLimit: null, ops: ["zone_info", "list_arenas", "set_arena_limit", "list_arena_limits"], refuseLimits: "unknown_player" }));
  const l2 = limitsOf(unknown.root);
  const [w2, c2] = l2.all().filter((e) => e.tagName === "INPUT");
  await w2.type_("Nobody");
  await c2.type_("2");
  await l2.querySelector("form").fire("submit");
  await settle();
  assert.match(l2.textContent, /The zone knows no player called Nobody\./);
});

test("mount: a staff op the zone refuses reads as a sentence", async () => {
  const fetch = fakeSite({ myLimit: null, ops: ["zone_info", "list_arenas", "create_arena"] });
  const { root } = await open(`#zone=${ZID}&tab=staff`, fetch);
  const make = root.querySelector("#ma-arena").all().find((e) => e.dataset && e.dataset.desk === "make");
  const [name] = make.all().filter((e) => e.tagName === "INPUT");
  await name.type_("no-staff");
  await make.querySelector("form").fire("submit");
  await settle();
  assert.match(make.textContent, /Only the zone's staff who look after its arenas can make an arena for a player\. The zone did not give you that\./);
});

test("mount: no staff forms for a player, or where the zone doesn't offer the ops", async () => {
  const withOps = ["zone_info", "list_arenas", "create_arena", "set_arena_limit", "list_arena_limits"];
  const player = await open("", fakeSite({ myLimit: 1, ops: withOps }));
  assert.equal(player.root.querySelectorAll(".ma-make-zone").length, 0);
  assert.equal(player.root.querySelectorAll(".ma-limits-zone").length, 0);
  const old = await open("", fakeSite({ myLimit: null }));
  assert.equal(old.root.querySelectorAll(".ma-make-zone").length, 0);
  assert.equal(old.root.querySelectorAll(".ma-limits-zone").length, 0);
});

test("mount: the Bots tab, or a saved mode, for a zone where the player has one arena it fits opens that arena", async () => {
  const hist = [];
  const history = { replaceState: (_s, _t, h) => hist.push(h) };
  const { root } = await open(`#zone=${ZID}&tab=bots`, fakeSite(), { history });
  // Nova owns duel-pit and helps with race: two arenas for bots, so the list, filtered to the zone.
  assert.equal(root.querySelector("#ma-arena").hidden, true);
  assert.match(root.querySelector("#ma-list").textContent, /Pick the arena whose bots to manage/);
  // A saved mode is for an arena the player owns: only duel-pit.
  const saved = await open(`#zone=${ZID}&add=foundation.ctf&mode=Ab0`, fakeSite(), { history });
  assert.equal(saved.root.querySelector("#ma-arena").hidden, false);
  assert.equal(hist.at(-1), `#zone=${ZID}&arena=duel-pit&add=foundation.ctf&mode=Ab0`);
});

test("mount: an owner names co-moderators on the Overview; co-moderators are pointed to Arena requests, staff to the Staff desk", async () => {
  const { root } = await open(`#zone=${ZID}&arena=race`);
  const view = root.querySelector("#ma-arena");
  assert.match(view.textContent, /step down on My zones \(Arena requests\)/);
  assert.equal(view.link("My zones").href, `/zones/#zone=${ZID}&tab=requests`);
  const staff = await open(`#zone=${ZID}&arena=pub`);
  const sView = staff.root.querySelector("#ma-arena");
  assert.match(sView.textContent, /Suspending, closing and giving an arena to another player are on the Staff desk\./);
  assert.equal(sView.querySelector(".ma-more").link("Staff desk").href, `/my-arenas/#zone=${ZID}&tab=staff`, "the zone's Staff desk (website#480)");
  // a staff row for a player list_my_arenas gives a limit of their own: no desk, so no pointer to it (website#564 review)
  const limited = await open(`#zone=${ZID}&arena=pub`, fakeSite({ myLimit: 2 }));
  const lView = limited.root.querySelector("#ma-arena");
  assert.doesNotMatch(lView.textContent, /are on the Staff desk/);
  assert.equal(lView.querySelector(".ab-menu").link("Staff desk"), null, "as the menu");
});

test("mount: signed out goes to sign in and back here", async () => {
  const { doc } = page();
  const loc = { hash: "", assign(u) { this.assigned = u; } };
  mount(doc, { fetch: router({ "GET /api/me/zones": [401, { error: { code: "not_signed_in", message: "" } }] }), location: loc, window: {}, store: { removeItem() {} } });
  await settle();
  assert.equal(loc.assigned, "/sign-in/?next=%2Fmy-arenas%2F");
});

test("mount: an arena's page has the menu, the Editing arena bar and its Overview with the controls", async () => {
  const { root, fetch } = await open(`#zone=${ZID}&arena=duel-pit`);
  const view = root.querySelector("#ma-arena");
  assert.equal(view.hidden, false);
  assert.equal(root.querySelector("#ma-list").hidden, true);
  const nav = view.querySelector("nav");
  const tabs = nav.children.filter((c) => c.tagName === "A" && (c.href || "").includes("arena="));
  assert.deepEqual(tabs.map((a) => a.textContent), TABS.map(([, w]) => w));
  assert.equal(tabs[0].getAttribute("aria-current"), "page");
  assert.match(view.textContent, /Owner/);
  assert.match(view.textContent, /Capture the flag 0\.2\.2/, "what the arena runs");
  assert.deepEqual(ops(fetch, "arena_controls"), [{ name: "duel-pit" }], "the controls part is on the Overview");
});

test("mount: the All settings tab mounts the settings editor for the arena", async () => {
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=settings`);
  const body = root.querySelector("#ma-arena");
  assert.ok(body.querySelector("[data-part=settings]"), "the Settings part");
  assert.ok(!body.querySelector("[data-part=map]"), "only the settings on this tab");
});

test("mount: a co-mod's Map tab says only the owner changes the map, and has no map upload", async () => {
  const { root } = await open(`#zone=${ZID}&arena=race&tab=map`);
  const view = root.querySelector("#ma-arena");
  assert.match(view.textContent, /Co-mod/);
  assert.match(view.textContent, /Only the arena's owner can change its map/);
  assert.ok(!view.querySelector("[data-part=map]"));
});

test("mount: the Bots tab opens this arena's bots, without the arena picker", async () => {
  const { root, fetch } = await open(`#zone=${ZID}&arena=duel-pit&tab=bots`);
  assert.deepEqual(ops(fetch, "list_bots").map((a) => a.name), ["duel-pit"]);
  const mine = root.querySelector(".bt-mine");
  assert.ok(mine && mine.parent.hidden, "the picker's section is hidden");
});

test("mount: an arena you may not change opens read-only, with its settings as text", async () => {
  const { root, fetch } = await open(`#zone=${ZID}&arena=jackpot&tab=settings`);
  const view = root.querySelector("#ma-arena");
  assert.match(view.textContent, /Read only/);
  const tabs = view.querySelector("nav").children.filter((c) => c.tagName === "A" && (c.href || "").includes("arena="));
  assert.deepEqual(tabs.map((a) => a.textContent), ["Overview", "Map and modes", "Settings"]);
  assert.equal(ops(fetch, "get_settings").length, 1);
  assert.match(view.textContent, /MaxPerTeam/);
  assert.equal(ops(fetch, "arena_content").filter((a) => a.name === "jackpot").length, 0, "no owner reads for it");
});

test("mount: #zone-name finds the zone by the name it gives itself", async () => {
  const { root } = await open("#zone-name=test zone&arena=duel-pit&tab=look");
  const view = root.querySelector("#ma-arena");
  assert.equal(view.hidden, false);
  assert.equal(view.querySelector("nav").children.find((a) => a.getAttribute("aria-current")).textContent, "Look");
  const none = await open("#zone-name=Elsewhere");
  assert.match(none.root.querySelector("#ma-list").textContent, /None of your zones is Elsewhere yet/);
});

/* ------------------------------------------- an arena from the zone's configuration (adopt_arena) */

/** fakeSite, with a zone that lists adopt_arena (zone-link 0.20.1) and knows records only for the
    arenas in `records`; `refuse` makes adopt_arena fail with that zone code. Nova is staff in pub
    and duel2v2, neither of which has a record. */
function adoptSite({ records = ["duel-pit", "race"], refuse = "", adopts = true, statusError = "", rights, states = {}, transferRefuse = "", publicArena = false, transferBare = false } = {}) {
  const base = fakeSite({ rights, ops: ["zone_info", "list_arenas", "arena_status", "transfer_arena", ...(adopts ? ["adopt_arena"] : [])] });
  const recs = new Set(records);
  const mine = [rec("duel-pit", "nova")];
  const res = (status, body) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => body });
  const zerr = (zone_code) => res(409, { error: { code: "zone_error", message: "The zone said no.", zone_code } });
  const f = async (path, init) => {
    const b = init.body ? JSON.parse(init.body) : undefined;
    if (path !== `/api/me/zones/${ZID}/ops` || !b) return base(path, init);
    const a = b.args || {};
    switch (b.op) {
      case "arena_status":
        base.calls.push({ key: `${init.method} ${path}`, body: b });
        if (statusError === "zone_offline") return res(503, { error: { code: statusError, message: "" } });
        if (statusError) return zerr(statusError);
        return recs.has(a.name) ? res(200, { ok: { arena: rec(a.name, "vega", states[a.name] || "active") } }) : zerr("not_found");
      case "transfer_arena":
        base.calls.push({ key: `${init.method} ${path}`, body: b });
        if (transferRefuse) return zerr(transferRefuse);
        if (transferBare) return res(200, { ok: {} });
        return res(200, { ok: { arena: rec(a.name, a.to.toLowerCase(), states[a.name] || "active") } });
      case "adopt_arena": {
        base.calls.push({ key: `${init.method} ${path}`, body: b });
        if (refuse) return zerr(refuse);
        recs.add(a.name);
        const r = { ...rec(a.name, a.to.toLowerCase()), template: a.name, pitch: a.name };
        if (a.to.toLowerCase() === "nova") mine.push(r);
        return res(200, { ok: { arena: r } });
      }
      case "list_my_arenas":
        base.calls.push({ key: `${init.method} ${path}`, body: b });
        return res(200, { ok: { arenas: mine, helping: [rec("race", "vega")] } });
      case "list_arenas": {
        const r = await base(path, init);
        const body = await r.json();
        body.ok.arenas.push({ name: "npcs", live: false, players: 0, may_edit: true, map: null });
        body.ok.arenas.push({ name: "duel2v2", live: false, players: 0, may_edit: true, map: null });
        if (publicArena) body.ok.arenas.push({ name: "0", live: true, players: 3, may_edit: true, map: null });
        return res(200, body);
      }
      default: return base(path, init);
    }
  };
  f.calls = base.calls;
  return f;
}

test("arenaRows: idle configured arenas need no owner record, but still need edit permission", () => {
  const rows = arenaRows(ZID, { arenas: [rec("ctf", "nova")], per_player: null },
    { arenas: [{ name: "npcs", live: false, players: 0, may_edit: true }, { name: "private", may_edit: false }] });
  assert.deepEqual(rows[1], { zone: ZID, arena: "npcs", role: "staff", state: "active", owner: "", live: false, players: 0, record: null }, "a zone before 0.25.0 doesn't say whether it has a record");
  assert.equal(rows.length, 2);
});

test("mount: staff see running and idle zone arenas with Open and optional Adopt", async () => {
  for (const adopts of [true, false]) {
    const { root } = await open("", adoptSite({ adopts }));
    const staff = root.querySelector(".ma-staff");
    assert.equal(staff.open, true);
    for (const arena of ["pub", "npcs"]) {
      const row = staff.querySelectorAll("tr").find((tr) => tr.textContent.includes(arena));
      assert.match(row.textContent, /Zone arena/);
      const links = row.querySelectorAll("a");
      assert.ok(links.some((a) => a.textContent === "Open"));
      assert.equal(links.some((a) => a.textContent === "Adopt" && a.href.endsWith("arena=" + arena + "&adopt=1")), adopts);
    }
  }
  const { root } = await open("", adoptSite({ statusError: "forbidden" }));
  assert.doesNotMatch(root.querySelector(".ma-staff").textContent, /Zone arena|Adopt/);
});

test("zoneAdopts: only a zone whose zone_info lists adopt_arena", async () => {
  const { zoneAdopts } = await import("../../static/my-arenas.js");
  assert.equal(zoneAdopts({ ops: ["transfer_arena", "adopt_arena"] }), true);
  assert.equal(zoneAdopts({ ops: ["transfer_arena"] }), false);
  assert.equal(zoneAdopts(null), false);
});

test("mount: staff give an arena from the zone's configuration an owner, and then own it", async () => {
  const fetch = adoptSite();
  const { root } = await open(`#zone=${ZID}&arena=pub`, fetch);
  const view = root.querySelector("#ma-arena");
  const part = view.querySelector(".ma-adopt");
  assert.ok(part, "the part, for staff on an arena with no record");
  assert.match(part.textContent, /Give this arena an owner/);
  assert.match(part.textContent, /You and the other staff keep what the staff list gives you/);
  const input = part.querySelector("input");
  assert.equal(input.value, "Nova", "the player's own name to start with");
  await part.querySelector(".ma-adopt-form").fire("submit");
  await settle();
  assert.deepEqual(ops(fetch, "adopt_arena"), [{ name: "pub", to: "Nova" }]);
  assert.match(root.querySelector("#ma-state").textContent, /pub now belongs to nova\./);
  const after = root.querySelector("#ma-arena");
  assert.match(after.textContent, /Owner/, "the page now shows the player as its owner");
  assert.equal(after.querySelector(".ma-adopt"), null, "no part once it has a record");
});

test("mount: no Give an owner on an arena with a record, for owners, or where the zone doesn't adopt", async () => {
  const owned = await open(`#zone=${ZID}&arena=pub`, adoptSite({ records: ["duel-pit", "race", "pub"] }));
  assert.equal(owned.root.querySelector(".ma-adopt"), null, "pub has a record: Arena requests transfers it");
  const own = await open(`#zone=${ZID}&arena=duel-pit`, adoptSite());
  assert.equal(own.root.querySelector(".ma-adopt"), null);
  assert.deepEqual(ops(own.fetch, "arena_status"), [], "an owner's page doesn't ask");
  const old = await open(`#zone=${ZID}&arena=pub`, adoptSite({ adopts: false }));
  assert.equal(old.root.querySelector(".ma-adopt"), null);
  // asked once all the same: on a zone before 0.25.0 a zone arena is read-only (website#481)
  assert.deepEqual(ops(old.fetch, "arena_status"), [{ name: "pub" }], "asked once, for the read-only line");
  assert.match(old.root.querySelector(".ab-frozen").textContent, /older than zone-link 0\.25\.0, so its staff can't change an arena with no owner from here/);
});

test("mount: no Give an owner when arena_status fails with a code other than not_found", async () => {
  for (const statusError of ["forbidden", "zone_offline"]) {
    const fetch = adoptSite({ statusError });
    const { root } = await open(`#zone=${ZID}&arena=pub`, fetch);
    assert.deepEqual(ops(fetch, "arena_status"), [{ name: "pub" }], statusError);
    assert.equal(root.querySelector(".ma-adopt"), null, statusError);
    assert.deepEqual(ops(fetch, "adopt_arena"), [], statusError);
  }
});

test("mount: an arena whose name players couldn't ask for is renamed first", async () => {
  const fetch = adoptSite();
  const { root } = await open(`#zone=${ZID}&arena=duel2v2`, fetch);
  const part = root.querySelector(".ma-adopt");
  assert.ok(part);
  assert.match(part.textContent, /can't be given one with this name: Don't end with a digit/);
  assert.match(part.textContent, /Rename its folder in the zone/);
  assert.equal(part.querySelector("form"), null, "nothing to send");
});

test("mount: the zone's refusals of adopt_arena are plain sentences, and a bad name is never sent", async () => {
  const words = {
    forbidden: /Only the zone's staff who look after its arenas can give an arena an owner/,
    unknown_player: /The zone knows no player called Nova/,
    wrong_state: /pub has an owner now/,
    name_refused: /pub can't have an owner: it is one of the zone's public or reserved arenas/,
  };
  for (const [code, re] of Object.entries(words)) {
    const fetch = adoptSite({ refuse: code });
    const { root } = await open(`#zone=${ZID}&arena=pub`, fetch);
    const part = root.querySelector(".ma-adopt");
    await part.querySelector(".ma-adopt-form").fire("submit");
    await settle();
    assert.match(part.querySelector(".formmsg").textContent, re, code);
  }
  const fetch = adoptSite();
  const { root } = await open(`#zone=${ZID}&arena=pub`, fetch);
  const part = root.querySelector(".ma-adopt");
  part.querySelector("input").value = "  ";
  await part.querySelector(".ma-adopt-form").fire("submit");
  await settle();
  assert.match(part.querySelector(".formmsg").textContent, /Give the player's name/);
  assert.deepEqual(ops(fetch, "adopt_arena"), []);
});

/* ------------------------------------------- the arena builder's frame (website#474) */

test("mount: the frame's side menu has the eight parts, the divider, and the links after it", async () => {
  // a player with a limit of their own: not the zone's staff, so no Staff desk (website#480)
  const { root } = await open(`#zone=${ZID}&arena=duel-pit`, fakeSite({ myLimit: 1 }));
  const nav = root.querySelector("#ma-arena").querySelector(".ab-menu");
  const kids = nav.children;
  assert.equal(kids[0].className, "ab-who");
  assert.equal(kids[0].textContent, "Test Zone");
  const tabLinks = kids.filter((c) => c.tagName === "A" && (c.href || "").includes("arena="));
  assert.deepEqual(tabLinks.map((a) => a.textContent), TABS.map(([, w]) => w));
  const rest = kids.slice(kids.findIndex((c) => c.tagName === "HR"));
  assert.deepEqual(rest.map((c) => c.textContent), ["", "Guides", "My Armory", "All my arenas"]);
  assert.equal(nav.link("Guides").href, "/docs/arena-owners/");
  assert.equal(nav.link("My Armory").href, "/armory/");
  assert.equal(nav.link("All my arenas").href, "/my-arenas/");
});

test("mount: the side menu shows Staff desk to staff only, and the arena picker groups the rows", async () => {
  const staff = await open(`#zone=${ZID}&arena=pub`);
  const sNav = staff.root.querySelector("#ma-arena").querySelector(".ab-menu");
  assert.equal(sNav.link("Staff desk").href, `/my-arenas/#zone=${ZID}&tab=staff`, "the zone's Staff desk (website#480)");
  // the zone says the player's rights: without zonelink_arenas, no Staff desk, even on a staff row
  const notStaff = await open(`#zone=${ZID}&arena=pub`, fakeSite({ rights: rightsFor(), ops: RIGHTS_OPS }));
  assert.equal(notStaff.root.querySelector("#ma-arena").querySelector(".ab-menu").link("Staff desk"), null);
  // a player list_my_arenas gives a limit of their own isn't the zone's staff
  const owner = await open(`#zone=${ZID}&arena=duel-pit`, fakeSite({ myLimit: 1 }));
  assert.equal(owner.root.querySelector("#ma-arena").querySelector(".ab-menu").link("Staff desk"), null);
  const sw = staff.root.querySelector("#ma-arena").all().find((e) => e.tagName === "SELECT" && /ma-switch/.test(e.className));
  const groups = sw.children.map((g) => ({ label: g.label, arenas: g.children.map((o) => o.textContent) }));
  assert.equal(groups[0].label, "Yours");
  assert.equal(groups[1].label, "Zone arenas");
  assert.match(groups[1].arenas.join(" "), /pub/);
});

test("mount: the Overview has the name, buttons to each part, the facts, ?go and the join link beside it", async () => {
  const { root } = await open(`#zone=${ZID}&arena=duel-pit`);
  const part = root.querySelector("#ma-arena").querySelector(".ab-part");
  assert.match(part.textContent, /Yours · open · Test Zone/);
  for (const words of ["Map and modes", "Look", "Settings", "Bots", "Crew"]) assert.ok(part.link(words), words);
  assert.match(part.textContent, /In game:/);
  assert.match(part.textContent, /\?go duel-pit/);
  assert.equal(part.link("Owner walkthrough").href, "/docs/arena-owners/");
  assert.equal(part.link("Enter arena").href, "https://play.example/duel-pit", "the join link sits beside ?go");
  assert.match(part.textContent, /Game mode and bundles/);
  assert.match(part.textContent, /Capture the flag 0\.2\.2/);
  assert.match(part.textContent, /duel-pit\.lvl/, "the map fact");
  assert.match(part.textContent, /Who may enter/);
  assert.ok(part.button("Change"), "a Change for who may enter");
});

test("mount: the Overview hides Change for who may enter from a read-only viewer", async () => {
  const { root } = await open(`#zone=${ZID}&arena=jackpot`);
  const part = root.querySelector("#ma-arena").querySelector(".ab-part");
  assert.match(part.textContent, /Who may enter/);
  assert.equal(part.button("Change"), null, "read-only: nothing to change");
});

test("mount: the Overview hides Change for who may enter when the arena controls are off", async () => {
  const { root } = await open(`#zone=${ZID}&arena=duel-pit`, fakeSite({ controls: [] }));
  const part = root.querySelector("#ma-arena").querySelector(".ab-part");
  assert.match(part.textContent, /Who may enter/);
  assert.equal(part.button("Change"), null, "controls off: nothing to change");
});

test("mount: Enter arena joins straight in; Restart and enter restarts first, then enters", async () => {
  const { root, loc, fetch } = await open(`#zone=${ZID}&arena=duel-pit`);
  const bar = root.querySelector("#ma-arena").querySelector(".ab-bar");
  assert.equal(bar.link("Enter arena").href, "https://play.example/duel-pit");
  const re = bar.button("Restart and enter");
  assert.equal(re.disabled, false);
  await re.click();
  await settle();
  assert.deepEqual(ops(fetch, "restart_arena"), [{ name: "duel-pit" }]);
  assert.equal(loc.assigned, "https://play.example/duel-pit");
});

test("mount: a draft arena has no join link, so Enter arena offers Put on first and Restart and enter is off", async () => {
  const fetch = fakeSite({ directory: [] });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit`, fetch);
  const bar = root.querySelector("#ma-arena").querySelector(".ab-bar");
  const enter = bar.button("Enter arena");
  assert.ok(enter, "an Enter arena button");
  await enter.click();
  await settle();
  assert.match(root.querySelector("#ma-arena").textContent, /Put on its map first, then enter it/);
  assert.equal(bar.button("Restart and enter").disabled, true);
  assert.deepEqual(ops(fetch, "restart_arena"), []);
});

test("mount: Map and modes stacks today's Game mode and Map and spawns bodies", async () => {
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`);
  const view = root.querySelector("#ma-arena");
  assert.ok(view.querySelector("[data-part=features]"), "the bundles' editor (Game mode)");
  assert.ok(view.querySelector("[data-part=map]"), "the map editor (Map and spawns)");
});

test("mount: Map and modes asks get_map once on load, for the map drawn and the bundles' checklists", async () => {
  const CTF = {
    id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", summary: "Two teams, a flag each.",
    settings: [{ key: "BaseA", type: "region", label: "Team A's base" }, { key: "BaseB", type: "region", label: "Team B's base" }],
    owner: { settings: { BaseA: {}, BaseB: {} } }, pack_settings: {}, versions: {},
  };
  const fetch = fakeSite({ catalogue: [CTF], ownerList: ["foundation.ctf"] });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  assert.ok(root.querySelector("#ma-arena").querySelector("[data-part=features]"), "the bundles' editor, which reads the map");
  assert.deepEqual(ops(fetch, "get_map"), [{ arena: "duel-pit" }], "one read, shared");
});

test("mount: Crew names the arena's co-moderators, and Make an arena holds the start form", async () => {
  const crew = await open(`#zone=${ZID}&arena=duel-pit&tab=crew`, fakeSite({ ops: ["zone_info", "list_arenas", "add_arena_comod", "remove_arena_comod"] }));
  assert.ok(crew.root.querySelector("#ma-arena").querySelector(".ma-comods"), "the co-mods part");
  const make = await open(`#zone=${ZID}&arena=duel-pit&tab=make`);
  assert.ok(make.root.querySelector("#ma-arena").querySelector(".ma-start"), "the make-arena forms");
});

/* ------------------------------------------- the studios in place (website#338) */

/** A studio module that keeps what it was mounted with. */
function fakeStudios({ opens = true } = {}) {
  const seen = { loads: [], mounts: [], levels: [], dirty: false };
  const loadStudio = async (kind) => {
    seen.loads.push(kind);
    return { mount: (root, opts) => {
      seen.mounts.push({ kind, root, opts });
      const h = { ready: Promise.resolve(), openLevel: async (...a) => { seen.levels.push(a); return opens; } };
      // as the studios answer it: the LVZ studio's `dirty` is a getter, Tile Studio's a function
      if (kind === "lvz") Object.defineProperty(h, "dirty", { get: () => seen.dirty }); else h.dirty = () => seen.dirty;
      return h;
    } };
  };
  return { seen, loadStudio };
}
const studioPart = (view, title) => view.all().find((e) => /ma-studio/.test(e.className) && e.children[0].textContent === title);
/** A level file: with `own`, a bitmap first (BM, its size, then the rest of its 54 bytes of headers);
    then one tile. */
const lvlBytes = (own) => Buffer.from([...(own ? [0x42, 0x4d, 54, 0, 0, 0, ...new Array(48).fill(0)] : []), 1, 16, 0, 1]);

test("Look: the LVZ studio opens in place on this arena, loaded only when asked; a Publish brings Level files up to date", async () => {
  const { seen, loadStudio } = fakeStudios();
  const { root, fetch } = await open(`#zone=${ZID}&arena=duel-pit&tab=look`, fakeSite(), { loadStudio });
  const view = root.querySelector("#ma-arena");
  const sec = studioPart(view, "LVZ studio");
  assert.ok(sec, "the LVZ studio part");
  assert.deepEqual(seen.loads, [], "nothing loaded until asked");
  const parts = view.all().filter((e) => e.className === "ma-part" || /ma-studio/.test(e.className));
  assert.ok(parts.indexOf(sec) > 0, "after the Level files part");
  await sec.button("Open the LVZ studio here").click();
  await settle();
  assert.deepEqual(seen.loads, ["lvz"]);
  assert.deepEqual(seen.mounts[0].opts.place, { zoneId: ZID, zone: "Test Zone", arena: "duel-pit" });
  assert.ok(sec.all().includes(seen.mounts[0].root), "mounted inside the part");
  const reads = ops(fetch, "arena_content").length;
  seen.mounts[0].opts.onPublished([{ name: "x.lvz", size: 1, sha256: "cc" }]);
  await settle();
  assert.equal(ops(fetch, "arena_content").length, reads + 1, "Level files read again");
  const after = view.all().filter((e) => e.className === "ma-part" || /ma-studio/.test(e.className));
  assert.ok(after.indexOf(sec) > after.findIndex((e) => e.className === "ma-part"), "Level files stay above the studio");
});

test("Look: a co-mod, or a zone that takes no level files, gets no LVZ studio", async () => {
  const { loadStudio } = fakeStudios();
  const comod = await open(`#zone=${ZID}&arena=race&tab=look`, fakeSite(), { loadStudio });
  assert.equal(studioPart(comod.root.querySelector("#ma-arena"), "LVZ studio"), undefined);
  const none = await open(`#zone=${ZID}&arena=duel-pit&tab=look`, fakeSite({ writes: ["settings"] }), { loadStudio });
  assert.equal(studioPart(none.root.querySelector("#ma-arena"), "LVZ studio"), undefined);
});

test("Map and spawns: Tile Studio opens on the arena's own tileset, from the map the zone sent", async () => {
  const { seen, loadStudio } = fakeStudios();
  const bytes = lvlBytes(true);
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fakeSite({ map: { name: "duel-pit.lvl", data: bytes.toString("base64") } }), { loadStudio });
  const sec = studioPart(root.querySelector("#ma-arena"), "Tileset");
  assert.ok(sec);
  await sec.button("Open its tileset in Tile Studio").click();
  await settle();
  assert.deepEqual(seen.loads, ["tiles"]);
  const [name, got, label] = seen.levels[0];
  assert.equal(name, "duel-pit.lvl");
  assert.deepEqual([...got], [...bytes], "the bytes get_map sent");
  assert.equal(label, "duel-pit's map");
});

test("Map and spawns: a map on the classic tiles says so, and offers no tileset to draw on; a read-only arena gets none", async () => {
  const { loadStudio } = fakeStudios();
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fakeSite({ map: { name: "duel-pit.lvl", data: lvlBytes(false).toString("base64") } }), { loadStudio });
  const view = root.querySelector("#ma-arena");
  assert.equal(studioPart(view, "Tileset"), undefined);
  assert.match(view.textContent, /duel-pit's map uses the game's classic tiles: it has no tileset of its own to draw on\./);
  const read = await open(`#zone=${ZID}&arena=jackpot&tab=map`, fakeSite({ map: { name: "j.lvl", data: lvlBytes(true).toString("base64") } }), { loadStudio });
  assert.equal(studioPart(read.root.querySelector("#ma-arena"), "Tileset"), undefined);
});

test("a studio that fails to load says so, and can be asked again", async () => {
  const loadStudio = async () => { throw new Error("offline"); };
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=look`, fakeSite(), { loadStudio });
  const sec = studioPart(root.querySelector("#ma-arena"), "LVZ studio");
  await sec.button("Open the LVZ studio here").click();
  await settle();
  assert.match(sec.textContent, /The studio didn't open: offline\./);
  assert.equal(sec.button("Open the LVZ studio here").disabled, false);
});

test("hasOwnTiles: a level file with a BM header has a tileset of its own", () => {
  assert.equal(hasOwnTiles(new Uint8Array(lvlBytes(true))), true);
  assert.equal(hasOwnTiles(new Uint8Array(lvlBytes(false))), false);
  assert.equal(hasOwnTiles(null), false);
  assert.equal(hasOwnTiles(new Uint8Array([0x42, 0x4d, 10, 0, 0, 0, 0, 0, 0, 0, 1, 16, 0, 1])), false, "too short for a bitmap's headers: the map readers take it as classic tiles");
  const big = new Uint8Array(lvlBytes(true)); big[2] = 200;
  assert.equal(hasOwnTiles(big), false, "a bitmap said to be longer than the file");
});

test("Map and spawns: a tileset the studio can't read leaves the part as it was, with the reason", async () => {
  const { seen, loadStudio } = fakeStudios({ opens: false });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fakeSite({ map: { name: "duel-pit.lvl", data: lvlBytes(true).toString("base64") } }), { loadStudio });
  const sec = studioPart(root.querySelector("#ma-arena"), "Tileset");
  await sec.button("Open its tileset in Tile Studio").click();
  await settle();
  assert.equal(seen.levels.length, 1);
  assert.match(sec.textContent, /The studio didn't open: the tileset in duel-pit's map couldn't be read\./);
  assert.equal(sec.button("Open its tileset in Tile Studio").disabled, false, "can be asked again");
  assert.ok(!sec.all().includes(seen.mounts[0].root), "no empty studio left in the page");
});

test("Look: the LVZ studio is given the zone's restart, when its operator lets this player restart", async () => {
  for (const controls of [["restart"], []]) {
    const { seen, loadStudio } = fakeStudios();
    const { root, fetch } = await open(`#zone=${ZID}&arena=duel-pit&tab=look`, fakeSite({ controls }), { loadStudio });
    await studioPart(root.querySelector("#ma-arena"), "LVZ studio").button("Open the LVZ studio here").click();
    await settle();
    const { restart } = seen.mounts[0].opts;
    if (!controls.length) { assert.equal(restart, null, "none offered"); continue; }
    assert.deepEqual(await restart(), { ok: true });
    assert.deepEqual(ops(fetch, "restart_arena"), [{ name: "duel-pit" }]);
  }
});

test("leaving an arena's page with unsaved work in a studio asks first; staying keeps the page", async () => {
  const { seen, loadStudio } = fakeStudios();
  const asked = [];
  let answer = false;
  const window = { confirm: (q) => { asked.push(q); return answer; } };
  const { root, loc, ui } = await open(`#zone=${ZID}&arena=duel-pit&tab=look`, fakeSite(), { loadStudio, window });
  const view = root.querySelector("#ma-arena");
  await studioPart(view, "LVZ studio").button("Open the LVZ studio here").click();
  await settle();
  loc.hash = `#zone=${ZID}&arena=duel-pit&tab=map`;
  ui.route(); await settle();
  assert.equal(asked.length, 0, "nothing unsaved: no question");
  loc.hash = `#zone=${ZID}&arena=duel-pit&tab=look`;
  ui.route(); await settle();
  await studioPart(view, "LVZ studio").button("Open the LVZ studio here").click();
  await settle();
  seen.dirty = true;
  loc.hash = `#zone=${ZID}&arena=duel-pit&tab=settings`;
  ui.route(); await settle();
  assert.equal(asked.length, 1);
  assert.match(asked[0], /changes you haven't saved/);
  assert.equal(loc.hash, `#zone=${ZID}&arena=duel-pit&tab=look`, "back where it was");
  assert.ok(studioPart(view, "LVZ studio"), "the studio is still there");
  answer = true;
  loc.hash = `#zone=${ZID}&arena=duel-pit&tab=settings`;
  ui.route(); await settle();
  assert.equal(asked.length, 2);
  assert.equal(studioPart(view, "LVZ studio"), undefined, "left");
});

test("the studios' modules and stylesheets are where the arena page loads them from", () => {
  const here = new URL("../../static/my-arenas.js", import.meta.url);
  for (const [kind, s] of Object.entries(STUDIOS)) {
    assert.ok(existsSync(fileURLToPath(new URL(s.module, here))), `${kind} module`);
    for (const href of s.css) assert.ok(existsSync(fileURLToPath(new URL(".." + href, here))), href);
  }
});

test("loadStudioWith: each stylesheet goes in once; a module that won't load is said plainly", async () => {
  const head = [];
  const doc = { head: { append: (l) => head.push(l) }, createElement: () => ({}), querySelector: (sel) => head.find((l) => sel === `link[href="${l.href}"]`) || null };
  const imported = [];
  await loadStudioWith(doc, "tiles", async (m) => { imported.push(m); return {}; });
  await loadStudioWith(doc, "lvz", async (m) => { imported.push(m); return {}; });
  assert.deepEqual(head.map((l) => l.href), ["/static/map/map.css", "/static/tiles/tiles.css", "/static/tiles/studio.css", "/static/lvz/lvz.css"], "map.css once");
  assert.ok(head.every((l) => l.rel === "stylesheet"));
  assert.deepEqual(imported, ["./tiles/studio.js", "./lvz/studio.js"]);
  await assert.rejects(loadStudioWith(doc, "lvz", async () => { throw new TypeError("Failed to fetch dynamically imported module: https://x"); }), /couldn't be loaded\. Check your connection and try again/);
});

test("a leave declined from the arena switcher puts the switcher back on the arena shown", async () => {
  const { seen, loadStudio } = fakeStudios();
  const window = { confirm: () => false };
  const here = arenaHash({ zone: ZID, arena: "duel-pit", tab: "look" });
  const { root, loc, ui } = await open(here, fakeSite(), { loadStudio, window });
  const view = root.querySelector("#ma-arena");
  const sw = view.all().find((e) => e.tagName === "SELECT" && /ma-switch/.test(e.className));
  const options = sw.children.flatMap((g) => g.children);
  assert.ok(sw && options.length > 1, "the switcher lists other arenas");
  assert.equal(sw.value, here);
  await studioPart(view, "LVZ studio").button("Open the LVZ studio here").click();
  await settle();
  seen.dirty = true;
  const other = options.map((o) => o.value).find((v) => v !== here);
  sw.value = other;
  await sw.fire("change");
  assert.equal(loc.hash, other);
  ui.route(); await settle();
  assert.equal(loc.hash, here, "the address goes back");
  assert.equal(sw.value, loc.hash, "and the switcher with it, so picking that arena again is a change");
  assert.ok(studioPart(view, "LVZ studio"), "still the arena shown");
});

/* ------------------------------------------------------------ Scripts (website#492, zone-link 0.27.0) */

/** A zone's script ops for the page, keeping duel-pit's and race's scripts: `on` is owner scripts on.
    Refusals are the site's: { refuse: [409, body] }. */
function scriptOps({ on = true } = {}) {
  const have = new Map([["game", { source: "print('round')", enabled: true }]]);
  const entry = (n) => ({ script: n, size: have.get(n).source.length, sha256: "s", enabled: have.get(n).enabled, state: !on ? "off" : have.get(n).enabled ? "running" : "disabled" });
  const no = (zone_code, detail) => ({ refuse: [409, { error: { code: "zone_error", message: "", zone_code, ...(detail ? { detail } : {}) } }] });
  return (op, a) => {
    switch (op) {
      case "list_arena_scripts": return { ok: { arena: a.name, scripts: [...have.keys()].map(entry), store_bytes: 40, store_max: 65536 } };
      case "get_arena_script": return { ok: { arena: a.name, script: entry(a.script), source: have.get(a.script).source } };
      case "arena_script_log": return { ok: { arena: a.name, lines: [{ at: 1800000000, script: "game", line: "round" }] } };
      case "set_arena_script":
        if (!on) return no("forbidden");
        if (a.source.includes("oops")) return no("compile_failed", { errors: [{ line: 1, message: "unexpected symbol near 'oops'" }] });
        have.set(a.script, { source: a.source, enabled: have.get(a.script)?.enabled ?? true });
        return { ok: { arena: a.name, script: entry(a.script) } };
      case "set_arena_script_enabled":
        if (a.enabled && !on) return no("forbidden");
        have.get(a.script).enabled = a.enabled;
        return { ok: { arena: a.name, script: entry(a.script) } };
      case "wipe_arena_script_data": return { ok: { arena: a.name, store_bytes: 0 } };
      default: return undefined;
    }
  };
}
const SCRIPT_OPS = ["zone_info", "list_arenas", "list_arena_scripts", "get_arena_script", "set_arena_script", "remove_arena_script", "set_arena_script_enabled", "arena_script_log", "wipe_arena_script_data"];
const scriptSite = ({ on = true, writes = ["settings", "scripts"], ops = SCRIPT_OPS } = {}) => fakeSite({ writes, ops, ownerScripts: on ? "on" : "off", scriptOp: scriptOps({ on }) });
const scriptsTab = async (arena = "duel-pit", fetch = scriptSite(), opts = {}) => {
  const o = await open(`#zone=${ZID}&arena=${arena}&tab=scripts`, fetch, opts);
  return { ...o, view: o.root.querySelector("#ma-arena") };
};

test("Scripts: on, the owner's page lists the arena's scripts and opens game in the editor", async () => {
  const { view, fetch } = await scriptsTab();
  assert.equal(view.querySelector("nav").link("Scripts").getAttribute("aria-current"), "page");
  assert.deepEqual(ops(fetch, "list_arena_scripts"), [{ name: "duel-pit" }]);
  assert.match(view.textContent, /Scripts \(1 of 8\)/);
  assert.match(view.textContent, /Running/);
  assert.equal(view.querySelector(".sc-code").value, "print('round')");
  assert.ok(view.querySelector(".sc-save"), "Save");
  assert.match(view.textContent, /08:00 UTC {2}game: round/);
});

test("Scripts: off, the page says the zone doesn't let owners do this, and nothing can be saved", async () => {
  const { view } = await scriptsTab("duel-pit", scriptSite({ on: false }));
  assert.match(view.textContent, /This zone doesn't let owners do this/);
  assert.match(view.textContent, /Off for the whole zone/);
  assert.equal(view.querySelector(".sc-save"), null);
  assert.equal(view.querySelector(".sc-code").readOnly, true);
});

test("Scripts: a zone older than 0.27.0 says it runs no arena scripts through the site, and isn't asked", async () => {
  const { view, fetch } = await scriptsTab("duel-pit", fakeSite());
  assert.match(view.textContent, /This zone doesn't run arena scripts through the site\./);
  assert.equal(ops(fetch, "list_arena_scripts").length, 0);
});

test("Scripts: a compile error is said with its line, and the text stays", async () => {
  const { view, fetch } = await scriptsTab();
  const code = view.querySelector(".sc-code");
  await code.type_("oops");
  await view.querySelector(".sc-save").click();
  await settle();
  assert.deepEqual(ops(fetch, "set_arena_script"), [{ name: "duel-pit", script: "game", source: "oops" }]);
  assert.match(view.textContent, /The script didn't compile: line 1: unexpected symbol near 'oops'/);
  assert.equal(code.value, "oops");
});

test("Scripts: the switch sends set_arena_script_enabled alone, never the unsaved draft", async () => {
  const { view, fetch } = await scriptsTab();
  const code = view.querySelector(".sc-code");
  await code.type_("print('draft')");
  const sw = view.querySelector(".sc-enabled");
  sw.checked = false;
  await sw.fire("change");
  await settle();
  assert.deepEqual(ops(fetch, "set_arena_script_enabled"), [{ name: "duel-pit", script: "game", enabled: false }]);
  assert.equal(ops(fetch, "set_arena_script").length, 0, "the draft isn't sent");
  assert.equal(code.value, "print('draft')");
});

test("Scripts: a wipe keeps unsaved edits, and leaving with them asks first", async () => {
  const asked = [];
  const window = { confirm: (q) => { asked.push(q); return false; } };
  const { view, fetch, loc, ui } = await scriptsTab("duel-pit", scriptSite(), { window });
  const code = view.querySelector(".sc-code");
  await code.type_("print('unsaved')");
  await view.querySelector(".sc-wipe").click();
  view.querySelector(".sc-wipe-name").value = "duel-pit";
  await view.querySelector(".sc-wipe-yes").click();
  await settle();
  assert.deepEqual(ops(fetch, "wipe_arena_script_data"), [{ name: "duel-pit", confirm: "duel-pit" }]);
  assert.match(view.textContent, /The saved data is wiped\./);
  assert.equal(code.value, "print('unsaved')");
  loc.hash = `#zone=${ZID}&arena=duel-pit&tab=settings`;
  ui.route(); await settle();
  assert.equal(asked.length, 1, "the unsaved script asks before leaving");
  assert.equal(loc.hash, `#zone=${ZID}&arena=duel-pit&tab=scripts`);
});

test("Scripts: a co-mod reads the scripts and the log and changes nothing", async () => {
  const { view, fetch } = await scriptsTab("race");
  assert.match(view.textContent, /Co-mod/);
  assert.match(view.textContent, /Only the arena's owner can change its scripts/);
  assert.equal(view.querySelector(".sc-code").readOnly, true);
  for (const c of [".sc-save", ".sc-wipe", ".sc-enabled", ".sc-remove", ".sc-new-go"]) assert.equal(view.querySelector(c), null, c);
  const writes = ["set_arena_script", "remove_arena_script", "set_arena_script_enabled", "wipe_arena_script_data"].flatMap((op) => ops(fetch, op));
  assert.deepEqual(writes, []);
});

test("Scripts: staff change an arena's scripts as its owner does", async () => {
  const { view, fetch } = await scriptsTab("pub");
  assert.match(view.textContent, /Staff/);
  const code = view.querySelector(".sc-code");
  await code.type_("print('staff')");
  await view.querySelector(".sc-save").click();
  await settle();
  assert.deepEqual(ops(fetch, "set_arena_script"), [{ name: "pub", script: "game", source: "print('staff')" }]);
  assert.match(view.textContent, /It compiled, and the zone keeps it\./);
});

test("Scripts: a read-only arena has no Scripts in its menu", async () => {
  const { view } = await scriptsTab("jackpot");
  const tabs = view.querySelector("nav").children.filter((c) => c.tagName === "A" && (c.href || "").includes("arena="));
  assert.ok(!tabs.some((a) => a.textContent === "Scripts"));
});

test("Scripts: a draft started while the tab still loads counts; leaving asks about a script; reloading asks the browser", async () => {
  const site = scriptSite();
  let release;
  const gate = new Promise((r) => { release = r; });
  const fetch = async (path, init) => {
    if (init.body && JSON.parse(init.body).op === "get_arena_script") await gate;
    return site(path, init);
  };
  fetch.calls = site.calls;
  const asked = [];
  const unload = [];
  const window = { confirm: (q) => { asked.push(q); return false; }, addEventListener: (ev, f) => { if (ev === "beforeunload") unload.push(f); } };
  const { root, loc, ui } = await open(`#zone=${ZID}&arena=duel-pit&tab=scripts`, fetch, { window });
  const view = root.querySelector("#ma-arena");
  view.querySelector(".sc-new-name").value = "greeting";
  await view.querySelector(".sc-new-go").click();
  await view.querySelector(".sc-code").type_("print('hi')");
  loc.hash = `#zone=${ZID}&arena=duel-pit&tab=settings`;
  ui.route(); await settle();
  assert.equal(asked.length, 1, "the draft counts though the tab hadn't finished loading");
  assert.match(asked[0], /^A script on this page has changes you haven't saved/);
  const e = { preventDefault() { this.prevented = true; } };
  for (const f of unload) f(e);
  assert.equal(e.prevented, true);
  assert.equal(e.returnValue, "");
  release(); await settle();
  assert.equal(view.querySelector(".sc-code").value, "print('hi')", "the late first script doesn't replace the draft");
});

/* ------------------------------------------- Place it, in place on the builder's map (website#476) */

const CTF_ENTRY = {
  id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", summary: "Two teams, a flag each.",
  settings: [{ key: "BaseA", type: "region", label: "Team A's base" }, { key: "BaseB", type: "region", label: "Team B's base" }],
  owner: { settings: { BaseA: {}, BaseB: {} } }, pack_settings: {}, versions: {},
};
/** A classic map (tiles only, no tileset of its own) with two tiles, 150 and 450 across at row 300. */
function classicMapB64() {
  const words = [150 | (300 << 12) | (1 << 24), 450 | (300 << 12) | (1 << 24)];
  const b = Buffer.alloc(words.length * 4);
  words.forEach((w, i) => b.writeUInt32LE(w >>> 0, i * 4));
  return b.toString("base64");
}
/** A tiny BMP standing in for Continuum's classic tiles.bm2. */
function bmpStub() {
  const b = new Uint8Array(54 + 1024 + 4); b[0] = 0x42; b[1] = 0x4d; new DataView(b.buffer).setUint32(2, b.length, true);
  new DataView(b.buffer).setUint32(10, 54 + 1024, true); return b;
}
/** fakeSite, with the site's uploads (which carry bytes, not JSON) and the classic tiles answered
    here: `uploads` keeps what was sent. */
function placeSite(opts = {}) {
  const base = fakeSite({ catalogue: [CTF_ENTRY], ownerList: ["foundation.ctf"], map: { name: "duel-pit.lvl", data: classicMapB64() }, ...opts });
  const uploads = [];
  const f = async (path, init = {}) => {
    if (path === "/create/map/tiles.bm2") { const b = bmpStub(); return { ok: true, status: 200, arrayBuffer: async () => b.buffer }; }
    if (path === "/api/me/uploads?kind=map" && init.method === "POST") {
      const bytes = new Uint8Array(init.body);
      uploads.push(bytes);
      const d = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes));
      const sha256 = Array.from(d, (x) => x.toString(16).padStart(2, "0")).join("");
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ name: "map.lvl", kind: "map", url: "https://site.example/u/map.lvl", size: bytes.length, sha256 }) };
    }
    return base(path, init);
  };
  f.calls = base.calls;
  f.uploads = uploads;
  return f;
}

test("Map and modes: the map with its labels sits beside the game modes, and Place it places the spot on it in place", async () => {
  const fetch = placeSite();
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  const split = view.querySelector(".ma-mapsplit");
  assert.ok(split, "the map and the modes side by side");
  assert.ok(split.children[0].querySelector(".ab-bmap"), "the builder's map on the left");
  assert.ok(split.children[1].querySelector("[data-part=features]"), "the game modes beside it");
  const place = view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Place it: Team B's base");
  assert.ok(place, "Place it on the missing spot");
  await place.click();
  await settle();
  const note = view.querySelector(".ab-placing");
  assert.equal(note.hidden, false, "the note says to click the map");
  assert.match(note.textContent, /Placing Team B's base: click the map\. Tool: Base, Blue\./);
  assert.equal(view.querySelector(".of-editor").children.length, 0, "the bundle's settings don't open");
  // a click on the map, at its middle
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await canvas.fire("click", { clientX: 300, clientY: 300 });
  await settle();
  assert.equal(note.hidden, true, "a base is one click: placing stops");
  assert.match(view.textContent, /Team B's base: Blue base, on the map/, "the checklist updates at once");
  assert.ok(view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Place it: Team A's base"), "Team A's is still to place");
  assert.equal(ops(fetch, "set_arena_map").length, 0, "nothing sent before Put on");
});

test("Map and modes: Put on sends the labelled map with set_arena_map; a pending map shows in the bar", async () => {
  const fetch = placeSite({ scriptOp: (op) => (op === "set_arena_map" ? { ok: { pending: true, map: { name: "duel-pit.lvl", size: 10, sha256: "bb" } } } : undefined) });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  const badge = view.querySelector(".ab-pending");
  assert.equal(badge.hidden, true, "no map pending yet");
  await view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Place it: Team A's base").click();
  await settle();
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await canvas.fire("click", { clientX: 300, clientY: 300 });
  await settle();
  const draft = view.querySelector(".ab-draft");
  assert.equal(draft.hidden, false);
  await draft.button("Put on duel-pit").click();
  await settle();
  assert.equal(fetch.uploads.length, 1, "the map uploaded");
  const [args] = ops(fetch, "set_arena_map");
  assert.equal(args.name, "duel-pit");
  assert.equal(args.file, "duel-pit.lvl");
  assert.equal(args.size, fetch.uploads[0].length);
  assert.equal(args.url, "https://site.example/u/map.lvl");
  assert.equal(draft.hidden, true, "the draft is the arena's now");
  assert.match(view.textContent, /duel-pit\.lvl is pending until duel-pit is empty, then it goes in\./);
  assert.equal(badge.hidden, false, "the bar says a map is pending");
  assert.match(badge.title, /duel-pit\.lvl goes in when duel-pit is empty/);
  assert.doesNotMatch(view.textContent, /A restart puts it in/, "a restart isn't promised to put it in");
});

test("Map and modes: leaving with a change not put on asks first", async () => {
  let asked = "";
  const fetch = placeSite();
  const { root, loc, ui } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch, { window: { confirm: (q) => { asked = q; return false; } } });
  const view = root.querySelector("#ma-arena");
  await view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Place it: Team A's base").click();
  await settle();
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await canvas.fire("click", { clientX: 300, clientY: 300 });
  loc.hash = `#zone=${ZID}&arena=duel-pit&tab=settings`;
  ui.route();
  await settle();
  assert.match(asked, /^The map on this page has changes you haven't saved/);
  assert.equal(loc.hash, `#zone=${ZID}&arena=duel-pit&tab=map`, "stayed");
});

test("Map and modes: a co-mod can't put a map on, so Place it opens the bundle's settings as before", async () => {
  const fetch = placeSite();
  const { root } = await open(`#zone=${ZID}&arena=race&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  assert.equal(view.querySelector(".ab-bmap"), null, "no builder's map to place on");
  const place = view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Place it: Team A's base");
  assert.ok(place, "Place it on the missing spot");
  await place.click();
  await settle();
  assert.match(view.querySelector(".of-editor").textContent, /Settings of Capture the flag/, "the bundle's settings open, whose map form places it");
  assert.match(view.textContent, /place Team A's base on the map, then Save settings/);
});

test("Overview: a map pending until the arena is empty is among the facts", async () => {
  const fetch = fakeSite({ scriptOp: (op, a) => (op === "arena_content" ? { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 2048, sha256: "aa" }, pending_map: { name: "new-pit.lvl", size: 10, sha256: "bb" }, files: [], pack: null, features: [] } } : undefined) });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit`, fetch);
  const view = root.querySelector("#ma-arena");
  assert.match(view.querySelector(".ab-facts").textContent, /New mapPending new-pit\.lvl goes in when duel-pit is empty\./);
  assert.equal(view.querySelector(".ab-pending").hidden, false, "and the bar says so");
  assert.equal(ops(fetch, "arena_content").filter((a) => a.name === "duel-pit").length, 2, "the list's read, and one for the bar and the facts");
});

/* ------------------------------------------- review fixes (website#502) */

/** A classic map of `words` (x | y << 12 | tile << 24), base64, as get_map sends it. */
function mapB64(words) {
  const b = Buffer.alloc(words.length * 4);
  words.forEach((w, i) => b.writeUInt32LE(w >>> 0, i * 4));
  return b.toString("base64");
}
const placeIt = (view, label) => view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === `Place it: ${label}`);
/** Places Team A's base with a click at the map's middle. */
async function placeBaseA(view) {
  await placeIt(view, "Team A's base").click();
  await settle();
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await canvas.fire("click", { clientX: 300, clientY: 300 });
  await settle();
}
/** A zone whose map and pending map can change under the page: `st.map` (get_map's) and
    `st.pending` (arena_content's pending_map); `empties()` puts the pending map in, as the zone
    does once the arena has no players. */
function changingSite(st, more = () => undefined) {
  return placeSite({
    scriptOp: (op, a) => {
      const m = more(op, a);
      if (m !== undefined) return m;
      if (op === "get_map") return { ok: { arena: a.arena, map: st.map } };
      if (op === "arena_content") return { ok: { arena: a.name, settings: [], map: { name: st.map.name, size: 8, sha256: shaB64(st.map.data) }, pending_map: st.pending, files: [], pack: null, features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: {} }] } };
      return undefined;
    },
  });
}

test("Map and modes: an applied Put on sets the mode's spots from the map, and Download has the new map", async () => {
  const fetch = placeSite();
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  const dl = view.all().find((e) => e.tagName === "A" && e.textContent === "Download the map of duel-pit");
  const before = dl.href;
  assert.ok(before, "a Download link");
  await placeBaseA(view);
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle();
  assert.equal(ops(fetch, "set_arena_map").length, 1);
  const [set] = ops(fetch, "set_arena_feature_settings");
  assert.deepEqual(set, { name: "duel-pit", id: "foundation.ctf", settings: { BaseA: "Red base" } }, "the bundle runs with the placed base");
  assert.match(view.textContent, /Capture the flag now uses Team A's base from the map\./);
  assert.equal(ops(fetch, "set_arena_settings").length, 0, "no spawn on the map changed: no spawn setting is touched");
  assert.notEqual(dl.href, before, "Download has the map the arena plays now");
});

test("Map and modes: a map changed elsewhere is never undone by Put on; it is loaded, asked first over a draft", async () => {
  const st = { map: { name: "duel-pit.lvl", data: classicMapB64() }, pending: null };
  const win = { listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, removeEventListener() {} };
  const fetch = changingSite(st);
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch, { window: win });
  const view = root.querySelector("#ma-arena");
  await placeBaseA(view);
  // the Map part, or the editor in another tab, puts another map on
  st.map = { name: "other.lvl", data: mapB64([10 | (10 << 12) | (1 << 24)]) };
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle();
  assert.equal(fetch.uploads.length, 0, "nothing sent: it would undo that change");
  assert.equal(ops(fetch, "set_arena_map").length, 0);
  assert.match(view.textContent, /duel-pit's map has changed since this page read it\. Load it first/);
  const ask = view.querySelector(".ab-reload");
  assert.match(ask.textContent, /The changes on this page aren't on it/);
  await ask.button("Load it").click();
  await settle();
  assert.match(view.textContent, /other\.lvl · the map with its labels/, "the arena's map now");
  assert.equal(view.querySelector(".ab-draft").hidden, true, "no draft");
  // with no draft, coming back to the page loads a change at once
  st.map = { name: "third.lvl", data: mapB64([20 | (20 << 12) | (1 << 24)]) };
  for (const f of win.listeners.focus || []) f();
  await settle(); await settle();
  assert.match(view.textContent, /third\.lvl · the map with its labels/);
});

test("Map and modes: a map pending from elsewhere holds Place it and Put on; once the arena empties, the page picks it up and the badge goes", async () => {
  const st = { map: { name: "duel-pit.lvl", data: classicMapB64() }, pending: { name: "other.lvl", size: 4, sha256: "ff".repeat(32) },
    pendingMap: { name: "other.lvl", data: mapB64([10 | (10 << 12) | (1 << 24)]) } };
  const fetch = changingSite(st);
  // the page's timers, run by hand: the builder reads the arena again while a map is pending
  const timers = [];
  const win = { setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, addEventListener() {}, removeEventListener() {} };
  const { root, doc } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch, { window: win });
  const view = root.querySelector("#ma-arena");
  const badge = view.querySelector(".ab-pending");
  assert.equal(badge.hidden, false, "the bar says a map is pending");
  assert.match(view.querySelector(".ab-held").textContent, /other\.lvl is waiting to go on duel-pit once it's empty, put on from elsewhere/);
  await placeIt(view, "Team A's base").click();
  await settle();
  assert.equal(view.querySelector(".ab-placing").hidden, true, "nothing is placed on the map it replaces");
  assert.doesNotMatch(view.querySelector(".ab-held").textContent, /[Rr]estart/, "no restart promised to put it in");
  const ticks = () => timers.filter((t) => t.ms === 60000);
  assert.equal(ticks().length, 1, "one check scheduled while it is pending, a minute on");
  const maps = () => ops(fetch, "get_map").length, contents = () => ops(fetch, "arena_content").length;
  // still pending at the first check: arena_content alone, and another check
  let m0 = maps(), c0 = contents();
  await ticks()[0].fn();
  await settle(); await settle();
  assert.equal(badge.hidden, false);
  assert.equal(contents() - c0, 1, "arena_content read");
  assert.equal(maps() - m0, 0, "no get_map while the same map is pending");
  assert.equal(ticks().length, 2);
  // a hidden page reads nothing, and the chain stops until it is seen again
  doc.hidden = true;
  m0 = maps(); c0 = contents();
  await ticks().at(-1).fn();
  await settle(); await settle();
  assert.equal(maps() - m0 + contents() - c0, 0, "nothing sent while hidden");
  assert.equal(ticks().length, 2, "no more checks while hidden");
  // the arena empties: the zone puts the map in; the page comes back into view
  st.map = st.pendingMap; st.pending = null;
  doc.hidden = false;
  m0 = maps();
  await doc.fire("visibilitychange", {});
  await settle(); await settle(); await settle();
  assert.equal(maps() - m0, 1, "get_map read once, now the map is in");
  assert.equal(badge.hidden, true, "the badge goes once the map is in");
  assert.match(view.textContent, /Now: other\.lvl/, "the Map part below reads it too");
  assert.equal(view.querySelector(".ab-held").hidden, true, "placing is free again");
  assert.match(view.textContent, /other\.lvl · the map with its labels/, "on the map the arena plays now");
  await placeIt(view, "Team A's base").click();
  await settle();
  assert.equal(view.querySelector(".ab-placing").hidden, false);
});

test("Map and modes: the map part making a map pending shows the badge and holds the builder", async () => {
  const st = { map: { name: "duel-pit.lvl", data: classicMapB64() }, pending: null };
  const fetch = changingSite(st, (op) => {
    if (op === "set_arena_map") { st.pending = { name: "up.lvl", size: 4, sha256: "ee".repeat(32) }; return { ok: { pending: true, map: { name: "up.lvl" } } }; }
    return undefined;
  });
  const up = { name: "u9", kind: "map", url: "https://files.example.org/u/u9", size: 4, sha256: "ee".repeat(32), created_at: 1800000000 };
  const site = async (path, init = {}) => (path.startsWith("/api/me/uploads") && (init.method || "GET") === "GET"
    ? { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ uploads: [up] }) } : fetch(path, init));
  site.calls = fetch.calls;
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, site);
  const view = root.querySelector("#ma-arena");
  assert.equal(view.querySelector(".ab-pending").hidden, true);
  // the Map part below: one published from the map editor, put in
  const use = view.all().find((e) => e.tagName === "BUTTON" && e._text === "Use it");
  assert.ok(use, "the Map part's Use it");
  await use.click();
  await settle(); await settle();
  assert.equal(view.querySelector(".ab-pending").hidden, false);
  assert.match(view.querySelector(".ab-held").textContent, /up\.lvl is waiting to go on duel-pit/);
});

/* ------------------------------------------- settings follow the map, never over an owner's (website#502, round 2) */

const DUEL_ENTRY = {
  id: "foundation.duel", version: "0.1.0", name: "Duel", summary: "One on one.",
  settings: [{ key: "SpawnA", type: "region", label: "First spawn" }, { key: "SpawnB", type: "region", label: "Second spawn" }],
  owner: { settings: { SpawnA: {}, SpawnB: {} } }, pack_settings: {}, versions: {},
};
/** The classic map with `labels` (labels.js), base64, as get_map sends it. */
function labelledB64(labels) {
  const g = new Uint8Array(1024 * 1024); g[300 * 1024 + 150] = 1; g[300 * 1024 + 450] = 1;
  return Buffer.from(Lvl.serialize(g, prefixWith(new Uint8Array(0), labels, bmpStub()))).toString("base64");
}
const RED_SPAWN = { kind: "spawn", name: "Red spawn", team: 0, x: 160, y: 300, r: 3 };
const RED_BASE = { kind: "base", name: "Red base", team: 0, x: 140, y: 290, w: 20, h: 20 };
const spawnRow = (team, x, y, r) => ["X", "Y", "Radius"].map((k, i) => ({ section: "Spawn", key: `Team${team}-${k}`, type: { type: "int", min: 0, max: 1023 }, value: String([x, y, r][i]) }));

test("Map and modes: Put on sets only the spawns the draft added; an owner's own spawn settings stay, and nothing is reset", async () => {
  const st = { features: [{ id: "foundation.duel", version: "0.1.0", name: "Duel", state: "running", settings: { SpawnA: "Red spawn" } }] };
  const fetch = placeSite({
    catalogue: [DUEL_ENTRY], ownerList: ["foundation.duel"],
    map: { name: "duel-pit.lvl", data: labelledB64([RED_SPAWN]) },
    scriptOp: (op, a) => (op === "arena_content" ? { ok: { arena: a.name, map: { name: "duel-pit.lvl", size: 8, sha256: "aa" }, pending_map: null, files: [], pack: null, features: st.features,
      // the owner tuned Red's spawn by hand, away from its label; Flag and Soccer are set too
      settings: [...spawnRow(0, 500, 500, 9), ...spawnRow(1, 0, 0, 0),
        { section: "Flag", key: "SpawnX", type: { type: "int" }, value: "700" }, { section: "Soccer", key: "SpawnX", type: { type: "int" }, value: "33" }] } } : undefined),
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await placeIt(view, "Second spawn").click();
  await settle();
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await canvas.fire("click", { clientX: 300, clientY: 300 });
  await settle();
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle(); await settle();
  const sets = ops(fetch, "set_arena_settings");
  assert.equal(sets.length, 1);
  const keys = sets[0].changes.map((c) => `${c.section}:${c.key}`);
  assert.deepEqual(keys.sort(), ["Spawn:Team1-Radius", "Spawn:Team1-X", "Spawn:Team1-Y"], "the Blue spawn placed here, and nothing else");
  assert.match(view.textContent, /Set the Blue spawn in duel-pit's settings\./, "named in words");
  assert.doesNotMatch(view.textContent, /Spawn:Team/, "no raw keys");
  assert.deepEqual(ops(fetch, "set_arena_feature_settings").map((x) => x.settings), [{ SpawnB: "Blue spawn" }], "the mode's own Red spawn stays");
});

test("Map and modes: a zone that doesn't let owners change settings gets no spawn write, and says so", async () => {
  const fetch = placeSite({
    writes: ["map"], catalogue: [DUEL_ENTRY], ownerList: ["foundation.duel"],
    scriptOp: (op, a) => (op === "arena_content" ? { ok: { arena: a.name, settings: spawnRow(1, 0, 0, 0), map: { name: "duel-pit.lvl", size: 8, sha256: "aa" }, pending_map: null, files: [], pack: null, features: [{ id: "foundation.duel", version: "0.1.0", name: "Duel", state: "running", settings: {} }] } } : undefined),
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await placeIt(view, "Second spawn").click();
  await settle();
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await canvas.fire("click", { clientX: 300, clientY: 300 });
  await settle();
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle(); await settle();
  assert.equal(ops(fetch, "set_arena_map").length, 1);
  assert.equal(ops(fetch, "set_arena_settings").length, 0, "not sent to a zone that refuses it");
  assert.match(view.textContent, /The zone doesn't let owners change duel-pit's settings here, so the Blue spawn isn't set in them\./);
});

test("Map and modes: Put on reads the arena anew before setting a mode's spots: one set meanwhile stays, a bundle removed meanwhile is left alone", async () => {
  const st = { features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: {} }] };
  const fetch = placeSite({ scriptOp: (op, a) => (op === "arena_content" ? { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 8, sha256: "aa" }, pending_map: null, files: [], pack: null, features: st.features } } : undefined) });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await placeBaseA(view);
  // in another tab, on My zones or in game: Team A's base is set to another region
  st.features = [{ ...st.features[0], settings: { BaseA: "North Base" } }];
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle(); await settle();
  assert.equal(ops(fetch, "set_arena_map").length, 1);
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0, "the owner's North Base stays");
  // and once the bundle is gone, nothing is written to it
  const fetch2 = placeSite({ scriptOp: (op, a) => (op === "arena_content" ? { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 8, sha256: "aa" }, pending_map: null, files: [], pack: null, features: st.features } } : undefined) });
  st.features = [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: {} }];
  const two = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch2);
  const v2 = two.root.querySelector("#ma-arena");
  await placeBaseA(v2);
  st.features = [];
  await v2.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle(); await settle();
  assert.equal(ops(fetch2, "set_arena_map").length, 1);
  assert.equal(ops(fetch2, "set_arena_feature_settings").length, 0, "no write to a bundle removed meanwhile");
});

test("Map and modes: a pending Put on writes nothing; once the map is in, a page that wasn't open offers Use it for the spot the mode isn't using", async () => {
  const st = { map: { name: "duel-pit.lvl", data: classicMapB64() }, pending: null, pendingMap: null,
    features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: {} }] };
  let sent = null;
  const fetch = placeSite({
    scriptOp: (op, a) => {
      if (op === "get_map") return { ok: { arena: a.arena, map: st.map } };
      if (op === "arena_content") return { ok: { arena: a.name, settings: [], map: { name: st.map.name, size: 8, sha256: shaB64(st.map.data) }, pending_map: st.pending, files: [], pack: null, features: st.features } };
      if (op === "set_arena_map") { sent = a; st.pending = { name: a.file, size: a.size, sha256: a.sha256 }; return { ok: { pending: true, map: { name: a.file } } }; }
      return undefined;
    },
  });
  const win = { listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, removeEventListener() {} };
  const one = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch, { window: win });
  const v1 = one.root.querySelector("#ma-arena");
  await placeBaseA(v1);
  await v1.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle();
  assert.ok(sent, "the map was put on");
  assert.match(v1.textContent, /Once it's in, this page offers to move the game modes' spots to it, if it is still open; either way, the checklists say which spots aren't this map's, with Use it\./);
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0, "nothing written for a pending map");
  assert.equal(ops(fetch, "set_arena_settings").length, 0);
  // the arena empties, and the map goes in (no restart from this page); the owner comes back later
  st.map = { name: sent.file, data: Buffer.from(fetch.uploads[0]).toString("base64") };
  st.pending = null;
  const two = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = two.root.querySelector("#ma-arena");
  await settle();
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0, "never written on load");
  assert.match(view.textContent, /Team A's base: Red base, on the map, but Capture the flag isn't using it/);
  const use = view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Use it: Team A's base");
  assert.ok(use, "Use it on that line");
  const reads = ops(fetch, "arena_content").length;
  await use.click();
  await settle(); await settle();
  assert.ok(ops(fetch, "arena_content").length > reads, "the arena read anew first");
  assert.deepEqual(ops(fetch, "set_arena_feature_settings"), [{ name: "duel-pit", id: "foundation.ctf", settings: { BaseA: "Red base" } }], "just that one");
  assert.match(view.textContent, /Capture the flag now uses Team A's base from the map\./);
  assert.match(view.textContent, /✓Team A's base: set in this arena's settings|Team A's base: Red base, on the map(?!, but)/);
});

/** A page whose Put on is pending (a random map, or `labels`: Team A's base placed on the arena's
    map), then the arena empties and the map goes in, and the page hears of it (a focus). CTF holds
    BaseA "North Base", the old map's; `spawns` are the arena's spawn settings owners may set. */
async function wentIn({ labels = false, spawns = [] } = {}) {
  const st = { map: { name: "duel-pit.lvl", data: classicMapB64() }, pending: null, settings: spawns, hold: 0, gates: [],
    features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: { BaseA: "North Base" } }] };
  let sent = null;
  const fetch = placeSite({
    scriptOp: (op, a) => {
      if (op === "get_map") return { ok: { arena: a.arena, map: st.map } };
      // copies, as from the zone: what the page holds changes only by what it reads or writes
      const content = () => ({ ok: { arena: a.name, settings: st.settings.map((x) => ({ ...x })), map: { name: st.map.name, size: 8, sha256: shaB64(st.map.data) }, pending_map: st.pending, files: [], pack: null, features: st.features } });
      // the next st.hold reads are held: the test does something meanwhile, then lets each answer (st.gates)
      if (op === "arena_content" && st.hold > 0) { st.hold -= 1; return new Promise((r) => st.gates.push(() => r(content()))); }
      if (op === "arena_content") return content();
      if (op === "set_arena_map") { sent = a; st.pending = { name: a.file, size: a.size, sha256: a.sha256 }; return { ok: { pending: true, map: { name: a.file } } }; }
      if (op === "set_arena_settings") { for (const c of a.changes) { const s = st.settings.find((x) => x.section === c.section && x.key === c.key); if (s) s.value = c.value; } return { ok: { changed: a.changes.length } }; }
      return undefined;
    },
  });
  const win = { listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, removeEventListener() {} };
  const one = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch, { window: win });
  const view = one.root.querySelector("#ma-arena");
  if (labels) await placeBaseA(view);
  else { await randomB(view).click(); await settle(); await settle(); }
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 4; i++) await settle();
  assert.ok(sent, "the map was put on");
  assert.ok(st.pending, "pending");
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0, "nothing written for a pending map");
  assert.equal(ops(fetch, "set_arena_settings").length, 0);
  // the arena empties, and the map goes in (no restart from this page)
  st.map = { name: sent.file, data: Buffer.from(fetch.uploads.at(-1)).toString("base64") };
  st.pending = null;
  for (const f of win.listeners.focus || []) f();
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0, "nothing written by itself");
  assert.match(view.textContent, new RegExp(`${sent.file.replace(".", "\\.")} is in: duel-pit plays it now\\.`));
  // another map put on elsewhere (staff, a co-mod, another device): this tab hears nothing of it
  const elsewhere = () => { st.map = { name: "other.lvl", data: labelledB64([RED_BASE]) }; };
  // or one pending, put on elsewhere while the arena is busy
  const pendingElsewhere = () => { st.pending = { name: "other.lvl", size: 4, sha256: "ab".repeat(32) }; };
  return { st, fetch, view, win, elsewhere, pendingElsewhere };
}
const moveB = (view) => view.querySelector(".ab-offer").button("Move the modes' spots to the new map");

test("Map and modes: once a pending new map goes in, the page still open offers to move the modes' spots, and writes them only when asked (website#503)", async () => {
  const { fetch, view } = await wentIn();
  assert.match(view.textContent, /This sets them all from .*'s labels\./);
  await moveB(view).click();
  for (let i = 0; i < 6; i++) await settle();
  assert.deepEqual(ops(fetch, "set_arena_feature_settings"), [{ name: "duel-pit", id: "foundation.ctf", settings: { BaseA: "Red base", BaseB: "Blue base" } }]);
  assert.match(view.textContent, /Capture the flag now uses Team A's base, Team B's base from the map\.|Capture the flag now uses/);
  assert.equal(view.querySelector(".ab-offer").children.length, 0, "the offer is done with");
});

test("Map and modes: a pending labels-only Put on that goes in offers no move: its map is the arena's (website#503)", async () => {
  const { view } = await wentIn({ labels: true });
  assert.equal(view.querySelector(".ab-offer").children.length, 0);
});

test("Map and modes: the offer, pressed after the map changed on the zone with no focus here, writes nothing, says so and reads it again (website#503)", async () => {
  const { fetch, view, elsewhere } = await wentIn();
  elsewhere();
  const reads = ops(fetch, "get_map").length;
  await moveB(view).click();
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0, "nothing written onto another map");
  assert.equal(ops(fetch, "set_arena_settings").length, 0);
  // said, then the page reads the map again and loads it, saying so in its place
  assert.match(view.textContent, /duel-pit's map has changed since this page read it/);
  assert.ok(ops(fetch, "get_map").length > reads, "the arena's map read again");
  assert.match(view.querySelector(".ab-bmap").textContent, /other\.lvl/, "and the map it plays now loaded");
});

test("Map and modes: the offer pressed while a Put on is sending writes nothing (website#503)", async () => {
  const { fetch, view } = await wentIn();
  const offer = moveB(view);
  // another new map, and its Put on under way: the offer is pressed meanwhile
  await randomB(view).click();
  await settle(); await settle();
  const going = view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await offer.click();
  assert.match(view.textContent, /A Put on to duel-pit is under way: nothing was moved\./);
  await going;
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0, "the move never ran (and the new map is pending)");
});

test("Map and modes: Use it pressed after the map changed on the zone with no focus here sets nothing (website#503)", async () => {
  const { fetch, view, elsewhere } = await wentIn({ labels: true });
  const use = view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Use it: Team A's base");
  assert.ok(use, "North Base isn't the map's Red base: Use it");
  elsewhere();
  await use.click();
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0);
  assert.match(view.textContent, /duel-pit's map has changed since this page read it: nothing was set\. The lines below are read again from the map it plays now\./);
});

test("Map and modes: team spawns the arena's settings hold that aren't the map's have a line, and Use the map's sets them (website#503)", async () => {
  const spawn = (key, value) => ({ section: "Spawn", key, type: { type: "int", min: 0, max: 1023 }, value });
  const { st, fetch, view } = await wentIn({ spawns: [spawn("Team0-X", "1"), spawn("Team0-Y", "1"), spawn("Team0-Radius", "1"), spawn("Team1-X", "1"), spawn("Team1-Y", "1"), spawn("Team1-Radius", "1")] });
  const line = view.querySelector(".ab-spawns");
  assert.equal(line.hidden, false);
  assert.match(line.textContent, /Red spawn and Blue spawn: set in the arena's settings to other spots than the map's/);
  await line.button("Use the map's").click();
  for (let i = 0; i < 6; i++) await settle();
  const [set] = ops(fetch, "set_arena_settings");
  assert.ok(set && set.changes.length === 6, "the six spawn settings");
  assert.ok(set.changes.every((c) => c.section === "Spawn" && c.value !== "1"));
  assert.equal(view.querySelector(".ab-spawns").hidden, true, "they are the map's now");
  assert.match(view.textContent, /Set the Red spawn and Blue spawn in duel-pit's settings from the map\./);
  void st;
});

test("Map and modes: Use the map's spawns writes what its line said, even if the builder shows another map before the zone answers (website#503)", async () => {
  const spawn = (key, value) => ({ section: "Spawn", key, type: { type: "int", min: 0, max: 1023 }, value });
  const six = () => ["Team0-X", "Team0-Y", "Team0-Radius", "Team1-X", "Team1-Y", "Team1-Radius"].map((k) => spawn(k, "1"));
  const { st, fetch, view } = await wentIn({ spawns: six() });
  // the spawns of the map the arena plays, as its line says
  const want = Object.entries(spawnSettings(fromRegions(Elvl.regions(Lvl.parse(new Uint8Array(Buffer.from(st.map.data, "base64"))).prefix))))
    .map(([k, value]) => ({ section: k.split(":")[0], key: k.split(":")[1], value }));
  assert.equal(want.length, 6);
  // pressed, and while the zone's answer is held a Random map draft goes on show
  st.hold = 1;
  const click = view.querySelector(".ab-spawns").button("Use the map's").click();
  for (let i = 0; i < 4 && !st.gates.length; i++) await settle();
  assert.equal(st.gates.length, 1, "the check's read is held");
  await randomB(view).click();
  await settle(); await settle();
  st.gates.shift()();
  await click;
  for (let i = 0; i < 6; i++) await settle();
  const [set] = ops(fetch, "set_arena_settings");
  assert.deepEqual(set && set.changes, want, "the spawns of the map the check was for, not the draft's");
});

test("Map and modes: Use the map's spawns, pressed after the map changed elsewhere, sets nothing (website#503)", async () => {
  const spawn = (key, value) => ({ section: "Spawn", key, type: { type: "int", min: 0, max: 1023 }, value });
  const { fetch, view, elsewhere } = await wentIn({ spawns: [spawn("Team0-X", "1"), spawn("Team0-Y", "1"), spawn("Team0-Radius", "1")] });
  elsewhere();
  await view.querySelector(".ab-spawns").button("Use the map's").click();
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(ops(fetch, "set_arena_settings").length, 0);
  assert.match(view.textContent, /duel-pit's map has changed since this page read it: nothing was set\./);
});

test("Map and modes: Use it reads the arena first, and a spot set meanwhile keeps its value", async () => {
  const st = { features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: {} }] };
  const fetch = placeSite({
    map: { name: "duel-pit.lvl", data: labelledB64([RED_BASE]) },
    scriptOp: (op, a) => (op === "arena_content" ? { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 8, sha256: shaB64(labelledB64([RED_BASE])) }, pending_map: null, files: [], pack: null, features: st.features } } : undefined),
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await settle();
  const use = view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Use it: Team A's base");
  assert.ok(use);
  st.features = [{ ...st.features[0], settings: { BaseA: "North Base" } }];
  await use.click();
  await settle(); await settle();
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0);
  assert.match(view.textContent, /Team A's base was set in Capture the flag's settings meanwhile: it keeps that\./);
});

test("Map and modes: over a draft, Use it isn't offered (the checklists read the draft, not the arena's map)", async () => {
  const fetch = placeSite({ map: { name: "duel-pit.lvl", data: labelledB64([RED_BASE]) } });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await settle();
  const useA = () => view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Use it: Team A's base");
  assert.ok(useA());
  await placeIt(view, "Team B's base").click();
  await settle();
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await canvas.fire("click", { clientX: 450, clientY: 300 });
  await settle();
  assert.equal(useA(), undefined, "a draft is not the arena's map");
});

test("Map and modes: a map loaded from elsewhere refreshes Download, and the next Put on keeps its file name", async () => {
  const st = { map: { name: "duel-pit.lvl", data: classicMapB64() }, pending: null };
  const win = { listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, removeEventListener() {} };
  const fetch = changingSite(st);
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch, { window: win });
  const view = root.querySelector("#ma-arena");
  const dl = view.all().find((e) => e.tagName === "A" && e.textContent === "Download the map of duel-pit");
  const before = dl.href;
  st.map = { name: "other.lvl", data: mapB64([10 | (10 << 12) | (1 << 24)]) };
  for (const f of win.listeners.focus || []) f();
  await settle(); await settle();
  assert.match(view.textContent, /other\.lvl · the map with its labels/);
  assert.notEqual(dl.href, before, "Download has the map loaded");
  await placeBaseA(view);
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle();
  assert.equal(ops(fetch, "set_arena_map")[0].file, "other.lvl", "the file the arena plays, not the one first read");
});

test("Map and modes: Keep my changes for now isn't asked again on focus until the map changes again", async () => {
  const st = { map: { name: "duel-pit.lvl", data: classicMapB64() }, pending: null };
  const win = { listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, removeEventListener() {} };
  const fetch = changingSite(st);
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch, { window: win });
  const view = root.querySelector("#ma-arena");
  await placeBaseA(view);
  const focus = async () => { for (const f of win.listeners.focus || []) f(); await settle(); await settle(); };
  st.map = { name: "other.lvl", data: mapB64([10 | (10 << 12) | (1 << 24)]) };
  await focus();
  const box = view.querySelector(".ab-reload");
  assert.match(box.textContent, /Load it/);
  await box.button("Keep my changes for now").click();
  await focus();
  assert.equal(box.textContent, "", "not asked again for the same map");
  st.map = { name: "third.lvl", data: mapB64([20 | (20 << 12) | (1 << 24)]) };
  await focus();
  assert.match(box.textContent, /Load it/, "asked again once it changes");
  await box.button("Keep my changes for now").click();
  // Put on still refuses, and asks
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle();
  assert.equal(ops(fetch, "set_arena_map").length, 0);
  assert.match(box.textContent, /Load it/);
});

/* ------------------------------------------- the pending poll and Put on, polish (website#502, round 3) */

test("Map and modes: while this page's own map is pending, a second Put on waits, in words; the checks go on (website#503)", async () => {
  const st = { map: { name: "duel-pit.lvl", data: classicMapB64() }, pending: null };
  let gate = null, puts = 0;
  const base = changingSite(st);
  const slow = async (path, init = {}) => {
    const b = init.body && typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    if (b && b.op === "set_arena_map") {
      base.calls.push({ key: `${init.method} ${path}`, body: b });
      if (++puts === 2) await new Promise((r) => { gate = r; });
      st.pending = { name: b.args.file, size: b.args.size, sha256: b.args.sha256 };
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ok: { pending: true, map: { name: b.args.file } } }) };
    }
    return base(path, init);
  };
  slow.calls = base.calls; slow.uploads = base.uploads;
  const timers = [];
  const win = { setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, addEventListener() {}, removeEventListener() {} };
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, slow, { window: win });
  const view = root.querySelector("#ma-arena");
  const ticks = () => timers.filter((t) => t.ms === 60000);
  // a first Put on: pending, this page's own; a check is due
  await placeBaseA(view);
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle();
  assert.equal(ticks().length, 1);
  // more changes here: Put on waits for the pending map, and says why (a second set_arena_map
  // would replace it unseen)
  await placeIt(view, "Team B's base").click();
  await settle();
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await canvas.fire("click", { clientX: 450, clientY: 300 });
  await settle();
  const put = view.querySelector(".ab-draft").button("Put on duel-pit");
  assert.equal(put.disabled, true);
  assert.match(view.querySelector(".ab-wait").textContent, /is waiting to go on duel-pit once it's empty\. Put on waits until it's in; Discard drops the changes made here since\./);
  await put.click();
  await settle();
  assert.equal(puts, 1, "no second set_arena_map");
  assert.equal(gate, null);
  const reads = ops(slow, "arena_content").length;
  await ticks()[0].fn();
  await settle();
  assert.ok(ops(slow, "arena_content").length > reads, "the check reads");
  assert.equal(ticks().length, 2, "and the next is scheduled");
  // the map goes in: Put on is free again
  st.map = { name: st.pending.name, data: Buffer.from(slow.uploads.at(-1)).toString("base64") };
  st.pending = null;
  await ticks().at(-1).fn();
  await settle(); await settle();
  assert.equal(view.querySelector(".ab-draft").button("Put on duel-pit").disabled, false);
  assert.equal(view.querySelector(".ab-wait").hidden, true);
});

test("Map and modes: a focus during the settings writes after Put on doesn't ask to load this page's own map", async () => {
  const st = { map: { name: "duel-pit.lvl", data: classicMapB64() }, pending: null };
  let gate = null, release = null;
  const site = placeSite({
    scriptOp: (op, a) => {
      if (op === "get_map") return { ok: { arena: a.arena, map: st.map } };
      if (op === "set_arena_map") { st.map = { name: a.file, data: Buffer.from(site.uploads.at(-1)).toString("base64") }; return { ok: { pending: false, map: { name: a.file } } }; }
      return undefined;
    },
  });
  const slow = async (path, init = {}) => {
    const b = init.body && typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    if (b && b.op === "set_arena_feature_settings" && !release) { gate = new Promise((r) => { release = r; }); await gate; }
    return site(path, init);
  };
  slow.calls = site.calls; slow.uploads = site.uploads;
  const win = { listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, removeEventListener() {} };
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, slow, { window: win });
  const view = root.querySelector("#ma-arena");
  await placeBaseA(view);
  void view.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 30 && !release; i++) await settle();
  assert.ok(release, "the settings write under way");
  for (const f of win.listeners.focus || []) f();
  await settle(); await settle();
  release();
  await settle(); await settle(); await settle();
  assert.equal(view.querySelector(".ab-reload").children.length, 0, "not asked to load its own map");
  assert.doesNotMatch(view.textContent, /has changed since this page read it/);
});

test("Map and modes: a new Put on clears what an earlier Use it said", async () => {
  const fetch = placeSite({ map: { name: "duel-pit.lvl", data: labelledB64([RED_BASE]) } });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await settle();
  await view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Use it: Team A's base").click();
  await settle(); await settle();
  assert.match(view.textContent, /Capture the flag now uses Team A's base from the map\./);
  await placeIt(view, "Team B's base").click();
  await settle();
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await canvas.fire("click", { clientX: 450, clientY: 300 });
  await settle();
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle();
  assert.equal(view.textContent.split("Capture the flag now uses Team A's base from the map.").length, 1, "the old message is gone");
});

/* ------------------------------------------- the pending poll's chain never breaks (website#502 follow-ups, in #477) */

/** A zone with a map pending from this page's own Put on, whose replies can be held (`hold.content`
    holds the next arena_content, `hold.put` the next set_arena_map) or refused (`st.fail`); timers
    run by hand. */
async function pendingPage({ random = false } = {}) {
  const st = { map: { name: "duel-pit.lvl", data: classicMapB64() }, pending: null, fail: false };
  const hold = { content: false, put: false }, gates = {};
  const base = changingSite(st);
  const reply = (ok) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => ok });
  const site = async (path, init = {}) => {
    const b = init.body && typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    if (b && st.fail && (b.op === "arena_content" || b.op === "get_map")) {
      base.calls.push({ key: `${init.method} ${path}`, body: b });
      return { ok: false, status: 502, headers: { get: () => null }, json: async () => ({ error: { code: "zone_unreachable", message: "The zone didn't answer." } }) };
    }
    if (b && b.op === "arena_content" && hold.content) {
      hold.content = false;
      await new Promise((r) => { gates.content = r; });
      return base(path, init);
    }
    if (b && b.op === "set_arena_map") {
      base.calls.push({ key: `${init.method} ${path}`, body: b });
      if (hold.put) { hold.put = false; await new Promise((r) => { gates.put = r; }); }
      st.pending = { name: b.args.file, size: b.args.size, sha256: b.args.sha256 };
      return reply({ ok: { pending: true, map: { name: b.args.file } } });
    }
    return base(path, init);
  };
  site.calls = base.calls; site.uploads = base.uploads;
  const timers = [];
  const win = { setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, addEventListener() {}, removeEventListener() {} };
  const { root, doc } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, site, { window: win });
  const view = root.querySelector("#ma-arena");
  if (random) { await randomB(view).click(); await settle(); await settle(); }
  else await placeBaseA(view);
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle();
  return { st, hold, gates, site, view, doc, ticks: () => timers.filter((t) => t.ms === 60000) };
}

test("Map and modes: a check whose read is answered with another pending map still schedules the next one", async () => {
  const { st, hold, gates, view, doc, ticks } = await pendingPage();
  assert.equal(ticks().length, 1);
  hold.content = true;
  const tick = ticks()[0].fn();
  await settle();
  assert.ok(gates.content, "the check's arena_content under way");
  void view;
  // the check's answer comes back with another pending map: the page reads the arena again (a
  // resync) and the chain goes on
  st.pending = { name: "other.lvl", size: 4, sha256: "ab".repeat(32) };
  // any other check due meanwhile finds the page hidden, so this one is all that keeps the chain
  doc.hidden = true;
  await ticks().at(-1).fn();
  doc.hidden = false;
  const n = ticks().length;
  gates.content();
  await tick;
  await settle();
  assert.equal(ticks().length, n + 1, "the next check is scheduled");
});

test("Map and modes: a hidden page stops the checks; seen again while still pending, they start again", async () => {
  const { site, doc, ticks } = await pendingPage();
  doc.hidden = true;
  const reads = ops(site, "arena_content").length;
  await ticks()[0].fn();
  await settle();
  assert.equal(ops(site, "arena_content").length, reads, "nothing read while hidden");
  assert.equal(ticks().length, 1, "and no next check");
  doc.hidden = false;
  await doc.fire("visibilitychange", {});
  await settle(); await settle();
  assert.equal(ticks().length, 2, "the checks start again");
});

test("Map and modes: when the read on coming back fails, the checks still go on", async () => {
  const { st, doc, ticks } = await pendingPage();
  doc.hidden = true;
  await ticks()[0].fn();
  await settle();
  assert.equal(ticks().length, 1);
  st.fail = true;
  doc.hidden = false;
  await doc.fire("visibilitychange", {});
  await settle(); await settle();
  assert.equal(ticks().length, 2, "rescheduled after the failed read");
});

/* ------------------------------------------- Random map for the arena's modes (website#477) */

const ESCORT_ENTRY = {
  id: "foundation.escort", version: "0.4.0", name: "Escort", summary: "Escort a beacon along a route.",
  settings: [{ key: "Route", type: "path", label: "Route", min: 2, max: 8 }, { key: "Checkpoints", type: "stops", label: "Checkpoints", path: "Route", max: 4 },
    { key: "AttackerSpawns", type: "staged_regions", label: "Attacker spawns" }, { key: "DefenderSpawns", type: "staged_regions", label: "Defender spawns" }],
  owner: { settings: { Route: {}, Checkpoints: {}, AttackerSpawns: {}, DefenderSpawns: {} } }, pack_settings: {}, versions: {},
};
const randomB = (view) => view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Random map for duel-pit's game modes");

test("Map and modes: Random map makes a map for the arena's modes as a draft, with every spot placed, and Put on sends it", async () => {
  const st = { features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: {} }, { id: "foundation.duel", version: "0.1.0", name: "Duel", state: "running", settings: {} }] };
  const fetch = placeSite({
    catalogue: [CTF_ENTRY, DUEL_ENTRY], ownerList: ["foundation.ctf", "foundation.duel"],
    scriptOp: (op, a) => (op === "arena_content" ? { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 8, sha256: "aa" }, pending_map: null, files: [], pack: null, features: st.features } } : undefined),
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  assert.ok(placeIt(view, "Team A's base"), "spots to place on the arena's map");
  const make = randomB(view);
  assert.ok(make, "Random map beside the map editor's link");
  assert.equal(make.textContent, "Random map for its modes");
  const reads = ops(fetch, "arena_content").length;
  await make.click();
  await settle(); await settle();
  assert.ok(ops(fetch, "arena_content").length > reads, "the arena's modes read now");
  assert.match(view.textContent, /Random map · a new map, not on duel-pit yet/);
  assert.match(view.textContent, /A random map for Capture the flag and Duel, with their spots placed\. Put it on duel-pit, make another, or Discard it\./);
  assert.match(view.textContent, /Made a map for Capture the flag and Duel: it is on the map above, as a draft\./);
  for (const label of ["Team A's base", "Team B's base", "First spawn", "Second spawn"]) assert.equal(placeIt(view, label), undefined, `${label} is placed`);
  assert.match(view.textContent, /Team A's base: Red base, on the map/);
  assert.equal(ops(fetch, "set_arena_map").length, 0, "nothing sent before Put on");
  const dl = view.all().find((e) => e.tagName === "A" && e.download === "duel-pit.lvl");
  assert.equal(dl.textContent, "Download the map of duel-pit", "the download says it is the arena's map, not the draft");
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  await settle(); await settle(); await settle();
  assert.equal(ops(fetch, "set_arena_map").length, 1);
  const sentBytes = fetch.uploads[0];
  const { prefix } = Lvl.parse(sentBytes);
  const kinds = fromRegions(Elvl.regions(prefix)).map((l) => l.kind);
  assert.ok(kinds.includes("base") && kinds.includes("spawn") && kinds.includes("flagspot"), "the map went with its labels");
});

test("Map and modes: Random map names a mode no map can serve with the others, and leaves it to Place it", async () => {
  const st = { features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: {} }, { id: "foundation.escort", version: "0.4.0", name: "Escort", state: "running", settings: {} }] };
  const fetch = placeSite({
    catalogue: [CTF_ENTRY, ESCORT_ENTRY], ownerList: ["foundation.ctf", "foundation.escort"],
    scriptOp: (op, a) => (op === "arena_content" ? { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 8, sha256: "aa" }, pending_map: null, files: [], pack: null, features: st.features } } : undefined),
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await randomB(view).click();
  await settle(); await settle();
  assert.match(view.textContent, /No random map has spots for every mode here: this is a capture-the-flag map\. Escort needs an escort route with its stages: place that with Place it\./);
  assert.ok(placeIt(view, "Route"), "Escort's route is left to Place it");
  assert.equal(placeIt(view, "Team A's base"), undefined, "Capture the flag's bases are placed");
});

test("Map and modes: Random map over changes on the page says the map asks first, and draws nothing yet", async () => {
  const st = { features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: {} }, { id: "foundation.duel", version: "0.1.0", name: "Duel", state: "running", settings: {} }] };
  const fetch = placeSite({
    catalogue: [CTF_ENTRY, DUEL_ENTRY], ownerList: ["foundation.ctf", "foundation.duel"],
    scriptOp: (op, a) => (op === "arena_content" ? { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 8, sha256: "aa" }, pending_map: null, files: [], pack: null, features: st.features } } : undefined),
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await placeBaseA(view);
  await randomB(view).click();
  await settle(); await settle();
  assert.match(view.textContent, /Made a map for Capture the flag and Duel\. The map above asks first, as this page has changes of its own\./);
  assert.match(view.textContent, /A new map here replaces the changes on this page, which aren't on duel-pit\./);
  assert.doesNotMatch(view.textContent, /Random map · a new map/);
});

test("Map and modes: Random map isn't offered where there is no builder to draw it on", async () => {
  const fetch = placeSite();
  const { root } = await open(`#zone=${ZID}&arena=race&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  assert.equal(view.all().find((e) => e.getAttribute && /^Random map for/.test(e.getAttribute("aria-label") || "")), undefined, "a co-mod: no builder, no Random map");
});

test("Map and modes: Put on of a random map replaces the modes' spots the arena held (the old map's) with the new map's", async () => {
  const st = { features: [
    { id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: { BaseA: "North Base", BaseB: "South Base" } },
    { id: "foundation.duel", version: "0.1.0", name: "Duel", state: "running", settings: { SpawnA: "Old A", SpawnB: "Old B" } }] };
  const fetch = placeSite({
    catalogue: [CTF_ENTRY, DUEL_ENTRY], ownerList: ["foundation.ctf", "foundation.duel"],
    scriptOp: (op, a) => {
      if (op === "arena_content") return { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 8, sha256: "aa" }, pending_map: null, files: [], pack: null, features: st.features } };
      if (op === "set_arena_map") return { ok: { pending: false, map: { name: a.file } } };
      return undefined;
    },
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await randomB(view).click();
  await settle(); await settle();
  assert.match(view.textContent, /Put on also moves the game modes' spots to this map's\./, "said before Put on");
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 6; i++) await settle();
  const writes = ops(fetch, "set_arena_feature_settings");
  const ctf = writes.find((w) => w.id === "foundation.ctf"), duel = writes.find((w) => w.id === "foundation.duel");
  assert.deepEqual(ctf && ctf.settings, { BaseA: "Red base", BaseB: "Blue base" }, "the bases moved to the new map's");
  assert.ok(duel && duel.settings.SpawnA && duel.settings.SpawnA !== "Old A" && duel.settings.SpawnB !== "Old B", "the duel spawns too");
});

test("Map and modes: a Put on of labels on the same map keeps the spots the arena holds", async () => {
  const st = { features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: { BaseA: "North Base" } }] };
  const fetch = placeSite({
    scriptOp: (op, a) => {
      if (op === "arena_content") return { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 8, sha256: "aa" }, pending_map: null, files: [], pack: null, features: st.features } };
      if (op === "set_arena_map") return { ok: { pending: false, map: { name: a.file } } };
      return undefined;
    },
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await placeIt(view, "Team B's base").click();
  await settle();
  await canvas.fire("click", { clientX: 450, clientY: 300 });
  await settle();
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 6; i++) await settle();
  const writes = ops(fetch, "set_arena_feature_settings");
  assert.ok(writes.length >= 1);
  for (const w of writes) assert.ok(!("BaseA" in w.settings), "Team A's base stays the owner's");
});

// website#503: a random map put on while the arena is busy, with modes whose spots the arena holds
function busyArena(held = { ctf: { BaseA: "North Base", BaseB: "South Base" }, duel: { SpawnA: "Old A", SpawnB: "Old B" } }) {
  const st = { map: { name: "duel-pit.lvl", data: classicMapB64() }, pending: null, busy: true, features: [
    { id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: { ...held.ctf } },
    { id: "foundation.duel", version: "0.1.0", name: "Duel", state: "running", settings: { ...held.duel } }] };
  const sentMaps = [];
  const fetch = placeSite({
    catalogue: [CTF_ENTRY, DUEL_ENTRY], ownerList: ["foundation.ctf", "foundation.duel"],
    scriptOp: (op, a) => {
      if (op === "get_map") return { ok: { arena: a.arena, map: st.map } };
      if (op === "arena_content") return { ok: { arena: a.name, settings: [], map: { name: st.map.name, size: 8, sha256: shaB64(st.map.data) }, pending_map: st.pending, files: [], pack: null, features: st.features } };
      if (op === "set_arena_map") {
        const data = Buffer.from(fetch.uploads.at(-1)).toString("base64");
        sentMaps.push({ file: a.file, data });
        if (st.busy) { st.pending = { name: a.file, size: a.size, sha256: a.sha256, data }; return { ok: { pending: true, map: { name: a.file } } }; }
        st.map = { name: a.file, data };
        return { ok: { pending: false, map: { name: a.file } } };
      }
      return undefined;
    },
  });
  // the arena empties: the pending map goes in
  const empties = () => { st.map = { name: st.pending.name, data: st.pending.data }; st.pending = null; st.busy = false; };
  return { st, fetch, sentMaps, empties };
}
const lineOf = (view, label) => view.all().find((e) => e.tagName === "LI" && e.textContent.includes(label));

test("Map and modes: a reload after a pending random map went in says each held spot isn't on this map, with Use it (website#503)", async () => {
  const { st, fetch, sentMaps, empties } = busyArena();
  const one = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const v1 = one.root.querySelector("#ma-arena");
  await randomB(v1).click();
  await settle(); await settle();
  await v1.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(sentMaps.length, 1);
  assert.ok(st.pending, "pending: the arena is busy");
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0, "nothing written for a pending map");
  // another random map meanwhile: Put on waits for the pending one, in words
  await randomB(v1).click();
  await settle(); await settle();
  const put = v1.querySelector(".ab-draft").button("Put on duel-pit");
  assert.equal(put.disabled, true);
  assert.match(v1.querySelector(".ab-wait").textContent, /is waiting to go on duel-pit once it's empty\. Put on waits until it's in/);
  await put.click();
  await settle();
  assert.equal(sentMaps.length, 1, "no second set_arena_map");
  // the page closes; the arena empties; the owner comes back
  empties();
  const two = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = two.root.querySelector("#ma-arena");
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0, "never written on load");
  for (const label of ["Team A's base", "Team B's base", "First spawn", "Second spawn"]) {
    const li = lineOf(view, `${label}: set in this arena's settings to`);
    assert.ok(li, `${label}: said not to be this map's`);
    assert.match(li.textContent, /a region this map doesn't have|another spot than the map's|a spot in rock on this map/);
    assert.ok(li.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === `Use it: ${label}`), `${label}: Use it`);
  }
  // Use it replaces the old map's spot with this one's
  await view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Use it: Team A's base").click();
  for (let i = 0; i < 4; i++) await settle();
  assert.deepEqual(ops(fetch, "set_arena_feature_settings"), [{ name: "duel-pit", id: "foundation.ctf", settings: { BaseA: "Red base" } }]);
});

test("Map and modes: Use it on a held spot changed meanwhile keeps the new value (website#503)", async () => {
  const { st, fetch, sentMaps, empties } = busyArena();
  const one = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const v1 = one.root.querySelector("#ma-arena");
  await randomB(v1).click();
  await settle(); await settle();
  await v1.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(sentMaps.length, 1);
  empties();
  const two = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = two.root.querySelector("#ma-arena");
  for (let i = 0; i < 4; i++) await settle();
  st.features[0] = { ...st.features[0], settings: { ...st.features[0].settings, BaseA: "Somewhere else" } };
  await view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Use it: Team A's base").click();
  for (let i = 0; i < 4; i++) await settle();
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0);
  assert.match(view.textContent, /Team A's base was set in Capture the flag's settings meanwhile: it keeps that\./);
});

test("Map and modes: map A pending, gone in, then map B put on at once: only B's spots are written, once (website#503)", async () => {
  const { st, fetch, sentMaps, empties } = busyArena();
  const win = { listeners: {}, addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }, removeEventListener() {} };
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch, { window: win });
  const view = root.querySelector("#ma-arena");
  await randomB(view).click();
  await settle(); await settle();
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(sentMaps.length, 1);
  empties();
  for (const f of win.listeners.focus || []) f();
  for (let i = 0; i < 4; i++) await settle();
  assert.ok(view.querySelector(".ab-offer").button("Move the modes' spots to the new map"), "A's spots offered, not written");
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0);
  // map B, put on at once (the arena is empty now)
  await randomB(view).click();
  await settle(); await settle();
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(sentMaps.length, 2);
  assert.equal(st.pending, null);
  const writes = ops(fetch, "set_arena_feature_settings");
  assert.deepEqual(writes.map((w) => w.id).sort(), ["foundation.ctf", "foundation.duel"], "one write per mode: B's");
  assert.equal(view.querySelector(".ab-offer").children.length, 0, "A's offer is gone");
  // what was written is B's: its labels' spots
  const { Lvl } = await import("../../static/map/lvl.js");
  void Lvl;
  const duel = writes.find((w) => w.id === "foundation.duel");
  assert.ok(duel.settings.SpawnA && duel.settings.SpawnA !== "Old A");
});

test("Map and modes: Put on waits while Use it's settings write runs, then is free again (website#503)", async () => {
  const st = { features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: { BaseA: "North Base" } }] };
  let gate = null;
  const fetch = placeSite({
    map: { name: "duel-pit.lvl", data: labelledB64([RED_BASE]) },
    scriptOp: (op, a) => {
      if (op === "arena_content") return { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 8, sha256: shaB64(labelledB64([RED_BASE])) }, pending_map: null, files: [], pack: null, features: st.features } };
      if (op === "set_arena_feature_settings") return new Promise((r) => { gate = () => r({ ok: { settings: a.settings } }); });
      return undefined;
    },
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await settle();
  const li = lineOf(view, "Team A's base: set in this arena's settings to ");
  assert.ok(li, "North Base isn't the map's Red base");
  const use = li.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Use it: Team A's base");
  void use.click();
  for (let i = 0; i < 20 && !gate; i++) await settle();
  assert.ok(gate, "the write under way");
  // a change on the map meanwhile: Put on waits for the write
  await placeIt(view, "Team B's base").click();
  await settle();
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await canvas.fire("click", { clientX: 450, clientY: 300 });
  await settle();
  const put = () => view.querySelector(".ab-draft").button("Put on duel-pit");
  assert.equal(put().disabled, true);
  assert.match(view.querySelector(".ab-wait").textContent, /Saving the game modes' spots on duel-pit… Put on waits for it\./);
  gate();
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(put().disabled, false);
});

test("Map and modes: a held spot the map has no region for is said, though no label names one (website#503)", async () => {
  const st = { features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: { BaseA: "Nowhere" } }] };
  const fetch = placeSite({
    map: { name: "duel-pit.lvl", data: labelledB64([]) },
    scriptOp: (op, a) => (op === "arena_content" ? { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 8, sha256: "aa" }, pending_map: null, files: [], pack: null, features: st.features } } : undefined),
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await settle();
  assert.ok(lineOf(view, "Team A's base: set in this arena's settings to a region this map doesn't have"));
});

test("Map and modes: this page's map pending, then another map pending in its place: Put on says that one holds it, not ours (website#503)", async () => {
  const { st, view, ticks } = await pendingPage();
  await placeIt(view, "Team B's base").click();
  await settle();
  const canvas = view.querySelector(".ab-map");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 600 });
  await canvas.fire("click", { clientX: 450, clientY: 300 });
  await settle();
  assert.equal(view.querySelector(".ab-wait").hidden, false, "ours: Put on waits for it");
  st.pending = { name: "other.lvl", size: 4, sha256: "ab".repeat(32) };
  await ticks().at(-1).fn();
  await settle(); await settle();
  assert.equal(view.querySelector(".ab-wait").textContent, "", "no longer ours to wait for");
  assert.match(view.textContent, /other\.lvl is waiting to go on duel-pit once it's empty, put on from elsewhere\./);
});

test("Map and modes: over a random draft, a held region the draft labels (Blue base) is that map's, not missing (website#503)", async () => {
  const st = { features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: { BaseA: "North Base", BaseB: "Blue base" } }] };
  const fetch = placeSite({
    catalogue: [CTF_ENTRY], ownerList: ["foundation.ctf"],
    scriptOp: (op, a) => (op === "arena_content" ? { ok: { arena: a.name, settings: [], map: { name: "duel-pit.lvl", size: 8, sha256: "aa" }, pending_map: null, files: [], pack: null, features: st.features } } : undefined),
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await randomB(view).click();
  await settle(); await settle();
  assert.ok(lineOf(view, "Team A's base: set in this arena's settings to a region this map doesn't have"), "North Base: no such region on the draft");
  const b = view.all().find((e) => e.tagName === "LI" && e.textContent.includes("Team B's base:"));
  assert.match(b.textContent, /Team B's base: set in this arena's settings(?! to)/, "Blue base: the draft's own");
});

test("Map and modes: a check answered while the page's own move is writing reads nothing more; the chain goes on (website#503)", async () => {
  const { st, hold, gates, site, view, doc, ticks } = await pendingPage({ random: true });
  assert.equal(ticks().length, 1);
  // a check comes due; its read is held
  hold.content = true;
  const tick = ticks()[0].fn();
  await settle();
  const tickRead = gates.content;
  assert.ok(tickRead, "the check's arena_content under way");
  // meanwhile the map goes in, and the page hears of it (back into view): the move is offered
  st.map = { name: st.pending.name, data: Buffer.from(site.uploads.at(-1)).toString("base64") };
  st.pending = null;
  await doc.fire("visibilitychange", {});
  for (let i = 0; i < 4; i++) await settle();
  const move = view.querySelector(".ab-offer").button("Move the modes' spots to the new map");
  assert.ok(move);
  // the move starts (its own read held): the page is writing
  hold.content = true;
  gates.content = null;
  const moving = move.click();
  for (let i = 0; i < 10 && !gates.content; i++) await settle();
  assert.ok(gates.content, "the move's check of the arena under way");
  // the check's answer: no map pending now; the page is writing, so it reads nothing more
  const maps = ops(site, "get_map").length;
  tickRead();
  await tick;
  await settle();
  assert.equal(ops(site, "get_map").length, maps, "no read while the move writes");
  gates.content();
  await moving;
  for (let i = 0; i < 6; i++) await settle();
  assert.ok(ops(site, "set_arena_feature_settings").length >= 1, "the move went on");
});

test("Map and modes: Use it and the move, pressed once a map is pending elsewhere (no focus here), set nothing (website#503)", async () => {
  const one = await wentIn({ labels: true });
  const use = one.view.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Use it: Team A's base");
  one.pendingElsewhere();
  await use.click();
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(ops(one.fetch, "set_arena_feature_settings").length, 0);
  assert.match(one.view.textContent, /A map is pending for duel-pit, so its spots aren't this map's for long: nothing was set\./);

  const two = await wentIn();
  two.pendingElsewhere();
  await moveB(two.view).click();
  assert.equal(ops(two.fetch, "set_arena_feature_settings").length, 0);
  for (let i = 0; i < 2; i++) await settle();
  assert.match(two.view.textContent, /A map is pending for duel-pit: nothing was set\./);
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(ops(two.fetch, "set_arena_feature_settings").length, 0);
});

test("Map and modes: a new map put on at once sets the team spawns, and no spawn line is left over (website#503)", async () => {
  const spawn = (key, value) => ({ section: "Spawn", key, type: { type: "int", min: 0, max: 1023 }, value });
  const st = { settings: ["Team0-X", "Team0-Y", "Team0-Radius", "Team1-X", "Team1-Y", "Team1-Radius"].map((k) => spawn(k, "1")),
    features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: {} }] };
  const fetch = placeSite({
    scriptOp: (op, a) => {
      if (op === "arena_content") return { ok: { arena: a.name, settings: st.settings.map((x) => ({ ...x })), map: { name: "duel-pit.lvl", size: 8, sha256: shaB64(classicMapB64()) }, pending_map: null, files: [], pack: null, features: st.features } };
      if (op === "set_arena_map") return { ok: { pending: false, map: { name: a.file } } };
      if (op === "set_arena_settings") { for (const c of a.changes) { const x = st.settings.find((y) => y.section === c.section && y.key === c.key); if (x) x.value = c.value; } return { ok: { changed: a.changes.length } }; }
      return undefined;
    },
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  const view = root.querySelector("#ma-arena");
  await settle();
  assert.equal(view.querySelector(".ab-spawns").hidden, true, "the classic map has no spawn labels: nothing to say");
  await randomB(view).click();
  await settle(); await settle();
  await view.querySelector(".ab-draft").button("Put on duel-pit").click();
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(ops(fetch, "set_arena_settings").length, 1, "the spawns set with the Put on");
  assert.equal(view.querySelector(".ab-spawns").hidden, true, "and they are the map's");
});

/* ------------------------------------------------------- rights by level (website#501) */

const MOD_CAPS = ["arena_settings", "arena_bots", "arena_controls"];
const SMOD_CAPS = [...MOD_CAPS, "arena_upload", "arena_features", "arena_privacy", "arena_comods", "arena_scripts"];
/** Nova's rights: a plain player zone-wide, and in pub (staff, no record) the staff list's `group`
    at `level` with `caps`; duel-pit is theirs (owner), race they co-mod. */
const rightsFor = ({ group = "pubmod", level = "mod", caps = MOD_CAPS, zone = [] } = {}) => ({
  zone: { group: "default", level: "default", capabilities: zone },
  arenas: [
    { arena: "duel-pit", group: "arenaowner", level: "smod", from: "owner", record: "active", capabilities: SMOD_CAPS },
    { arena: "pub", group, level, from: "staff", record: null, capabilities: caps },
    { arena: "race", group: "arenacomod", level: "mod", from: "comod", record: "active", capabilities: MOD_CAPS },
  ],
});
const RIGHTS_OPS = ["zone_info", "list_arenas", "list_bots", "set_bots", "install_arena_feature", "set_arena_feature_settings", "remove_arena_feature", "add_arena_comod", "remove_arena_comod"];
const partOf = (view, key) => view.all().find((e) => e.dataset && e.dataset.part === key);
const viewOf = async (arena, tab, rights) => {
  const fetch = fakeSite({ rights, ops: RIGHTS_OPS });
  const { root } = await open(`#zone=${ZID}&arena=${arena}&tab=${tab}`, fetch);
  return { view: root.querySelector("#ma-arena"), fetch };
};

test("rights: a moderator by the staff list changes settings, bots and controls, and is told what isn't theirs", async () => {
  const rights = rightsFor();
  const settings = await viewOf("pub", "settings", rights);
  assert.ok(settings.view.querySelector("[data-part=settings]"), "the Settings part");
  assert.equal(settings.fetch.calls.filter((c) => c.key === `GET /api/me/zones/${ZID}/rights`).length, 1, "the rights asked once");
  // the bar: their group here, isolated, and its level
  const g = settings.view.querySelector(".ma-rights");
  assert.ok(g, "the group in the bar");
  assert.equal(g.children.find((c) => c.tagName === "BDI")._text, "pubmod");
  assert.match(g.textContent, /\(moderator\)/);

  const look = await viewOf("pub", "look", rights);
  assert.ok(!partOf(look.view, "level files"), "no level files");
  assert.match(look.view.textContent, /Your rights in this arena don't include its level files and pack\./);

  const map = await viewOf("pub", "map", rights);
  assert.ok(!map.view.querySelector("[data-part=map]"), "no map upload");
  assert.match(map.view.textContent, /Your rights in this arena don't include its map\./);
  assert.ok(!map.view.querySelector(".of-add"), "no adding a bundle");

  const bots = await viewOf("pub", "bots", rights);
  assert.deepEqual(ops(bots.fetch, "list_bots").map((a) => a.name), ["pub"], "the bots");

  const ov = await viewOf("pub", "overview", rights);
  assert.ok(ov.view.querySelector("[data-control=restart]"), "a restart");
  assert.ok(ov.view.querySelector("[data-control=privacy]"), "who may enter, shown");
  assert.match(ov.view.querySelector("[data-control=privacy]").textContent, /Your rights in this arena don't include changing who may enter/);
  assert.ok(!ov.view.querySelector(".ma-comods"), "no co-mods to name");
});

test("rights: a super moderator by the staff list has the owner's tools in that arena", async () => {
  const rights = rightsFor({ group: "pubsmod", level: "smod", caps: SMOD_CAPS });
  const look = await viewOf("pub", "look", rights);
  assert.ok(partOf(look.view, "level files"), "level files");
  const map = await viewOf("pub", "map", rights);
  assert.ok(map.view.querySelector("[data-part=map]"), "the map part");
  assert.ok(map.view.querySelector(".of-add"), "adding a bundle");
  const ov = await viewOf("pub", "overview", rights);
  assert.doesNotMatch(ov.view.querySelector("[data-control=privacy]").textContent, /don't include/, "who may enter, changeable");
  assert.match(ov.view.querySelector(".ma-rights").textContent, /\(super moderator\)/);
});

test("rights: staff with no group in an arena are told the settings aren't theirs; zonelink_arenas gives every tool", async () => {
  const none = rightsFor({ caps: [] });
  none.arenas = none.arenas.filter((a) => a.arena !== "pub");
  const s = await viewOf("pub", "settings", none);
  assert.ok(!s.view.querySelector("[data-part=settings]"));
  assert.match(s.view.textContent, /Your rights in this arena don't include its settings\./);
  const bots = await viewOf("pub", "bots", none);
  assert.equal(ops(bots.fetch, "list_bots").length, 0);
  assert.match(bots.view.textContent, /Your rights in this arena don't include its bots\./);

  const all = rightsFor({ caps: [] });
  all.arenas = [];
  all.zone = { group: "sysop", level: "sysop", capabilities: ["zonelink_arenas"] };
  const look = await viewOf("pub", "look", all);
  assert.ok(partOf(look.view, "level files"), "level files, from zonelink_arenas");
});

test("rights: a co-mod as the zone says (mod) gets the co-mod's tools; the owner's own entry keeps the owner's", async () => {
  const rights = rightsFor();
  const crew = await viewOf("race", "crew", rights);
  assert.ok(!crew.view.querySelector(".ma-comods"), "a co-mod names no co-mods");
  const look = await viewOf("race", "look", rights);
  assert.ok(!partOf(look.view, "level files"));
  const own = await viewOf("duel-pit", "crew", rights);
  assert.ok(own.view.querySelector(".ma-comods"), "the owner names co-mods");
  const ownLook = await viewOf("duel-pit", "look", rights);
  assert.ok(partOf(ownLook.view, "level files"));
});

test("rights: a zone without my_rights (null) keeps today's tools, and no group in the bar", async () => {
  const look = await viewOf("pub", "look", null);
  assert.ok(partOf(look.view, "level files"), "staff's level files, as before");
  assert.ok(!look.view.querySelector(".ma-rights"));
  const map = await viewOf("race", "map", null);
  assert.match(map.view.textContent, /Only the arena's owner can change its map/, "a co-mod's note, as before");
});

test("rights: the Bots picker lists only the arenas whose bots the zone says are the player's", async () => {
  const rights = rightsFor();
  rights.arenas = rights.arenas.map((a) => (a.arena === "race" ? { ...a, capabilities: ["arena_settings"] } : a));
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=bots`, fakeSite({ rights, ops: RIGHTS_OPS }));
  const mine = root.querySelector(".bt-mine");
  const names = mine.all().filter((e) => e.tagName === "BUTTON").map((b) => b.textContent);
  assert.deepEqual(names, ["Bots in duel-pit"], "race's bots aren't theirs here");
  const before = await open(`#zone=${ZID}&arena=duel-pit&tab=bots`, fakeSite({ ops: RIGHTS_OPS }));
  assert.deepEqual(before.root.querySelector(".bt-mine").all().filter((e) => e.tagName === "BUTTON").map((b) => b.textContent),
    ["Bots in duel-pit", "Bots in race"], "rights not known: both, as before");
});

test("rights: who may enter is changed with arena_privacy, and the restart needs arena_controls", async () => {
  // privacy without the controls (and without the bundles' arena_features)
  const rights = rightsFor({ group: "doorman", level: "mod", caps: ["arena_settings", "arena_privacy"] });
  const ov = await viewOf("pub", "overview", rights);
  const priv = ov.view.querySelector("[data-control=privacy]");
  assert.ok(priv, "who may enter");
  assert.doesNotMatch(priv.textContent, /don't include/, "changeable here");
  assert.ok(!ov.view.querySelector("[data-control=restart]"), "no restart");
  assert.ok(!ov.view.querySelector("[data-control=messages]"), "no messages");
});

test("rights: a co-mod the zone gives arena_comods names co-mods too", async () => {
  const rights = rightsFor();
  rights.arenas = rights.arenas.map((a) => (a.arena === "race" ? { ...a, capabilities: [...MOD_CAPS, "arena_comods"] } : a));
  const crew = await viewOf("race", "crew", rights);
  assert.ok(crew.view.querySelector(".ma-comods"), "the co-mods part");
});

test("rights: Adopt and Give this arena an owner are for zonelink_arenas holders; a moderator sees neither, and isn't pointed to My zones", async () => {
  const mod = rightsFor();
  const holder = rightsFor();
  holder.zone = { group: "smod", level: "smod", capabilities: ["zonelink_arenas"] };
  for (const [rights, shown, what] of [[mod, false, "a moderator"], [holder, true, "a holder"], [null, true, "a zone without my_rights"]]) {
    const list = await open("", adoptSite({ rights }));
    const row = list.root.querySelector(".ma-staff").querySelectorAll("tr").find((tr) => tr.textContent.includes("npcs"));
    assert.match(row.textContent, /Zone arena/, what);
    assert.equal(row.querySelectorAll("a").some((a) => a.textContent === "Adopt"), shown, `Adopt for ${what}`);
    const ov = await open(`#zone=${ZID}&arena=pub`, adoptSite({ rights }));
    const view = ov.root.querySelector("#ma-arena");
    assert.equal(!!view.querySelector(".ma-adopt"), shown, `Give this arena an owner for ${what}`);
    assert.equal(/Suspending, closing and giving an arena to another player are on/.test(view.textContent), shown, `the pointer to the Staff desk for ${what}`);
  }
});

test("rights: an owner's own arena that isn't open says why its parts are off, not that their rights don't include them", async () => {
  const rights = rightsFor();
  rights.arenas = rights.arenas.map((a) => (a.arena === "duel-pit" ? { ...a, record: "suspended", capabilities: [] } : a));
  const s = await viewOf("duel-pit", "settings", rights);
  assert.match(s.view.textContent, /duel-pit is suspended now, so its settings can't be changed from here\./);
  assert.doesNotMatch(s.view.textContent, /Your rights in this arena/);
  const crew = await viewOf("duel-pit", "crew", rights);
  assert.ok(!crew.view.querySelector(".ma-comods"));
  assert.match(crew.view.textContent, /duel-pit is suspended now, so its co-moderators can't be changed from here\./);
});

test("website#471 arenaRows: with zonelink_arenas zone-wide, every arena the zone lists is staff's, may_edit or not", () => {
  const mine = { arenas: [rec("duel-pit", "nova")] };
  const listed = { arenas: [{ name: "npcs", live: false, players: 0, may_edit: false }, { name: "duel-pit", may_edit: true }, { name: "pub", live: true, players: 4, may_edit: true }] };
  assert.deepEqual(arenaRows(ZID, mine, listed).map((r) => [r.arena, r.role]), [["duel-pit", "owner"], ["pub", "staff"]], "without: only may_edit");
  assert.deepEqual(arenaRows(ZID, mine, listed, { staff: true }).map((r) => [r.arena, r.role]), [["duel-pit", "owner"], ["npcs", "staff"], ["pub", "staff"]],
    "with: the idle configured arena too, its own row keeping its first role");
});

/** The list for a sysop whose rights are `rights` (zone-wide `zone` caps), the zone listing jackpot without may_edit. */
const sysopList = async (zone, rightsAnswer) => {
  const all = rightsFor();
  all.zone = { group: "sysop", level: "sysop", capabilities: zone };
  const fetch = adoptSite({ rights: rightsAnswer === undefined ? all : rightsAnswer });
  const { root } = await open("", fetch);
  for (let i = 0; i < 10; i++) await settle();
  const staff = root.querySelector(".ma-staff");
  const rowOf = (arena) => (staff ? staff.querySelectorAll("tr").find((tr) => tr.querySelector("a")?.textContent === arena) : undefined);
  return { root, fetch, staff, rowOf };
};

test("website#471: the zone's staff with zonelink_arenas see the arenas it lists without may_edit, with Open and Adopt", async () => {
  const { fetch, rowOf } = await sysopList(["zonelink_arenas"]);
  const row = rowOf("jackpot");
  assert.ok(row, "listed among the staff's arenas");
  assert.match(row.textContent, /Zone arena/);
  const links = row.querySelectorAll("a");
  assert.ok(links.some((a) => a.textContent === "Open" && a.href.endsWith(`zone=${ZID}&arena=jackpot`)));
  assert.ok(links.some((a) => a.textContent === "Adopt" && a.href.endsWith("arena=jackpot&adopt=1")), "Adopt, from the same rights");
  assert.equal(fetch.calls.filter((c) => c.key === `GET /api/me/zones/${ZID}/rights`).length, 1, "one rights ask for the staff rows and Adopt");
  assert.ok(rowOf("pub"), "the may_edit ones as before");
});

test("website#471: without zonelink_arenas zone-wide, or with rights the zone doesn't give, the list is as before", async () => {
  for (const [zone, answer, why] of [[["zonelink_zone"], undefined, "another zone-wide cap"], [[], undefined, "no caps"], [["zonelink_arenas"], null, "rights unknown"]]) {
    const { rowOf } = await sysopList(zone, answer);
    assert.equal(rowOf("jackpot"), undefined, why);
    assert.ok(rowOf("pub"), why);
  }
});

/** A sysop with zonelink_arenas whose rights answer waits for `release()`, and the site's fetch. */
const heldSysop = (ops = RIGHTS_OPS) => {
  const all = rightsFor();
  all.zone = { group: "sysop", level: "sysop", capabilities: ["zonelink_arenas"] };
  const held = { release: null };
  const fetch = fakeSite({ ops, rights: () => new Promise((r) => { held.release = () => r({ ok: all }); }) });
  return { fetch, held };
};

test("website#471: the list drawn again while the rights are asked still gets the staff rows, its search kept", async () => {
  const { fetch, held } = heldSysop();
  const { root, loc, ui } = await open(`#zone=${ZID}`, fetch);
  const search = root.querySelector(".ma-search");
  assert.ok(search, "a zone's list has the search");
  // drawn again (all zones, then back) before the zone answers
  loc.hash = ""; ui.route(); await settle();
  loc.hash = `#zone=${ZID}`; ui.route(); await settle();
  const again = root.querySelector(".ma-search");
  await again.type_("jack");
  held.release();
  for (let i = 0; i < 10; i++) await settle();
  assert.equal(root.querySelector(".ma-search"), again, "the search box is the same one");
  assert.equal(again.value, "jack");
  const staff = root.querySelector(".ma-staff");
  assert.ok(staff, "the staff rows are drawn");
  const names = staff.querySelectorAll("tr").map((tr) => tr.querySelector("a")?.textContent).filter(Boolean);
  assert.deepEqual(names, ["jackpot"], "only the match for the search");
});

test("website#471: a reload while the rights are asked adds no rows from the load before", async () => {
  // the first load's ask says zonelink_arenas, but only after a reload whose ask says the player no
  // longer has it: jackpot isn't theirs
  const was = rightsFor();
  was.zone = { group: "sysop", level: "sysop", capabilities: ["zonelink_arenas"] };
  const now = rightsFor();
  let first = null;
  let asked = 0;
  const fetch = fakeSite({ ops: RIGHTS_OPS, rights: () => (++asked === 1 ? new Promise((r) => { first = () => r({ ok: was }); }) : Promise.resolve({ ok: now })) });
  const { root, ui } = await open("", fetch);
  await ui.load();
  for (let i = 0; i < 10; i++) await settle();
  assert.equal(asked, 2, "each load asks");
  first();
  for (let i = 0; i < 10; i++) await settle();
  const names = root.querySelector(".ma-staff").querySelectorAll("tr").map((tr) => tr.querySelector("a")?.textContent);
  assert.ok(names.includes("pub"), "the list is drawn");
  assert.ok(!names.includes("jackpot"), "nothing from the load before");
});

test("website#471: these arenas' map says the site can't read it yet, not that the staff list decides", async () => {
  const all = rightsFor();
  all.zone = { group: "sysop", level: "sysop", capabilities: ["zonelink_arenas"] };
  const base = fakeSite({ rights: all, ops: RIGHTS_OPS });
  const refused = { ok: false, status: 409, headers: { get: () => null }, json: async () => ({ error: { code: "zone_error", message: "", zone_code: "forbidden" } }) };
  const fetch = async (path, init) => {
    const b = init && init.body ? JSON.parse(init.body) : null;
    if (b && b.op === "get_map") { base.calls.push({ key: `${init.method} ${path}`, body: b }); return refused; }
    return base(path, init);
  };
  fetch.calls = base.calls;
  for (const [arena, ours] of [["jackpot", true], ["pub", false]]) {
    const { root } = await open(`#zone=${ZID}&arena=${arena}&tab=map`, fetch);
    for (let i = 0; i < 10; i++) await settle();
    const text = root.querySelector("#ma-arena").textContent;
    assert.equal(/doesn't let the site read this arena's map for its staff yet/.test(text), ours, arena);
    assert.equal(/Its staff list decides who may/.test(text), !ours, arena);
  }
  // a player without zonelink_arenas, who sees jackpot read-only: the zone's usual words
  all.zone = { group: "default", level: "default", capabilities: [] };
  const { root } = await open(`#zone=${ZID}&arena=jackpot&tab=map`, fetch);
  for (let i = 0; i < 10; i++) await settle();
  const text = root.querySelector("#ma-arena").textContent;
  assert.doesNotMatch(text, /for its staff yet/);
  assert.match(text, /Its staff list decides who may/);
});

test("website#471: an arena opened straight away lists the zone's arenas in its switcher", async () => {
  const all = rightsFor();
  all.zone = { group: "sysop", level: "sysop", capabilities: ["zonelink_arenas"] };
  const fetch = fakeSite({ rights: all, ops: RIGHTS_OPS });
  const { root } = await open(`#zone=${ZID}&arena=pub`, fetch);
  for (let i = 0; i < 10; i++) await settle();
  const sw = root.querySelector(".ma-switch");
  assert.ok(sw, "the switcher");
  assert.ok(sw.querySelectorAll("option").some((o) => o.value.includes("arena=jackpot")), "jackpot among the zone arenas");
  assert.equal(fetch.calls.filter((c) => c.key === `GET /api/me/zones/${ZID}/rights`).length, 1, "the page's one rights ask serves the switcher too");
});

test("website#471: a zone whose list has no arena without may_edit isn't asked for rights by the list", async () => {
  const base = fakeSite({ rights: rightsFor(), ops: RIGHTS_OPS });
  const res = (body) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });
  const fetch = async (path, init) => {
    const b = init && init.body ? JSON.parse(init.body) : null;
    if (b && b.op === "list_arenas") return res({ ok: { arenas: [{ name: "pub", live: true, players: 5, may_edit: true, map: null }] } });
    return base(path, init);
  };
  fetch.calls = base.calls;
  const { root } = await open("", fetch);
  for (let i = 0; i < 10; i++) await settle();
  assert.ok(root.querySelector(".ma-staff"), "the list is drawn");
  assert.equal(base.calls.filter((c) => c.key === `GET /api/me/zones/${ZID}/rights`).length, 0);
});

test("website#471: a zone arena opened straight away by zonelink_arenas staff opens as staff's, and as read-only for anyone else", async () => {
  for (const [zone, staff] of [[["zonelink_arenas"], true], [[], false]]) {
    const all = rightsFor();
    all.zone = { group: "sysop", level: "sysop", capabilities: zone };
    const fetch = fakeSite({ rights: all, ops: RIGHTS_OPS });
    const { root } = await open(`#zone=${ZID}&arena=jackpot`, fetch);
    for (let i = 0; i < 10; i++) await settle();
    const view = root.querySelector("#ma-arena");
    assert.equal(/Read only/.test(view.textContent), !staff, staff ? "staff's" : "read only");
    assert.equal(/Staff/.test(view.querySelector(".ma-sub")?.textContent || view.textContent), staff);
  }
});

test("rights: the arena page says it is reading the rights while the zone answers, then draws", async () => {
  let release;
  const rights = () => new Promise((r) => { release = () => r({ ok: rightsFor() }); });
  const fetch = fakeSite({ rights, ops: RIGHTS_OPS });
  const { root } = await open(`#zone=${ZID}&arena=pub&tab=settings`, fetch);
  const view = root.querySelector("#ma-arena");
  assert.match(view.textContent, /Reading your rights in pub…/);
  release();
  for (let i = 0; i < 10; i++) await settle();
  assert.doesNotMatch(view.textContent, /Reading your rights/);
  assert.ok(view.querySelector("[data-part=settings]"));
});

/** duel-pit on Map and modes with the builder, Capture the flag installed, the zone's map `st.map`
    (get_map and arena_content agree on it until a test changes it). */
async function ctfSettings({ rights, map = classicMapB64(), settings = { BaseA: "North Base" } } = {}) {
  const st = { map: { name: "duel-pit.lvl", data: map },
    features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings }] };
  const fetch = placeSite({
    ...(rights !== undefined ? { rights } : {}),
    scriptOp: (op, a) => {
      if (op === "get_map") return { ok: { arena: a.arena, map: st.map } };
      if (op === "arena_content") return { ok: { arena: a.name, settings: [], map: { name: st.map.name, size: 8, sha256: shaB64(st.map.data) }, pending_map: null, files: [], pack: null, features: st.features } };
      return undefined;
    },
  });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  return { st, fetch, view: root.querySelector("#ma-arena") };
}
const inputFor = (node, label) => {
  const l = node.all().find((e) => e.tagName === "LABEL" && e._text === label);
  return l ? node.all().find((e) => e.id === l.getAttribute("for")) : undefined;
};

test("Map and modes: Settings Save after the map changed on the zone with no focus here writes no map-placed value, and reads the map again (website#506)", async () => {
  const { st, fetch, view } = await ctfSettings();
  await view.all().find((e) => e.tagName === "BUTTON" && e.textContent === "Settings of Capture the flag").click();
  await settle();
  const editor = view.querySelector(".of-editor");
  const reads = ops(fetch, "get_map").length;
  st.map = { name: "other.lvl", data: labelledB64([RED_BASE]) };
  await inputFor(editor, "Team A's base").type_("rect:1,1,5,5");
  await inputFor(editor, "Team B's base").type_("rect:10,10,20,20");
  await editor.querySelector("form").fire("submit");
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(ops(fetch, "set_arena_feature_settings").length, 0, "the old map's spot never written");
  assert.match(view.textContent, /duel-pit's map has changed since this form read it, so Team A's base, Team B's base weren't saved\./);
  assert.ok(ops(fetch, "get_map").length > reads, "the map is read again");
  assert.match(editor.textContent, /Regions on this map: Red base/, "and the form draws the map read again");
});

test("rights: zonelink_arenas doesn't give a bundle's install or settings; zonelink_features does (website#501 review)", async () => {
  const staffOnly = rightsFor({ caps: [], zone: ["zonelink_arenas"] });
  const a = await viewOf("pub", "map", staffOnly);
  assert.ok(!partOf(a.view, "features"), "no bundles part");
  assert.match(a.view.textContent, /Your rights in this arena don't include its game modes and bundles\./);
  const both = rightsFor({ caps: [], zone: ["zonelink_arenas", "zonelink_features"] });
  const b = await viewOf("pub", "map", both);
  assert.ok(partOf(b.view, "features"), "the bundles part, from zonelink_features");
  // arena_features without arena_settings: add and remove, but no bundle's settings
  const r = rightsFor();
  r.arenas = r.arenas.map((x) => (x.arena === "duel-pit" ? { ...x, capabilities: ["arena_features"] } : x));
  const useIt = (v) => v.all().find((e) => e.getAttribute && /^Use it/.test(e.getAttribute("aria-label") || ""));
  const all = await ctfSettings({ map: labelledB64([RED_BASE]), settings: {} });
  assert.ok(useIt(all.view), "Use it, where the rights aren't known");
  const { view } = await ctfSettings({ rights: r, map: labelledB64([RED_BASE]), settings: {} });
  assert.equal(view.all().find((e) => e.tagName === "BUTTON" && e.textContent === "Settings of Capture the flag"), undefined);
  assert.match(view.textContent, /Your rights in this arena don't include its bundles' settings\./);
  assert.equal(useIt(view), undefined, "no Use it");
});

/* ------------------------------------------------------------ Timers (website#494, zone-link 0.32.0) */

const TIMER_OPS = ["zone_info", "list_arenas", "get_arena_timers", "set_arena_timers"];
const ROUND = { id: "round", label: "Round", seconds: 600, place: { anchor: "tc", dx: 0, dy: 0 }, look: "clock", colour: "#ffffff", team: null, start: ["set"], stop: [], restart: [], on_end: [] };
/** A zone's timer ops for the page: every arena has Round until one is saved. */
function timerOps() {
  const have = new Map();
  return (op, a) => {
    if (op === "get_arena_timers") return { ok: { arena: a.name, timers: have.get(a.name) || [ROUND] } };
    if (op === "set_arena_timers") { have.set(a.name, a.timers); return { ok: { arena: a.name, timers: a.timers } }; }
    return undefined;
  };
}
const timerSite = ({ writes = ["settings", "timers"], ops = TIMER_OPS, rights } = {}) => fakeSite({ writes, ops, rights, scriptOp: timerOps() });
const timersTab = async (arena = "duel-pit", fetch = timerSite(), opts = {}) => {
  const o = await open(`#zone=${ZID}&arena=${arena}&tab=timers`, fetch, opts);
  return { ...o, view: o.root.querySelector("#ma-arena") };
};

test("Timers: on, the owner's page reads the arena's timers and Save sends them", async () => {
  const { view, fetch } = await timersTab();
  assert.equal(view.querySelector("nav").link("Timers").getAttribute("aria-current"), "page");
  assert.deepEqual(ops(fetch, "get_arena_timers"), [{ name: "duel-pit" }]);
  assert.match(view.textContent, /1 of the 8 timers the zone allows in an arena\./);
  assert.match(view.querySelector(".ma-timers").querySelector("summary").textContent, /^Round · 10 minutes · clock$/);
  await view.button("Save the timers").click();
  await settle();
  assert.deepEqual(ops(fetch, "set_arena_timers"), [{ name: "duel-pit", timers: [ROUND] }]);
  assert.match(view.textContent, /Saved: 1 timer, in place now\./);
});

test("Timers: off, the zone doesn't let owners do this: the timers are read and nothing can be saved", async () => {
  const { view, fetch } = await timersTab("duel-pit", timerSite({ writes: ["settings"] }));
  assert.match(view.textContent, /This zone doesn't let owners do this: its operator has not turned on timer changes from the site/);
  assert.equal(view.button("Save the timers"), null);
  assert.equal(view.button("Add a timer"), null);
  assert.deepEqual(ops(fetch, "get_arena_timers"), [{ name: "duel-pit" }], "still read");
});

test("Timers: a zone older than 0.32.0 says it keeps no timers through the site, and isn't asked", async () => {
  const { view, fetch } = await timersTab("duel-pit", fakeSite());
  assert.match(view.textContent, /This zone doesn't keep arena timers through the site\./);
  assert.equal(ops(fetch, "get_arena_timers").length, 0);
});

test("Timers: a co-mod and staff change them too (arena_settings); rights without it are told they aren't theirs", async () => {
  for (const arena of ["race", "pub"]) {
    const { view } = await timersTab(arena);
    assert.ok(view.button("Save the timers"), arena);
  }
  const mod = await timersTab("pub", timerSite({ rights: rightsFor() }));
  assert.ok(mod.view.button("Save the timers"), "a moderator has arena_settings");
  const none = rightsFor({ caps: ["arena_bots"] });
  const { view, fetch } = await timersTab("pub", timerSite({ rights: none }));
  assert.match(view.textContent, /Your rights in this arena don't include its timers\./);
  assert.equal(ops(fetch, "get_arena_timers").length, 0);
});

test("Timers: leaving with unsaved timers asks first", async () => {
  const asked = [];
  const window = { confirm: (q) => { asked.push(q); return false; } };
  const { view, loc, ui } = await timersTab("duel-pit", timerSite(), { window });
  const name = view.querySelector(".ma-timers").all().find((e) => e.tagName === "INPUT" && e.value === "Round");
  await name.type_("Round two");
  loc.hash = `#zone=${ZID}&arena=duel-pit&tab=settings`;
  ui.route(); await settle();
  assert.equal(asked.length, 1);
  assert.match(asked[0], /The timers/);
  assert.equal(loc.hash, `#zone=${ZID}&arena=duel-pit&tab=timers`);
});

/* ------------------------------------- the builder's parts (website#479) */

test("parts: each part's heading names it and links its owner guide", async () => {
  for (const [k, words] of TABS) {
    const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=${k}`);
    const head = root.querySelector("#ma-arena").querySelector(".ab-head");
    assert.ok(head, k);
    assert.equal(head.querySelector("h2").textContent, words, k);
    assert.equal(head.link("Guide").href, PART_GUIDES[k], k);
    assert.match(PART_GUIDES[k], /^\/docs\/arena-owner(s|-reference)\/#[a-z]+$/, k);
  }
});

test("parts: the arena's messages are on Settings; the Overview keeps who may enter and the restart", async () => {
  const set = await open(`#zone=${ZID}&arena=duel-pit&tab=settings`);
  const sv = set.root.querySelector("#ma-arena");
  assert.ok(sv.querySelector("[data-control=messages]"), "the messages, on Settings");
  assert.ok(!sv.querySelector("[data-control=privacy]"), "not who may enter");
  assert.ok(!sv.querySelector("[data-control=restart]"), "not the restart");
  assert.match(sv.textContent, /The arena's messages/);
  const ov = await open(`#zone=${ZID}&arena=duel-pit`);
  const o = ov.root.querySelector("#ma-arena");
  assert.ok(o.querySelector("[data-control=privacy]"), "who may enter, on the Overview");
  assert.ok(o.querySelector("[data-control=restart]"), "the restart, on the Overview");
  assert.ok(!o.querySelector("[data-control=messages]"), "the messages are on Settings now");
  // a zone that lets owners set no messages: no messages part on Settings
  const none = await open(`#zone=${ZID}&arena=duel-pit&tab=settings`, fakeSite({ controls: ["privacy"] }));
  assert.ok(!none.root.querySelector("#ma-arena").querySelector(".ma-controls"));
});

test("parts: Look links the Foundry's graphics, by what they draw", async () => {
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=look`);
  const view = root.querySelector("#ma-arena");
  assert.equal(view.link("Foundry graphics").href, "/foundry/");
  assert.match(view.querySelector(".ma-foundry").textContent, /Ships, Weapons, Items, Effects, Map art, Screen and HUD/);
});

test("parts: on Crew, staff see the arena's owner and Transfer it; an arena with no owner gets Give", async () => {
  const fetch = adoptSite({ records: ["duel-pit", "race", "pub"] });
  const asked = [];
  const window = { confirm: (q) => { asked.push(q); return true; } };
  const { root } = await open(`#zone=${ZID}&arena=pub&tab=crew`, fetch, { window });
  const view = root.querySelector("#ma-arena");
  const box = view.querySelector(".ma-owner");
  assert.equal(box.querySelector(".ma-owner-line").textContent, "pub is vega's.", "the owner, as arena_status says");
  const form = box.querySelector(".ma-transfer");
  await form.fire("submit");
  await settle();
  assert.match(box.textContent, /Give the player's name\./);
  assert.deepEqual(ops(fetch, "transfer_arena"), [], "nothing sent without a name");
  form.querySelector("input").value = " Rigel ";
  await form.fire("submit");
  await settle();
  assert.deepEqual(ops(fetch, "transfer_arena"), [{ name: "pub", to: "Rigel" }]);
  assert.equal(asked.length, 1, "Transfer asks first");
  assert.match(asked[0], /Give pub to Rigel\? vega stops owning it, its co-moderators are removed .*every owner script of the arena is turned off/);
  assert.match(box.textContent, /pub now belongs to rigel/);
  assert.equal(box.querySelector(".ma-owner-line").textContent, "pub is rigel's.", "the owner line follows the transfer");
  assert.doesNotMatch(box.textContent, /vega's/, "the old owner is gone from the part");
  assert.equal(form.querySelector("input").value, "");

  const noOwner = await open(`#zone=${ZID}&arena=pub&tab=crew`, adoptSite());
  const nv = noOwner.root.querySelector("#ma-arena");
  assert.match(nv.querySelector(".ma-owner").textContent, /comes from the zone's own configuration and has no owner/);
  assert.ok(nv.querySelector(".ma-adopt-form"), "Give this arena an owner");
  assert.equal(nv.querySelector(".ma-transfer"), null);
});

test("parts: Crew's Transfer is for zonelink_arenas holders, and only where the zone has the op", async () => {
  const mod = rightsFor();
  const fetch = adoptSite({ records: ["duel-pit", "race", "pub"], rights: mod });
  const { root } = await open(`#zone=${ZID}&arena=pub&tab=crew`, fetch);
  const view = root.querySelector("#ma-arena");
  assert.equal(view.querySelector(".ma-transfer"), null, "a moderator: no Transfer");
  assert.match(view.textContent, /deciding on arenas is for the zone's staff who look after its arenas/);
  // a zone without transfer_arena
  const base = fakeSite({ ops: ["zone_info", "list_arenas", "arena_status"] });
  const res = (status, body) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => body });
  const f = async (path, init) => {
    const b = init && init.body ? JSON.parse(init.body) : undefined;
    if (b && b.op === "arena_status") return res(200, { ok: { arena: rec(b.args.name, "vega") } });
    return base(path, init);
  };
  f.calls = base.calls;
  const old = await open(`#zone=${ZID}&arena=pub&tab=crew`, f);
  const ov = old.root.querySelector("#ma-arena");
  assert.equal(ov.querySelector(".ma-transfer"), null);
  assert.match(ov.textContent, /doesn't give arenas to another player through the site/);
});

test("parts: Crew's Transfer sends nothing when its question is declined", async () => {
  const fetch = adoptSite({ records: ["duel-pit", "race", "pub"] });
  const window = { confirm: () => false };
  const { root } = await open(`#zone=${ZID}&arena=pub&tab=crew`, fetch, { window });
  const box = root.querySelector("#ma-arena").querySelector(".ma-owner");
  const form = box.querySelector(".ma-transfer");
  form.querySelector("input").value = "rigel";
  await form.fire("submit");
  await settle();
  assert.deepEqual(ops(fetch, "transfer_arena"), []);
  assert.equal(box.querySelector(".ma-owner-line").textContent, "pub is vega's.");
});

test("parts: Crew's Transfer says, in its own words, why the zone refused", async () => {
  const cases = [
    ["wrong_state", "rigel already owns pub, or its record has changed. Reload the page to see."],
    ["unknown_player", "The zone knows no player called rigel. They have to have logged in to the zone."],
  ];
  for (const [code, words] of cases) {
    const fetch = adoptSite({ records: ["duel-pit", "race", "pub"], transferRefuse: code });
    const { root } = await open(`#zone=${ZID}&arena=pub&tab=crew`, fetch, { window: { confirm: () => true } });
    const box = root.querySelector("#ma-arena").querySelector(".ma-owner");
    const form = box.querySelector(".ma-transfer");
    form.querySelector("input").value = "rigel";
    await form.fire("submit");
    await settle();
    assert.deepEqual(ops(fetch, "transfer_arena"), [{ name: "pub", to: "rigel" }], code);
    assert.equal(box.querySelector(".formmsg").textContent, words, code);
    assert.doesNotMatch(box.textContent, /brought up to date/, `${code}: this form refreshes nothing`);
    assert.equal(box.querySelector(".ma-owner-line").textContent, "pub is vega's.", `${code}: the owner is unchanged`);
  }
});

test("parts: Crew follows the record's state: a declined arena gets Give, a requested one neither", async () => {
  const declined = await open(`#zone=${ZID}&arena=pub&tab=crew`, adoptSite({ records: ["duel-pit", "race", "pub"], states: { pub: "declined" } }));
  const dv = declined.root.querySelector("#ma-arena");
  assert.equal(dv.querySelector(".ma-owner-line").textContent, "pub was asked for by vega and declined, so it has no owner.");
  assert.equal(dv.querySelector(".ma-transfer"), null, "transfer_arena refuses a declined record");
  assert.ok(dv.querySelector(".ma-adopt-form"), "Give this arena an owner");
  assert.match(dv.querySelector(".ma-adopt").textContent, /pub was declined and has no owner\. Giving it one replaces the declined request\./);

  const fetch = adoptSite({ records: ["duel-pit", "race", "pub"], states: { pub: "requested" } });
  const requested = await open(`#zone=${ZID}&arena=pub&tab=crew`, fetch);
  const rv = requested.root.querySelector("#ma-arena");
  assert.equal(rv.querySelector(".ma-owner-line").textContent, "vega asked for pub; the zone's staff haven't decided yet.");
  assert.equal(rv.querySelector(".ma-transfer"), null);
  assert.equal(rv.querySelector(".ma-adopt-form"), null);
  assert.match(rv.textContent, /Approving or declining it is on My zones \(Arena requests\)\./);

  const suspended = await open(`#zone=${ZID}&arena=pub&tab=crew`, adoptSite({ records: ["duel-pit", "race", "pub"], states: { pub: "suspended" } }));
  assert.ok(suspended.root.querySelector("#ma-arena").querySelector(".ma-transfer"), "a suspended arena can be transferred");
});

test("parts: on Crew, a public arena is the zone's and has no owner", async () => {
  const fetch = adoptSite({ publicArena: true });
  const { root } = await open(`#zone=${ZID}&arena=0&tab=crew`, fetch);
  const view = root.querySelector("#ma-arena");
  assert.match(view.querySelector(".ma-owner").textContent, /0 is one of the zone's public arenas\. It belongs to the zone and has no owner\./);
  assert.equal(view.querySelector(".ma-transfer"), null);
  assert.equal(view.querySelector(".ma-adopt-form"), null);
  assert.deepEqual(ops(fetch, "arena_status").filter((a) => a.name === "0"), [], "nothing asked about a public arena");
});

test("parts: the arena's messages on Settings have their own space above them", async () => {
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=settings`);
  assert.ok(root.querySelector("#ma-arena").querySelector(".ma-controls-messages"));
  // and the stylesheet gives that part a space above it
  // comments taken out first, so a rule that is commented out doesn't count
  const css = readFileSync(fileURLToPath(new URL("../../static/arena-page.css", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = css.match(/\.ma-controls-messages\s*\{([^}]*)\}/);
  assert.ok(rule, "a rule for .ma-controls-messages");
  const top = rule[1].match(/margin-top:\s*([0-9.]+)(px|rem|em)\b/);
  assert.ok(top && Number(top[1]) > 0, `a top margin above the messages, got: ${rule[1].trim()}`);
});

test("parts: a declined request whose arena was never made gets no Give, since adopt_arena needs the arena", async () => {
  // "ghost" has a declined record but the zone doesn't list it (list_arenas lists the arenas that
  // exist), so staff have no row for it and its Crew is a read-only view
  const fetch = adoptSite({ records: ["duel-pit", "race", "ghost"], states: { ghost: "declined" } });
  const { root } = await open(`#zone=${ZID}&arena=ghost&tab=crew`, fetch);
  const view = root.querySelector("#ma-arena");
  assert.equal(view.querySelector(".ma-adopt-form"), null, "no Give");
  assert.equal(view.querySelector(".ma-transfer"), null, "no Transfer");
  assert.match(view.textContent, /You may look at this arena but not change it\./);
  assert.deepEqual(ops(fetch, "adopt_arena"), []);
  // a declined record whose arena the zone lists ("npcs", which list_arenas has) still gets Give
  const listed = await open(`#zone=${ZID}&arena=npcs&tab=crew`, adoptSite({ records: ["duel-pit", "race", "npcs"], states: { npcs: "declined" } }));
  assert.ok(listed.root.querySelector("#ma-arena").querySelector(".ma-adopt-form"), "Give for a declined arena that exists");
});

test("parts: after a Transfer whose answer has no record, the part names the player it was given to", async () => {
  const fetch = adoptSite({ records: ["duel-pit", "race", "pub"], transferBare: true });
  const { root } = await open(`#zone=${ZID}&arena=pub&tab=crew`, fetch, { window: { confirm: () => true } });
  const box = root.querySelector("#ma-arena").querySelector(".ma-owner");
  const form = box.querySelector(".ma-transfer");
  form.querySelector("input").value = "Rigel";
  await form.fire("submit");
  await settle();
  assert.equal(box.querySelector(".ma-owner-line").textContent, "pub is rigel's.");
  assert.match(box.querySelector(".formmsg").textContent, /pub now belongs to rigel\./);
});

/* ------------------------------------------- staff rows: their edges (website#547) */

const ZID2 = "z8899aabbccddeeff";
const ZONE2 = { ...ZONE, zone_id: ZID2 };
const FAR = ["bay", "cove", "dock", "pier", "reef"]; // the second zone lists these without may_edit
const sysopRights = () => { const r = rightsFor(); r.zone = { group: "sysop", level: "sysop", capabilities: ["zonelink_arenas"] }; return r; };
/** Its answer is held until release(answer); `asks` counts the times it was asked. */
const heldRights = () => {
  const h = { asks: 0, waiting: [] };
  h.answer = () => { h.asks++; return new Promise((r) => h.waiting.push(r)); };
  h.release = (ok) => { for (const r of h.waiting.splice(0)) r({ ok }); };
  return h;
};
/** The test zone (rights `first`), and a second one, Far Zone, whose staff rows are FAR (rights
    `second`). Each rights is an answer, or a function → Promise of one. */
function twoZones({ first, second, onlyOwn = false }) {
  // onlyOwn: in the test zone Nova has duel-pit alone, the one arena it lists
  const base = fakeSite({ ops: RIGHTS_OPS, rights: first, mineRecs: [rec("duel-pit", "nova")] });
  const res = (body) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body });
  const farOp = (b) => {
    switch (b.op) {
      case "zone_info": return { ok: { name: "Far Zone", scopes: ["read", "arenas"], ops: RIGHTS_OPS, arenas: { mode: "auto", per_player: 1, per_day: 5, templates: ["default"], owner_writes: [], owner_controls: [], owner_may: "listed", owner_list: [] } } };
      case "list_my_arenas": return { ok: { arenas: [], helping: [] } };
      case "list_arenas": return { ok: { arenas: FAR.map((name) => ({ name, live: false, players: 0, may_edit: false, map: null })) } };
      default: return { ok: {} };
    }
  };
  const fetch = async (path, init) => {
    const key = `${init.method} ${path}`;
    const b = init && init.body ? JSON.parse(init.body) : undefined;
    if (key === "GET /api/me/zones") { base.calls.push({ key }); return res({ zones: [ZONE, ZONE2] }); }
    if (key === `POST /api/me/zones/${ZID2}/ops`) { base.calls.push({ key, body: b }); return res(farOp(b)); }
    if (key === `GET /api/me/zones/${ZID2}/rights`) { base.calls.push({ key }); return res(await (typeof second === "function" ? second() : { ok: second })); }
    if (onlyOwn && key === `POST /api/me/zones/${ZID}/ops` && b && ["list_my_arenas", "list_arenas"].includes(b.op)) {
      base.calls.push({ key, body: b });
      return res(b.op === "list_my_arenas"
        ? { ok: { arenas: [rec("duel-pit", "nova")], helping: [] } }
        : { ok: { arenas: [{ name: "duel-pit", live: true, players: 2, may_edit: true, map: null }] } });
    }
    return base(path, init);
  };
  fetch.calls = base.calls;
  return fetch;
}
const rightsAsks = (fetch, zid) => fetch.calls.filter((c) => c.key === `GET /api/me/zones/${zid}/rights`).length;
const staffOf = (root, zid) => root.querySelectorAll(".ma-staff").find((d) => d.querySelector("summary").textContent.startsWith(zid === ZID2 ? "As Far Zone's" : "As Test Zone's"));

test("website#547: late staff rows that take the list past SEARCH_FROM bring the search bar at once, the Start form kept", async () => {
  const far = heldRights();
  const fetch = twoZones({ first: rightsFor(), second: far.answer });
  const { root } = await open("", fetch);
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(root.querySelector(".ma-search"), null, "too few rows for the search yet");
  const name = root.querySelector(".ma-start").querySelector("input");
  assert.ok(name, "the Start form");
  await name.type_("new-arena");
  far.release(sysopRights());
  for (let i = 0; i < 5; i++) await settle();
  const search = root.querySelector(".ma-search");
  assert.ok(search, "the search bar, in the same redraw");
  const pick = root.querySelector(".ma-zone");
  assert.deepEqual(pick.querySelectorAll("option").map((o) => o.value), ["", ZID, ZID2], "and the zone picker, with both zones");
  assert.ok(staffOf(root, ZID2), "Far Zone's staff rows");
  assert.equal(root.querySelector(".ma-start").querySelector("input"), name, "the Start form is the same one");
  assert.equal(name.value, "new-arena", "and keeps what was typed");
  await search.type_("reef");
  const names = root.querySelectorAll(".ma-staff").flatMap((d) => d.querySelectorAll("tr")).map((tr) => tr.querySelector("a")?.textContent).filter(Boolean);
  assert.deepEqual(names, ["reef"], "the new bar searches");
});

test("website#547: a staff section the player folded stays folded when late rows draw the list again", async () => {
  const far = heldRights();
  const fetch = twoZones({ first: sysopRights(), second: far.answer });
  const { root } = await open("", fetch);
  for (let i = 0; i < 5; i++) await settle();
  const mine = staffOf(root, ZID);
  assert.ok(mine, "the test zone's staff rows are in");
  assert.ok(mine.querySelectorAll("tr").some((tr) => tr.textContent.includes("jackpot")), "its staff rows drawn while Far Zone's answer is held");
  assert.equal(mine.open, true);
  mine.open = false;
  await mine.fire("toggle");
  far.release(sysopRights());
  for (let i = 0; i < 5; i++) await settle();
  assert.ok(staffOf(root, ZID2), "the late rows are drawn");
  assert.notEqual(staffOf(root, ZID), mine, "the section was drawn again");
  assert.equal(staffOf(root, ZID).open, false, "and stays folded");
  assert.equal(staffOf(root, ZID2).open, true, "a section never folded is open");
  const again = staffOf(root, ZID);
  again.open = true;
  await again.fire("toggle");
  await root.querySelector(".ma-search").type_("");
  assert.equal(staffOf(root, ZID).open, true, "unfolded, it stays open too");
});

test("website#547: an arena page waits only on its own zone's rights; another zone's rows reach the switcher when they come", async () => {
  const far = heldRights();
  const fetch = twoZones({ first: sysopRights(), second: far.answer });
  const { root } = await open(`#zone=${ZID}&arena=jackpot`, fetch);
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(far.asks, 1, "Far Zone was asked");
  const view = root.querySelector("#ma-arena");
  assert.equal(view.querySelector(".ma-reading"), null, "the page is drawn while Far Zone's answer is held");
  const sw = view.querySelector(".ma-switch");
  assert.ok(sw, "with its switcher");
  const values = () => sw.querySelectorAll("option").map((o) => o.value);
  assert.ok(values().some((v) => v.includes("arena=jackpot")), "its own zone's staff arena");
  assert.ok(!values().some((v) => v.includes(ZID2)), "Far Zone's not yet");
  far.release(sysopRights());
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(root.querySelector(".ma-switch"), sw, "the same switcher");
  assert.deepEqual(FAR.filter((a) => values().some((v) => v.includes(ZID2) && v.includes(`arena=${a}`))), FAR, "Far Zone's arenas joined it");
  assert.equal(sw.value, arenaHash({ zone: ZID, arena: "jackpot", tab: "overview" }), "the arena shown stays picked");
});

test("website#547: a failed rights answer isn't kept: the next list or arena page asks again, and the staff rows come", async () => {
  // the list: the first answer fails, the next one gives zonelink_arenas
  let n = 0;
  const fetch = twoZones({ first: () => Promise.resolve(++n === 1 ? { ok: null } : { ok: sysopRights() }), second: rightsFor() });
  const { root, loc, ui } = await open("", fetch);
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(staffOf(root, ZID).querySelectorAll("tr").some((tr) => tr.textContent.includes("jackpot")), false, "no jackpot while the answer failed");
  assert.equal(rightsAsks(fetch, ZID), 1);
  loc.hash = `#zone=${ZID}`; ui.route();
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(rightsAsks(fetch, ZID), 2, "the next list asks again");
  assert.ok(staffOf(root, ZID).querySelectorAll("tr").some((tr) => tr.textContent.includes("jackpot")), "and jackpot comes");
  loc.hash = ""; ui.route();
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(rightsAsks(fetch, ZID), 2, "an answer that came is kept for the load");

  // an arena page: Far Zone's first answer fails while the list is shown; opening an arena asks again
  let m = 0;
  const fetch2 = twoZones({ first: sysopRights(), second: () => Promise.resolve(++m === 1 ? { ok: null } : { ok: sysopRights() }) });
  const two = await open("", fetch2);
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(staffOf(two.root, ZID2), undefined, "no Far Zone rows while its answer failed");
  two.loc.hash = `#zone=${ZID}&arena=pub`; two.ui.route();
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(rightsAsks(fetch2, ZID2), 2, "the arena page asks Far Zone again");
  const sw = two.root.querySelector(".ma-switch");
  assert.ok(sw.querySelectorAll("option").some((o) => o.value.includes(ZID2)), "and its rows reach the switcher");
});

test("website#547: an arena page drawn with one arena gets the switcher when another zone's rows come", async () => {
  const far = heldRights();
  const fetch = twoZones({ first: rightsFor(), second: far.answer, onlyOwn: true });
  const { root, loc } = await open(`#zone=${ZID}&arena=duel-pit`, fetch);
  for (let i = 0; i < 5; i++) await settle();
  const view = root.querySelector("#ma-arena");
  assert.equal(view.querySelector(".ma-switch"), null, "one arena: no switcher yet");
  assert.equal(view.querySelector(".ab-arena-name").textContent, "duel-pit", "its name instead");
  far.release(sysopRights());
  for (let i = 0; i < 5; i++) await settle();
  const sw = view.querySelector(".ma-switch");
  assert.ok(sw, "the switcher, once Far Zone's rows come");
  assert.equal(view.querySelector(".ab-arena-name"), null, "in the name's place");
  const values = sw.querySelectorAll("option").map((o) => o.value);
  assert.deepEqual(FAR.filter((a) => values.some((v) => v.includes(ZID2) && v.includes(`arena=${a}`))), FAR, "with Far Zone's arenas");
  const shown = arenaHash({ zone: ZID, arena: "duel-pit", tab: "overview" });
  assert.equal(sw.value, shown, "the arena shown picked");
  const reef = values.find((v) => v.includes("arena=reef"));
  sw.value = reef;
  await sw.fire("change");
  assert.equal(loc.hash, reef, "picking an arena goes there");
});

test("website#547: an arena page uses its own fresh rights ask, not an older one still under way for the list", async () => {
  // the list's ask is held, and comes back null after the page has asked again and been told staff
  let n = 0;
  let stale = null;
  const fetch = twoZones({ first: () => (++n === 1 ? new Promise((r) => { stale = () => r({ ok: null }); }) : Promise.resolve({ ok: sysopRights() })), second: rightsFor() });
  const { root, loc, ui } = await open("", fetch);
  for (let i = 0; i < 5; i++) await settle();
  loc.hash = `#zone=${ZID}&arena=jackpot`; ui.route();
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(rightsAsks(fetch, ZID), 2, "the page asks again");
  const view = root.querySelector("#ma-arena");
  assert.equal(view.querySelector(".ma-reading"), null, "the page is drawn without waiting on the list's ask");
  assert.doesNotMatch(view.textContent, /Read only/, "as staff's, from its own answer");
  stale();
  for (let i = 0; i < 5; i++) await settle();
  assert.doesNotMatch(root.querySelector("#ma-arena").textContent, /Read only/, "the stale null changes nothing");
});

test("website#547 review: when an arena page's own rights ask fails and the list's older one then succeeds, its rows reach the switcher", async () => {
  // the list's ask is held and comes back with zonelink_arenas; the page's own comes back null
  let n = 0;
  let release = null;
  const fetch = twoZones({ first: () => (++n === 1 ? new Promise((r) => { release = () => r({ ok: sysopRights() }); }) : Promise.resolve({ ok: null })), second: rightsFor() });
  const { root, loc, ui } = await open("", fetch);
  for (let i = 0; i < 5; i++) await settle();
  loc.hash = `#zone=${ZID}&arena=duel-pit`; ui.route();
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(rightsAsks(fetch, ZID), 2, "the page asked again, and was told nothing");
  const sw = root.querySelector("#ma-arena").querySelector(".ma-switch");
  const values = () => sw.querySelectorAll("option").map((o) => o.value);
  assert.ok(!values().some((v) => v.includes("arena=jackpot")), "no staff arena yet");
  release();
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(root.querySelector("#ma-arena").querySelector(".ma-switch"), sw, "the same switcher");
  assert.ok(values().some((v) => v.includes(`zone=${ZID}`) && v.includes("arena=jackpot")), "the list's answer brought the staff arenas to it");
  assert.equal(sw.value, arenaHash({ zone: ZID, arena: "duel-pit", tab: "overview" }), "the arena shown stays picked");
});

/* --------------------------------------- zone pack looks for zone-wide staff (website#549) */

/** An invented zone HUD pack whose look has one text setting. */
const PACK_LOOK = { variants: [], settings: [{ key: "capture_text", type: "text", name: "Capture text", group: "Banners", help: null, player: false, per_team: null, max: 32, tokens: [], default: "GO", show_if: null }] };
/** The site, where the zone has the zone pack ops and arena_status, and Nova's zone-wide group has
    zonelink_arenas alone. `owner`: arena_status's owner of the arena asked about, or null (a zone
    arena: not_found). */
const packStaffSite = (owner) => fakeSite({
  rights: rightsFor({ caps: [], zone: ["zonelink_arenas"] }),
  ops: [...RIGHTS_OPS, "arena_status", "arena_zone_packs", "set_arena_zone_pack"],
  writes: ["settings", "map", "files", "pack", "bots", "look"],
  scriptOp: (op, a) => {
    if (op === "arena_status") return owner ? { ok: { arena: rec(a.name, owner) } } : { refuse: [409, { error: { code: "zone_error", message: "", zone_code: "not_found" } }] };
    if (op === "arena_zone_packs") return { ok: { arena: a.name, packs: [{ pack_id: "example.zone-hud", version: "1.0.0", sha256: "b".repeat(64), required: true, feature: false, zone: {}, arena: {}, look: PACK_LOOK }] } };
    return undefined;
  },
});
const packLook = (view) => view.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === "Look of example.zone-hud");

test("website#549 review: zone-wide zonelink_arenas staff get a zone pack's Look in an arena with an owner's record, not on a zone arena", async () => {
  const owned = packStaffSite("vega");
  const { root } = await open(`#zone=${ZID}&arena=pub&tab=map`, owned);
  for (let i = 0; i < 5; i++) await settle();
  const view = root.querySelector("#ma-arena");
  assert.deepEqual(ops(owned, "arena_status").map((a) => a.name), ["pub"], "arena_status says whether pub has an owner's record");
  assert.ok(partOf(view, "features"), "the Bundles part, for the zone packs");
  assert.ok(packLook(view), "with the zone pack's Look");

  const zoneArena = packStaffSite(null);
  const z = await open(`#zone=${ZID}&arena=pub&tab=map`, zoneArena);
  for (let i = 0; i < 5; i++) await settle();
  const zview = z.root.querySelector("#ma-arena");
  assert.ok(!partOf(zview, "features"), "a zone arena: zonelink_arenas alone gives no Bundles part");
  assert.equal(packLook(zview), undefined);
  assert.deepEqual(ops(zoneArena, "set_arena_zone_pack"), []);
});

test("website#549 review (folded into #480): zone pack staff see staff wording, not a co-moderator's or 'add one'", async () => {
  // the arena has no features: the Overview says None, since these staff can't add one
  const site = fakeSite({
    rights: rightsFor({ caps: [], zone: ["zonelink_arenas"] }),
    ops: [...RIGHTS_OPS, "arena_status", "arena_zone_packs", "set_arena_zone_pack"],
    writes: ["settings", "map", "files", "pack", "bots", "look"],
    scriptOp: (op, a) => {
      if (op === "arena_status") return { ok: { arena: rec(a.name, "vega") } };
      if (op === "arena_zone_packs") return { ok: { arena: a.name, packs: [] } };
      if (op === "arena_content") return { ok: { arena: a.name, settings: [], map: null, pending_map: null, files: [], pack: null, features: [] } };
      return undefined;
    },
  });
  const map = await open(`#zone=${ZID}&arena=pub&tab=map`, site);
  for (let i = 0; i < 5; i++) await settle();
  const bundles = partOf(map.root.querySelector("#ma-arena"), "features");
  assert.ok(bundles, "the Bundles part, for the zone packs");
  assert.match(bundles.textContent, /As the zone's staff you can change its zone packs' looks here, not its bundles\./);
  assert.doesNotMatch(bundles.textContent, /You can change the settings their publishers let owners change/, "not a co-moderator's words");
  const ov = await open(`#zone=${ZID}&arena=pub`, site);
  for (let i = 0; i < 5; i++) await settle();
  const view = ov.root.querySelector("#ma-arena");
  assert.doesNotMatch(view.textContent, /add one on the Map and modes part/, "they can't add a bundle");
});

test("website#549 review (folded into #480): a declined record of the player's own doesn't count as an owner's record for zone pack staff", async () => {
  // no arena_status: the row's own record alone decides
  const site = (state) => fakeSite({
    rights: rightsFor({ caps: [], zone: ["zonelink_arenas"] }),
    ops: [...RIGHTS_OPS, "arena_zone_packs", "set_arena_zone_pack"],
    writes: ["settings", "map", "files", "pack", "bots", "look"],
    mineRecs: [{ ...rec("pub", "nova"), state }],
    scriptOp: (op, a) => (op === "arena_zone_packs" ? { ok: { arena: a.name, packs: [{ pack_id: "example.zone-hud", version: "1.0.0", sha256: "b".repeat(64), required: true, feature: false, zone: {}, arena: {}, look: PACK_LOOK }] } } : undefined),
  });
  const active = await open(`#zone=${ZID}&arena=pub&tab=map`, site("active"));
  for (let i = 0; i < 5; i++) await settle();
  assert.ok(packLook(active.root.querySelector("#ma-arena")), "an open record of theirs: the Look");
  const declined = await open(`#zone=${ZID}&arena=pub&tab=map`, site("declined"));
  for (let i = 0; i < 5; i++) await settle();
  assert.equal(packLook(declined.root.querySelector("#ma-arena")), undefined, "a declined one: none");
});

/* --------------------------------------------------------- the Staff desk (website#480) */

const DESK_OPS = ["zone_info", "list_arenas", "arena_log", "arena_status", "approve_arena", "suspend_arena", "create_arena", "list_arena_limits", "set_arena_limit", "adopt_arena"];
/** The site, where the zone's log has a request (sky-hall, by lyra) and an owned arena (duel-pit),
    and jackpot is one of its configured arenas with no record. `more`: fakeSite's options. */
const deskSite = (more = {}, { arenas = null, status = null, events = [] } = {}) => {
  // `events`: more arena_log events, after these two
  const log = [
    { seq: 1, at: 1800000000, arena: "duel-pit", kind: "created", owner: "nova", by: "nova", reason: null },
    { seq: 2, at: 1800000100, arena: "sky-hall", kind: "requested", owner: "lyra", by: "lyra", reason: null },
    ...events.map((e, k) => ({ seq: 3 + k, at: 1800000110 + k, by: e.owner, reason: null, ...e })),
  ];
  return fakeSite({
    myLimit: null, ops: DESK_OPS, ...more,
    scriptOp: (op, a) => {
      if (op === "arena_log") return { ok: { events: log.filter((e) => e.seq > (a.after || 0)) } };
      // `arenas`: list_arenas' names (or entries, with `record`) instead of fakeSite's; `status(name)`:
      // arena_status's answer, or undefined
      if (op === "list_arenas" && arenas) return { ok: { arenas: arenas.map((x) => ({ live: false, players: 0, may_edit: false, map: null, ...(typeof x === "string" ? { name: x } : x) })) } };
      if (op === "arena_status" && status && status(a.name) !== undefined) return status(a.name);
      if (op === "arena_status") {
        if (a.name === "jackpot") return { refuse: [409, { error: { code: "zone_error", message: "", zone_code: "not_found" } }] };
        return { ok: { arena: rec(a.name, a.name === "sky-hall" ? "lyra" : "nova") } };
      }
      if (op === "approve_arena") { log.push({ seq: log.length + 1, at: 1800000200, arena: a.name, kind: "approved", owner: "lyra", by: "nova", reason: null }); return { ok: { arena: { ...rec(a.name, "lyra"), state: "active" } } }; }
      if (op === "adopt_arena") return { ok: { arena: rec(a.name, a.to.toLowerCase()) } };
      return undefined;
    },
  });
};
const deskOf = (root) => root.querySelector("#ma-arena");
const deskPart = (root, key) => deskOf(root).all().find((e) => e.dataset && e.dataset.desk === key);

test("website#480: the Staff desk has Dare's sections in order, each filled by today's code", async () => {
  const fetch = deskSite();
  const { root } = await open(`#zone=${ZID}&tab=staff`, fetch);
  for (let i = 0; i < 4; i++) await settle();
  const desk = deskOf(root);
  assert.equal(root.dataset.view, "desk");
  assert.match(desk.querySelector("h1").textContent, /Staff desk/);
  assert.match(desk.textContent, /Test Zone/);
  assert.equal(desk.link("All my arenas").href, `/my-arenas/#zone=${ZID}`, "back to the zone's list");
  const order = desk.all().filter((e) => e.dataset && e.dataset.desk).map((e) => e.dataset.desk);
  assert.deepEqual(order, ["requests", "make", "limits", "owned", "zone"]);
  // Arena requests: sky-hall, waiting, with Approve and Decline
  const req = deskPart(root, "requests");
  assert.match(req.textContent, /sky-hall/);
  assert.ok(req.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === "Approve: sky-hall"));
  assert.ok(req.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === "Decline: sky-hall"));
  // Player-owned arenas: duel-pit, with Suspend
  const owned = deskPart(root, "owned");
  assert.match(owned.querySelector("h2").textContent, /Player-owned arenas/);
  assert.ok(owned.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === "Suspend: duel-pit"));
  assert.doesNotMatch(owned.textContent, /sky-hall/, "the request isn't owned yet");
  // Approve: the zone is asked, and the lists are drawn again from the log
  await req.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Approve: sky-hall").fire("click");
  for (let i = 0; i < 3; i++) await settle();
  assert.deepEqual(ops(fetch, "approve_arena"), [{ name: "sky-hall" }]);
  assert.match(req.textContent, /No requests are waiting\./);
  assert.match(deskPart(root, "owned").textContent, /sky-hall/);
  // Zone arenas: jackpot alone (the others have records; pub, duel-pit and race), with Open and Give
  const zone = deskPart(root, "zone");
  const lines = zone.all().filter((e) => e.className === "sd-zone-arena").map((e) => e.dataset.arena);
  assert.deepEqual(lines, ["jackpot"]);
  assert.equal(zone.link("Open jackpot").href, `/my-arenas/#zone=${ZID}&arena=jackpot`);
  const to = zone.all().find((e) => e.id === "ma-adopt-to-jackpot");
  assert.ok(to, "the Give it an owner form, its input named for the arena");
  to.value = "Vega";
  await zone.querySelector("form").fire("submit");
  for (let i = 0; i < 3; i++) await settle();
  assert.deepEqual(ops(fetch, "adopt_arena"), [{ name: "jackpot", to: "Vega" }]);
  assert.match(root.querySelector("#ma-state").textContent, /jackpot now belongs to vega\./);
});

test("website#480: who sees the Staff desk: zonelink_arenas where the zone says rights, else no limit of their own", async () => {
  // the zone says the rights: zonelink_arenas zone-wide gets the desk, a mod's group doesn't
  const sysop = await open(`#zone=${ZID}&tab=staff`, deskSite({ rights: sysopRights() }));
  await settle();
  assert.ok(deskPart(sysop.root, "requests"), "the desk, for zonelink_arenas");
  const mod = await open(`#zone=${ZID}&tab=staff`, deskSite({ rights: rightsFor() }));
  await settle();
  assert.equal(deskPart(mod.root, "requests"), undefined, "no sections without zonelink_arenas");
  assert.match(deskOf(mod.root).textContent, /The Staff desk is for the zone's staff\./, "a direct link says why");
  assert.equal(deskOf(mod.root).link("All my arenas").href, `/my-arenas/#zone=${ZID}`, "and leads back");
  // rights not known: a limit of their own is not staff, and the desk asks the zone nothing
  const player = deskSite({ myLimit: 2 });
  const p = await open(`#zone=${ZID}&tab=staff`, player);
  await settle();
  assert.match(deskOf(p.root).textContent, /The Staff desk is for the zone's staff\./);
  for (const op of ["arena_log", "list_arena_limits", "arena_status"]) assert.deepEqual(ops(player, op), [], `${op} not asked`);
  // the list links each zone's desk only for its staff
  const list = await open("", deskSite({ myLimit: 2 }));
  assert.equal(list.root.querySelector(".ma-desk-zone"), null);
});

test("website#480: an offline zone, or none with that id, says so on the Staff desk", async () => {
  const off = await open(`#zone=${ZID}&tab=staff`, (() => {
    const f = deskSite();
    const g = async (path, init) => {
      if (path === "/api/me/zones") return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ zones: [{ ...ZONE, online: false }] }) };
      return f(path, init);
    };
    g.calls = f.calls;
    return g;
  })());
  await settle();
  assert.match(deskOf(off.root).textContent, /Test Zone is offline now|is offline now, so its Staff desk can't be read/);
  const none = await open("#zone=zffffffffffffffff&tab=staff", deskSite());
  await settle();
  assert.match(deskOf(none.root).textContent, /None of your zones has that id\./);
});

/** `site`, behind the site service's limit of 8 relayed requests in flight per zone (website#564
    review): each op is held for a few turns, and one asked while 8 are out is answered zone_busy.
    `peak()`: the most that were out at once. */
const behindRelay = (site) => {
  let out = 0, most = 0;
  const f = async (path, init) => {
    if (!/\/ops$/.test(path)) return site(path, init);
    if (out >= 8) return { ok: false, status: 503, headers: { get: () => null }, json: async () => ({ error: { code: "zone_busy", message: "" } }) };
    out++;
    most = Math.max(most, out);
    try {
      for (let i = 0; i < 5; i++) await null;
      return await site(path, init);
    } finally { out--; }
  };
  f.calls = site.calls;
  f.peak = () => most;
  return f;
};

test("website#564 review: Zone arenas asks after the log, one arena at a time, and not about arenas the log shows", async () => {
  const many = ["duel-pit", "sky-hall", ...Array.from({ length: 14 }, (_, k) => `cfg-${String.fromCharCode(97 + k)}`)];
  const none = { refuse: [409, { error: { code: "zone_error", message: "", zone_code: "not_found" } }] };
  const site = deskSite({}, { arenas: many, status: (n) => (n.startsWith("cfg-") ? none : undefined) });
  const fetch = behindRelay(site);
  const { root } = await open(`#zone=${ZID}&tab=staff`, fetch);
  for (let i = 0; i < 30; i++) await settle();
  assert.ok(fetch.peak() <= 8, `at most 8 out at once (was ${fetch.peak()})`);
  const zone = deskPart(root, "zone");
  const lines = zone.all().filter((e) => e.className === "sd-zone-arena").map((e) => e.dataset.arena);
  assert.deepEqual(lines, many.slice(2).sort(), "every configured arena, none lost to zone_busy");
  assert.equal(zone.querySelector(".sd-zone-gaps").hidden, true, "nothing missing");
  const asked = ops(site, "arena_status").map((a) => a.name);
  assert.ok(!asked.includes("duel-pit"), "the log shows duel-pit's record: not asked");
  assert.equal(asked.filter((n) => n === "sky-hall").length, 1, "sky-hall only for its pitch, by Arena requests");
  // after the log's read: no arena_status for a configured arena comes before arena_log
  const order = site.calls.filter((c) => c.body && c.body.op).map((c) => (c.body.op === "arena_status" && /^cfg-/.test(c.body.args.name) ? "cfg" : c.body.op));
  assert.ok(order.indexOf("arena_log") >= 0 && order.lastIndexOf("arena_log") < order.indexOf("cfg"), "Zone arenas asks after the log");
});

test("website#564 review: an arena_status the zone refuses is named, not read as an owner's record", async () => {
  const busy = { refuse: [503, { error: { code: "zone_busy", message: "" } }] };
  const site = deskSite({}, { arenas: ["cfg-a", "cfg-b", "cfg-c"], status: (n) => (n === "cfg-b" ? busy : n.startsWith("cfg-") ? { refuse: [409, { error: { code: "zone_error", message: "", zone_code: "not_found" } }] } : undefined) });
  const { root } = await open(`#zone=${ZID}&tab=staff`, site);
  for (let i = 0; i < 10; i++) await settle();
  const zone = deskPart(root, "zone");
  assert.deepEqual(zone.all().filter((e) => e.className === "sd-zone-arena").map((e) => e.dataset.arena), ["cfg-a", "cfg-c"]);
  const gaps = zone.querySelector(".sd-zone-gaps");
  assert.equal(gaps.hidden, false);
  assert.match(gaps.textContent, /^This list may be incomplete: the zone didn't say whether cfg-b has an owner\. /);
  // all refused: it doesn't claim every arena has a record
  const all = deskSite({}, { arenas: ["cfg-a"], status: () => busy });
  const r2 = await open(`#zone=${ZID}&tab=staff`, all);
  for (let i = 0; i < 10; i++) await settle();
  const z2 = deskPart(r2.root, "zone");
  assert.doesNotMatch(z2.textContent, /Every arena the zone lists has an owner's record/);
  assert.match(z2.textContent, /No arena the zone answered for is without an owner\./);
});

test("website#564 review: Player-owned arenas has its own line for an action's outcome", async () => {
  const fetch = deskSite();
  const { root } = await open(`#zone=${ZID}&tab=staff`, fetch);
  for (let i = 0; i < 4; i++) await settle();
  const owned = deskPart(root, "owned");
  const msg = owned.all().find((e) => e.getAttribute && e.getAttribute("role") === "alert");
  assert.ok(msg, "a status line in Player-owned arenas");
  assert.notEqual(msg, deskPart(root, "requests").all().find((e) => e.getAttribute && e.getAttribute("role") === "alert"));
});

/* ------------------------------------------- zone arenas for staff (website#481) */

const ZA_OPS = [...RIGHTS_OPS, "arena_status", "adopt_arena", "arena_content", "arena_controls", "set_arena_privacy", "restart_arena", "set_arena_messages",
  "get_arena_timers", "set_arena_timers", ...SCRIPT_OPS_FOR_TESTS];
const ZA_NOT_FOUND = { refuse: [409, { error: { code: "zone_error", message: "", zone_code: "not_found" } }] };
/** A zone whose staff open its zone arenas: public `0` and `botlab` (from its configuration, no
    owner), beside duel-pit (Nova's), race (Vega's, Nova helps) and jackpot (Lyra's). `newer`: it
    speaks zone-link 0.25.0, so list_arenas says each arena's `record`; else it says nothing of
    records (before 0.25.0). Without my_rights the sysop's arenas are listed may_edit (zonelink_zone),
    with it the staff rows come from zonelink_arenas (website#471). */
const zoneArenaSite = ({ newer = true, rights, without = [], status } = {}) => fakeSite({
  rights, myLimit: null, ops: ZA_OPS.filter((o) => !without.includes(o)),
  scriptOp: (op, a) => {
    const said = (record) => (newer ? { record } : {});
    const edit = !rights;
    if (op === "list_arenas") return { ok: { arenas: [
      { name: "0", live: true, players: 9, may_edit: edit, map: null, ...said(false) },
      { name: "botlab", live: false, players: 0, may_edit: edit, map: null, ...said(false) },
      { name: "duel-pit", live: true, players: 2, may_edit: true, map: null, ...said(true) },
      { name: "jackpot", live: true, players: 1, may_edit: edit, map: null, ...said(true) },
      { name: "race", live: false, players: 0, may_edit: true, map: null, ...said(true) },
    ] } };
    const owners = { "duel-pit": "nova", race: "vega", jackpot: "lyra" };
    if (op === "arena_status" && status) return status(a.name);
    if (op === "arena_status") return a.name === "botlab" ? ZA_NOT_FOUND : { ok: { arena: rec(a.name, owners[a.name] || "nova") } };
    return undefined;
  },
});
const zaOpen = async (arena, tab, site) => {
  const { root } = await open(`#zone=${ZID}&arena=${arena}&tab=${tab}`, site);
  for (let i = 0; i < 4; i++) await settle();
  return root.querySelector("#ma-arena");
};
const WRITE_OPS = ["set_arena_settings", "set_arena_map", "add_arena_file", "set_arena_pack", "set_bots", "set_arena_timers", "set_arena_script", "set_arena_privacy", "restart_arena"];

test("website#481: zoneArenaKind and zoneSaysRecords read list_arenas' record (zone-link 0.25.0)", () => {
  assert.equal(zoneArenaKind({ arena: "0", record: null }), "public", "all digits, whatever the zone says");
  assert.equal(zoneArenaKind({ arena: "botlab", record: false }), "none");
  assert.equal(zoneArenaKind({ arena: "duel-pit", record: true }), "owned");
  assert.equal(zoneArenaKind({ arena: "race", record: null }), "", "a zone before 0.25.0 doesn't say");
  assert.equal(zoneArenaKind(null), "");
  const rows = arenaRows(ZID, null, { arenas: [{ name: "botlab", live: false, players: 0, may_edit: false, record: false }] }, { staff: true });
  assert.equal(rows[0].record, false);
  assert.equal(zoneSaysRecords(rows, ZID), true);
  assert.equal(zoneSaysRecords(rows, "zffffffffffffffff"), false, "another zone");
  assert.equal(zoneSaysRecords(arenaRows(ZID, null, { arenas: [{ name: "botlab", may_edit: true }] }), ZID), false);
});

test("website#481: the picker lists Yours, then Zone arenas: public, owned, then no owner, each marked", async () => {
  const view = await zaOpen("duel-pit", "overview", zoneArenaSite());
  const sw = view.querySelector(".ma-switch");
  const groups = sw.children;
  assert.deepEqual(groups.map((g) => g.label), ["Yours", "Zone arenas"]);
  assert.deepEqual(groups[0].children.map((o) => o.textContent), ["duel-pit · Test Zone", "race · Test Zone"]);
  assert.deepEqual(groups[1].children.map((o) => o.textContent), ["0 · Test Zone · public", "jackpot · Test Zone", "botlab · Test Zone · no owner"], "public, owned, then no owner");
  // a zone before 0.25.0 doesn't say: no marks but public
  const old = await zaOpen("duel-pit", "overview", zoneArenaSite({ newer: false }));
  assert.deepEqual(old.querySelector(".ma-switch").children[1].children.map((o) => o.textContent),
    ["0 · Test Zone · public", "botlab · Test Zone", "jackpot · Test Zone"], "only public marked: the zone didn't say the rest");
});

test("website#481: on a zone that speaks 0.25.0, every part works on a zone arena with no record", async () => {
  for (const arena of ["botlab", "0"]) {
    for (const rights of [undefined, sysopRights()]) {
      const site = () => zoneArenaSite({ rights });
      const who = `${arena}, ${rights ? "rights from my_rights" : "no my_rights"}`;
      const ov = await zaOpen(arena, "overview", site());
      assert.equal(ov.querySelector(".ab-frozen"), null, who);
      assert.ok(ov.querySelector("[data-control=restart]"), `a restart: ${who}`);
      assert.ok((await zaOpen(arena, "settings", site())).querySelector("[data-part=settings]"), `Settings: ${who}`);
      assert.ok((await zaOpen(arena, "map", site())).querySelector("[data-part=map]"), `the map: ${who}`);
      assert.ok(partOf(await zaOpen(arena, "look", site()), "level files"), `level files: ${who}`);
      assert.ok((await zaOpen(arena, "timers", site())).querySelector(".ma-timers"), `Timers: ${who}`);
      const sc = await zaOpen(arena, "scripts", site());
      assert.ok(sc.querySelector(".ma-scripts") && !sc.querySelector(".sc-ro"), `scripts, changeable: ${who}`);
      const b = site();
      await zaOpen(arena, "bots", b);
      assert.deepEqual(ops(b, "list_bots").map((x) => x.name), [arena], `bots: ${who}`);
      const crew = await zaOpen(arena, "crew", site());
      assert.match(crew.querySelector(".ma-owner").textContent, arena === "0" ? /one of the zone's public arenas/ : /comes from the zone's own configuration and has no owner/, who);
    }
  }
  // the list marks botlab a zone arena from list_arenas' record, asking no arena_status
  const listSite = zoneArenaSite();
  const { root } = await open("", listSite);
  for (let i = 0; i < 4; i++) await settle();
  const row = root.querySelector("#ma-list").querySelectorAll("tr").find((tr) => tr.textContent.includes("botlab"));
  assert.match(row.textContent, /Zone arena/);
  assert.deepEqual(ops(listSite, "arena_status"), [], "record said it");
});

test("website#481: on a zone before 0.25.0, a zone arena is read-only under one line, and a configured one offers Give it an owner", async () => {
  for (const tab of ["overview", "map", "look", "settings", "timers", "scripts", "bots", "crew"]) {
    const site = zoneArenaSite({ newer: false });
    const view = await zaOpen("botlab", tab, site);
    const lines = view.all().filter((e) => e.className === "notice ab-frozen");
    assert.equal(lines.length, 1, `one line: ${tab}`);
    assert.equal(lines[0].textContent, "Test Zone's link is older than zone-link 0.25.0, so its staff can't change an arena with no owner from here. Give it an owner, or ask the zone's operator to update the zone.");
    const nothing = { look: "level files and pack", timers: "timers", scripts: "scripts", bots: "bots" }[tab];
    const offs = view.all().filter((e) => e.className === "hint ow-off").map((e) => e.textContent);
    assert.deepEqual(offs, nothing ? [`Nothing to show: botlab's ${nothing} can't be read or changed from here, as the line above says.`] : [], `no other line on why: ${tab}`);
    assert.equal(view.querySelector(".sc-ro"), null, `no owner's words: ${tab}`);
    for (const sel of ["[data-part=settings]", "[data-part=map]", ".ma-timers", ".ma-scripts", ".ma-bots", "[data-control=privacy]", "[data-control=restart]"]) {
      assert.equal(view.querySelector(sel), null, `${sel} on ${tab}`);
    }
    assert.ok(!partOf(view, "level files"), `no level files: ${tab}`);
    for (const op of WRITE_OPS) assert.deepEqual(ops(site, op), [], `${op} not sent: ${tab}`);
    assert.ok(ops(site, "arena_status").length <= 2, `arena_status asked once, and once by Crew: ${tab}`);
    if (tab === "overview" || tab === "crew") assert.ok(view.querySelector(".ma-adopt"), `Give it an owner: ${tab}`);
    if (tab === "settings") {
      assert.deepEqual(ops(site, "get_settings"), [{ arena: "botlab" }], "its settings are read");
      const grid = view.querySelector(".ma-readgrid");
      assert.ok(grid, "shown read-only");
      assert.deepEqual(grid.all().filter((e) => e.tagName === "DD" || e.className === "v").map((e) => e.textContent), ["8"]);
      assert.equal(view.all().filter((e) => e.tagName === "INPUT" || e.tagName === "input").length, 0, "nothing to type in");
    }
  }
  const pub = await zaOpen("0", "settings", zoneArenaSite({ newer: false }));
  assert.equal(pub.querySelector(".ab-frozen").textContent, "Test Zone's link is older than zone-link 0.25.0, so its staff can't change a public arena from here. Ask the zone's operator to update the zone.");
  assert.equal(pub.querySelector("[data-part=settings]"), null);
  assert.ok(pub.querySelector(".ma-readgrid"), "a public arena's settings shown read-only too");
  const pubOv = await zaOpen("0", "overview", zoneArenaSite({ newer: false }));
  assert.equal(pubOv.querySelector(".ma-adopt"), null, "a public arena can't be given an owner");
  // a zone that can't give arenas an owner: the line doesn't offer it
  const noAdopt = await zaOpen("botlab", "overview", zoneArenaSite({ newer: false, without: ["adopt_arena"] }));
  assert.equal(noAdopt.querySelector(".ab-frozen").textContent, "Test Zone's link is older than zone-link 0.25.0, so its staff can't change an arena with no owner from here. Ask the zone's operator to update the zone.");
  // a zone without game modes from the site: Map and modes still has only the one line on why
  const noModes = await zaOpen("botlab", "map", zoneArenaSite({ newer: false, without: ["install_arena_feature"] }));
  assert.equal(noModes.all().filter((e) => e.className === "notice ab-frozen").length, 1);
  assert.deepEqual(noModes.all().filter((e) => e.className === "hint ow-off").map((e) => e.textContent), [], "no second line on why");
  // fails closed: an arena_status answer that failed leaves the arena read-only
  const unknown = "Test Zone's link is older than zone-link 0.25.0, so its staff can change only an arena with an owner from here, and the zone didn't say whether botlab has one. Look again later, or ask the zone's operator to update the zone.";
  for (const [why, more] of [["arena_status failed", { status: (n) => (n === "botlab" ? { refuse: [503, { error: { code: "zone_busy", message: "" } }] } : undefined) }]]) {
    const site = zoneArenaSite({ newer: false, ...more });
    const v = await zaOpen("botlab", "settings", site);
    assert.equal(v.querySelector(".ab-frozen") && v.querySelector(".ab-frozen").textContent, unknown, why);
    assert.equal(v.querySelector("[data-part=settings]"), null, why);
    assert.ok(v.querySelector(".ma-readgrid"), why);
    for (const op of WRITE_OPS) assert.deepEqual(ops(site, op), [], `${op}: ${why}`);
  }
  // an arena with an owner's record, and an owner's own, aren't read-only
  for (const arena of ["race", "duel-pit"]) {
    const v = await zaOpen(arena, "settings", zoneArenaSite({ newer: false }));
    assert.equal(v.querySelector(".ab-frozen"), null, arena);
    assert.ok(v.querySelector("[data-part=settings]"), arena);
  }
});

test("website#600: a frozen arena's Overview has no Who may enter row; others keep it", async () => {
  const frozen = await zaOpen("botlab", "overview", zoneArenaSite({ newer: false }));
  assert.ok(frozen.querySelector(".ab-frozen"), "frozen");
  const dts = (v) => v.all().filter((e) => e.tagName === "dt" || e.tagName === "DT").map((e) => e.textContent);
  assert.ok(!dts(frozen).includes("Who may enter"), "no empty row");
  assert.ok(dts(frozen).includes("Game mode and bundles"), "the other facts stay");
  for (const [arena, site] of [["jackpot", zoneArenaSite({ newer: false })], ["botlab", zoneArenaSite()]]) {
    const v = await zaOpen(arena, "overview", site);
    assert.equal(v.querySelector(".ab-frozen"), null, arena);
    assert.ok(dts(v).includes("Who may enter"), `kept: ${arena}`);
  }
});

test("website#600: on a zone before 0.25.0, an arena whose arena_status record was declined counts as having no owner", async () => {
  const declined = (n) => (n === "botlab" ? ZA_NOT_FOUND : { ok: { arena: rec(n, n === "jackpot" ? "lyra" : "nova", n === "jackpot" ? "declined" : "active") } });
  const site = () => zoneArenaSite({ newer: false, status: declined });
  for (const tab of ["overview", "settings"]) {
    const s = site();
    const v = await zaOpen("jackpot", tab, s);
    assert.equal(v.querySelector(".ab-frozen") && v.querySelector(".ab-frozen").textContent,
      "Test Zone's link is older than zone-link 0.25.0, so its staff can't change an arena with no owner from here. Give it an owner, or ask the zone's operator to update the zone.", tab);
    assert.equal(v.querySelector("[data-part=settings]"), null, tab);
    for (const op of WRITE_OPS) assert.deepEqual(ops(s, op), [], `${op}: ${tab}`);
  }
  const ov = await zaOpen("jackpot", "overview", site());
  const adopt = ov.querySelector(".ma-adopt");
  assert.ok(adopt, "Give it an owner");
  assert.match(adopt.textContent, /jackpot was declined and has no owner/);
  // a staff arena with an active record is as before: not frozen (jackpot, lyra's: the staff
  // path, as race is the player's own and never frozen)
  const active = await zaOpen("jackpot", "settings", zoneArenaSite({ newer: false }));
  assert.equal(active.querySelector(".ab-frozen"), null);
  assert.ok(active.querySelector("[data-part=settings]"), "changeable");
  // the list marks it a zone arena, as it does one with no record
  const { root } = await open("", site());
  for (let i = 0; i < 4; i++) await settle();
  const row = root.querySelector("#ma-list").querySelectorAll("tr").find((tr) => tr.textContent.includes("jackpot"));
  assert.match(row.textContent, /Zone arena/);
});

test("website#607: on a zone that speaks 0.25.0, a staff Overview offers Give it an owner for a declined record too, and doesn't freeze it", async () => {
  const declined = (n) => (n === "botlab" ? ZA_NOT_FOUND : { ok: { arena: rec(n, n === "jackpot" ? "lyra" : "nova", n === "jackpot" ? "declined" : "active") } });
  const v = await zaOpen("jackpot", "overview", zoneArenaSite({ status: declined }));
  assert.equal(v.querySelector(".ab-frozen"), null, "a newer zone freezes nothing");
  const adopt = v.querySelector(".ma-adopt");
  assert.ok(adopt, "Give it an owner");
  assert.match(adopt.textContent, /jackpot was declined and has no owner/);
  // an active record: no Give it an owner
  assert.equal((await zaOpen("jackpot", "overview", zoneArenaSite())).querySelector(".ma-adopt"), null);
});

test("website#607: on a zone before 0.25.0, the Staff desk's Zone arenas lists an arena whose record was declined", async () => {
  const none = { refuse: [409, { error: { code: "zone_error", message: "", zone_code: "not_found" } }] };
  const site = deskSite({}, {
    arenas: ["duel-pit", "sky-hall", "cfg-a", "lost-one"],
    events: [
      { arena: "lost-one", kind: "requested", owner: "vega" },
      { arena: "lost-one", kind: "declined", owner: "vega", by: "nova", reason: "Too close to duel-pit." },
    ],
    status: (n) => (n === "cfg-a" ? none : n === "lost-one" ? { ok: { arena: rec(n, "vega", "declined") } } : undefined),
  });
  const { root } = await open(`#zone=${ZID}&tab=staff`, site);
  for (let i = 0; i < 10; i++) await settle();
  const zone = deskPart(root, "zone");
  const rows = zone.all().filter((e) => e.className === "sd-zone-arena");
  assert.deepEqual(rows.map((e) => e.dataset.arena), ["cfg-a", "lost-one"]);
  assert.match(rows[0].textContent, /cfg-a comes from the zone's own configuration and has no owner yet/);
  assert.match(rows[1].textContent, /lost-one was declined and has no owner\. Giving it one replaces the declined request/);
  const asked = ops(site, "arena_status").map((a) => a.name);
  assert.ok(asked.includes("lost-one"), "the log's declined record is asked about");
  assert.ok(!asked.includes("duel-pit"), "the log's owned one isn't");
  assert.match(zone.textContent, /Arenas with no owner: from the zone's own configuration, or asked for and declined\./);
});

test("website#616: on a 0.25.0 zone, the Staff desk's Zone arenas says a declined arena was declined, asking no arena_status", async () => {
  const site = deskSite({}, {
    arenas: [{ name: "cfg-a", record: false }, { name: "lost-one", record: false }, { name: "duel-pit", record: true }],
    events: [
      { arena: "lost-one", kind: "requested", owner: "vega" },
      { arena: "lost-one", kind: "declined", owner: "vega", by: "nova", reason: "Too close to duel-pit." },
    ],
  });
  const { root } = await open(`#zone=${ZID}&tab=staff`, site);
  for (let i = 0; i < 10; i++) await settle();
  const zone = deskPart(root, "zone");
  const rows = zone.all().filter((e) => e.className === "sd-zone-arena");
  assert.deepEqual(rows.map((e) => e.dataset.arena), ["cfg-a", "lost-one"]);
  assert.match(rows[0].textContent, /cfg-a comes from the zone's own configuration and has no owner yet/);
  assert.match(rows[1].textContent, /lost-one was declined and has no owner\. Giving it one replaces the declined request/);
  assert.doesNotMatch(rows[1].textContent, /own configuration/);
  assert.deepEqual(ops(site, "arena_status").filter((a) => ["cfg-a", "lost-one"].includes(a.name)), [], "record said it: nothing asked");
});

test("website#481: the Staff desk's Zone arenas reads list_arenas' record on a 0.25.0 zone, asking no arena_status", async () => {
  const site = deskSite({}, { arenas: [{ name: "cfg-a", record: false }, { name: "cfg-b", record: true }, { name: "0", record: false }, { name: "duel-pit", record: true }] });
  const { root } = await open(`#zone=${ZID}&tab=staff`, site);
  for (let i = 0; i < 6; i++) await settle();
  const zone = deskPart(root, "zone");
  assert.deepEqual(zone.all().filter((e) => e.className === "sd-zone-arena").map((e) => e.dataset.arena), ["cfg-a"], "no owner, and not public");
  assert.deepEqual(ops(site, "arena_status").map((a) => a.name), ["sky-hall"], "only Arena requests' pitch");
  assert.equal(zone.querySelector(".sd-zone-reading").hidden, true, "nothing to read");
});

test("website#481: on an older zone the desk shows Reading… while it asks, and a redraw asks only about what it hasn't", async () => {
  const none = { refuse: [409, { error: { code: "zone_error", message: "", zone_code: "not_found" } }] };
  const site = deskSite({}, { arenas: ["cfg-a", "cfg-c", "cfg-d"], status: (n) => (n === "cfg-d" ? { ok: { arena: rec(n, "vega") } } : n.startsWith("cfg-") ? none : undefined) });
  const { root } = await open(`#zone=${ZID}&tab=staff`, site);
  for (let i = 0; i < 8; i++) await settle();
  const reading = deskPart(root, "zone").querySelector(".sd-zone-reading");
  assert.equal(reading.textContent, "Reading which arenas have an owner: 3 of 3…", "counted as it asked");
  assert.equal(reading.hidden, true, "and gone once done");
  const asked = (n) => ops(site, "arena_status").filter((a) => a.name === n).length;
  assert.deepEqual(["cfg-a", "cfg-c", "cfg-d"].map(asked), [1, 1, 1]);
  // while it asks: the line shows, and each zone arena is drawn as its answer comes
  let answer;
  const held = new Promise((r) => { answer = r; });
  const slow = deskSite({}, { arenas: ["cfg-a", "cfg-c", "cfg-d"], status: (n) => (n === "cfg-c" ? held : n.startsWith("cfg-") ? none : undefined) });
  const s = await open(`#zone=${ZID}&tab=staff`, slow);
  for (let i = 0; i < 6; i++) await settle();
  const sz = deskPart(s.root, "zone");
  assert.equal(sz.querySelector(".sd-zone-reading").hidden, false, "Reading… shows while the zone is asked");
  assert.equal(sz.querySelector(".sd-zone-reading").textContent, "Reading which arenas have an owner: 2 of 3…");
  assert.deepEqual(sz.all().filter((e) => e.className === "sd-zone-arena").map((e) => e.dataset.arena), ["cfg-a"], "cfg-a drawn before cfg-c answers");
  answer(none);
  for (let i = 0; i < 6; i++) await settle();
  assert.deepEqual(sz.all().filter((e) => e.className === "sd-zone-arena").map((e) => e.dataset.arena), ["cfg-a", "cfg-c", "cfg-d"]);
  // give cfg-a an owner: the page is drawn again, and only cfg-a, adopted, is asked about again
  const zone = deskPart(root, "zone");
  zone.all().find((e) => e.id === "ma-adopt-to-cfg-a").value = "Vega";
  await zone.all().find((e) => e.dataset && e.dataset.arena === "cfg-a").querySelector("form").fire("submit");
  for (let i = 0; i < 8; i++) await settle();
  assert.deepEqual(ops(site, "adopt_arena"), [{ name: "cfg-a", to: "Vega" }]);
  assert.deepEqual(["cfg-a", "cfg-c", "cfg-d"].map(asked), [2, 1, 1], "the others' answers are kept");
});

/* ------------------------------------- website#471: the case reported from Wormhole */

// The eight test arenas in the zone's configuration, with no owner's record, most of them idle.
// Only ctf had shown, the player's own.
const WORMHOLE_ARENAS = ["npcs", "looklab", "botlab", "race", "modeescort", "modectf", "modehold", "modebaseduel"];
/** A zone listing the eight with no record beside the player's own ctf. `newer`: it speaks
    zone-link 0.28.0 (my_rights, and list_arenas' `record`), and the player holds zonelink_arenas
    zone-wide; list_arenas sets may_edit for the eight only with `mayEdit` (as 0.43.0 and later do).
    Else an older zone, which sets may_edit for the player's zonelink_zone and says nothing of
    records. */
const wormholeSite = ({ newer, mayEdit = !newer }) => {
  const all = rightsFor();
  all.zone = { group: "sysop", level: "sysop", capabilities: ["zonelink_arenas"] };
  return fakeSite({
    rights: newer ? all : undefined,
    ops: ["zone_info", "list_arenas", "arena_status", "adopt_arena"],
    scriptOp: (op, a) => {
      const said = (record) => (newer ? { record } : {});
      if (op === "list_my_arenas") return { ok: { arenas: [rec("ctf", "nova")], helping: [], per_player: null } };
      if (op === "list_arenas") return { ok: { arenas: [
        { name: "ctf", live: true, players: 3, may_edit: true, map: null, ...said(true) },
        ...WORMHOLE_ARENAS.map((name, k) => ({ name, live: k === 0, players: k === 0 ? 1 : 0, may_edit: mayEdit, map: null, ...said(false) })),
      ] } };
      if (op === "arena_status") return a.name === "ctf" ? { ok: { arena: rec("ctf", "nova") } } : { refuse: [409, { error: { code: "zone_error", message: "", zone_code: "not_found" } }] };
      return undefined;
    },
  });
};

test("website#471: staff see the zone's configured arenas, running or not, as zone arenas with Open and Adopt (the Wormhole case)", async () => {
  const cases = [
    { newer: true, mayEdit: false, why: "zone-link 0.28.0, zonelink_arenas" },
    { newer: true, mayEdit: true, why: "zone-link 0.43.0, zonelink_arenas with may_edit" },
    { newer: false, mayEdit: true, why: "an older zone, zonelink_zone" },
  ];
  for (const { newer, mayEdit, why } of cases) {
    const fetch = wormholeSite({ newer, mayEdit });
    const { root } = await open("", fetch);
    for (let i = 0; i < 12; i++) await settle();
    const rowOf = (arena) => root.querySelector("#ma-list").querySelectorAll("tr").find((tr) => tr.querySelector("a")?.textContent === arena);
    for (const arena of WORMHOLE_ARENAS) {
      const row = rowOf(arena);
      assert.ok(row, `${arena} listed: ${why}`);
      assert.match(row.textContent, /Zone arena/, `${arena} marked a zone arena: ${why}`);
      const links = row.querySelectorAll("a");
      assert.ok(links.some((a) => a.textContent === "Open" && a.href.endsWith(`zone=${ZID}&arena=${arena}`)), `${arena}: Open: ${why}`);
      assert.ok(links.some((a) => a.textContent === "Adopt" && a.href.endsWith(`arena=${arena}&adopt=1`)), `${arena}: Adopt: ${why}`);
    }
    const ctf = rowOf("ctf");
    assert.ok(ctf, `the player's own ctf: ${why}`);
    assert.doesNotMatch(ctf.textContent, /Zone arena/, `ctf has an owner: ${why}`);
    // ctf is the player's own: its row says Owner and offers no Adopt (a staff row would)
    if (newer) {
      assert.ok(ctf.querySelector(".ma-role-owner"), `ctf: the owner's badge: ${why}`);
      assert.ok(!ctf.querySelectorAll("a").some((a) => a.textContent === "Adopt"), `ctf: no Adopt: ${why}`);
    }
    // a zone that says `record` is asked nothing more; an older one, once for each arena with no owner known
    const asked = ops(fetch, "arena_status").map((x) => x.name).sort();
    assert.deepEqual(asked, newer ? [] : [...WORMHOLE_ARENAS].sort(), `arena_status: ${why}`);
  }
});

/* ------------------------------------------- the Look part's Look editor (website#522) */

/** An invented HUD bundle without a module: its pack's look has a text setting its [owner] names. */
const HUD_LOOK = { variants: [], settings: [{ key: "capture_text", type: "text", name: "Capture text", group: "Banners", help: null, player: false, per_team: null, max: 32, tokens: ["team"], default: "{team} CAPTURES!", show_if: null }] };
const HUD = { id: "example.ctf-hud", version: "2.0.0", name: "CTF HUD", summary: "A HUD.", settings: [], owner: { settings: { "look.capture_text": {} } }, pack_settings: {}, look: HUD_LOOK, versions: {} };
/** The site where duel-pit runs CTF HUD, which the zone lists for owners; the look writes are
    answered as a zone of 0.30.0 or later does (a dry run, then the write). */
const lookSite = (more = {}) => {
  const settings = {};
  return fakeSite({
    catalogue: [HUD], ownerList: ["example.ctf-hud"],
    scriptOp: (op, a) => {
      if (op === "arena_content") return { ok: { arena: a.name, settings: [], map: null, pending_map: null, files: [], pack: null, features: [{ id: HUD.id, version: HUD.version, name: HUD.name, state: "running", settings: { ...settings } }] } };
      if (op !== "set_arena_feature_settings") return undefined;
      const changes = Object.entries(a.settings).map(([key, v]) => ({ key, old: settings[key] ?? null, new: v }));
      if (a.dry_run) return { ok: { arena: a.name, id: a.id, dry_run: true, changes, refused: [] } };
      for (const [k, v] of Object.entries(a.settings)) { if (v === null) delete settings[k]; else settings[k] = v; }
      return { ok: { arena: a.name, changes, feature: { id: HUD.id, version: HUD.version, name: HUD.name, state: "running", settings: { ...settings } } } };
    },
    ...more,
  });
};
const lookOfHud = (node) => node.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === "Look of CTF HUD");
const lookWrites = (fetch) => ops(fetch, "set_arena_feature_settings").filter((a) => a.dry_run === undefined);

test("website#522: the Look part shows the bundles' looks above Level files, and a Look saves through the zone", async () => {
  const fetch = lookSite();
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=look`, fetch);
  for (let i = 0; i < 3; i++) await settle();
  const view = root.querySelector("#ma-arena");
  const looks = partOf(view, "looks");
  assert.ok(looks, "the Looks part");
  const files = partOf(view, "level files");
  assert.ok(files, "and Level files");
  const all = view.all();
  assert.ok(all.indexOf(looks) < all.indexOf(files), "the Looks part comes first");
  await lookOfHud(looks).click();
  await settle();
  const box = looks.all().find((e) => e.className === "lk");
  assert.ok(box, "its Look editor opens in the part");
  await box.all().find((e) => e.dataset.key === "capture_text").querySelector("input").type_("{team} SCORES");
  await box.button("Save…").click();
  await settle();
  assert.deepEqual(ops(fetch, "set_arena_feature_settings").filter((a) => a.dry_run), [{ name: "duel-pit", id: HUD.id, settings: { "look.capture_text": "{team} SCORES" }, dry_run: true }], "the zone checks first");
  assert.deepEqual(lookWrites(fetch), [], "Save… only reviews");
  await box.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(lookWrites(fetch), [{ name: "duel-pit", id: HUD.id, settings: { "look.capture_text": "{team} SCORES" } }]);
  assert.match(box.textContent, /Applied\./);
});

test("website#522: the Look button on Map and modes still opens the same editor", async () => {
  const fetch = lookSite();
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=map`, fetch);
  for (let i = 0; i < 3; i++) await settle();
  const bundles = partOf(root.querySelector("#ma-arena"), "features");
  assert.ok(lookOfHud(bundles), "the bundle's Look button");
  await lookOfHud(bundles).click();
  await settle();
  const box = bundles.all().find((e) => e.className === "lk");
  assert.ok(box);
  await box.all().find((e) => e.dataset.key === "capture_text").querySelector("input").type_("{team} WINS");
  await box.button("Save…").click();
  await settle();
  await box.querySelector(".lk-review").button("Apply").click();
  await settle();
  assert.deepEqual(lookWrites(fetch), [{ name: "duel-pit", id: HUD.id, settings: { "look.capture_text": "{team} WINS" } }]);
});

test("website#522: without arena_settings here, the Looks part says why and offers no Look", async () => {
  // staff in pub whose caps add and remove bundles but don't set their settings
  const fetch = lookSite({ rights: rightsFor({ caps: ["arena_features", "arena_upload"] }), ops: RIGHTS_OPS });
  const { root } = await open(`#zone=${ZID}&arena=pub&tab=look`, fetch);
  for (let i = 0; i < 3; i++) await settle();
  const looks = partOf(root.querySelector("#ma-arena"), "looks");
  assert.ok(looks, "the Looks part");
  assert.match(looks.textContent, /Your rights in this arena don't include its bundles' settings/);
  assert.equal(lookOfHud(looks), undefined);
});

test("website#522 review: with neither bundle cap here (only arena_upload), the Look tab still says why there are no looks, above Level files", async () => {
  const fetch = lookSite({ rights: rightsFor({ caps: ["arena_upload"] }), ops: RIGHTS_OPS });
  const { root } = await open(`#zone=${ZID}&arena=pub&tab=look`, fetch);
  for (let i = 0; i < 3; i++) await settle();
  const view = root.querySelector("#ma-arena");
  const why = view.all().find((e) => /ow-off/.test(e.className) && /bundles' looks/.test(e.textContent));
  assert.ok(why, "the line saying why");
  assert.equal(why.textContent, "Your rights in this arena don't include its bundles' looks. The zone's staff list decides that.");
  const files = partOf(view, "level files");
  assert.ok(files, "Level files, which arena_upload gives");
  assert.ok(view.all().indexOf(why) < view.all().indexOf(files), "the line comes first");
  assert.equal(lookOfHud(view), undefined);
});

test("website#522 review: the owner's own arena that isn't open says so on Look, not that their rights don't include its bundles' looks", async () => {
  const rights = rightsFor();
  rights.arenas = rights.arenas.map((a) => (a.arena === "duel-pit" ? { ...a, record: "suspended", capabilities: [] } : a));
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=look`, lookSite({ rights, ops: RIGHTS_OPS }));
  for (let i = 0; i < 3; i++) await settle();
  const view = root.querySelector("#ma-arena");
  assert.match(view.textContent, /duel-pit is suspended now, so its bundles' looks can't be changed from here\./);
  assert.doesNotMatch(view.textContent, /Your rights in this arena don't include its bundles' looks/);
  assert.equal(partOf(view, "looks"), undefined);
});

test("website#522 review: Level files draw while the Looks part still waits for the catalogue, and the page's arena_content is used, not asked again", async () => {
  const inner = lookSite();
  let release;
  const held = new Promise((r) => { release = r; });
  const fetch = async (path, init) => {
    if (path.endsWith("/catalogue")) await held;
    return inner(path, init);
  };
  fetch.calls = inner.calls;
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=look`, fetch);
  for (let i = 0; i < 3; i++) await settle();
  const view = root.querySelector("#ma-arena");
  const looks = partOf(view, "looks");
  assert.ok(looks, "the Looks part is there");
  assert.match(looks.textContent, /Reading the arena's bundles/, "still reading");
  assert.ok(partOf(view, "level files"), "Level files are drawn meanwhile");
  assert.ok(studioPart(view, "LVZ studio"), "and the LVZ studio");
  assert.ok(view.querySelector(".ma-more"), "and the Make art links");
  release();
  for (let i = 0; i < 3; i++) await settle();
  assert.ok(lookOfHud(looks), "then the Look buttons");
  // the list's read of the player's own arenas, the page's read, then Level files' own
  // (zone-owner.js); none for the Looks part, which takes the page's
  assert.equal(ops(fetch, "arena_content").filter((a) => a.name === "duel-pit").length, 3);
});

test("website#522: an arena the player may only read, opened on Look by its link, shows no Looks part and asks nothing of it", async () => {
  const fetch = lookSite();
  const { root } = await open(`#zone=${ZID}&arena=jackpot&tab=look`, fetch);
  for (let i = 0; i < 3; i++) await settle();
  assert.equal(partOf(root.querySelector("#ma-arena"), "looks"), undefined);
  assert.equal(fetch.calls.filter((c) => c.key.endsWith("/catalogue")).length, 0, "the catalogue isn't read for it");
});

test("website#522: a zone without owner bundles shows no Looks part", async () => {
  const fetch = lookSite({ ops: ["zone_info", "list_arenas"] });
  const { root } = await open(`#zone=${ZID}&arena=duel-pit&tab=look`, fetch);
  for (let i = 0; i < 3; i++) await settle();
  assert.equal(partOf(root.querySelector("#ma-arena"), "looks"), undefined);
});

/* ------------------------------------------------------------ the owner's discard and reopen */

// website#487 (spec zone-link 0.40.0, archive_arena "Discard", and revive_arena): the owner of an
// active record discards it from the Overview where the zone offers owners the discard and lists
// archive_arena; the owner of an archived one reopens it where the zone lists revive_arena. The
// zone's staff close and reopen arenas on the Staff desk, and a co-moderator never may.
const DISCARD_OPS = ["zone_info", "list_arenas", "archive_arena", "revive_arena"];
/** fakeSite where Nova's duel-pit is in `state`, with archive_arena and revive_arena kept as the
    spec says; `refuse[op]`: the zone's refusal of it. */
function discardSite({ state = "active", controls = ["privacy", "restart", "messages", "discard"], ops = DISCARD_OPS, rights, refuse = {} } = {}) {
  const mine = [rec("duel-pit", "nova", state)];
  const scriptOp = (op, a) => {
    if (op !== "archive_arena" && op !== "revive_arena") return undefined;
    if (refuse[op]) return { refuse: [409, { error: { code: "zone_error", message: "No.", zone_code: refuse[op] } }] };
    mine[0] = { ...mine[0], state: op === "archive_arena" ? "archived" : "active" };
    return { ok: { arena: mine[0] } };
  };
  return fakeSite({ controls, ops, rights, mineRecs: mine, scriptOp });
}
const discardPart = (root) => root.querySelector("[data-control=discard]");
const reopenPart = (root) => root.querySelector("[data-control=reopen]");

test("discard: the owner discards their open arena from the Overview, after a confirm naming it and its players", async () => {
  const { root, fetch } = await open(`#zone=${ZID}&arena=duel-pit`, discardSite());
  const box = discardPart(root);
  assert.ok(box, "the owner's Discard");
  await box.button("Discard duel-pit…").click();
  const text = box.textContent;
  assert.match(text, /Discard duel-pit\?/);
  assert.match(text, /duel-pit closes now, and no one can enter it until you reopen it\./);
  assert.match(text, /2 players are in it now: they are moved to the zone's main arena\./, "as list_arenas says");
  assert.match(text, /Nothing is deleted: its map, files and settings are kept/);
  assert.equal(ops(fetch, "archive_arena").length, 0, "nothing until confirmed");
  await box.button("Discard duel-pit").click();
  await settle();
  assert.deepEqual(ops(fetch, "archive_arena"), [{ name: "duel-pit", move_players: true }]);
  assert.match(root.querySelector("#ma-state").textContent, /duel-pit is closed\. Nothing was deleted/);
});

test("discard: not offered where the zone doesn't offer it, to a co-moderator, or to staff", async () => {
  for (const [what, hash, site] of [
    ["a zone without discard", "duel-pit", discardSite({ controls: ["privacy", "restart", "messages"] })],
    ["a zone that doesn't list archive_arena", "duel-pit", discardSite({ ops: ["zone_info", "list_arenas", "revive_arena"] })],
    ["a co-moderator", "race", discardSite()],
    ["the zone's staff", "pub", discardSite()],
  ]) {
    const { root, fetch } = await open(`#zone=${ZID}&arena=${hash}`, site);
    assert.ok(root.querySelector("#ma-arena").textContent.length, `${what}: the page`);
    assert.equal(discardPart(root), null, what);
    assert.equal(reopenPart(root), null, what);
    assert.equal(ops(fetch, "archive_arena").length, 0, what);
  }
});

test("discard: by the zone's rights answer where it gives one: the owner's active record only", async () => {
  const rights = (record, from = "owner") => ({
    zone: { group: "default", level: "default", capabilities: [] },
    arenas: [{ arena: "duel-pit", group: "arenaowner", level: "smod", from, record, capabilities: record === "active" ? SMOD_CAPS : [] }],
  });
  const yes = await open(`#zone=${ZID}&arena=duel-pit`, discardSite({ rights: rights("active") }));
  assert.ok(discardPart(yes.root), "the owner's active record");
  const no = await open(`#zone=${ZID}&arena=duel-pit`, discardSite({ rights: rights("suspended") }));
  assert.equal(discardPart(no.root), null, "the zone's record is suspended, whatever the row says");
  assert.equal(reopenPart(no.root), null, "and a suspended record isn't the owner's to reopen");
});

test("discard and reopen: an owner whose zone-wide or staff-list group outranks the record's still owns it", async () => {
  const rights = (from, record, level) => ({
    zone: { group: from === "zone" ? "zonesysop" : "default", level: from === "zone" ? level : "default", capabilities: [] },
    arenas: [{ arena: "duel-pit", group: from === "zone" ? "zonesysop" : "duelstaff", level, from, record, capabilities: SMOD_CAPS }],
  });
  for (const [from, level] of [["zone", "sysop"], ["zone", "smod"], ["staff", "smod"]]) {
    const open1 = await open(`#zone=${ZID}&arena=duel-pit`, discardSite({ rights: rights(from, "active", level) }));
    assert.ok(discardPart(open1.root), `${from} ${level}, active: Discard`);
    const shut = await open(`#zone=${ZID}&arena=duel-pit`, discardSite({ state: "archived", rights: rights(from, "archived", level) }));
    assert.ok(reopenPart(shut.root), `${from} ${level}, archived: Reopen`);
    assert.equal(discardPart(shut.root), null);
  }
});

test("discard: a refusal says why, and the arena stays open", async () => {
  const { root, fetch } = await open(`#zone=${ZID}&arena=duel-pit`, discardSite({ refuse: { archive_arena: "limit_reached" } }));
  const box = discardPart(root);
  await box.button("Discard duel-pit…").click();
  await box.button("Discard duel-pit").click();
  await settle();
  assert.equal(ops(fetch, "archive_arena").length, 1);
  assert.match(box.textContent, /as many changes in the last minute as the zone allows/);
  assert.equal(box.button("Discard duel-pit…").disabled, false);
});

test("reopen: the owner of a closed arena reopens it where the zone lists revive_arena", async () => {
  const { root, fetch } = await open(`#zone=${ZID}&arena=duel-pit`, discardSite({ state: "archived" }));
  assert.equal(discardPart(root), null);
  const box = reopenPart(root);
  assert.ok(box, "Reopen");
  await box.button("Reopen duel-pit").click();
  await settle();
  assert.deepEqual(ops(fetch, "revive_arena"), [{ name: "duel-pit" }]);
  assert.match(root.querySelector("#ma-state").textContent, /duel-pit is open again\./);
});

test("reopen: not shown where the zone offers discard but doesn't list revive_arena; a refusal says why", async () => {
  const none = await open(`#zone=${ZID}&arena=duel-pit`, discardSite({ state: "archived", ops: ["zone_info", "list_arenas", "archive_arena"] }));
  assert.equal(reopenPart(none.root), null, "discard offered, revive_arena not listed: no Reopen");
  const refused = await open(`#zone=${ZID}&arena=duel-pit`, discardSite({ state: "archived", refuse: { revive_arena: "forbidden" } }));
  const box = reopenPart(refused.root);
  await box.button("Reopen duel-pit").click();
  await settle();
  assert.match(box.textContent, /The zone doesn't let you reopen duel-pit: only its owner may, while it is closed\./);
  assert.equal(box.button("Reopen duel-pit").disabled, false);
});
