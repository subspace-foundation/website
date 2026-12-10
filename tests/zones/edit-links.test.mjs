// Edit links on My zones (#113): an address for each arena's editors and each installed feature,
// and the Owned arenas tab listing what runs in each of your arenas, each with Edit.
// Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { page, tick } from "./dom.mjs";
import { mount, parseRoute, routeHash } from "../../static/zones.js";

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
  mount(doc, { fetch, location: { hash }, window: {}, history });
  await settle();
  return { body: root.querySelector("#zone-body"), root, doc };
}
const group = (node, title) => node.all().find((e) => e.getAttribute("role") === "group" && e.children[0] && e.children[0]._text === title);

/* ------------------------------------------------------------ addresses */

test("routes: an arena's editors, their Features part and a feature's Add there", () => {
  const blank = { zone: "", arena: "", tab: "", add: "", update: "", manage: "", own: "", edit: "" };
  assert.deepEqual(parseRoute("#zone=z1&tab=owned&arena=Duel-Pit"), { ...blank, zone: "z1", tab: "owned", own: "duel-pit" });
  assert.deepEqual(parseRoute("#zone=z1&tab=owned&arena=duel-pit&edit=features&add=example.flag-run"),
    { ...blank, zone: "z1", tab: "owned", own: "duel-pit", edit: "features", add: "example.flag-run" });
  assert.equal(parseRoute("#zone=z1&tab=owned&edit=features").edit, "", "edit needs an arena");
  assert.equal(parseRoute("#zone=z1&tab=owned&add=example.x").add, "", "add needs an arena");
  assert.equal(parseRoute("#zone=z1&tab=owned&arena=duel-pit&edit=map").edit, "", "only the Features part");
  assert.equal(parseRoute("#zone=z1&tab=owned&arena=../x").own, "", "never a path");
  assert.equal(parseRoute("#zone=z1&tab=owned&arena=duel-pit&add=../x").add, "", "ids as feature.toml has them");
  assert.equal(routeHash({ zone: "z1", tab: "owned", own: "duel-pit" }), "#zone=z1&tab=owned&arena=duel-pit");
  assert.equal(routeHash({ zone: "z1", tab: "owned", own: "duel-pit", add: "a.b" }), "#zone=z1&tab=owned&arena=duel-pit&edit=features&add=a.b", "an Add is in the Features part");
  for (const v of [{ zone: "z1", tab: "owned", own: "duel-pit", edit: "features" }, { zone: "z1", tab: "owned", own: "duel-pit", edit: "features", add: "a.b" }]) {
    const back = parseRoute(routeHash(v));
    assert.deepEqual([back.own, back.edit, back.add], [v.own, v.edit, v.add || ""]);
  }
});

test("routes: an installed feature's settings on the Features tab", () => {
  assert.equal(parseRoute("#zone=z1&tab=features&manage=example.round-hud").manage, "example.round-hud");
  assert.equal(parseRoute("#zone=z1&tab=features&add=a.b&manage=a.b").manage, "", "one at a time: Add wins");
  assert.equal(parseRoute("#zone=z1&tab=owned&manage=a.b").manage, "", "only on the Features tab");
  assert.equal(routeHash({ zone: "z1", tab: "features", manage: "a.b" }), "#zone=z1&tab=features&manage=a.b");
});

test("routes: #zone-name keeps the arena, the part and the Add", () => {
  const r = parseRoute("#zone-name=Wormhole&tab=owned&arena=duel-pit&edit=features&add=a.b");
  assert.deepEqual([r.zoneName, r.tab, r.own, r.edit, r.add], ["Wormhole", "owned", "duel-pit", "features", "a.b"]);
  assert.equal(routeHash({ ...r, zone: "z9", zoneName: "" }), "#zone=z9&tab=owned&arena=duel-pit&edit=features&add=a.b");
  assert.equal(routeHash({ zoneName: "Wormhole", tab: "owned" }), "#zone-name=Wormhole&tab=owned");
});

/* ------------------------------------------------------------ the Owned arenas tab */

test("each open arena has Edit, and lists its own features and the zone's, each with Edit", async () => {
  const { body } = await open(fakeSite(), `#zone=${ZID}&tab=owned`);
  const edit = body.link("Edit duel-pit");
  assert.ok(edit);
  assert.equal(edit.href, `#zone=${ZID}&tab=owned&arena=duel-pit`);
  const feats = body.querySelector(".ar-feats");
  assert.match(feats.textContent, /Running in duel-pit/);
  assert.equal(feats.link("Edit Round mode").href, `#zone=${ZID}&tab=owned&arena=duel-pit&edit=features`);
  assert.match(feats.textContent, /Round HUD 1\.0\.0 · added by the zone/);
  assert.equal(feats.link("Edit Round HUD").href, `#zone=${ZID}&tab=features&manage=example.round-hud`);
});

test("a player the zone doesn't show its features sees only their arena's own", async () => {
  const { body } = await open(fakeSite({ staff: false }), `#zone=${ZID}&tab=owned`);
  const feats = body.querySelector(".ar-feats");
  assert.match(feats.textContent, /Round mode/);
  assert.doesNotMatch(feats.textContent, /added by the zone/);
});

test("Edit opens the editors in place and puts their address in the bar", async () => {
  const hist = [];
  const { body } = await open(fakeSite(), `#zone=${ZID}&tab=owned`, { replaceState: (_s, _t, h) => hist.push(h) });
  await body.link("Edit duel-pit").click();
  await settle();
  assert.match(body.querySelector(".ow-editors").textContent, /Edit duel-pit/);
  assert.deepEqual(hist, [`#zone=${ZID}&tab=owned&arena=duel-pit`]);
});

test("the address opens the arena's editors at Features, with the feature picked in Add", async () => {
  const { body } = await open(fakeSite(), `#zone=${ZID}&tab=owned&arena=duel-pit&edit=features&add=example.flag-run`);
  const box = body.querySelector(".ow-editors");
  assert.match(box.textContent, /Edit duel-pit/);
  const part = group(box, "Features");
  assert.ok(part);
  assert.equal(part.querySelector(".of-add").querySelector("select").value, "example.flag-run");
  // The game mode wizard opens on its first question, with the linked feature picked.
  assert.match(part.textContent, /First time adding a game mode\?/);
  assert.match(part.textContent, /You picked Flag run\./);
  await part.button("I know what I'm doing").click();
  assert.ok(part.button("Add Flag run to duel-pit"), "the picked feature's Add is ready");
});

test("an Add the arena can't take, or an arena that isn't yours, is said plainly", async () => {
  let { body } = await open(fakeSite(), `#zone=${ZID}&tab=owned&arena=duel-pit&edit=features&add=example.round-hud`);
  assert.match(body.textContent, /example\.round-hud can't be added here now/);
  ({ body } = await open(fakeSite(), `#zone=${ZID}&tab=owned&arena=other&edit=features`));
  assert.match(body.textContent, /You have no open arena called other here/);
  assert.equal(body.querySelector(".ow-editors").children.length, 0);
});

test("without owner features, the Features address says why", async () => {
  const { body } = await open(fakeSite({ ownerFeatures: false }), `#zone=${ZID}&tab=owned&arena=duel-pit&edit=features`);
  assert.match(body.textContent, /doesn't let arena owners add features from the site/);
});

/* ------------------------------------------------------------ the Features tab */

test("&manage= opens an installed feature's settings; one not installed is said", async () => {
  let { body } = await open(fakeSite(), `#zone=${ZID}&tab=features&manage=example.round-hud`);
  const manage = body.querySelector(".fx-manage");
  assert.equal(manage.hidden, false);
  assert.match(manage.textContent, /Configure Round HUD/);
  let root;
  ({ body, root } = await open(fakeSite(), `#zone=${ZID}&tab=features&manage=example.flag-run`));
  assert.equal(body.querySelector(".fx-manage").hidden, true);
  assert.match(root.querySelector("#zone-state").textContent, /example\.flag-run is not installed in this zone/);
});

/* ------------------------------------------------------------ after an Add (#114) */

/** fakeSite, where Add puts the feature in the arena and the directory gives the arena a join link. */
function addingSite({ join = "https://play.example/duel-pit" } = {}) {
  const base = fakeSite();
  const runs = [own(ROUND)];
  const f = async (path, init) => {
    const body = init.body ? JSON.parse(init.body) : undefined;
    const reply = (status, data) => { base.calls.push({ key: `${init.method} ${path}`, body }); return { ok: status < 300, status, headers: { get: () => null }, json: async () => data }; };
    if (body && body.op === "install_arena_feature") { runs.push(own(FLAG)); return reply(200, { ok: { feature: own(FLAG) } }); }
    if (body && body.op === "arena_content") return reply(200, { ok: { arena: body.args.name, settings: [], map: null, pending_map: null, files: [], pack: null, features: runs.slice() } });
    if (path.startsWith("/api/arenas?")) return reply(200, { arenas: [{ arena: "duel-pit", owner: "nova", zone: { id: ZID, name: "Test Zone" }, join }], next: null });
    return base(path, init);
  };
  f.calls = base.calls;
  return f;
}

test("after an Add from its address: where the feature runs, with Edit, Play and the zone's arenas; Done shows it listed", async () => {
  const hist = [];
  const fetch = addingSite();
  const { body } = await open(fetch, `#zone=${ZID}&tab=owned&arena=duel-pit&edit=features&add=${FLAG.id}`, { replaceState: (_s, _t, h) => hist.push(h) });
  // the wizard's first question: the full form
  await body.button("I know what I'm doing").click();
  await body.button("Add Flag run to duel-pit").click();
  await settle();
  const added = body.querySelector(".ar-added");
  assert.match(added.textContent, /Flag run now runs in duel-pit\./);
  assert.equal(added.link("Edit duel-pit").href, `#zone=${ZID}&tab=owned&arena=duel-pit&edit=features`);
  const play = added.link("Play duel-pit");
  assert.equal(play.href, "https://play.example/duel-pit");
  assert.equal(added.link("Test Zone's arenas").href, `/arenas/?zone=${ZID}`);
  const asked = fetch.calls.find((c) => c.key.startsWith("GET /api/arenas?"));
  assert.match(asked.key, /zone=z0011223344556677/);
  assert.match(asked.key, /q=duel-pit/);
  // the arena's list is read again: the new feature is in it
  assert.ok(body.querySelector(".ar-feats").link("Edit Flag run"));
  await added.button("Done").click();
  await settle();
  assert.equal(body.querySelector(".ow-editors").children.length, 0, "the editors close");
  assert.equal(added.children.length, 0);
  assert.equal(hist.at(-1), `#zone=${ZID}&tab=owned`);
  assert.match(body.querySelector(".ar-feats").textContent, /Flag run 1\.0\.0/);
});

test("after an Add, no Play where the zone gives no join link that is http or https", async () => {
  const { body } = await open(addingSite({ join: "javascript:alert(1)" }), `#zone=${ZID}&tab=owned&arena=duel-pit&edit=features&add=${FLAG.id}`);
  // through the game mode wizard, every step on one page: its install ends the same way
  await body.button("No").click();
  await settle();
  await body.button("Review").click();
  await settle();
  await body.button("Install Flag run in duel-pit").click();
  await settle();
  const added = body.querySelector(".ar-added");
  assert.match(added.textContent, /now runs in duel-pit/);
  assert.equal(added.link("Play duel-pit"), null);
});
