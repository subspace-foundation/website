// The Armory port's adapter (static/armory/api.js, website#333): each Dare zone route the ported page
// asks, answered from a stub of the site service's documented answers (site-service docs/api.md:
// "Armory", "Armory files", "Wearing Armory items", "Credits").
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Api = require("../../static/armory/api.js");

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ITEMS = [
  { id: "aaaaaaaaaaaaaaa1", kind: "graphic", sheet: "bombs", name: "Plasma", made_by: "Nova", size: 900, created_at: 1800000000, credit: { source: "procedural", provider: "shiplab" } },
  { id: "aaaaaaaaaaaaaaa2", kind: "graphic", sheet: "ship3", name: "Gold ship", made_by: "Nova", size: 900, created_at: 1800000100 },
  { id: "aaaaaaaaaaaaaaa3", kind: "graphic", sheet: "icons", name: "Two icons", made_by: "Nova", size: 900, created_at: 1800000200 },
  { id: "aaaaaaaaaaaaaaa4", kind: "banner", name: "Dollar", made_by: "Nova", size: 400, created_at: 1800000300, credit: { source: "prompt", provider: "pixellab", prompt: "a dollar" } },
  { id: "aaaaaaaaaaaaaaa5", kind: "mapobject", name: "Beacon", made_by: "Nova", size: 400, created_at: 1800000400 },
  { id: "aaaaaaaaaaaaaaa6", kind: "map", name: "Base", made_by: "Nova", size: 400, created_at: 1800000500 },
  { id: "aaaaaaaaaaaaaaa7", kind: "graphic", sheet: "ships", name: "All ships", made_by: "Nova", size: 400, created_at: 1800000600 },
];
const WEARING = {
  slots: [{ slot: "bombs", ship: 0, item: "aaaaaaaaaaaaaaa1" }, { slot: "bombs", ship: 3, item: "aaaaaaaaaaaaaaa1" }, { slot: "ship", ship: 2, item: "aaaaaaaaaaaaaaa2" }],
  patches: [{ item: "aaaaaaaaaaaaaaa3", cells: [4, 5] }],
  cells: { aaaaaaaaaaaaaaa3: [4, 5] },
  rules: { per_ship: ["bullets", "bombs", "mines", "shrapnel"], ships: 8 },
};
const SETS = { sets: [{ id: "ssssssssssssssss", name: "Money", created_at: 1800000000, items: ["aaaaaaaaaaaaaaa4", "aaaaaaaaaaaaaaa1"] }], limits: { sets: 50, name_chars: 48 } };

const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A stub of the site service and the site's files; `calls` records what reached it. */
function service({ signedIn = true, classic = null } = {}) {
  const calls = [];
  async function net(input, init = {}) {
    const url = new URL(String(input), "http://site.test/");
    const method = (init.method || "GET").toUpperCase();
    const call = { method, path: url.pathname, query: Object.fromEntries(url.searchParams), init };
    if (typeof init.body === "string") call.body = JSON.parse(init.body);
    calls.push(call);
    const p = url.pathname;
    if (p.startsWith("/api/") && !signedIn) return reply(401, { error: { code: "unauthorized", message: "Sign in." } });
    if (p === "/create/classic/graphics/index.json") return classic ? reply(200, { collection: "The game's own graphics", sheets: classic }) : reply(404, {});
    if (p.startsWith("/create/classic/graphics/") || p.startsWith("/static/create/lab/base/")) {
      const name = p.split("/").pop();
      return classic && Object.values(classic).includes(name) || p.startsWith("/static/") && name === "bombs.png"
        ? new Response(PNG, { status: 200, headers: { "Content-Type": "image/png" } }) : reply(404, {});
    }
    if (p === "/api/me") return reply(200, { id: 17, names: [{ name: "Nova", created_at: 1 }] });
    if (p === "/api/me/armory" && method === "GET") return reply(200, { items: ITEMS, limits: { files: 300, name_chars: 48 } });
    if (p === "/api/me/armory/slots" && method === "GET") return reply(200, WEARING);
    if (p === "/api/me/armory/sets" && method === "GET") return reply(200, SETS);
    if (p === "/api/me/armory/files") return reply(201, { id: "bbbbbbbbbbbbbbb1", name: url.searchParams.get("name"), kind: url.searchParams.get("kind") });
    if (p === "/api/me/armory/sets" && method === "POST") return reply(201, { id: "sssssssssssssss2", name: call.body.name, items: [] });
    if (/^\/api\/me\/armory\/sets\/[^/]+\/items$/.test(p)) return reply(200, { id: "ssssssssssssssss", name: "Money", items: [] });
    if (/^\/api\/me\/armory\/sets\/[^/]+$/.test(p)) return method === "DELETE" ? reply(204) : reply(200, { id: "ssssssssssssssss", name: call.body.name });
    if (/\/share$/.test(p)) return reply(200, { fid: "f0000000000000001", state: "shared", shared_at: 1, updated_at: 1 });
    if (/\/(wear|off|cells)$/.test(p) || p === "/api/me/armory/slots") return reply(200, WEARING);
    if (/^\/api\/me\/armory\/[^/]+\/file$/.test(p)) return new Response(PNG, { status: 200, headers: { "Content-Type": "image/png" } });
    if (/^\/api\/me\/armory\/[^/]+$/.test(p)) return method === "DELETE" ? reply(204) : reply(200, { id: p.split("/").pop(), name: call.body.name });
    return reply(404, { error: { code: "not_found" } });
  }
  return { net, calls, fetch: Api.adapter(net) };
}
const post = (f, path, body) => f(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const service_ = (s) => s.calls.filter((c) => c.path.startsWith("/api/") && c.method !== "GET");

test("the listing: the service's items, wearing and sets in the Dare page's shape", async () => {
  const s = service();
  const a = await (await s.fetch("/account/api/armory")).json();
  assert.deepEqual(a.items.map((i) => [i.kind, i.name]), [["bombs", "Plasma"], ["icons", "Two icons"], ["banner", "Dollar"], ["object", "Beacon"]]);
  assert.ok(a.items.every((i) => Number.isInteger(i.id) && i.id > 0), "ids are small numbers");
  const plasma = a.items[0];
  assert.equal(plasma.source, "random");
  assert.equal(a.items[2].source, "generated");
  assert.equal(a.items[2].prompt, "a dollar");
  assert.equal(plasma.created, new Date(1800000000 * 1000).toISOString());
  assert.deepEqual([a.items[2].set, a.items[2].setPos, plasma.setPos], [a.sets[0].id, 0, 1]);
  assert.equal(a.sets[0].name, "Money");
  assert.equal(a.slots.bombs[0], plasma.id);
  assert.equal(a.slots.bombs[3], plasma.id);
  assert.equal(a.slots.bombs[1], 0);
  assert.deepEqual(a.items[1].cells, [4, 5]);
  assert.deepEqual(a.patches, [a.items[1].id]);
  assert.equal(a.max, 300);
  assert.equal(a.maxSets, 50);
  assert.ok(a.kinds.some((k) => k.name === "bombs" && k.perShip && k.width === 160 && k.height === 208));
  const y = await (await s.fetch("/account/api/shipyard")).json();
  assert.deepEqual(y.ships.map((x) => x.name), ["Gold ship"]);
  assert.equal(y.slots[1], y.ships[0].id, "worn on ship 2, the second slot");
  assert.equal(y.slots.length, 8);
});

test("signed out, the listing says so with 401, as the Dare zone does", async () => {
  const r = await service({ signedIn: false }).fetch("/account/api/armory");
  assert.equal(r.status, 401);
});

test("a picture's file, the same id the listing gave", async () => {
  const s = service();
  const a = await (await s.fetch("/account/api/armory")).json();
  const r = await s.fetch(`/account/api/armory/sheet?id=${a.items[0].id}`);
  assert.equal(r.status, 200);
  assert.equal(s.calls.at(-1).path, "/api/me/armory/aaaaaaaaaaaaaaa1/file");
});

test("adding: the raw sheet to /files with its kind, sheet, name, pilot and credit, then single icons' cells", async () => {
  const s = service();
  const sheet = Buffer.from(PNG).toString("base64");
  const r = await (await post(s.fetch, "/account/api/armory/add", { kind: "bombs", name: "Fire", source: "random", sheet })).json();
  assert.equal(r.ok, true);
  assert.ok(Number.isInteger(r.id));
  const up = s.calls.find((c) => c.path === "/api/me/armory/files");
  assert.deepEqual({ ...up.query, credit: JSON.parse(up.query.credit) }, { kind: "graphic", name: "Fire", made_by: "Nova", sheet: "bombs", credit: { source: "procedural", provider: "shiplab" } });
  assert.deepEqual([...up.init.body], [...PNG]);
  assert.equal(up.init.headers["Content-Type"], "application/octet-stream");

  await post(s.fetch, "/account/api/armory/add", { kind: "icons", name: "Mine", source: "uploaded", sheet, cells: [1, 2] });
  const icons = s.calls.filter((c) => c.path === "/api/me/armory/files").at(-1);
  assert.equal(icons.query.credit, undefined, "an upload has no credit");
  assert.deepEqual(s.calls.at(-1), { ...s.calls.at(-1), method: "PUT", path: "/api/me/armory/bbbbbbbbbbbbbbb1/cells", body: { cells: [1, 2] } });

  await post(s.fetch, "/account/api/armory/add", { kind: "banner", name: "Flag", sheet });
  assert.equal(s.calls.at(-1).query.kind, "banner");
  assert.equal(s.calls.at(-1).query.sheet, undefined);
  await post(s.fetch, "/account/api/armory/add", { kind: "object", name: "Rock", sheet });
  assert.equal(s.calls.at(-1).query.kind, "mapobject");
  await post(s.fetch, "/account/api/shipyard/add", { name: "Hull", sheet });
  assert.deepEqual([s.calls.at(-1).query.kind, s.calls.at(-1).query.sheet], ["graphic", "ship1"]);
  const bad = await post(s.fetch, "/account/api/armory/add", { kind: "nothing", name: "x", sheet });
  assert.equal(bad.status, 422);
});

test("the credits the service takes: random is procedural, a prompt names its provider, uploads have none", () => {
  assert.deepEqual(Api.creditFor("random"), { source: "procedural", provider: "shiplab" });
  assert.deepEqual(Api.creditFor("generated", "glowing plasma"), { source: "prompt", provider: "pixellab", prompt: "glowing plasma" });
  assert.equal(Api.creditFor("generated", "x".repeat(600)).prompt.length, 500);
  assert.equal(Api.creditFor("uploaded"), null);
});

test("rename and remove: PATCH and DELETE the item by its own id", async () => {
  const s = service();
  const a = await (await s.fetch("/account/api/armory")).json();
  const y = await (await s.fetch("/account/api/shipyard")).json();
  await post(s.fetch, "/account/api/armory/rename", { id: a.items[0].id, name: "Hot" });
  await post(s.fetch, "/account/api/armory/remove", { id: a.items[0].id });
  await post(s.fetch, "/account/api/shipyard/rename", { id: y.ships[0].id, name: "Gilt" });
  await post(s.fetch, "/account/api/shipyard/remove", { id: y.ships[0].id });
  assert.deepEqual(service_(s).map((c) => [c.method, c.path, c.body]), [
    ["PATCH", "/api/me/armory/aaaaaaaaaaaaaaa1", { name: "Hot" }],
    ["DELETE", "/api/me/armory/aaaaaaaaaaaaaaa1", undefined],
    ["PATCH", "/api/me/armory/aaaaaaaaaaaaaaa2", { name: "Gilt" }],
    ["DELETE", "/api/me/armory/aaaaaaaaaaaaaaa2", undefined],
  ]);
});

test("wearing: a kind's slot for every ship or one ship, a ship on its slot, single icons worn and taken off", async () => {
  const s = service();
  const a = await (await s.fetch("/account/api/armory")).json();
  const y = await (await s.fetch("/account/api/shipyard")).json();
  await post(s.fetch, "/account/api/armory/slot", { kind: "bombs", ship: 3, id: a.items[0].id });
  await post(s.fetch, "/account/api/armory/slot", { kind: "bombs", ship: 0, id: 0 });
  await post(s.fetch, "/account/api/shipyard/slot", { slot: 5, id: y.ships[0].id });
  await post(s.fetch, "/account/api/armory/slot", { kind: "icons", ship: 0, id: a.items[1].id });
  await post(s.fetch, "/account/api/armory/patch/off", { id: a.items[1].id });
  assert.deepEqual(service_(s).map((c) => [c.method, c.path, c.body]), [
    ["PUT", "/api/me/armory/slots", { slot: "bombs", ship: 3, item: "aaaaaaaaaaaaaaa1" }],
    ["PUT", "/api/me/armory/slots", { slot: "bombs", ship: 0, item: null }],
    ["PUT", "/api/me/armory/slots", { slot: "ship", ship: 5, item: "aaaaaaaaaaaaaaa2" }],
    ["POST", "/api/me/armory/aaaaaaaaaaaaaaa3/wear", undefined],
    ["POST", "/api/me/armory/aaaaaaaaaaaaaaa3/off", undefined],
  ]);
});

test("sets: make, put in, take out, rename and delete", async () => {
  const s = service();
  const a = await (await s.fetch("/account/api/armory")).json();
  const made = await (await post(s.fetch, "/account/api/armory/sets/new", { name: "Gold" })).json();
  assert.ok(Number.isInteger(made.id));
  await post(s.fetch, "/account/api/armory/sets/put", { what: "item", id: a.items[1].id, set: made.id });
  await post(s.fetch, "/account/api/armory/sets/put", { what: "item", id: a.items[0].id, set: 0 });
  await post(s.fetch, "/account/api/armory/sets/rename", { id: a.sets[0].id, name: "Cash" });
  await post(s.fetch, "/account/api/armory/sets/delete", { id: a.sets[0].id });
  assert.deepEqual(service_(s).map((c) => [c.method, c.path, c.body]), [
    ["POST", "/api/me/armory/sets", { name: "Gold" }],
    ["PUT", "/api/me/armory/sets/sssssssssssssss2/items", { item: "aaaaaaaaaaaaaaa3", in: true }],
    ["PUT", "/api/me/armory/sets/ssssssssssssssss/items", { item: "aaaaaaaaaaaaaaa1", in: false }],
    ["PATCH", "/api/me/armory/sets/ssssssssssssssss", { name: "Cash" }],
    ["DELETE", "/api/me/armory/sets/ssssssssssssssss", undefined],
  ]);
});

test("share: the Foundry's id comes back for the page's link", async () => {
  const s = service();
  const a = await (await s.fetch("/account/api/armory")).json();
  const r = await (await post(s.fetch, "/account/api/gallery/add", { id: a.items[0].id, name: "Plasma" })).json();
  assert.equal(r.id, "f0000000000000001");
  assert.equal(service_(s).at(-1).path, "/api/me/armory/aaaaaaaaaaaaaaa1/share");
});

test("new pictures need the ship service (site-service#71): each answers 503 with the same words", async () => {
  const s = service();
  for (const p of ["/account/api/armory/generate", "/account/api/shipyard/generate", "/account/api/armory/picture", "/account/api/armory/turn", "/account/api/armory/restyle"]) {
    const r = await post(s.fetch, p, { kind: "bombs", mode: "random" });
    assert.equal(r.status, 503, p);
    assert.equal((await r.json()).message, Api.NO_GENERATORS);
  }
  assert.equal(s.calls.length, 0, "nothing reaches the service");
});

test("the game's own picture: the build's classic sheet, else the base set's", async () => {
  const withClassic = service({ classic: { bombs: "bombs.png", icons: "icons.png" } });
  const r = await withClassic.fetch("/account/api/graphics/image?slot=bombs&stock=1");
  assert.equal(r.status, 200);
  assert.equal(withClassic.calls.at(-1).path, "/create/classic/graphics/bombs.png");
  await withClassic.fetch("/account/api/graphics/image?slot=icons&stock=1");
  assert.equal(withClassic.calls.filter((c) => c.path.endsWith("index.json")).length, 1, "the index is read once");

  const without = service();
  const b = await without.fetch("/account/api/graphics/image?slot=bombs&stock=1");
  assert.equal(b.status, 200);
  assert.equal(without.calls.at(-1).path, "/static/create/lab/base/bombs.png");
  assert.equal((await without.fetch("/account/api/graphics/image?slot=nothing")).status, 404);
});

test("tilesets the type editor keeps go in the Armory as tilesets", async () => {
  const s = service();
  await s.fetch("/arena/api/tilesets/save?name=Rock", { method: "POST", body: JSON.stringify({ bmp: Buffer.from("BM").toString("base64") }) });
  assert.deepEqual(s.calls.find((c) => c.path === "/api/me/armory/files").query, { kind: "tileset", name: "Rock", made_by: "Nova" });
});

test("other Dare routes are not on this site; every other request goes to the network as it is", async () => {
  const s = service();
  const r = await s.fetch("/account/api/something");
  assert.equal(r.status, 404);
  assert.equal(s.calls.length, 0);
  await s.fetch("/api/me");
  assert.equal(s.calls.at(-1).path, "/api/me");
});

test("install wraps the page's fetch once", () => {
  const root = { fetch: async () => reply(200, {}) };
  Api.install(root);
  const first = root.fetch;
  Api.install(root);
  assert.equal(root.fetch, first);
  assert.equal(first.dareArmory, true);
});
