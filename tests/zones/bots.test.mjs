// Unit tests for an arena's Bots tab on My arenas (static/zone-bots.js), against a stubbed site service that
// relays list_bots and set_bots (zone-link 0.6.0) to a zone that keeps one arena's bots.
// Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { tick, openArenaPage } from "./dom.mjs";
import { botsPart } from "./editors.mjs";
import { oldRoute } from "../../static/zones.js";
import { mount as mountArenas } from "../../static/my-arenas.js";
import { eventWords } from "../../static/zone-arenas.js";
import {
  mapTile, tileCentre,
  botNameProblem, parseRoute as parseWaypoints, routeText, addChange, roomWords, botRefusal, zoneHasBots,
  ownersMayBots, botStateWords, shipWords, arenaName, wholeIn, skillOptions, sensesOptions, levelLine, skillsOf, sensesOf,
} from "../../static/zone-bots.js";
import { Elvl } from "../../static/map/elvl.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";
const ZONE = { zone_id: ZID, owner: false, online: true, software: "oss-server 0.6.0", ops: [], scopes: ["read", "arenas"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const ALL_OPS = ["zone_info", "list_arenas", "list_my_arenas", "arena_log", "list_bots", "set_bots"];

/** A 1024-pixel tileset stub, as the map editor's tests make one. */
function bmpStub() {
  const b = new Uint8Array(54 + 1024 + 4); b[0] = 0x42; b[1] = 0x4d; new DataView(b.buffer).setUint32(2, b.length, true);
  new DataView(b.buffer).setUint32(10, 54 + 1024, true); return b;
}
/** A map with one wall tile and the regions `names`, as base64. */
function mapWith(names) {
  const prefix = names.length
    ? Elvl.withRegions(null, names.map((name, i) => ({ name, tiles: Elvl.rect(10 * i, 0, 5, 5) })), { bmp: bmpStub() })
    : new Uint8Array();
  const tile = new Uint8Array([10, 0xa0, 0, 1]);
  const out = new Uint8Array(prefix.length + tile.length);
  out.set(prefix, 0);
  out.set(tile, prefix.length);
  return Buffer.from(out).toString("base64");
}

const BOTS = () => [
  { name: "Kestrel", ship: 1, behaviour: "chase", team: 0, priority: 7, state: "playing", by: "nova" },
  { name: "Heron", ship: 2, behaviour: "patrol", team: 0, priority: 3, state: "waiting", by: "nova", route: [[100, 200], [300, 200]] },
];

/** The site and a zone whose bound player, Nova, owns the open arena duel-pit. `writes`: the zone's
    OwnerWrites; `ops`: what zone_info lists; `refuse`: op → [zone_code, detail] for the next call. */
function fakeSite({ writes = ["settings", "bots"], ops = ALL_OPS, refuse = {}, arenas = null, regions = ["North Base", "South Base"], link = "0.10", bots = null } = {}) {
  const calls = [];
  const arena = { bots: bots || BOTS(), matches: [{ team: 0, size: 2 }] };
  // zone-link 0.11.0 has skills, 0.12.0 senses too; an older zone refuses the member it lacks.
  const hasSkill = link !== "0.10", hasSenses = link === "0.12";
  const listOf = (name) => ({
    arena: name, bots: structuredClone(arena.bots), matches: structuredClone(arena.matches), max: 8,
    limits: { arena: 8, zone: 32, player: 8 }, zone_bots: arena.bots.length + 1, your_bots: arena.bots.length,
    ...(hasSkill ? { skills: { default: "normal", max: "hard" } } : {}),
    ...(hasSenses ? { senses: { default: "human", machine: true } } : {}),
  });
  const zoneError = (zone_code, detail = {}) => [409, { error: { code: "zone_error", message: "The zone said no.", zone_code, detail } }];
  const answer = (op, a) => {
    if (refuse[op]) { const r = refuse[op]; delete refuse[op]; return zoneError(...r); }
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", ops, scopes: ["read", "arenas"], arenas: { mode: "auto", per_player: 1, per_day: 5, templates: ["default"], owner_writes: writes } } }];
      case "list_my_arenas": return [200, { ok: { arenas: arenas || [{ name: "duel-pit", owner: "nova", state: "active", template: "default", pitch: "Duels.", reason: null }] } }];
      case "list_bots": return [200, { ok: listOf(a.name) }];
      case "get_map": return [200, { ok: { arena: a.arena, map: { name: "duel-pit.lvl", size: 4, sha256: "aa", data: mapWith(regions) } } }];
      case "set_bots":
        if (a.changes.some((c) => ("skill" in c && !hasSkill) || ("senses" in c && !hasSenses))) return zoneError("bad_request");
        for (const c of a.changes) {
          const level = (b, m) => { if (m in c) { if (c[m] === "default") delete b[m]; else b[m] = c[m]; } return b; };
          if (c.do === "add") arena.bots.push(level(level({ name: c.bot, ship: c.ship, behaviour: c.behaviour, team: c.team, priority: c.priority, state: c.team === 0 ? "waiting" : "joining", by: "nova", ...(c.route ? { route: c.route } : {}), ...(c.region ? { region: c.region } : {}) }, "skill"), "senses"));
          if (c.do === "remove") arena.bots = arena.bots.filter((b) => b.name.toLowerCase() !== c.bot.toLowerCase());
          if (c.do === "remove_all") arena.bots = [];
          if (c.do === "set") level(level(Object.assign(arena.bots.find((b) => b.name === c.bot), { team: c.team, priority: c.priority }), "skill"), "senses");
          if (c.do === "match") {
            arena.matches = arena.matches.filter((m) => m.team !== c.team);
            if (c.size) arena.matches.push({ team: c.team, size: c.size });
          }
        }
        return [200, { ok: listOf(a.name) }];
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const isOps = path === `/api/me/zones/${ZID}/ops`;
    const body = isOps ? JSON.parse(init.body) : undefined;
    calls.push({ key: `${init.method} ${path}`, body });
    const [status, data] = path === "/api/me/zones" ? [200, { zones: [ZONE] }] : isOps ? answer(body.op, body.args || {}) : [404, { error: { code: "not_found", message: "" } }];
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  fetch.arena = arena;
  fetch.refuse = refuse;
  return fetch;
}

/** The bots part, before it opens on an arena. */
async function openTab(fetch) {
  const root = await botsPart(fetch, ZID);
  await settle();
  return root;
}
/** The tab with duel-pit's bots open. */
async function openArena(fetch) {
  const root = await openTab(fetch);
  const body = root.querySelector("#zone-body");
  const b = body.button("Bots in duel-pit");
  assert.ok(b, "an owner's open arena has its button");
  await b.click();
  await settle();
  return body;
}
const sent = (fetch, op) => fetch.calls.filter((c) => c.body && c.body.op === op).map((c) => c.body.args);
const msgOf = (sec) => sec.querySelector(".formmsg");
const sectionNamed = (body, title) => body.all().find((e) => e.tagName === "SECTION" && e.children[0] && e.children[0].textContent.startsWith(title));
const inputByLabel = (sec, label) => {
  const l = sec.all().find((e) => e.tagName === "LABEL" && e._text === label);
  return l && sec.all().find((e) => e.id === l.getAttribute("for"));
};

/* ------------------------------------------------------------ pure parts */

test("bot names follow the bots page's rules", () => {
  for (const ok of ["Sparrow", "a", "Grey Swift", "x_1.2-b", "9lives", "A".repeat(20)]) assert.equal(botNameProblem(ok), "", ok);
  for (const bad of ["", " ", "_Swift", "Swift ", "Grey  Swift", "Swïft", "A".repeat(21), "a/b"]) assert.notEqual(botNameProblem(bad), "", bad);
});

test("waypoints are tiles 0 to 1023, at most sixteen", () => {
  assert.deepEqual(parseWaypoints("10, 20; 30,40").route, [[10, 20], [30, 40]]);
  assert.deepEqual(parseWaypoints("0,0;1023,1023;").route, [[0, 0], [1023, 1023]]);
  for (const bad of ["", "1024, 0", "1, 2, 3", "a, b", "-1, 4"]) assert.ok(parseWaypoints(bad).problem, bad);
  assert.ok(parseWaypoints(Array(17).fill("1, 1").join(";")).problem);
  assert.equal(parseWaypoints(Array(16).fill("1, 1").join(";")).route.length, 16);
  assert.equal(routeText([[1, 2], [3, 4]]), "1, 2; 3, 4");
});

test("an add change is checked before it is sent", () => {
  const base = { bot: "Swift", ship: "3", behaviour: "roam", team: "1", priority: "5" };
  assert.deepEqual(addChange(base).change, { do: "add", bot: "Swift", ship: 3, behaviour: "roam", team: 1, priority: 5 });
  assert.deepEqual(addChange({ ...base, behaviour: "patrol", route: "5, 6" }).change.route, [[5, 6]]);
  assert.equal(addChange({ ...base, behaviour: "guard", region: "North Base" }).change.region, "North Base");
  assert.equal(addChange({ ...base, route: "5, 6" }).change.route, undefined, "only a patrol sends a route");
  for (const bad of [{ bot: "" }, { ship: "9" }, { behaviour: "hunt" }, { team: "10000" }, { priority: "0" }, { priority: "10" },
    { behaviour: "patrol", route: "" }, { behaviour: "guard", region: "" }, { behaviour: "guard", region: " A" }]) {
    assert.ok(addChange({ ...base, ...bad }).problem, JSON.stringify(bad));
  }
  assert.equal(wholeIn("007", 0, 9), null, "no leading zeros");
});

test("the tab shows only for a zone that lists both bot ops; owners need bots on OwnerWrites", () => {
  assert.ok(zoneHasBots({ ops: ["list_bots", "set_bots"] }));
  assert.ok(!zoneHasBots({ ops: ["list_bots"] }));
  assert.ok(!zoneHasBots({}));
  assert.ok(ownersMayBots({ owner_writes: ["map", "bots"] }));
  assert.ok(!ownersMayBots({ owner_writes: ["map"] }));
  assert.ok(!ownersMayBots(null));
});

test("My zones' old Bots tab goes to My arenas", () => {
  assert.equal(oldRoute(`#zone=${ZID}&tab=bots`), `/my-arenas/#zone=${ZID}&tab=bots`);
});

test("words for states, ships, room and arena names", () => {
  assert.equal(botStateWords("waiting"), "Waiting for room");
  assert.equal(botStateWords("leaving"), "Stepping aside");
  assert.equal(shipWords(8), "Shark");
  assert.equal(roomWords({ bots: [1, 2], max: 8, limits: { arena: 8, zone: 32, player: 8 }, zone_bots: 5, your_bots: 2 }),
    "2 bots here, at most 8. The zone has 5 of its 32. You added 2 of your 8.");
  assert.equal(roomWords({ bots: [1], max: 4, limits: { zone: 4, player: null }, zone_bots: 1, your_bots: 1 }),
    "1 bot here, at most 4. The zone has 1 of its 4. You added 1.");
  assert.equal(arenaName(" Duel-Pit "), "duel-pit");
  assert.equal(arenaName("a b"), "");
});

test("every refusal of the bot ops has a plain sentence, and says which change", () => {
  const z = (zone_code, detail = {}) => ({ ok: false, error: { code: "zone_error" }, data: { error: { zone_code, detail } } });
  const fallback = () => "FALLBACK";
  const codes = ["forbidden", "not_running", "bots_off", "bad_team", "no_such_bot", "no_such_region", "name_refused", "name_taken",
    "unknown_op", "scope_denied", "not_found", "bad_request"];
  const seen = new Set();
  for (const c of codes) {
    const w = botRefusal(z(c), fallback);
    assert.notEqual(w, "FALLBACK", c);
    assert.ok(!w.includes("!"), w);
    seen.add(w);
  }
  for (const limit of ["per_minute", "bots", "bots_per_player", "matches"]) {
    const w = botRefusal(z("limit_reached", { limit }), fallback);
    assert.notEqual(w, "FALLBACK", limit);
    seen.add(w);
  }
  assert.equal(seen.size, codes.length + 4, "each says something of its own");
  assert.match(botRefusal(z("name_taken", { index: 2 }), fallback), /^Change 3: /);
  assert.doesNotMatch(botRefusal(z("name_taken", { index: 0 }), fallback), /^Change/);
  assert.equal(botRefusal({ ok: false, error: { code: "zone_offline" } }, fallback), "FALLBACK", "the site's own errors go to zoneMessage");
});

test("a bots change in the arena log is said generically, and so is a kind the page does not know", () => {
  const e = { arena: "duel-pit", owner: "nova", by: "zone mod", kind: "changed" };
  assert.equal(eventWords({ ...e, change: { what: "bots" } }), "zone mod changed the bots in duel-pit");
  assert.equal(eventWords({ ...e, change: { what: "weather" } }), "zone mod changed duel-pit");
  assert.equal(eventWords({ ...e, by: null, change: { what: "weather" } }), "duel-pit changed");
});

/* -------------------------------------------------------------- the tab */

test("an arena's Bots tab opens on it, and says so where the zone doesn't list the bot ops", async () => {
  const on = await openArenaPage(mountArenas, fakeSite(), `#zone=${ZID}&arena=duel-pit&tab=bots`);
  assert.ok(sectionNamed(on.arena, "Bots in duel-pit"), "duel-pit's bots, without a pick");
  const off = await openArenaPage(mountArenas, fakeSite({ ops: ["zone_info", "list_arenas", "list_my_arenas"] }), `#zone=${ZID}&arena=duel-pit&tab=bots`);
  assert.match(off.arena.textContent, /This zone does not manage bots through the site\./);
});

test("an owner lists the bots of their open arena, waiting ones included", async () => {
  const f = fakeSite();
  const body = await openArena(f);
  assert.deepEqual(sent(f, "list_bots"), [{ name: "duel-pit" }]);
  const sec = sectionNamed(body, "Bots in duel-pit");
  const rows = sec.querySelectorAll("tr").slice(1).map((r) => r.children.map((c) => c.textContent));
  assert.equal(rows[0][0], "Kestrel");
  assert.equal(rows[0][5], "Playing");
  assert.equal(rows[1][2], "Patrol · 2 waypoints");
  assert.equal(rows[1][5], "Waiting for room");
  assert.equal(sec.querySelector(".bt-room").textContent, "2 bots here, at most 8. The zone has 3 of its 32. You added 2 of your 8.");
  const matches = sectionNamed(body, "Match sizes");
  assert.ok(matches.textContent.includes("Team 0 fields 2"));
});

test("owners are not offered their arenas when OwnerWrites leaves bots out; staff can still name one", async () => {
  const f = fakeSite({ writes: ["settings"] });
  const root = await openTab(f);
  const body = root.querySelector("#zone-body");
  assert.equal(body.button("Bots in duel-pit"), null);
  assert.ok(body.querySelector(".bt-off").textContent.includes("has not turned on bots from the site"));
  const other = inputByLabel(body, "Another arena (for the zone's staff)");
  other.value = "Base";
  await body.querySelector(".bt-other").fire("submit");
  await settle();
  assert.deepEqual(sent(f, "list_bots"), [{ name: "base" }]);
  assert.ok(sectionNamed(body, "Bots in base"));
  other.value = "not an arena";
  await body.querySelector(".bt-other").fire("submit");
  await settle();
  assert.equal(sent(f, "list_bots").length, 1, "a name the link can't take is not sent");
});

test("a refused list says so plainly and hides the forms", async () => {
  const f = fakeSite({ refuse: { list_bots: ["forbidden"] } });
  const body = await openArena(f);
  assert.match(msgOf(sectionNamed(body, "Bots in duel-pit")).textContent, /doesn't let you manage bots here/);
  assert.ok(sectionNamed(body, "Add a bot").hidden);
  assert.ok(sectionNamed(body, "Match sizes").hidden);
  const g = fakeSite({ refuse: { list_bots: ["not_running"] } });
  const b2 = await openArena(g);
  assert.match(msgOf(sectionNamed(b2, "Bots in duel-pit")).textContent, /No one is in this arena now/);
});

test("adding a roaming bot sends one add change; a full team's newcomer is said to wait", async () => {
  const f = fakeSite();
  const body = await openArena(f);
  const add = sectionNamed(body, "Add a bot");
  inputByLabel(add, "Name").value = "Swift";
  inputByLabel(add, "Ship").value = "3";
  inputByLabel(add, "Team").value = "1";
  await add.querySelector(".bt-add").fire("submit");
  await settle();
  assert.deepEqual(sent(f, "set_bots").at(-1), { name: "duel-pit", changes: [{ do: "add", bot: "Swift", ship: 3, behaviour: "roam", team: 1, priority: 5 }] });
  assert.equal(msgOf(add).textContent, "Swift is added and joins the arena.");
  inputByLabel(add, "Name").value = "Tern";
  inputByLabel(add, "Team").value = "0";
  await add.querySelector(".bt-add").fire("submit");
  await settle();
  assert.equal(msgOf(add).textContent, "Tern is added and waits for room on team 0.");
  const rows = sectionNamed(body, "Bots in duel-pit").querySelectorAll("tr").slice(1);
  assert.equal(rows.length, 4, "the list is drawn from set_bots' answer");
});

test("a name the bots page refuses is not sent", async () => {
  const f = fakeSite();
  const body = await openArena(f);
  const add = sectionNamed(body, "Add a bot");
  inputByLabel(add, "Name").value = "_Swift";
  await add.querySelector(".bt-add").fire("submit");
  await settle();
  assert.equal(sent(f, "set_bots").length, 0);
  assert.equal(msgOf(add).textContent, "Start with a letter or a digit.");
});

test("a click on a scaled map comes back to the same tile at its centre", () => {
  const r = { left: 40, top: 80, width: 512, height: 512 };
  const tile = mapTile(r, { clientX: 296, clientY: 208 });
  assert.deepEqual(tile, [512, 256]);
  assert.deepEqual(tileCentre(r, tile), { clientX: 296.25, clientY: 208.25 });
  for (const p of [tile, [0, 0], [1023, 1023]]) assert.deepEqual(mapTile(r, tileCentre(r, p)), p);
});

async function openRoute() {
  const f = fakeSite();
  const sec = sectionNamed(await openArena(f), "Bots in duel-pit");
  await sec.button("Edit route").click();
  await settle();
  const canvas = sec.querySelector(".bt-canvas");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 512, height: 512 });
  const fire = (type, clientX, pointerType = "mouse") =>
    canvas.fire(type, { clientX, clientY: 100, pointerId: 1, pointerType });
  return { f, sec, fire, route: inputByLabel(sec, "Waypoints") };
}

test("pointercancel restores the route, ends the drag and leaves the next click alone", async () => {
  const { fire, route } = await openRoute();
  const before = route.value;
  await fire("pointerdown", 50);
  await fire("pointermove", 80);
  assert.notEqual(route.value, before);
  await fire("pointercancel", 80);
  await fire("pointermove", 90);
  assert.equal(route.value, before);
  await fire("click", 50);
  assert.equal(route.value, "300, 200");
});

test("a sub-threshold drag clicks the waypoint, with more leeway for touch", async () => {
  for (const [pointer, distance] of [["mouse", 2], ["pen", 2], ["touch", 6]]) {
    const { fire, route } = await openRoute();
    await fire("pointerdown", 50, pointer);
    for (const ev of ["pointermove", "pointerup", "click"]) await fire(ev, 50 + distance, pointer);
    assert.equal(route.value, "300, 200", pointer);
  }
});

test("only touch hits a waypoint fifteen pixels away", async () => {
  for (const pointer of ["mouse", "pen", "touch"]) {
    const { fire, route } = await openRoute();
    await fire("click", 65, pointer);
    assert.equal(route.value, pointer === "touch" ? "300, 200" : "100, 200; 300, 200; 130, 200");
  }
});

test("saving another row keeps the open patrol and its unsaved waypoints", async () => {
  const { f, sec, route } = await openRoute();
  route.value = "40, 60; 80, 90";
  await sec.all().find((e) => e.getAttribute?.("aria-label") === "Change the team or priority of Kestrel").click();
  const ask = sec.querySelector(".ar-ask");
  inputByLabel(ask, "Priority").value = "9";
  await ask.button("Change Kestrel").click();
  await settle();
  assert.equal(f.arena.bots[0].priority, 9);
  assert.equal(inputByLabel(sec, "Waypoints").value, "40, 60; 80, 90");
  await sec.button("Save route").click();
  await settle();
  assert.deepEqual(f.arena.bots[1].route, [[40, 60], [80, 90]]);
  assert.ok(!sec.button("Save route"));
});

test("editing a patrol moves, removes and adds waypoints in order in one set_bots", async () => {
  const f = fakeSite({ link: "0.12", bots: [{ ...BOTS()[1], skill: "hard", senses: "machine" }] });
  const body = await openArena(f);
  const sec = sectionNamed(body, "Bots in duel-pit");
  await sec.button("Edit route").click();
  await settle();
  const canvas = sec.querySelector(".bt-canvas");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 512, height: 512 });
  const route = inputByLabel(sec, "Waypoints");
  assert.equal(route.value, "100, 200; 300, 200");
  await canvas.fire("pointerdown", { clientX: 50, clientY: 100, pointerId: 1 });
  for (const ev of ["pointermove", "pointerup", "click"]) {
    await canvas.fire(ev, { clientX: 200, clientY: 150, pointerId: 1 });
  }
  assert.equal(route.value, "400, 300; 300, 200");
  await canvas.fire("click", { clientX: 150, clientY: 100 });
  await canvas.fire("click", { clientX: 20, clientY: 30 });
  assert.equal(sent(f, "set_bots").length, 0);
  await sec.button("Save route").click();
  await settle();
  const points = [[400, 300], [40, 60]];
  assert.deepEqual(sent(f, "set_bots"), [{ name: "duel-pit", changes: [
    { do: "remove", bot: "Heron" },
    { do: "add", bot: "Heron", ship: 2, behaviour: "patrol", team: 0, priority: 3, route: points, skill: "hard", senses: "machine" },
  ] }]);
  assert.deepEqual(f.arena.bots[0].route, points);
});

test("a patrol's waypoints come from clicks on the map, in tiles", async () => {
  const f = fakeSite();
  const body = await openArena(f);
  const add = sectionNamed(body, "Add a bot");
  const beh = inputByLabel(add, "What it does");
  beh.value = "patrol";
  await beh.fire("change");
  await settle();
  assert.deepEqual(sent(f, "get_map"), [{ arena: "duel-pit" }]);
  const canvas = add.querySelector(".bt-canvas");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 512, height: 512 });
  await canvas.fire("click", { clientX: 256, clientY: 128 });
  await canvas.fire("click", { clientX: 0.4, clientY: 511.9 });
  const route = inputByLabel(add, "Waypoints");
  assert.equal(route.value, "512, 256; 0, 1023");
  inputByLabel(add, "Name").value = "Gull";
  await add.querySelector(".bt-add").fire("submit");
  await settle();
  const c = sent(f, "set_bots").at(-1).changes[0];
  assert.deepEqual(c.route, [[512, 256], [0, 1023]]);
  assert.equal(c.behaviour, "patrol");
});

test("a guard's region is one of the map's regions; a map without regions can't have a guard", async () => {
  const f = fakeSite();
  const body = await openArena(f);
  const add = sectionNamed(body, "Add a bot");
  const beh = inputByLabel(add, "What it does");
  beh.value = "guard";
  await beh.fire("change");
  await settle();
  const region = inputByLabel(add, "Region");
  assert.deepEqual(region.children.map((o) => o.value), ["North Base", "South Base"]);
  region.value = "South Base";
  inputByLabel(add, "Name").value = "Owl";
  await add.querySelector(".bt-add").fire("submit");
  await settle();
  assert.equal(sent(f, "set_bots").at(-1).changes[0].region, "South Base");

  const g = fakeSite({ regions: [] });
  const b2 = await openArena(g);
  const add2 = sectionNamed(b2, "Add a bot");
  const beh2 = inputByLabel(add2, "What it does");
  beh2.value = "guard";
  await beh2.fire("change");
  await settle();
  assert.ok(inputByLabel(add2, "Region").disabled);
  inputByLabel(add2, "Name").value = "Owl";
  await add2.querySelector(".bt-add").fire("submit");
  await settle();
  assert.equal(sent(g, "set_bots").length, 0);
  assert.equal(msgOf(add2).textContent, "Pick the region the bot guards.");
});

test("remove, remove all, set and match sizes each send their one change", async () => {
  const f = fakeSite();
  const body = await openArena(f);
  const sec = () => sectionNamed(body, "Bots in duel-pit");
  await sec().all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Remove Heron").click();
  await settle();
  assert.deepEqual(sent(f, "set_bots").at(-1).changes, [{ do: "remove", bot: "Heron" }]);

  await sec().all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Change the team or priority of Kestrel").click();
  const ask = sec().querySelector(".ar-ask");
  inputByLabel(ask, "Team").value = "2";
  inputByLabel(ask, "Priority").value = "9";
  await ask.button("Change Kestrel").click();
  await settle();
  assert.deepEqual(sent(f, "set_bots").at(-1).changes, [{ do: "set", bot: "Kestrel", team: 2, priority: 9 }]);

  const m = sectionNamed(body, "Match sizes");
  inputByLabel(m, "Team").value = "3";
  inputByLabel(m, "Players it fields").value = "4";
  await m.querySelector(".bt-match").fire("submit");
  await settle();
  assert.deepEqual(sent(f, "set_bots").at(-1).changes, [{ do: "match", team: 3, size: 4 }]);
  await m.all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Remove the match size of team 0").click();
  await settle();
  assert.deepEqual(sent(f, "set_bots").at(-1).changes, [{ do: "match", team: 0, size: 0 }]);
  inputByLabel(m, "Players it fields").value = "17";
  inputByLabel(m, "Team").value = "1";
  const before = sent(f, "set_bots").length;
  await m.querySelector(".bt-match").fire("submit");
  await settle();
  assert.equal(sent(f, "set_bots").length, before, "a size over 16 is not sent");

  await sec().button("Remove all bots").click();
  assert.equal(sent(f, "set_bots").length, before, "remove all asks first");
  await sec().button("Yes, remove all 1").click();
  await settle();
  assert.deepEqual(sent(f, "set_bots").at(-1).changes, [{ do: "remove_all" }]);
  assert.equal(sec().querySelector(".bt-list").textContent, "No bots in this arena.");
});

test("each of the zone's refusals of set_bots reaches the page in plain words", async () => {
  const cases = [
    [["bad_team"], /spectators' team/],
    [["bots_off"], /bots turned off/],
    [["limit_reached", { limit: "bots" }], /as many bots as it allows/],
    [["limit_reached", { limit: "bots_per_player" }], /as many bots as one player may/],
    [["limit_reached", { limit: "per_minute" }], /a lot of changes in a minute/],
    [["name_refused"], /can't be a bot's/],
    [["name_taken"], /has that name already/],
    [["no_such_region"], /no region of that name/],
    [["forbidden"], /doesn't let you manage bots here/],
    [["not_running"], /No one is in this arena now/],
  ];
  for (const [refusal, words] of cases) {
    const f = fakeSite();
    const body = await openArena(f);
    f.refuse.set_bots = refusal;
    const add = sectionNamed(body, "Add a bot");
    inputByLabel(add, "Name").value = "Swift";
    await add.querySelector(".bt-add").fire("submit");
    await settle();
    assert.match(msgOf(add).textContent, words, refusal[0]);
  }
  // A bot gone meanwhile: the list is read again.
  const f = fakeSite();
  const body = await openArena(f);
  f.refuse.set_bots = ["no_such_bot"];
  await sectionNamed(body, "Bots in duel-pit").all().find((e) => e.getAttribute && e.getAttribute("aria-label") === "Remove Heron").click();
  await settle();
  assert.equal(sent(f, "list_bots").length, 2);
  assert.match(msgOf(sectionNamed(body, "Bots in duel-pit")).textContent, /no bot of that name/);
  // Match sizes: the ninth team.
  const g = fakeSite();
  const b2 = await openArena(g);
  g.refuse.set_bots = ["limit_reached", { limit: "matches" }];
  const m = sectionNamed(b2, "Match sizes");
  inputByLabel(m, "Team").value = "9";
  inputByLabel(m, "Players it fields").value = "2";
  await m.querySelector(".bt-match").fire("submit");
  await settle();
  assert.match(msgOf(m).textContent, /8 teams have a match size already/);
});

test("an owner without an open arena is told how bots are managed", async () => {
  const f = fakeSite({ arenas: [{ name: "old-pit", owner: "nova", state: "archived", template: "default", pitch: "Old.", reason: null }] });
  const root = await openTab(f);
  const body = root.querySelector("#zone-body");
  assert.equal(body.button("Bots in old-pit"), null);
  assert.ok(body.textContent.includes("You own or help with no open arena here."));
});

/* ------------------------------------------------ skill and senses (zone-link 0.11.0, 0.12.0) */

test("skill and senses options: Default first, levels above the arena's highest marked, Machine only when allowed", () => {
  assert.deepEqual(skillOptions({ default: "normal", max: "hard" }), [
    ["default", "Default (Normal)"], ["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"],
    ["expert", "Expert (this arena's highest is Hard)"],
  ]);
  assert.deepEqual(skillOptions(null), []);
  assert.deepEqual(sensesOptions({ default: "human", machine: true }).map(([v]) => v), ["default", "human", "machine"]);
  assert.deepEqual(sensesOptions({ default: "human", machine: false }), [["default", "Default (Human)"], ["human", "Human"]]);
  assert.deepEqual(sensesOptions({ default: "human", machine: false }, "machine").map(([v]) => v), ["default", "human", "machine"], "a bot that has it still says so");
  assert.equal(skillsOf({ skills: { default: "normal", max: "godlike" } }), null, "a level the page does not know: no field");
  assert.equal(sensesOf({ senses: { default: "human" } }), null);
  assert.equal(levelLine({ skills: { default: "normal", max: "expert" }, senses: { default: "human", machine: false } }),
    "Default skill Normal, highest Expert. Default senses Human; machine senses not allowed here.");
  assert.equal(levelLine({}), "");
});

test("an add change carries skill and senses only when the zone has them; Default is left out", () => {
  const form = { bot: "Rook", ship: "1", behaviour: "roam", team: "1", priority: "5", skill: "hard", senses: "machine" };
  assert.deepEqual(Object.keys(addChange(form).change), ["do", "bot", "ship", "behaviour", "team", "priority"], "a 0.10 zone: nothing new");
  assert.equal(addChange(form, { skills: { default: "normal", max: "expert" } }).change.skill, "hard");
  assert.equal(addChange(form, { skills: { default: "normal", max: "expert" } }).change.senses, undefined, "a 0.11 zone: no senses");
  const both = { skills: { default: "normal", max: "expert" }, senses: { default: "human", machine: true } };
  assert.equal(addChange(form, both).change.senses, "machine");
  const dflt = addChange({ ...form, skill: "default", senses: "default" }, both).change;
  assert.ok(!("skill" in dflt) && !("senses" in dflt), "default in add is as if left out");
});

const headOf = (body) => body.querySelector("table").all().filter((e) => e.tagName === "TH").map((e) => e._text);

test("a 0.10 zone: no Skill or Senses anywhere, and an add sends neither", async () => {
  const fetch = fakeSite({ link: "0.10" });
  const body = await openArena(fetch);
  assert.deepEqual(headOf(body), ["Name", "Ship", "Does", "Team", "Priority", "State", "Added by", ""]);
  const add = sectionNamed(body, "Add a bot");
  assert.equal(inputByLabel(add, "Skill").parent.hidden, true);
  assert.equal(inputByLabel(add, "Senses").parent.hidden, true);
  assert.doesNotMatch(body.querySelector(".bt-room").textContent, /skill|senses/i);
  await inputByLabel(add, "Name").type_("Rook");
  await add.querySelector("form").fire("submit");
  await settle();
  const c = sent(fetch, "set_bots").at(-1).changes[0];
  assert.ok(!("skill" in c) && !("senses" in c));
  assert.ok(fetch.arena.bots.some((b) => b.name === "Rook"), "the zone took it");
});

test("a 0.11 zone: Skill in the form and on each row, sent as skill; no Senses", async () => {
  const fetch = fakeSite({ link: "0.11", bots: [{ ...BOTS()[0], skill: "expert" }, BOTS()[1]] });
  const body = await openArena(fetch);
  assert.deepEqual(headOf(body), ["Name", "Ship", "Does", "Skill", "Team", "Priority", "State", "Added by", ""]);
  assert.match(body.querySelector(".bt-room").textContent, /Default skill Normal, highest Hard\./);
  const rowSel = (name) => body.all().find((e) => e.tagName === "SELECT" && e.dataset.skill === name);
  assert.equal(rowSel("Kestrel").value, "expert");
  assert.equal(rowSel("Heron").value, "default", "a bot on the arena's default");
  assert.match(rowSel("Heron").textContent, /Expert \(this arena's highest is Hard\)/);
  const add = sectionNamed(body, "Add a bot");
  assert.equal(inputByLabel(add, "Skill").parent.hidden, false);
  assert.equal(inputByLabel(add, "Senses").parent.hidden, true);
  assert.equal(inputByLabel(add, "Skill").value, "default");
  await inputByLabel(add, "Name").type_("Rook");
  inputByLabel(add, "Skill").value = "easy";
  await add.querySelector("form").fire("submit");
  await settle();
  assert.equal(sent(fetch, "set_bots").at(-1).changes[0].skill, "easy");
  assert.ok(!("senses" in sent(fetch, "set_bots").at(-1).changes[0]));
  // a row's skill back to the arena's default: one set, team and priority as they were
  const k = rowSel("Kestrel");
  k.value = "default";
  await k.fire("change");
  await settle();
  assert.deepEqual(sent(fetch, "set_bots").at(-1).changes, [{ do: "set", bot: "Kestrel", team: 0, priority: 7, skill: "default" }]);
  assert.equal(fetch.arena.bots.find((b) => b.name === "Kestrel").skill, undefined);
  assert.equal(rowSel("Kestrel").value, "default");
});

test("a 0.12 zone: Senses too, Machine only when the arena allows it; a refused change puts the select back", async () => {
  const fetch = fakeSite({ link: "0.12" });
  const body = await openArena(fetch);
  assert.deepEqual(headOf(body), ["Name", "Ship", "Does", "Skill", "Senses", "Team", "Priority", "State", "Added by", ""]);
  assert.match(body.querySelector(".bt-room").textContent, /Default senses Human; machine senses allowed\./);
  const add = sectionNamed(body, "Add a bot");
  assert.deepEqual(inputByLabel(add, "Senses").children.map((o) => o.value), ["default", "human", "machine"]);
  await inputByLabel(add, "Name").type_("Bishop");
  inputByLabel(add, "Skill").value = "hard";
  inputByLabel(add, "Senses").value = "machine";
  await add.querySelector("form").fire("submit");
  await settle();
  const c = sent(fetch, "set_bots").at(-1).changes[0];
  assert.equal(c.skill, "hard");
  assert.equal(c.senses, "machine");
  const sel = body.all().find((e) => e.tagName === "SELECT" && e.dataset.senses === "Bishop");
  assert.equal(sel.value, "machine");
  fetch.refuse.set_bots = ["forbidden"];
  sel.value = "human";
  await sel.fire("change");
  await settle();
  assert.deepEqual(sent(fetch, "set_bots").at(-1).changes, [{ do: "set", bot: "Bishop", team: 0, priority: 5, senses: "human" }]);
  assert.equal(sel.value, "machine", "the zone said no: the row shows what the bot has");
  assert.match(msgOf(sectionNamed(body, "Bots")).textContent, /doesn't let you manage bots here/);
});
