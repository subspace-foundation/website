// Unit tests for a featured zone's page (static/zone-page.js). Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, router } from "./dom.mjs";
import { mount, ZONE_PATH, zoneArenas, markPicker, editHref } from "../../static/zone-page.js";

const arena = (over = {}) => ({
  zone: { id: "z7", name: "Wormhole" }, arena: "duel-pit", owner: "nova", pitch: "One on one.",
  created_at: 1800000000, changed_at: 1800000000, players: 2, join: "https://play.example.org/w?arena=duel-pit",
  ...over,
});

function zonePage(data) {
  const doc = { createElement: (t) => new El(t, doc) };
  const mk = (tag, id) => { const e = new El(tag, doc); if (id) e.id = id; return e; };
  const root = mk("div");
  Object.assign(root.dataset, { zonePage: "", ...data });
  root.append(mk("p", "zp-msg"), mk("ul", "zp-list"));
  const yours = mk("section", "zp-yours");
  yours.hidden = true;
  yours.append(mk("div", "zp-yours-body"));
  root.append(yours);
  const top = mk("body");
  top.append(root);
  doc.querySelector = (s) => top.querySelector(s);
  return { doc, root };
}

test("the read is the directory; the zone's arenas are picked by its name", () => {
  assert.equal(ZONE_PATH, "/api/arenas?limit=100");
  const list = [arena(), arena({ zone: { id: "z9", name: "Vega" }, arena: "other" }),
    arena({ zone: { id: "z8", name: "wormhole " }, arena: "namesake" }), null, { zone: {} }, arena({ owner: 5 }),
    arena({ zone: { id: "z6", name: null }, arena: "unnamed" })];
  assert.deepEqual(zoneArenas(list, "Wormhole").map((a) => a.arena), ["duel-pit", "namesake"]);
  assert.deepEqual(zoneArenas(list, ""), []);
  assert.deepEqual(zoneArenas("nope", "Wormhole"), []);
});

test("the page lists the zone's open arenas as text, with a join link only for http(s)", async () => {
  const { doc, root } = zonePage({ zoneName: "Wormhole" });
  const fetch = router({ "GET /api/arenas?limit=100": [200, { arenas: [
    arena(), arena({ zone: { id: "z9", name: "Vega" }, arena: "elsewhere" }), arena({ arena: "lab", owner: "<b>x</b>", pitch: "", join: "javascript:alert(1)", players: null }),
  ], next: null }] });
  const r = await mount(doc, { fetch, now: () => 1800000000 + 120 });
  assert.equal(r.shown, 2);
  const cards = root.querySelectorAll(".ad-card");
  assert.equal(cards.length, 2);
  assert.match(cards[0].textContent, /duel-pit.*Owned by nova.*One on one\..*2 playing.*Changed 2 minutes ago/);
  assert.equal(cards[0].querySelector(".ad-join").href, "https://play.example.org/w?arena=duel-pit");
  assert.match(cards[1].textContent, /Owned by <b>x<\/b>/);
  assert.equal(cards[1].querySelector(".ad-join"), null);
  assert.equal(root.querySelector("#zp-msg").textContent, "");
});

test("a zone with no open arenas says so", async () => {
  const { doc, root } = zonePage({ zoneName: "Wormhole" });
  const fetch = router({ "GET /api/arenas?limit=100": [200, { arenas: [arena({ zone: { id: "z9", name: "Vega" } })], next: null }] });
  const r = await mount(doc, { fetch });
  assert.equal(r.shown, 0);
  assert.match(root.querySelector("#zp-msg").textContent, /No arenas are open here yet/);
  assert.equal(root.querySelector("#zp-msg").dataset.kind, "info");
});

test("a failed read says why and shows nothing", async () => {
  const { doc, root } = zonePage({ zoneName: "Wormhole" });
  const r = await mount(doc, { fetch: router({}) });
  assert.equal(r.shown, 0);
  assert.equal(root.querySelectorAll(".ad-card").length, 0);
  assert.ok(root.querySelector("#zp-msg").textContent.length > 0);
  assert.equal(root.querySelector("#zp-msg").dataset.kind, "err");
});

test("no zone page in the document: nothing to do", async () => {
  const doc = { querySelector: () => null };
  assert.equal(await mount(doc, { fetch: router({}) }), null);
});

/* ------------------------------------------------------------ your arena (website#115) */

const ME = { zones: [{ zone_id: "z7", online: true, bindings: [{ name: "Nova" }] }, { zone_id: "z9", online: true, bindings: [] }] };
const DIR = [200, { arenas: [arena(), arena({ zone: { id: "z9", name: "Vega" }, arena: "elsewhere" })], next: null }];
const myOps = (arenas, features = [{ id: "foundation.ctf", name: "Capture <the> flag" }]) => [200, (b) => ({
  list_my_arenas: { ok: { arenas, helping: [] } },
  arena_content: { ok: { arena: b.args && b.args.name, features } },
})[b.op]];

test("signed in with an open arena: Your arena first, with what runs in it, Edit and Play", async () => {
  const { doc, root } = zonePage({ zoneName: "Wormhole", owned: "/zones/#zone-name=Wormhole&tab=owned" });
  const fetch = router({ "GET /api/arenas?limit=100": DIR, "GET /api/me/zones": [200, ME],
    "POST /api/me/zones/z7/ops": myOps([{ name: "duel-pit", state: "active" }, { name: "old-one", state: "declined" }]) });
  await mount(doc, { fetch });
  const sec = root.querySelector("#zp-yours");
  assert.equal(sec.hidden, false);
  const cards = sec.querySelectorAll(".zp-yours-card");
  assert.equal(cards.length, 1, "a declined request is not your arena");
  assert.match(cards[0].textContent, /duel-pit.*Open.*Running: Capture <the> flag\./);
  assert.equal(cards[0].link("Edit duel-pit").href, "/zones/#zone=z7&tab=owned&arena=duel-pit");
  assert.equal(cards[0].link("Play duel-pit").href, "https://play.example.org/w?arena=duel-pit");
  const ops = fetch.calls.filter((c) => c.key.includes("/ops")).map((c) => `${c.key} ${c.body.op}`);
  assert.deepEqual(ops, ["POST /api/me/zones/z7/ops list_my_arenas", "POST /api/me/zones/z7/ops arena_content"], "only that zone is asked, and no zone_info");
});

test("an arena waiting for staff: its state and My zones, no Play", async () => {
  const { doc, root } = zonePage({ zoneName: "Wormhole" });
  const fetch = router({ "GET /api/arenas?limit=100": DIR, "GET /api/me/zones": [200, ME],
    "POST /api/me/zones/z7/ops": myOps([{ name: "slow-burn", state: "requested" }]) });
  await mount(doc, { fetch });
  const card = root.querySelector(".zp-yours-card");
  assert.match(card.textContent, /slow-burn.*Waiting for staff/);
  assert.equal(card.link("Open in My zones").href, "/zones/#zone=z7&tab=owned");
  assert.equal(card.link("Play slow-burn"), null);
  assert.ok(!fetch.calls.some((c) => c.body && c.body.op === "arena_content"), "only an open arena is read");
});

test("no arena here, or the zone not among yours: Start an arena", async () => {
  for (const [ops, href] of [[myOps([]), "/zones/#zone=z7&tab=owned"], [null, "/zones/#zone-name=Wormhole&tab=owned"]]) {
    const { doc, root } = zonePage({ zoneName: "Wormhole", owned: "/zones/#zone-name=Wormhole&tab=owned" });
    const routes = { "GET /api/arenas?limit=100": DIR, "GET /api/me/zones": [200, ops ? ME : { zones: [ME.zones[1]] }] };
    if (ops) routes["POST /api/me/zones/z7/ops"] = ops;
    await mount(doc, { fetch: router(routes) });
    const sec = root.querySelector("#zp-yours");
    assert.equal(sec.hidden, false);
    assert.match(sec.textContent, /You have no arena here yet\./);
    assert.equal(sec.link("Start an arena").href, href);
  }
});

test("signed out: the page is as before, and nothing else is read", async () => {
  const { doc, root } = zonePage({ zoneName: "Wormhole" });
  const fetch = router({ "GET /api/arenas?limit=100": DIR, "GET /api/me/zones": [401, { error: { code: "not_signed_in", message: "" } }] });
  await mount(doc, { fetch });
  assert.equal(root.querySelector("#zp-yours").hidden, true);
  assert.deepEqual(fetch.calls.map((c) => c.key), ["GET /api/arenas?limit=100", "GET /api/me/zones"]);
});

test("Create's picker: Edit your arena on the zone where you have an open one", async () => {
  const doc = { createElement: (t) => new El(t, doc) };
  const link = new El("a", doc);
  link.dataset.yourArena = "Wormhole";
  link.href = "/zones/#zone-name=Wormhole&tab=owned";
  const go = new El("span", doc);
  go.className = "zone-choice-go";
  go.textContent = "Build in Wormhole";
  link.append(go);
  doc.querySelector = (s) => (s === "[data-your-arena]" ? link : null);
  const routes = { "GET /api/arenas?limit=100": DIR, "GET /api/me/zones": [200, ME], "POST /api/me/zones/z7/ops": myOps([{ name: "duel-pit", state: "active" }]) };
  assert.equal(await markPicker(doc, { fetch: router(routes) }), true);
  assert.equal(link.href, editHref("z7", "duel-pit"));
  assert.match(go.textContent, /^Edit your arena, duel-pit/);
  link.href = "/x";
  routes["POST /api/me/zones/z7/ops"] = myOps([{ name: "slow-burn", state: "requested" }]);
  assert.equal(await markPicker(doc, { fetch: router(routes) }), false, "no open arena: the choice stays as built");
  assert.equal(link.href, "/x");
});
