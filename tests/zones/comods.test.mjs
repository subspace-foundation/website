// Unit tests for co-moderators (static/zone-arenas.js, zone-link 0.10.0): an owner names and removes
// them on the arena's page on My arenas; a co-moderator sees the arenas they help with under
// "Helping" on My zones' Arena requests tab, with a link to each one's page and a way to step down,
// and has a co-moderator's editors there. Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { page, tick, openArenaPage } from "./dom.mjs";
import { ownerEditors } from "./editors.mjs";
import { mount } from "../../static/zones.js";
import { mount as mountArenas } from "../../static/my-arenas.js";
import {
  zoneHasComods, comodsMax, comodsOf, playerProblem, myComodName, comodRefusal, eventWords,
  COMODS_DEFAULT, PLAYER_MAX,
} from "../../static/zone-arenas.js";
import { comodKinds } from "../../static/zone-owner.js";

const settle = async (n = 40) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";
const ZONE = { zone_id: ZID, owner: false, online: true, software: "oss-server 0.6.0", ops: [], scopes: ["read", "arenas"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const OPS = ["zone_info", "list_my_arenas", "arena_log", "add_arena_comod", "remove_arena_comod", "list_bots", "set_bots"];
const policy = (more = {}) => ({ mode: "auto", per_player: 1, per_day: 5, archive_after_days: 30, templates: ["default"], owner_writes: ["settings", "map", "files", "pack", "bots"], comods_max: 2, ...more });
const rec = (name, owner, comods = [], state = "active") => {
  const r = { name, owner, state, template: "default", pitch: `${name} pitch.`, reason: null };
  if (comods.length) r.comods = comods;
  return r;
};

/** The site service and a zone where Nova (the bound player) owns duel-pit and helps with
    race, owned by vega. The zone keeps the co-moderators. `refuse`: an op's zone refusal. */
function fakeSite({ refuse = {}, more = {}, ops = OPS, owned = [rec("duel-pit", "nova", ["rhea"])], helping = [rec("race", "vega", ["nova", "lyra"])] } = {}) {
  const calls = [];
  const recs = new Map([...owned, ...helping].map((r) => [r.name, structuredClone(r)]));
  const zoneError = (zone_code, detail = {}) => [zone_code === "not_comod" ? 404 : 409,
    { error: { code: "zone_error", message: "The zone said no.", zone_code, detail } }];
  const answer = (op, a) => {
    if (refuse[op]) return zoneError(...refuse[op]);
    const r = recs.get(a.name);
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ["read", "arenas"], ops, arenas: policy(more) } }];
      case "list_my_arenas": {
        const mine = [...recs.values()].filter((x) => x.owner === "nova");
        const help = [...recs.values()].filter((x) => (x.comods || []).includes("nova"));
        return [200, { ok: help.length ? { arenas: mine, helping: help } : { arenas: mine } }];
      }
      case "arena_log": return [200, { ok: { events: [] } }];
      case "arena_content": return [200, { ok: { arena: a.name, settings: [{ section: "Misc", key: "GreetMessage", type: { type: "text", max: 40 }, value: "Hi." }], map: null, pending_map: null, files: [], pack: null } }];
      case "add_arena_comod": {
        const name = a.player.toLowerCase();
        if ((r.comods || []).includes(name) || r.owner === name) return zoneError("wrong_state");
        r.comods = [...(r.comods || []), name];
        return [200, { ok: { arena: r } }];
      }
      case "remove_arena_comod": {
        const name = a.player.toLowerCase();
        if (!(r.comods || []).includes(name)) return zoneError("not_comod");
        r.comods = r.comods.filter((n) => n !== name);
        if (!r.comods.length) delete r.comods;
        return [200, { ok: { arena: r } }];
      }
      case "list_bots": return [200, { ok: { arena: a.name, bots: [], matches: [], max: 8, limits: { arena: 8, zone: 32, player: null }, zone_bots: 0, your_bots: 0 } }];
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ key: `${init.method} ${path}`, body });
    let res;
    if (path === "/api/me/zones") res = [200, { zones: [ZONE] }];
    else if (path === `/api/me/zones/${ZID}/ops`) res = answer(body.op, body.args || {});
    else res = [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  fetch.recs = recs;
  return fetch;
}

/** An arena's page on My arenas, at its Overview: the owner's Co-moderators part. */
async function openArena(fetch, arena = "duel-pit") {
  const { arena: box } = await openArenaPage(mountArenas, fetch, `#zone=${ZID}&arena=${arena}`);
  return box;
}
async function openTab(fetch, tab = "requests") {
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: `#zone=${ZID}&tab=${tab}` }, window: {} });
  await settle();
  return root.querySelector("#zone-body");
}
const sent = (fetch, op) => fetch.calls.filter((c) => c.key.endsWith("/ops") && c.body.op === op).map((c) => c.body.args);
const section = (body, title) => body.all().find((e) => e.tagName === "SECTION" && e.children[0] && e.children[0]._text === title);
const group = (node, title) => node.all().find((e) => e.getAttribute("role") === "group" && e.children[0] && e.children[0]._text === title);
const byLabel = (node, label) => node.all().find((e) => e.tagName === "BUTTON" && e.getAttribute("aria-label") === label);
const inputs = (node) => node.all().filter((e) => e.tagName === "INPUT");

/* ------------------------------------------------------------ pure parts */

test("a zone takes co-moderators when its zone_info lists both ops; its limit, or the default", () => {
  assert.equal(zoneHasComods({ ops: ["add_arena_comod", "remove_arena_comod"] }), true);
  assert.equal(zoneHasComods({ ops: ["add_arena_comod"] }), false);
  assert.equal(zoneHasComods({}), false);
  assert.equal(zoneHasComods(null), false);
  assert.equal(comodsMax({ comods_max: 3 }), 3);
  assert.equal(comodsMax({ comods_max: 0 }), 0);
  assert.equal(comodsMax({ comods_max: -1 }), COMODS_DEFAULT);
  assert.equal(comodsMax(null), COMODS_DEFAULT);
  assert.deepEqual(comodsOf({ comods: ["rhea", 7, "lyra"] }), ["rhea", "lyra"]);
  assert.deepEqual(comodsOf({}), []);
});

test("a player's name is checked before the zone is asked", () => {
  assert.equal(playerProblem("Rhea"), "");
  assert.equal(playerProblem("x".repeat(PLAYER_MAX)), "");
  assert.match(playerProblem("  "), /Give the player's name/);
  assert.match(playerProblem("x".repeat(PLAYER_MAX + 1)), /At most 24 characters; this is 25/);
  assert.match(playerProblem("a\u0007b"), /one line/);
});

test("the account's own name among an arena's co-moderators", () => {
  const r = { comods: ["nova", "lyra"] };
  assert.equal(myComodName(r, [{ name: "Orion" }, { name: "Nova" }]), "Nova");
  assert.equal(myComodName(r, [{ name: "Orion" }]), "");
  assert.equal(myComodName({}, [{ name: "Nova" }]), "");
});

test("a co-moderator gets the settings editor only, of those the zone allows", () => {
  assert.deepEqual([...comodKinds({ owner_writes: ["settings", "map", "files", "pack", "bots"] })], ["settings"]);
  assert.deepEqual([...comodKinds({ owner_writes: ["map"] })], []);
  assert.deepEqual([...comodKinds(null)], []);
});

test("each co-moderator refusal has its own plain sentence", () => {
  const zr = (zone_code, detail = {}) => ({ ok: false, error: { code: "zone_error", message: "x" }, data: { error: { code: "zone_error", zone_code, detail } } });
  const fallback = () => "FALLBACK";
  assert.match(comodRefusal(zr("not_comod"), fallback, 2), /is not a co-moderator of this arena/);
  assert.match(comodRefusal(zr("limit_reached", { limit: "comods" }), fallback, 2), /as many co-moderators as the zone allows: 2\. Remove one/);
  assert.match(comodRefusal(zr("limit_reached", { limit: "comods" }), fallback), /as many co-moderators as the zone allows\. Remove one/);
  assert.match(comodRefusal(zr("limit_reached", { limit: "per_minute" }), fallback, 2), /Try again in a minute/);
  assert.match(comodRefusal(zr("wrong_state"), fallback, 2), /already owns this arena or helps with it/);
  assert.match(comodRefusal(zr("forbidden"), fallback, 2), /Only the arena's owner/);
  assert.match(comodRefusal(zr("unknown_player"), fallback, 2), /knows no player of that name/);
  assert.equal(comodRefusal({ ok: false, error: { code: "zone_offline" } }, fallback, 2), "FALLBACK");
  for (const code of ["not_comod", "wrong_state", "forbidden"]) {
    assert.doesNotMatch(comodRefusal(zr(code), fallback, 2), /comod|_arena|zone_error/, code);
  }
});

test("the log says who named, removed or stepped down", () => {
  const e = (change, by = "nova") => eventWords({ arena: "duel-pit", owner: "nova", by, reason: null, kind: "changed", change: { what: "comods", ...change } });
  assert.equal(e({ added: "rhea" }), "nova named rhea a co-moderator of duel-pit");
  assert.equal(e({ removed: "rhea" }), "nova removed rhea as a co-moderator of duel-pit");
  assert.equal(e({ removed: "rhea" }, "rhea"), "rhea stepped down as a co-moderator of duel-pit");
});

/* ------------------------------------------------------------ the owner */

test("an owner sees the arena's co-moderators on its page, removes one and names another", async () => {
  const fetch = fakeSite();
  const body = await openArena(fetch);
  const part = group(body, "Co-moderators");
  assert.ok(part, "the owner's part on the Overview");
  assert.match(part.textContent, /A co-moderator may change the arena's settings, its bundles' settings and its bots/);
  assert.match(part.textContent, /rhea/);
  assert.match(part.textContent, /1 of 2 named/);

  await byLabel(part, "Remove rhea from duel-pit").click();
  await settle();
  assert.deepEqual(sent(fetch, "remove_arena_comod"), [{ name: "duel-pit", player: "rhea" }]);
  assert.match(part.textContent, /rhea is no longer a co-moderator of duel-pit\./);
  assert.match(part.textContent, /None yet\./);

  // A name that breaks the rules is not sent; a good one is, as typed.
  const [i] = inputs(part);
  const form = part.querySelector("form");
  await i.type_("   ");
  await form.fire("submit");
  assert.match(part.textContent, /Give the player's name/);
  assert.equal(i.getAttribute("aria-invalid"), "true");
  assert.equal(sent(fetch, "add_arena_comod").length, 0);
  await i.type_(" Lyra ");
  await form.fire("submit");
  await settle();
  assert.deepEqual(sent(fetch, "add_arena_comod"), [{ name: "duel-pit", player: "Lyra" }]);
  assert.match(part.textContent, /Lyra is now a co-moderator of duel-pit\./);
  assert.deepEqual(fetch.recs.get("duel-pit").comods, ["lyra"]);
});

test("at the zone's limit the form is closed, and with a limit of 0 there is none", async () => {
  const full = fakeSite({ owned: [rec("duel-pit", "nova", ["rhea", "lyra"])] });
  let part = group(await openArena(full), "Co-moderators");
  const [i] = inputs(part);
  assert.equal(i.disabled, true);
  assert.equal(part.button("Add").disabled, true);
  assert.match(part.textContent, /duel-pit has as many co-moderators as the zone allows: 2\. Remove one/);

  part = group(await openArena(fakeSite({ more: { comods_max: 0 } })), "Co-moderators");
  assert.match(part.textContent, /lets owners name no co-moderators/);
  assert.equal(part.querySelector("form"), null);
});

test("a zone without the co-moderator ops shows no co-moderators and no Helping", async () => {
  // A zone before 0.10.0: no co-moderator ops, and list_my_arenas has no `helping`.
  const fetch = fakeSite({ ops: ["zone_info", "list_my_arenas", "arena_log"], helping: [] });
  assert.equal(group(await openArena(fetch), "Co-moderators"), undefined);
  const body = await openTab(fetch);
  assert.doesNotMatch(section(body, "Your arenas").textContent, /co-moderator/i);
  assert.equal(section(body, "Helping").hidden, true);
});

test("the co-moderators part is the owner's: a co-moderator's page of the arena has none", async () => {
  const body = await openArena(fakeSite(), "race");
  assert.equal(group(body, "Co-moderators"), undefined);
  assert.match(body.textContent, /To stop helping with this arena, step down on My zones \(Arena requests\)\./);
  assert.equal(body.link("My zones").href, `/zones/#zone=${ZID}&tab=requests`);
});

test("refusals of the co-moderator ops are said plainly and bring the lists up to date", async () => {
  for (const [refusal, says] of [
    [["unknown_player"], /knows no player of that name/],
    [["limit_reached", { limit: "comods" }], /as many co-moderators as the zone allows: 2/],
    [["wrong_state"], /already owns this arena or helps with it/],
  ]) {
    const fetch = fakeSite({ refuse: { add_arena_comod: refusal } });
    const part = group(await openArena(fetch), "Co-moderators");
    const [i] = inputs(part);
    await i.type_("orion");
    await part.querySelector("form").fire("submit");
    await settle();
    assert.match(part.textContent, says, refusal[0]);
  }
  const fetch = fakeSite({ refuse: { remove_arena_comod: ["not_comod"] } });
  const part = group(await openArena(fetch), "Co-moderators");
  const before = fetch.calls.filter((c) => c.body && c.body.op === "list_my_arenas").length;
  await byLabel(part, "Remove rhea from duel-pit").click();
  await settle();
  assert.match(part.textContent, /is not a co-moderator of this arena/);
  assert.ok(fetch.calls.filter((c) => c.body && c.body.op === "list_my_arenas").length > before, "the lists were read again");
});

/* ------------------------------------------------------------ the co-moderator */

test("a co-moderator sees the arenas they help with, each linked to its page, and changes settings and nothing more", async () => {
  const fetch = fakeSite();
  const body = await openTab(fetch);
  const help = section(body, "Helping");
  assert.equal(help.hidden, false);
  assert.match(help.textContent, /Arenas whose owners named you a co-moderator/);
  assert.match(help.textContent, /race/);
  assert.match(help.textContent, /vega/);
  assert.match(help.textContent, /race pitch\./);
  assert.equal(help.link("Open race").href, `/my-arenas/#zone=${ZID}&arena=race`);
  assert.equal(help.querySelector(".ow-editors"), null, "no editors on My zones");
  const box = await ownerEditors(fetch, ZID, { arena: "race", comod: true });
  const parts = box.all().filter((e) => e.className === "ow-part").map((e) => e.children[0]._text);
  assert.deepEqual(parts, ["Settings", "Controls"], "no map, files or graphics: a co-moderator uploads nothing");
  assert.deepEqual(sent(fetch, "arena_content").at(-1), { name: "race" }, "the helped arena's editors read it");
});

test("a co-moderator steps down after saying so, as their own bound name", async () => {
  const fetch = fakeSite();
  const body = await openTab(fetch);
  const help = section(body, "Helping");
  await byLabel(help, "Step down from race").click();
  assert.match(help.textContent, /Stop helping with race\? Only its owner can name you again\./);
  assert.equal(sent(fetch, "remove_arena_comod").length, 0, "nothing is sent on the first click");
  await help.button("Step down from race").click();
  await settle();
  assert.deepEqual(sent(fetch, "remove_arena_comod"), [{ name: "race", player: "Nova" }]);
  assert.match(help.textContent, /You no longer help with race\./);
  assert.equal(section(body, "Helping").hidden, true, "nothing left to help with");
});

test("without settings from the site a co-moderator gets no editors, and is told why", async () => {
  const fetch = fakeSite({ more: { owner_writes: ["map", "bots"] } });
  const help = section(await openTab(fetch), "Helping");
  assert.ok(help.link("Open race"), "the arena's page still shows it");
  assert.ok(byLabel(help, "Step down from race"), "stepping down needs no editor");
  const box = await ownerEditors(fetch, ZID, { arena: "race", comod: true });
  assert.equal(box.querySelector(".ow-part"), null);
  assert.match(box.textContent, /has not turned on settings changes from the site/);
});

test("the Bots tab of an arena a player helps with opens on it", async () => {
  const { arena } = await openArenaPage(mountArenas, fakeSite(), `#zone=${ZID}&arena=race&tab=bots`);
  assert.ok(arena.button("Bots in race"));
  assert.match(arena.textContent, /Bots in race/);
});
