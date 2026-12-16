// Unit tests for My arenas (static/my-arenas.js): the list of every arena a player may change, and
// one page per arena with tabs, against a stubbed site service and zone. Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, router, tick } from "./dom.mjs";
import {
  mount, parseArenaRoute, arenaHash, arenaRows, matchRows, roleOf, roleNote, stateWords, mayStart, TABS,
} from "../../static/my-arenas.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };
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
function fakeSite({ writes = ["settings", "map", "files", "pack", "bots"], ops = ["zone_info", "list_arenas", "list_bots", "set_bots", "install_arena_feature", "set_arena_feature_settings", "remove_arena_feature"], controls = ["privacy", "restart", "messages"], perPlayer = 1 } = {}) {
  const answer = (b) => {
    const a = b.args || {};
    switch (b.op) {
      case "zone_info": return { ok: { name: "Test Zone", scopes: ["read", "arenas"], ops, arenas: { mode: "auto", per_player: perPlayer, per_day: 5, templates: ["default"], owner_writes: writes, owner_controls: controls, owner_may: "listed", owner_list: [] } } };
      case "list_my_arenas": return { ok: { arenas: [rec("duel-pit", "nova")], helping: [rec("race", "vega")] } };
      case "request_arena": return { ok: { arena: rec(a.name, "nova") } };
      case "list_arenas": return { ok: { arenas: [
        { name: "pub", live: true, players: 5, may_edit: true, map: null },
        { name: "duel-pit", live: true, players: 2, may_edit: true, map: null },
        { name: "race", live: false, players: 0, may_edit: true, map: null },
        { name: "jackpot", live: true, players: 1, may_edit: false, map: null },
      ] } };
      case "arena_content": return { ok: { arena: a.name, settings: [{ section: "Team", key: "MaxPerTeam", type: { type: "int", min: 0, max: 32 }, value: "8" }], map: { name: "duel-pit.lvl", size: 2048, sha256: "aa" }, pending_map: null, files: [], pack: null, features: [{ id: "foundation.ctf", version: "0.2.2", name: "Capture the flag", state: "running", settings: {} }] } };
      case "arena_controls": return { ok: { arena: a.name, privacy: "open", invited: [], restart_at: null, greeting: null, timed: [] } };
      case "get_map": return { ok: { arena: a.arena, map: null } };
      case "get_settings": return { ok: { settings: [{ section: "Team", key: "MaxPerTeam", value: "8" }] } };
      case "list_bots": return { ok: { arena: a.name, bots: [], matches: [], max: 8, limits: { arena: 8, zone: 32, player: 8 }, zone_bots: 0, your_bots: 0 } };
      default: return { ok: {} };
    }
  };
  return router({
    "GET /api/me/zones": [200, { zones: [ZONE] }],
    [`POST /api/me/zones/${ZID}/ops`]: [200, answer],
    "GET /api/arenas?limit=100": [200, { arenas: [{ name: "duel-pit", zone: { id: ZID, name: "Test Zone" }, join: "https://play.example/duel-pit" }, { name: "race", zone: { id: ZID, name: "Test Zone" }, join: "javascript:alert(1)" }], next: null }],
    [`GET /api/me/zones/${ZID}/catalogue`]: [200, { features: [], blocked: false, installed_known: false }],
    "GET /api/me/uploads": [200, { uploads: [] }],
  });
}

async function open(hash, fetch = fakeSite(), { history } = {}) {
  const { doc, root } = page();
  const loc = { hash, assign(u) { this.assigned = u; } };
  const ui = mount(doc, { fetch, location: loc, window: {}, history });
  await settle();
  return { root, loc, ui, fetch };
}
const ops = (fetch, op) => fetch.calls.filter((c) => c.body && c.body.op === op).map((c) => c.body.args);

/* ------------------------------------------------------------ pure parts */

test("parseArenaRoute: the list, a zone's list, an arena and its tab", () => {
  assert.deepEqual(parseArenaRoute(""), { zone: "", zoneName: "", arena: "", tab: "", add: "", mode: "" });
  assert.equal(parseArenaRoute(`#zone=${ZID}`).zone, ZID);
  assert.deepEqual(parseArenaRoute(`#zone=${ZID}&arena=Duel-Pit`), { zone: ZID, zoneName: "", arena: "duel-pit", tab: "overview", add: "", mode: "" });
  assert.equal(parseArenaRoute(`#zone=${ZID}&arena=duel-pit&tab=bots`).tab, "bots");
  assert.equal(parseArenaRoute(`#zone=${ZID}&arena=duel-pit&tab=features`).tab, "mode", "the bundles are on the Game mode tab");
  assert.equal(parseArenaRoute(`#zone=${ZID}&arena=duel-pit&tab=nope`).tab, "overview");
  assert.equal(parseArenaRoute(`#zone=${ZID}&tab=bots`).tab, "bots", "a zone's one arena's Bots tab");
  assert.equal(parseArenaRoute(`#zone=${ZID}&tab=map`).tab, "", "only Bots without an arena");
  assert.equal(arenaHash({ zone: ZID, tab: "bots" }), `#zone=${ZID}&tab=bots`);
  assert.equal(parseArenaRoute("#zone=bad zone&arena=x").zone, "", "an id the site never gives is ignored");
  assert.equal(parseArenaRoute(`#zone=${ZID}&arena=<b>`).arena, "");
  assert.equal(parseArenaRoute("#zone-name=Wormhole&arena=duel-pit").zoneName, "Wormhole");
});

test("parseArenaRoute: an add opens the Game mode tab; a mode only with an add", () => {
  const r = parseArenaRoute(`#zone=${ZID}&arena=duel-pit&add=foundation.ctf&mode=abcDEF_12-x`);
  assert.equal(r.tab, "mode");
  assert.equal(r.add, "foundation.ctf");
  assert.equal(r.mode, "abcDEF_12-x");
  assert.equal(parseArenaRoute(`#zone=${ZID}&mode=abc`).mode, "");
  assert.equal(parseArenaRoute(`#zone=${ZID}&add=Bad!`).add, "");
});

test("arenaHash: the inverse of parseArenaRoute", () => {
  for (const v of [
    { zone: ZID, arena: "duel-pit", tab: "bots" },
    { zone: ZID, arena: "duel-pit", tab: "overview" },
    { zone: ZID, arena: "duel-pit", add: "foundation.ctf", mode: "m1" },
    { zoneName: "Wormhole", arena: "race", tab: "settings" },
  ]) {
    const back = parseArenaRoute(arenaHash(v));
    assert.equal(back.arena, v.arena);
    assert.equal(back.tab, v.add ? "mode" : v.tab);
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
});

test("TABS: the arena page's six tabs, Overview first", () => {
  assert.deepEqual(TABS.map(([k]) => k), ["overview", "mode", "map", "bots", "look", "settings"]);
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

test("mount: Start an arena only where the zone has room for another of yours", async () => {
  const full = await open("");
  assert.match(full.root.querySelector("#ma-list").textContent, /None of your zones has room/);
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

test("mount: an owner names co-moderators on the Overview; staff and co-moderators are pointed to Arena requests", async () => {
  const { root } = await open(`#zone=${ZID}&arena=race`);
  const view = root.querySelector("#ma-arena");
  assert.match(view.textContent, /step down on My zones \(Arena requests\)/);
  assert.equal(view.link("My zones").href, `/zones/#zone=${ZID}&tab=requests`);
  const staff = await open(`#zone=${ZID}&arena=pub`);
  assert.match(staff.root.querySelector("#ma-arena").textContent, /Suspending, closing and giving an arena to another player are on My zones \(Arena requests\)/);
});

test("mount: signed out goes to sign in and back here", async () => {
  const { doc } = page();
  const loc = { hash: "", assign(u) { this.assigned = u; } };
  mount(doc, { fetch: router({ "GET /api/me/zones": [401, { error: { code: "not_signed_in", message: "" } }] }), location: loc, window: {}, store: { removeItem() {} } });
  await settle();
  assert.equal(loc.assigned, "/sign-in/?next=%2Fmy-arenas%2F");
});

test("mount: an arena's page has the bar, the tabs and its Overview with the controls", async () => {
  const { root, fetch } = await open(`#zone=${ZID}&arena=duel-pit`);
  const view = root.querySelector("#ma-arena");
  assert.equal(view.hidden, false);
  assert.equal(root.querySelector("#ma-list").hidden, true);
  const tabs = view.querySelector("nav");
  assert.deepEqual(tabs.children.map((a) => a.textContent), TABS.map(([, w]) => w));
  assert.equal(tabs.children[0].getAttribute("aria-current"), "page");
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
  assert.deepEqual(view.querySelector("nav").children.map((a) => a.textContent), ["Overview", "Map and spawns", "All settings"]);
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
function adoptSite({ records = ["duel-pit", "race"], refuse = "", adopts = true, statusError = "" } = {}) {
  const base = fakeSite({ ops: ["zone_info", "list_arenas", "arena_status", "transfer_arena", ...(adopts ? ["adopt_arena"] : [])] });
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
        return recs.has(a.name) ? res(200, { ok: { arena: rec(a.name, "vega") } }) : zerr("not_found");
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
        body.ok.arenas.push({ name: "duel2v2", live: false, players: 0, may_edit: true, map: null });
        return res(200, body);
      }
      default: return base(path, init);
    }
  };
  f.calls = base.calls;
  return f;
}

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
  assert.deepEqual(ops(old.fetch, "arena_status"), [], "a zone without adopt_arena isn't asked");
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
