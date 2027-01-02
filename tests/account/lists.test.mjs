// The account page's Zones and Armory lists (static/account-lists.js, website#326).
// Run: node --test 'tests/account/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, router } from "../zones/dom.mjs";
import { showLists, zoneRow, armoryRow, countWords, sizeWords, wizardHref, ARMORY_SHOWN, ZONES_SHOWN } from "../../static/account-lists.js";
import { showAccountLists } from "../../static/account.js";

const BIND = [{ binding: "b1", name: "Nova", bound_at: 1800000000 }];
const zone = (over = {}) => ({ zone_id: "wh", owner: false, online: true, ops: [], scopes: [], bindings: BIND, ...over });
const ok = (v) => ({ ok: true, status: 200, data: { ok: v }, error: null });
const item = (over = {}) => ({ id: "m1", kind: "map", name: "Twin forts", size: 21844, ...over });

function page() {
  const doc = { createElement: (t) => new El(t, doc) };
  const mk = (tag, id, hidden = false) => { const e = new El(tag, doc); e.id = id; e.hidden = hidden; return e; };
  const top = new El("body", doc);
  const parts = { zl: mk("ul", "zones-list", true), zn: mk("p", "zones-note"), al: mk("ul", "armory-list", true), an: mk("p", "armory-note") };
  top.append(parts.zl, parts.zn, parts.al, parts.an);
  doc.querySelector = (s) => top.querySelector(s);
  return { doc, ...parts };
}

test("sizes and counts in words", () => {
  assert.equal(sizeWords(21844), "21 KB");
  assert.equal(sizeWords(1572864), "1.5 MB");
  assert.equal(sizeWords(300), "300 B");
  assert.equal(countWords([item(), item(), item({ kind: "mode" })]), "2 maps, 1 game mode");
  assert.equal(countWords([item({ kind: "graphic" }), item({ kind: "tileset" })]), "1 tileset, 1 graphic", "ties in a fixed order");
});

test("an Armory row: maps open in the map editor, game modes in the wizard, the rest on My Armory", () => {
  assert.deepEqual(armoryRow(item()), { name: "Twin forts", sub: "Map · 21 KB", href: "/create/map/?armory=m1", action: "Open in map editor" });
  const mode = armoryRow(item({ kind: "mode", id: "AAAAAAAAAAAAAAAA", name: "Quick CTF", size: 900, feature: { id: "foundation.ctf", version: "0.2.2" } }));
  assert.deepEqual([mode.sub, mode.href, mode.action],
    ["Game mode · 900 B", "/my-arenas/#add=foundation.ctf&mode=AAAAAAAAAAAAAAAA", "Open in the wizard"]);
  // a game mode editor mode goes the same way, and the wizard opens the editor with it (website#576)
  const own = armoryRow(item({ kind: "mode", id: "BBBBBBBBBBBBBBBB", name: "Dusk flags", size: 300, feature: { id: "classic.custom", version: "1.0.0" } }));
  assert.deepEqual([own.href, own.action], ["/my-arenas/#add=classic.custom&mode=BBBBBBBBBBBBBBBB", "Open in the game mode editor"]);
  assert.equal(wizardHref(item({ kind: "mode" })), "", "a mode without its bundle can't open the wizard");
  assert.equal(armoryRow(item({ kind: "mode" })).href, "/armory/");
  const tiles = armoryRow(item({ kind: "tileset", name: "Neon" }));
  assert.deepEqual([tiles.href, tiles.action], ["/armory/", "Open in My Armory"]);
});

test("a zone row: its own name, online, and the arenas you own and help in, each linked", () => {
  const r = zoneRow(zone(), ok({ name: "Wormhole" }),
    ok({ arenas: [{ name: "duel", state: "active" }, { name: "old", state: "archived" }], helping: [{ name: "race", state: "active" }] }));
  assert.equal(r.name, "Wormhole");
  assert.equal(r.sub, "Online · you own 1 arena · you help in 1 arena");
  assert.equal(r.href, "/zones/#zone=wh");
  assert.deepEqual(r.groups.map((g) => [g.label, g.arenas.map((a) => a.name)]),
    [["Yours", ["duel"]], ["You help with", ["race"]]], "two labelled groups; archived arenas left out");
  assert.equal(r.groups[0].arenas[0].href, "/my-arenas/#zone=wh&arena=duel");
  assert.deepEqual(zoneRow(zone(), null, ok({ arenas: [], helping: [{ name: "race", state: "active" }] })).groups.map((g) => g.label),
    ["You help with"], "an empty group is left out");
  const off = zoneRow(zone({ online: false, owner: true }), null, null);
  assert.deepEqual([off.name, off.sub], ["wh", "Offline · you run it"], "no answer: the id");
  assert.match(zoneRow(zone({ bindings: [] }), null, null).sub, /no player bound/);
});

test("the page: both lists filled, names only as text, and a count line under the Armory", async () => {
  const p = page();
  const items = Array.from({ length: 7 }, (_, i) => item({ id: `m${i}`, name: `<b>Map ${i}</b>` }));
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [zone()] }],
    "POST /api/me/zones/wh/ops": [200, (b) => ({ zone_info: { ok: { name: "Wormhole" } }, list_my_arenas: { ok: { arenas: [{ name: "duel", state: "active" }], helping: [] } } })[b.op]],
    "GET /api/me/armory": [200, { items, limits: {} }],
  });
  await showLists(p.doc, { fetch });
  assert.equal(p.zl.hidden, false);
  assert.equal(p.zl.querySelectorAll(".list-row").length, 1);
  assert.match(p.zl.textContent, /Wormhole/);
  assert.equal(p.zn.textContent, "");
  assert.equal(p.al.querySelectorAll(".list-row").length, ARMORY_SHOWN);
  assert.match(p.al.textContent, /<b>Map 0<\/b>/, "set as text, not markup");
  assert.equal(p.an.textContent, `7 maps. The latest ${ARMORY_SHOWN} are above.`);
});

test("empty: each section says what goes there", async () => {
  const p = page();
  await showLists(p.doc, { fetch: router({ "GET /api/me/zones": [200, { zones: [] }], "GET /api/me/armory": [200, { items: [] }] }) });
  assert.equal(p.zl.hidden, true);
  assert.match(p.zn.textContent, /^No zones yet\./);
  assert.equal(p.al.hidden, true);
  assert.match(p.an.textContent, /^Nothing kept yet\./);
});

test("a failed read is said in that section only", async () => {
  const p = page();
  await showLists(p.doc, { fetch: router({ "GET /api/me/zones": [503, { error: { code: "link_off", message: "" } }], "GET /api/me/armory": [200, { items: [item()] }] }) });
  assert.match(p.zn.textContent, /^Your zones could not be read: Zone links are not available/);
  assert.equal(p.al.querySelectorAll(".list-row").length, 1, "the Armory still shows");
  assert.equal(p.an.textContent, "1 map.");
});

test("the zones list stops at a few, and says how many there are", async () => {
  const p = page();
  const zones = Array.from({ length: ZONES_SHOWN + 2 }, (_, i) => zone({ zone_id: `z${i}`, online: false }));
  await showLists(p.doc, { fetch: router({ "GET /api/me/zones": [200, { zones }], "GET /api/me/armory": [200, { items: [] }] }) });
  assert.equal(p.zl.querySelectorAll(".list-row").length, ZONES_SHOWN);
  assert.equal(p.zn.textContent, `${ZONES_SHOWN + 2} zones. The first ${ZONES_SHOWN} are above; All of my zones has every one.`);
});

test("owned and helped arenas show under their own labels on the page", async () => {
  const p = page();
  const fetch = router({
    "GET /api/me/zones": [200, { zones: [zone()] }],
    "POST /api/me/zones/wh/ops": [200, (b) => ({ zone_info: { ok: { name: "Wormhole" } },
      list_my_arenas: { ok: { arenas: [{ name: "duel", state: "active" }], helping: [{ name: "race", state: "active" }] } } })[b.op]],
    "GET /api/me/armory": [200, { items: [] }],
  });
  await showLists(p.doc, { fetch });
  const groups = p.zl.querySelectorAll(".list-row-group");
  assert.deepEqual(groups.map((g) => g.querySelector(".list-row-label").textContent), ["Yours:", "You help with:"]);
  assert.equal(groups[1].querySelector("a").textContent, "race");
});

test("if the lists module can't load, each section says so instead of staying on Reading", async () => {
  const p = page();
  p.zn.textContent = "Reading your zones…";
  p.an.textContent = "Reading your Armory…";
  await showAccountLists(p.doc, {}, () => Promise.reject(new Error("offline")));
  assert.match(p.zn.textContent, /^Your zones couldn't be shown here\. Reload the page, or open All of my zones\.$/);
  assert.match(p.an.textContent, /^Your Armory couldn't be shown here\./);
  const q = page();
  q.zn.textContent = "Reading your zones…";
  q.an.textContent = "2 maps.";
  await showAccountLists(q.doc, {}, async () => ({ showLists: async () => { throw new Error("broke"); } }));
  assert.match(q.zn.textContent, /couldn't be shown/, "a section still reading gets the note");
  assert.equal(q.an.textContent, "2 maps.", "a section already filled is left alone");
});
