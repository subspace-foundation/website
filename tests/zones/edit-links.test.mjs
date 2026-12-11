// Edit links (#113, #252): an address for each arena's page on My arenas and each installed
// feature on My zones, and the older My zones addresses of an arena's editors, which now go to the
// arena's page. Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { page, tick, openArenaPage } from "./dom.mjs";
import { mount, parseRoute, routeHash, oldRoute, arenaPage } from "../../static/zones.js";
import { mount as mountArenas } from "../../static/my-arenas.js";

const settle = async (n = 80) => { for (let i = 0; i < n; i++) await tick(); };
const ZID = "z0011223344556677";
const ZONE = { zone_id: ZID, owner: false, online: true, software: "oss-server 0.7.0", ops: [], scopes: ["read", "arenas", "features"], linked_at: 1800000000, seen_at: 1800000100, bindings: [{ binding: "b1", name: "Nova", bound_at: 1800000000 }] };
const OPS = ["zone_info", "list_my_arenas", "arena_log", "arena_content", "install_arena_feature", "set_arena_feature_settings", "remove_arena_feature"];
const FLAG = { id: "example.flag-run", version: "1.0.0", name: "Flag run", summary: "Carry the flag home.", settings: [{ key: "Captures", type: "int", label: "Captures to win", min: 1, max: 20, default: 3 }], owner: { settings: { Captures: { max: 10 } } }, pack_settings: {}, versions: {} };
const ROUND = { id: "example.round-mode", version: "0.2.0", name: "Round mode", summary: "Rounds.", settings: [{ key: "RoundSecs", type: "int", label: "Round length", min: 10, max: 3600, default: 600 }], owner: { settings: { RoundSecs: {} } }, pack_settings: {}, versions: {} };
const HUD = { id: "example.round-hud", version: "1.0.0", name: "Round HUD", summary: "A clock.", settings: [], owner: null, pack_settings: {}, versions: {} };
const rec = (name, owner) => ({ name, owner, state: "active", template: "default", pitch: "", reason: null });
const own = (f) => ({ id: f.id, version: f.version, sha256: "a".repeat(64), name: f.name, module: "m", pack: null, settings: {}, state: "running", error: null });

/** Nova owns duel-pit, which runs Round mode of its own; the zone runs Round HUD everywhere. */
function fakeSite({ staff = true, ownerFeatures = true } = {}) {
  const calls = [];
  const zoneFeature = { id: HUD.id, name: HUD.name, version: HUD.version, scope: "zone", arenas: [], status: [], settings: {} };
  const answer = (op, a) => {
    switch (op) {
      case "zone_info": return [200, { ok: { name: "Test Zone", scopes: ZONE.scopes, ops: ownerFeatures ? OPS : OPS.slice(0, 4), arenas: { mode: "auto", owner_writes: ["settings"], owner_may: "listed", owner_list: [FLAG.id, ROUND.id], features_max: 3 } } }];
      case "list_my_arenas": return [200, { ok: { arenas: [rec("duel-pit", "nova")], helping: [] } }];
      case "arena_log": return [200, { ok: { events: [] } }];
      case "arena_content": return [200, { ok: { arena: a.name, settings: [], map: null, pending_map: null, files: [], pack: null, features: [own(ROUND)] } }];
      case "list_features": return staff ? [200, { ok: { features: [zoneFeature], blocked: false } }] : [409, { error: { code: "zone_error", message: "", zone_code: "forbidden" } }];
      case "list_arenas": return [200, { ok: { arenas: [{ name: "duel-pit", players: 0 }] } }];
      default: return [400, { error: { code: "bad_request", message: "" } }];
    }
  };
  const fetch = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ key: `${init.method} ${path}`, body });
    let res;
    if (path === "/api/me/zones") res = [200, { zones: [ZONE] }];
    else if (path === `/api/me/zones/${ZID}/ops`) res = answer(body.op, body.args || {});
    else if (path === `/api/me/zones/${ZID}/catalogue`) res = [200, { features: [FLAG, ROUND, HUD], blocked: false, installed_known: true }];
    else res = [404, { error: { code: "not_found", message: "" } }];
    const [status, data] = res;
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => data };
  };
  fetch.calls = calls;
  return fetch;
}

async function open(fetch, hash, history) {
  const { doc, root } = page();
  const loc = { hash, replace(u) { this.replaced = u; } };
  mount(doc, { fetch, location: loc, window: {}, history });
  await settle();
  return { body: root.querySelector("#zone-body"), root, doc, loc };
}
/** An arena's page on My arenas at `hash`. */
async function openArena(fetch, hash) {
  const { arena, list } = await openArenaPage(mountArenas, fetch, hash);
  return arena.hidden ? list : arena;
}
const group = (node, title) => node.all().find((e) => e.getAttribute("role") === "group" && e.children[0] && e.children[0]._text === title);

/* ------------------------------------------------------------ addresses */

test("the older addresses of an arena's views go to its page on My arenas", () => {
  const Z = "z1";
  for (const [old, now] of [
    [`#zone=${Z}&arena=Duel-Pit`, `/my-arenas/#zone=${Z}&arena=duel-pit`],
    [`#zone=${Z}&tab=owned&arena=duel-pit`, `/my-arenas/#zone=${Z}&arena=duel-pit`],
    [`#zone=${Z}&tab=owned&arena=duel-pit&edit=features`, `/my-arenas/#zone=${Z}&arena=duel-pit&tab=mode`],
    [`#zone=${Z}&tab=owned&arena=duel-pit&edit=features&add=example.flag-run`, `/my-arenas/#zone=${Z}&arena=duel-pit&add=example.flag-run`],
    [`#zone=${Z}&tab=owned&add=example.flag-run&mode=Ab0`, `/my-arenas/#zone=${Z}&add=example.flag-run&mode=Ab0`],
    [`#zone-name=Wormhole&tab=owned`, `/my-arenas/#zone-name=Wormhole`],
    [`#zone-name=Wormhole&tab=owned&arena=duel-pit&edit=features&add=a.b`, `/my-arenas/#zone-name=Wormhole&arena=duel-pit&add=a.b`],
    [`#zone=${Z}&tab=owned`, `/zones/#zone=${Z}&tab=requests`],
    [`#zone=${Z}&tab=bots`, `/my-arenas/#zone=${Z}&tab=bots`],
  ]) assert.equal(oldRoute(old), now, old);
  for (const stays of [`#zone=${Z}`, `#zone=${Z}&tab=features&add=a.b`, `#zone=${Z}&tab=requests`, "", "#zone-name=Wormhole"]) {
    assert.equal(oldRoute(stays), "", stays);
  }
  assert.equal(oldRoute(`#zone=${Z}&tab=owned&arena=../x`), `/zones/#zone=${Z}&tab=requests`, "never a path");
  assert.doesNotMatch(oldRoute(`#zone=${Z}&tab=owned&arena=duel-pit&edit=features&add=../x`), /add=/, "ids as feature.toml has them");
  assert.equal(oldRoute(`#zone=${Z}&tab=owned&arena=duel-pit&edit=map`), `/my-arenas/#zone=${Z}&arena=duel-pit`, "only the Bundles part has its own tab");
});

test("routes: My zones keeps its tabs; an arena's page has an address of its own", () => {
  assert.deepEqual(parseRoute("#zone=z1&tab=owned"), { zone: "z1", arena: "", tab: "", add: "", update: "", manage: "" }, "no Owned arenas tab");
  assert.equal(parseRoute("#zone=z1&tab=bots").tab, "", "no Bots tab");
  assert.equal(parseRoute("#zone=z1&tab=requests").tab, "requests");
  assert.equal(arenaPage({ zone: "z1", arena: "duel-pit" }), "/my-arenas/#zone=z1&arena=duel-pit");
  assert.equal(arenaPage({ zone: "z1", arena: "duel-pit", tab: "mode" }), "/my-arenas/#zone=z1&arena=duel-pit&tab=mode");
  assert.equal(arenaPage({ zone: "z1", arena: "duel-pit", tab: "mode", add: "a.b" }), "/my-arenas/#zone=z1&arena=duel-pit&add=a.b");
  assert.equal(arenaPage({ zone: "z1" }), "/my-arenas/#zone=z1");
  assert.equal(arenaPage({}), "/my-arenas/");
});

test("routes: an installed bundle's settings on the Bundles tab", () => {
  assert.deepEqual(parseRoute("#zone=z1&tab=features&manage=example.round-hud"),
    { zone: "z1", arena: "", tab: "features", add: "", update: "", manage: "example.round-hud" });
  assert.equal(routeHash({ zone: "z1", tab: "features", manage: "a.b" }), "#zone=z1&tab=features&manage=a.b");
  assert.equal(parseRoute("#zone=z1&tab=requests&manage=a.b").manage, "", "only on the Bundles tab");
});

test("an old address on My zones is replaced with where it goes, with no view drawn", async () => {
  const { loc, body } = await open(fakeSite(), `#zone=${ZID}&tab=owned&arena=duel-pit&edit=features&add=example.flag-run`);
  assert.equal(loc.replaced, `/my-arenas/#zone=${ZID}&arena=duel-pit&add=example.flag-run`);
  assert.equal(body.children.length, 0);
});

test("the Arena requests tab links each open arena of yours to its page, and edits nothing", async () => {
  const fetch = fakeSite();
  const { body } = await open(fetch, `#zone=${ZID}&tab=requests`);
  assert.equal(body.link("Open duel-pit").href, `/my-arenas/#zone=${ZID}&arena=duel-pit`);
  assert.equal(body.querySelector(".ow-editors"), null);
  assert.equal(body.link("Edit duel-pit"), null);
  assert.ok(!fetch.calls.some((c) => c.body && c.body.op === "arena_content"), "no arena is read for editing");
});

test("the zone's Arenas table links each arena to its page", async () => {
  const { body } = await open(fakeSite(), `#zone=${ZID}`);
  assert.equal(body.link("duel-pit").href, `/my-arenas/#zone=${ZID}&arena=duel-pit`);
  const tabs = body.querySelector(".mz-tabs").children.map((a) => a.textContent);
  assert.deepEqual(tabs, ["Arenas", "Bundles", "Arena requests"]);
});

test("the address opens the arena's Game mode tab, with the bundle picked in Add", async () => {
  const body = await openArena(fakeSite(), `#zone=${ZID}&arena=duel-pit&add=example.flag-run`);
  const part = group(body, "Bundles");
  assert.ok(part);
  assert.equal(part.querySelector(".of-add").querySelector("select").value, "example.flag-run");
  // The game mode wizard opens on its first question, with the linked feature picked.
  assert.match(part.textContent, /First time adding a game mode\?/);
  assert.match(part.textContent, /You picked Flag run\./);
  await part.button("I know what I'm doing").click();
  assert.ok(part.button("Add Flag run to duel-pit"), "the picked bundle's Add is ready");
});

test("an Add the arena can't take is said plainly", async () => {
  const body = await openArena(fakeSite(), `#zone=${ZID}&arena=duel-pit&add=example.round-hud`);
  assert.match(body.textContent, /example\.round-hud can't be added here now/);
});

test("without owner bundles, the Game mode tab says why", async () => {
  const body = await openArena(fakeSite({ ownerFeatures: false }), `#zone=${ZID}&arena=duel-pit&tab=mode`);
  assert.match(body.textContent, /doesn't let arena owners add game modes or bundles from the site/);
});

/* ------------------------------------------------------------ the Features tab */

test("&manage= opens an installed bundle's settings; one not installed is said", async () => {
  let { body } = await open(fakeSite(), `#zone=${ZID}&tab=features&manage=example.round-hud`);
  const manage = body.querySelector(".fx-manage");
  assert.equal(manage.hidden, false);
  assert.match(manage.textContent, /Configure Round HUD/);
  let root;
  ({ body, root } = await open(fakeSite(), `#zone=${ZID}&tab=features&manage=example.flag-run`));
  assert.equal(body.querySelector(".fx-manage").hidden, true);
  assert.match(root.querySelector("#zone-state").textContent, /example\.flag-run is not installed in this zone/);
});

