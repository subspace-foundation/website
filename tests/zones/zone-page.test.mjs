// Unit tests for a featured zone's page (static/zone-page.js). Run: node --test 'tests/zones/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, router } from "./dom.mjs";
import { mount, zonePath, zoneArenas } from "../../static/zone-page.js";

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
  const top = mk("body");
  top.append(root);
  doc.querySelector = (s) => top.querySelector(s);
  return { doc, root };
}

test("the read: the zone's own arenas by id, or the whole directory while the id is unknown", () => {
  assert.equal(zonePath("z7"), "/api/arenas?zone=z7&limit=24");
  assert.equal(zonePath(""), "/api/arenas?limit=100");
});

test("only the zone's arenas: by id when there is one, else by name", () => {
  const list = [arena(), arena({ zone: { id: "z9", name: "Vega" }, arena: "other" }),
    arena({ zone: { id: "z8", name: "Wormhole" }, arena: "namesake" }), null, { zone: {} }, arena({ owner: 5 })];
  assert.deepEqual(zoneArenas(list, { id: "z7" }).map((a) => a.arena), ["duel-pit"]);
  assert.deepEqual(zoneArenas(list, { name: "Wormhole" }).map((a) => a.arena), ["duel-pit", "namesake"]);
  assert.deepEqual(zoneArenas(list, { name: "" }), []);
  assert.deepEqual(zoneArenas("nope", { id: "z7" }), []);
});

test("the page lists the zone's open arenas as text, with a join link only for http(s)", async () => {
  const { doc, root } = zonePage({ zoneId: "z7", zoneName: "Wormhole" });
  const fetch = router({ "GET /api/arenas?zone=z7&limit=24": [200, { arenas: [
    arena(), arena({ arena: "lab", owner: "<b>x</b>", pitch: "", join: "javascript:alert(1)", players: null }),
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

test("by name while the id is unknown; an empty zone says so", async () => {
  const { doc, root } = zonePage({ zoneId: "", zoneName: "Wormhole" });
  const fetch = router({ "GET /api/arenas?limit=100": [200, { arenas: [arena({ zone: { id: "z9", name: "Vega" } })], next: null }] });
  const r = await mount(doc, { fetch });
  assert.equal(r.shown, 0);
  assert.match(root.querySelector("#zp-msg").textContent, /No arenas are open here yet/);
  assert.equal(root.querySelector("#zp-msg").dataset.kind, "info");
});

test("a failed read says why and shows nothing", async () => {
  const { doc, root } = zonePage({ zoneId: "z7", zoneName: "Wormhole" });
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
