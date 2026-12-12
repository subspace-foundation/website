// My Armory's sections, wearing, sets and single icons (static/armory-wear.js, armory-icons.js,
// armory-sets.js, website#296): the pure parts, then the page against a stub of the site service
// (site-service docs/api.md "Wearing Armory items").
// Run: node --test 'tests/account/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "../zones/dom.mjs";
import {
  SECTIONS, KINDS, SHIPS, sectionOf, slotOf, wornOn, badge, defaultBadge, overridesOf, stockClears, stillWorn, labHref, NOT_IN_LAB, flyAsChoices, wearOnChoices, creditWords,
  setOf, partOf, members, defaultShips, shipClash, stepWhere, planRows, replacedWords, wearMessage,
} from "../../static/armory-wear.js";
import { GRIDS, cellsOf, isPatch, wearsOver, wornPatches, copyCells, keepCells, layOver, cellOwners, compose, describe } from "../../static/armory-icons.js";
import { KINDS as LAB_KINDS, GROUPS } from "../../static/create/lab/modes.js";
import { fliesItem } from "../../static/armory-sets.js";
import { mount } from "../../static/armory.js";
import { fromAddress } from "../../static/create/lab/page.js";
import { MODE_FORMAT } from "../../static/armory-api.js";

const settle = async (n = 60) => { for (let i = 0; i < n; i++) await tick(); };
const G = (id, sheet, name = id, extra = {}) => ({ id, kind: "graphic", sheet, name, made_by: "Nova", size: 1200, created_at: 1800000000, updated_at: 1800000000, ...extra });

/* ------------------------------------------------------------------ sections and slots */

test("the sections, in Dare's order, and each sheet's label and group as the Ship Lab names it", () => {
  assert.deepEqual(SECTIONS.map((s) => s.label),
    ["Sets", "Ships", "Weapons", "Items", "Effects", "Map art", "Map objects", "Screen", "HUD", "Banners", "Tilesets", "Maps", "Game modes"]);
  for (const [k, v] of Object.entries(LAB_KINDS)) assert.deepEqual(KINDS[k], { label: v.label, group: v.group }, k);
  assert.deepEqual(Object.keys(KINDS).filter((k) => !LAB_KINDS[k]), [...NOT_IN_LAB], "the service's trail sheet, which the Lab doesn't make yet");
  for (const g of GROUPS) assert.ok(SECTIONS.find((s) => s.group === g), g);
});

test("where an item is listed, and the slot it is worn on", () => {
  assert.equal(sectionOf(G("a", "ship3")), "ships");
  assert.equal(sectionOf(G("a", "ships")), "ships");
  assert.equal(sectionOf(G("a", "bombs")), "weapons");
  assert.equal(sectionOf(G("a", "prizes")), "items");
  assert.equal(sectionOf(G("a", "over4")), "mapart");
  assert.equal(sectionOf(G("a", "gradient")), "screen");
  assert.equal(sectionOf(G("a", "icons")), "hud");
  assert.equal(sectionOf({ kind: "banner" }), "banners");
  assert.equal(sectionOf({ kind: "mapobject" }), "mapobjects");
  assert.equal(sectionOf({ kind: "mode" }), "modes");
  assert.equal(sectionOf({ kind: "spaceship" }), null);
  assert.equal(slotOf(G("a", "ship8")), "ship");
  assert.equal(slotOf(G("a", "ships")), null, "the sheet of all eight isn't worn");
  assert.equal(slotOf(G("a", "mines")), "mines");
  assert.equal(slotOf({ kind: "banner" }), "banner");
  assert.equal(slotOf({ kind: "map" }), null);
  assert.equal(slotOf({ kind: "mapobject" }), null);
  assert.ok(fliesItem(G("a", "ship2")) && fliesItem(G("a", "bombs")) && !fliesItem(G("a", "mines")));
});

/* ------------------------------------------------------------------ the Lab's address */

test("Make one in the Ship Lab opens the Lab on what makes the sheet, and the Lab reads it", () => {
  assert.equal(labHref("ship"), "/create/lab/");
  assert.equal(labHref("bombs"), "/create/lab/?mode=graphics&kind=bombs");
  assert.equal(labHref("icons"), "/create/lab/?mode=graphics&kind=icons");
  assert.equal(labHref("trail"), "/create/lab/?mode=graphics", "a sheet the Lab doesn't make: Graphics, as it opens");
  for (const k of Object.keys(KINDS)) {
    const asked = fromAddress(labHref(k).split("?")[1]);
    assert.equal(asked.mode, "graphics", k);
    if (!NOT_IN_LAB.includes(k)) assert.deepEqual(asked, { mode: "graphics", group: KINDS[k].group, kind: k }, k);
  }
});

/* ------------------------------------------------------------------ badges */

const WEARING = {
  slots: [
    { slot: "ship", ship: 1, item: "s1" }, { slot: "ship", ship: 3, item: "s1" }, { slot: "ship", ship: 2, item: "s2" },
    { slot: "bombs", ship: 0, item: "b1" }, { slot: "bombs", ship: 2, item: "b2" }, { slot: "bombs", ship: 5, item: "b2" },
    { slot: "bullets", ship: 0, item: "u1" }, { slot: "bullets", ship: 4, item: "u1" },
    { slot: "banner", ship: 0, item: "n1" },
  ],
  patches: [{ item: "p1", cells: [12, 13] }, { item: "p2", cells: [13, 40] }],
  cells: { p1: [12, 13], p2: [13, 40], p3: [5], whole: Array.from({ length: 54 }, (_, i) => i) },
  rules: { per_ship: ["bullets", "bombs", "mines", "shrapnel"], ships: 8 },
};

test("badges: As Warbird for a ship, Wearing and On… for shots, the banner, single icons", () => {
  assert.equal(badge(WEARING, G("s1", "ship1")), "As Warbird, Spider");
  assert.equal(badge(WEARING, G("s2", "ship5")), "As Javelin", "any ship sheet goes on any ship");
  assert.equal(badge(WEARING, G("s9", "ship1")), "");
  assert.equal(badge(WEARING, G("b1", "bombs")), "Wearing");
  assert.equal(badge(WEARING, G("b2", "bombs")), "On Javelin, Terrier");
  assert.equal(badge(WEARING, G("u1", "bullets")), "Wearing, on Leviathan");
  assert.equal(badge(WEARING, { id: "n1", kind: "banner" }), "Your banner");
  assert.equal(badge(WEARING, G("p1", "icons")), "Wearing over");
  assert.equal(badge(WEARING, G("p3", "icons")), "1 icon", "single icons not worn say what they hold");
  assert.equal(badge(WEARING, G("whole", "icons")), "", "all 54 cells is the whole sheet");
  assert.equal(badge(WEARING, { id: "m", kind: "map" }), "");
  assert.equal(defaultBadge(WEARING, "mines"), "Wearing");
  assert.equal(defaultBadge(WEARING, "bombs"), "");
  assert.equal(wornOn(WEARING, "bombs", 2), "b2");
  assert.equal(wornOn(WEARING, "bombs", 3), null);
  assert.equal(flyAsChoices(WEARING, "s1")[2].label, "Spider (now)");
  assert.equal(flyAsChoices(WEARING, "s1")[1].label, "Javelin");
  assert.deepEqual(wearOnChoices(WEARING, "bombs", "b2").map((c) => c.label).slice(0, 3), ["Every ship", "Warbird", "Javelin (now)"]);
});

test("per-ship overrides: the stock card's badge, what wearing it clears, and what is still worn after a take off", () => {
  const w = { slots: [{ slot: "bombs", ship: 5, item: "b2" }, { slot: "bombs", ship: 2, item: "b2" }, { slot: "bombs", ship: 7, item: "b3" }, { slot: "mines", ship: 0, item: "m1" }] };
  assert.deepEqual(overridesOf(w, "bombs"), [{ ship: 2, item: "b2" }, { ship: 5, item: "b2" }, { ship: 7, item: "b3" }]);
  assert.equal(defaultBadge(w, "bombs"), "Wearing, except on Javelin, Terrier, Lancaster", "the ships flying a file of yours");
  assert.equal(defaultBadge(w, "mines"), "", "a file of yours on every ship");
  assert.equal(defaultBadge(w, "shrapnel"), "Wearing");
  assert.deepEqual(stockClears(w, "bombs"), [2, 5, 7]);
  assert.deepEqual(stockClears({ slots: [...w.slots, { slot: "bombs", ship: 0, item: "b9" }] }, "bombs"), [0, 2, 5, 7]);
  assert.deepEqual(stockClears(w, "shrapnel"), []);
  const names = { b2: "Red bombs", b3: "Blue bombs" };
  assert.equal(stillWorn(w, "bombs", (id) => names[id]), "The Javelin and the Terrier still fly Red bombs. The Lancaster still flies Blue bombs.");
  assert.equal(stillWorn(w, "shrapnel"), "");
});

test("credit lines: how a file was made, with the maker's prompt quoted whole", () => {
  assert.equal(creditWords(null), "");
  assert.equal(creditWords({ source: "procedural", provider: "shiplab", model: "graphics/1", made_at: 1800000000 }), "Made by the Ship Lab (graphics/1) on 2027-01-15");
  assert.equal(creditWords({ source: "prompt", provider: "pixellab", prompt: "a gold coin" }), "Made by PixelLab from a prompt: “a gold coin”");
  assert.equal(creditWords({ source: "restyle", provider: "pixellab" }), "Restyled by PixelLab from a picture");
  assert.equal(creditWords({ source: "picture" }), "Made from a picture");
  assert.equal(creditWords({ source: "model", provider: "tripo" }), "Rendered from a 3D model by Tripo");
  assert.equal(creditWords({ source: "procedural", provider: "othergen" }), "Made by othergen");
  assert.equal(creditWords({ source: "dream" }), "", "a source the page doesn't know says nothing");
});

/* ------------------------------------------------------------------ sets */

const SETS = [{ id: "st1", name: "Money", items: ["u1", "gone", "s1", "s2", "b1"] }, { id: "st2", name: "Empty", items: [] }];
const ITEMS = [G("s1", "ship1", "Gold ship"), G("s2", "ship2", "Silver ship"), G("u1", "bullets", "Coins"), G("b1", "bombs", "Bags")];

test("set membership: which set, its words, and its items in the order they were put in", () => {
  assert.equal(setOf(SETS, "s1").name, "Money");
  assert.equal(setOf(SETS, "zz"), null);
  assert.equal(partOf(SETS, "b1"), "Part of set: Money");
  assert.equal(partOf(SETS, "zz"), "");
  assert.deepEqual(members(SETS[0], ITEMS).map((i) => i.id), ["u1", "s1", "s2", "b1"], "an item no longer in the Armory is left out");
});

test("the set plan: ships on 1, 2, 3… in set order; two on one ship is an error before asking", () => {
  const list = members(SETS[0], ITEMS);
  assert.deepEqual(defaultShips(list), { s1: 1, s2: 2 });
  assert.equal(shipClash({ s1: 1, s2: 2 }, list), "");
  assert.equal(shipClash({ s1: 3, s2: 3 }, list), "Gold ship and Silver ship are both on the Spider. Pick another ship for one of them.");
  assert.equal(shipClash({ s1: 0, s2: 0 }, list), "", "left out is never a clash");
  const nine = Array.from({ length: 9 }, (_, i) => G(`x${i}`, "ship1"));
  assert.equal(defaultShips(nine).x8, 0, "a ninth ship is left out");
});

test("the set plan's rows from the service's preview: where, what it replaces, what is already on, what is left out", () => {
  const preview = {
    steps: [
      { item: "s1", name: "Gold ship", slot: "ship", ship: 1, over: false, replaces: "s9", same: false },
      { item: "u1", name: "Coins", slot: "bullets", ship: 0, over: false, replaces: null, same: true },
      { item: "b1", name: "Bags", slot: "bombs", ship: 0, over: false, replaces: "b2", same: false },
      { item: "p3", name: "Shiny", slot: "icons", ship: 0, over: true, replaces: ["p1", "p2"], same: false },
    ],
    skipped: [{ item: "b5", name: "More bags", why: "Bags is the set's bombs" }],
    applied: false,
  };
  const names = { s9: "Old ship", b2: "Red bombs", p1: "Guns", p2: "Bombs icon" };
  const plan = planRows(preview, (id) => names[id] || "");
  assert.deepEqual(plan.rows.map((r) => [r.where, r.name, r.replaces, r.same, r.skipped]), [
    ["Warbird", "Gold ship", "Old ship", false, false],
    ["Bullets", "Coins", "", true, false],
    ["Bombs", "Bags", "Red bombs", false, false],
    ["Over item icons", "Shiny", "Guns, Bombs icon", false, false],
    ["", "More bags", "", false, true],
  ]);
  assert.equal(plan.rows[4].why, "Bags is the set's bombs");
  assert.equal(plan.changes, 3);
  assert.equal(plan.replaced, 3);
  assert.equal(plan.ok, true);
  assert.equal(replacedWords(plan.replaced), "This replaces 3 pictures you wear now. They stay in your Armory.");
  assert.equal(replacedWords(1), "This replaces 1 picture you wear now. They stay in your Armory.");
  assert.equal(replacedWords(0), "");
  assert.equal(planRows({ steps: [{ item: "u1", slot: "bullets", ship: 0, same: true }], skipped: [] }).ok, false, "nothing to change");
  assert.equal(stepWhere({ slot: "mines", ship: 7 }), "Mines on the Lancaster");
  assert.equal(stepWhere({ slot: "banner", ship: 0 }), "Banner");
  assert.equal(wearMessage({ error: { code: "invalid_item", message: "two ships on one" } }), "The service refused: two ships on one");
  assert.match(wearMessage({ error: { code: "no_such_set" } }), /no longer in your Armory/);
});

/* ------------------------------------------------------------------ single icons */

const sheet = (fill) => { const g = GRIDS.icons; const rgba = new Uint8ClampedArray(g.width * g.height * 4); rgba.fill(fill); return { width: g.width, height: g.height, rgba }; };
const at = (img, cell) => { const g = GRIDS.icons; const x = (cell % g.cols) * g.w + 3, y = Math.floor(cell / g.cols) * g.h + 3; return img.rgba[(y * g.width + x) * 4]; };

test("single icons: their cells, whether worn, and the worn ones bottom first", () => {
  assert.deepEqual(cellsOf(WEARING, G("p1", "icons")), [12, 13]);
  assert.deepEqual(cellsOf(WEARING, G("whole", "icons")), []);
  assert.deepEqual(cellsOf(WEARING, G("p1", "bombs")), [], "only the icons sheet holds cells");
  assert.ok(isPatch(WEARING, G("p3", "icons")));
  assert.ok(wearsOver(WEARING, "p2") && !wearsOver(WEARING, "p3"));
  assert.deepEqual(wornPatches(WEARING, [G("p2", "icons"), G("p1", "icons")]).map((p) => p.item), ["p1", "p2"]);
  assert.deepEqual(wornPatches(WEARING, [G("p2", "icons")]).map((p) => p.item), ["p2"], "one no longer listed is left out");
  assert.deepEqual(cellOwners(WEARING.patches), { 12: "p1", 13: "p2", 40: "p2" }, "the later one wins a cell");
  assert.equal(describe([1, 2, 3]), "3 icons");
});

test("patch compose: each worn patch's cells over the sheet in order, the later on top; nothing else changes", () => {
  const base = sheet(10);
  const img = compose(base, [{ image: sheet(20), cells: [12, 13] }, { image: sheet(30), cells: [13, 40] }]);
  assert.equal(at(img, 0), 10);
  assert.equal(at(img, 12), 20);
  assert.equal(at(img, 13), 30, "the later patch wins");
  assert.equal(at(img, 40), 30);
  assert.equal(at(base, 12), 10, "the base isn't changed");
  const blank = compose(null, [{ image: sheet(50), cells: [53] }]);
  assert.equal(at(blank, 53), 50);
  assert.equal(at(blank, 0), 0, "no worn sheet: black, the game's see-through");
  assert.equal(at(compose(base, [{ image: { width: 10, height: 10, rgba: new Uint8ClampedArray(400) }, cells: [0] }]), 0), 10, "a layer of the wrong size is skipped");
  assert.throws(() => compose({ width: 1, height: 1, rgba: new Uint8ClampedArray(4) }, []), /size its icons are cut from/);
  const kept = keepCells(sheet(70).rgba, 234, GRIDS.icons, [9]);
  assert.equal(at({ rgba: kept }, 9), 70);
  assert.equal(at({ rgba: kept }, 10), 0);
  const into = copyCells(new Uint8ClampedArray(sheet(0).rgba), sheet(9).rgba, 234, GRIDS.icons, [99, -1, 2]);
  assert.equal(at({ rgba: into }, 2), 9, "cells outside 0–53 are ignored");
  assert.equal(at({ rgba: layOver(sheet(1).rgba, 234, GRIDS.icons, []) }, 5), 1);
});

/* ------------------------------------------------------------------ the page */

function canvasDoc() {
  const doc = {
    createElement: (t) => {
      const e = new El(t, doc);
      if (t === "canvas") e.getContext = () => ({ createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }), putImageData: (img) => { e.drawn = img; } });
      return e;
    },
  };
  return doc;
}

function armoryPage() {
  const doc = canvasDoc();
  const mk = (tag, props = {}, kids = []) => {
    const e = new El(tag, doc);
    for (const [k, v] of Object.entries(props)) { if (k === "id") e.id = v; else if (k === "data") Object.assign(e.dataset, v); else e[k] = v; }
    e.append(...kids);
    return e;
  };
  const modes = mk("section", { data: { sec: "modes" } }, [
    mk("span", { id: "modes-count" }), mk("div", { id: "am-zone", hidden: true }, [mk("select", { id: "am-zone-pick" })]),
    mk("p", { id: "am-nozones", hidden: true }), mk("p", { id: "modes-empty", hidden: true }), mk("ul", { id: "modes-list" }),
    mk("input", { id: "am-file", type: "file", disabled: true }), mk("p", { id: "import-msg" }),
  ]);
  const root = mk("div", { data: { armory: "" } }, [
    mk("p", { id: "armory-state" }),
    mk("div", { id: "armory-home", hidden: true }, [mk("p", { id: "modes-msg" }), mk("nav", { id: "am-nav" }), mk("div", { id: "files-home" }), modes]),
  ]);
  const body = mk("body", {}, [root]);
  doc.querySelector = (s) => body.querySelector(s);
  doc.body = body;
  return { doc, root, body };
}

function service({ files = [], wearing = { slots: [], patches: [], cells: {}, rules: { per_ship: ["bullets", "bombs", "mines", "shrapnel"], ships: 8 } }, sets = [], preview = null } = {}) {
  const calls = [];
  const state = { wearing: structuredClone(wearing), sets: structuredClone(sets) };
  const f = async (path, init = {}) => {
    const method = init.method || "GET";
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const json = (status, data) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => data, arrayBuffer: async () => new ArrayBuffer(0) });
    if (path === "/api/me") return json(200, { id: 1, names: [{ name: "Nova" }] });
    if (path === "/api/me/zones") return json(200, { zones: [] });
    if (path === "/api/me/armory" && method === "GET") return json(200, { items: files, limits: { modes: 100, mode_bytes: 16384, name_chars: 48, format: MODE_FORMAT, files: 300, file_bytes: 200 * 1024 * 1024 } });
    if (path === "/api/me/armory/slots" && method === "GET") return json(200, state.wearing);
    if (path === "/api/me/armory/slots" && method === "PUT") {
      state.wearing.slots = state.wearing.slots.filter((s) => !(s.slot === body.slot && s.ship === body.ship));
      if (body.item) state.wearing.slots.push({ slot: body.slot, ship: body.ship, item: body.item });
      return json(200, state.wearing);
    }
    const p = /^\/api\/me\/armory\/([^/]+)\/(wear|off)$/.exec(path);
    if (p) {
      state.wearing.patches = state.wearing.patches.filter((x) => x.item !== p[1]);
      if (p[2] === "wear") state.wearing.patches.push({ item: p[1], cells: state.wearing.cells[p[1]] });
      return json(200, state.wearing);
    }
    if (path === "/api/me/armory/sets" && method === "GET") return json(200, { sets: state.sets, limits: { sets: 50, name_chars: 40 } });
    if (path === "/api/me/armory/sets" && method === "POST") { const s = { id: `st${state.sets.length + 1}`, name: body.name, created_at: 1, items: [] }; state.sets.push(s); return json(201, s); }
    const si = /^\/api\/me\/armory\/sets\/([^/]+)\/items$/.exec(path);
    if (si) {
      for (const s of state.sets) s.items = s.items.filter((x) => x !== body.item);
      const s = state.sets.find((x) => x.id === si[1]);
      if (body.in) s.items.push(body.item);
      return json(200, s);
    }
    const ap = /^\/api\/me\/armory\/sets\/([^/]+)\/apply$/.exec(path);
    if (ap) {
      if (body.preview) return json(200, preview || { steps: [], skipped: [], applied: false });
      for (const st of (preview || { steps: [] }).steps) {
        const ship = st.slot === "ship" ? body.ships[st.item] : st.ship;
        state.wearing.slots = state.wearing.slots.filter((s) => !(s.slot === st.slot && s.ship === ship));
        state.wearing.slots.push({ slot: st.slot, ship, item: st.item });
      }
      return json(200, { ...(preview || {}), applied: true });
    }
    const sn = /^\/api\/me\/armory\/sets\/([^/]+)$/.exec(path);
    if (sn && method === "PATCH") { const s = state.sets.find((x) => x.id === sn[1]); s.name = body.name; return json(200, s); }
    if (sn && method === "DELETE") { state.sets = state.sets.filter((x) => x.id !== sn[1]); return { ok: true, status: 204, headers: { get: () => null }, json: async () => null }; }
    return json(404, { error: { code: "not_found", message: "" } });
  };
  f.calls = calls;
  f.state = state;
  return f;
}

function openArmory(opts = {}, hash = "") {
  const { doc, root, body } = armoryPage();
  const fetch = service(opts);
  mount(doc, { fetch, location: { hash, assign() {} }, store: { getItem: () => null, setItem() {}, removeItem() {} }, download() {}, readFile: async (x) => x.text, readBytes: async (x) => x.bytes });
  const sec = (id) => root.querySelectorAll("section").find((s) => s.dataset.sec === id);
  const group = (slot) => root.querySelectorAll(".am-group").find((g) => g.dataset.slot === slot);
  const card = (name) => root.querySelectorAll(".am-filecard").find((c) => c.querySelector(".am-name")._text === name);
  const navBtn = (id) => root.querySelector("#am-nav").querySelectorAll("button").find((b) => b.dataset.sec === id);
  const dialog = () => body.querySelector("dialog");
  return { doc, root, body, fetch, sec, group, card, navBtn, dialog };
}

const writes = (fetch) => fetch.calls.filter((c) => c.method !== "GET");
const pick = async (select, value) => { select.value = String(value); await select.fire("change"); await settle(); };
const selectIn = (card, label) => card.querySelectorAll("select").find((s) => s.getAttribute("aria-label") === label);

test("the page: a nav of every section with its count, one shown at a time, the #hash picks one", async () => {
  const { root, sec, navBtn, group } = openArmory({ files: [G("b1", "bombs", "Red bombs"), G("s1", "ship1", "Gold ship"), { id: "n1", kind: "banner", name: "Flag", made_by: "Nova", size: 9 }] }, "#weapons");
  await settle();
  const nav = root.querySelector("#am-nav").querySelectorAll("button");
  assert.deepEqual(nav.map((b) => b.querySelector("span")._text), SECTIONS.map((s) => s.label));
  assert.equal(navBtn("weapons").querySelector("i")._text, "1");
  assert.equal(navBtn("ships").querySelector("i")._text, "1");
  assert.equal(navBtn("weapons").getAttribute("aria-pressed"), "true");
  assert.equal(sec("weapons").hidden, false);
  assert.equal(sec("ships").hidden, true);
  assert.equal(sec("modes").hidden, true);
  assert.equal(sec("sets").hidden, true);
  assert.deepEqual(sec("weapons").querySelectorAll(".am-group").map((g) => g.dataset.slot), ["bullets", "bombs", "mines", "shrapnel", "repel", "rocket"], "a group per sheet, each with the stock one");
  assert.equal(group("bombs").link("Make one in the Ship Lab").href, "/create/lab/?mode=graphics&kind=bombs");
  await navBtn("ships").click();
  assert.equal(sec("ships").hidden, false);
  assert.equal(sec("weapons").hidden, true);
  await navBtn("sets").click();
  assert.equal(root.querySelector(".am-upload").hidden, true, "nothing to upload to a set");
});

test("wear and take off: a sheet for every ship, the stock card's badge, one ship's shots", async () => {
  const { fetch, card, group } = openArmory({ files: [G("b1", "bombs", "Red bombs", { credit: { source: "procedural", provider: "shiplab" } })] });
  await settle();
  const stock = group("bombs").querySelector(".am-default");
  assert.equal(stock.querySelector(".am-badge")._text, "Wearing");
  assert.equal(card("Red bombs").querySelector(".am-badge"), null);
  assert.equal(card("Red bombs").querySelector(".am-credit")._text, "Made by the Ship Lab");
  await card("Red bombs").button("Wear").click();
  await settle();
  assert.deepEqual(writes(fetch).at(-1), { method: "PUT", path: "/api/me/armory/slots", body: { slot: "bombs", ship: 0, item: "b1" } });
  assert.equal(card("Red bombs").querySelector(".am-badge")._text, "Wearing");
  assert.equal(group("bombs").querySelector(".am-default").querySelector(".am-badge"), null);
  await pick(selectIn(card("Red bombs"), "Wear on one ship…"), 6);
  assert.deepEqual(writes(fetch).at(-1).body, { slot: "bombs", ship: 6, item: "b1" });
  assert.equal(card("Red bombs").querySelector(".am-badge")._text, "Wearing, on Weasel");
  await card("Red bombs").button("Take off").click();
  await settle();
  assert.deepEqual(fetch.calls.filter((c) => c.method === "PUT").slice(-2).map((c) => c.body), [{ slot: "bombs", ship: 0, item: null }, { slot: "bombs", ship: 6, item: null }]);
  assert.equal(group("bombs").querySelector(".am-default").querySelector(".am-badge")._text, "Wearing");
});

test("the stock card with per-ship overrides: says which ships differ, and Wear on every ship clears them", async () => {
  const wearing = { slots: [{ slot: "bombs", ship: 0, item: "b1" }, { slot: "bombs", ship: 2, item: "b2" }], patches: [], cells: {}, rules: {} };
  const { fetch, card, group, root } = openArmory({ files: [G("b1", "bombs", "Red bombs"), G("b2", "bombs", "Blue bombs")], wearing });
  await settle();
  assert.equal(group("bombs").querySelector(".am-default").querySelector(".am-badge"), null, "Red bombs is on every ship");
  await card("Red bombs").button("Take off").click();
  await settle();
  assert.deepEqual(writes(fetch).map((c) => c.body), [{ slot: "bombs", ship: 0, item: null }], "Take off is still for that file alone");
  assert.equal(root.querySelector("#modes-msg")._text, "Took Red bombs off. The Javelin still flies Blue bombs.");
  const stock = () => group("bombs").querySelector(".am-default");
  assert.equal(stock().querySelector(".am-badge")._text, "Wearing, except on Javelin");
  await stock().button("Wear on every ship").click();
  await settle();
  assert.deepEqual(writes(fetch).at(-1).body, { slot: "bombs", ship: 2, item: null });
  assert.equal(root.querySelector("#modes-msg")._text, "You wear the stock bombs on every ship now.");
  assert.equal(stock().querySelector(".am-badge")._text, "Wearing");
  assert.equal(stock().button("Wear on every ship"), null);
  assert.equal(stock().button("Wear"), null, "nothing to wear: it's on");
});

test("a ship flies as one of the eight; Watch it fly on ship and shot cards", async () => {
  const { fetch, card } = openArmory({ files: [G("s1", "ship1", "Gold ship"), G("m1", "mines", "Spiky")] });
  await settle();
  await pick(selectIn(card("Gold ship"), "Fly Gold ship as…"), 3);
  assert.deepEqual(writes(fetch).at(-1).body, { slot: "ship", ship: 3, item: "s1" });
  assert.equal(card("Gold ship").querySelector(".am-badge")._text, "As Spider");
  assert.ok(card("Gold ship").button("Watch it fly"));
  assert.equal(card("Spiky").button("Watch it fly"), null, "mines don't fly");
  assert.ok(selectIn(card("Spiky"), "Wear on one ship…"), "mines are worn per ship");
});

test("single icons: wear over the item icons and take off", async () => {
  const wearing = { slots: [], patches: [], cells: { p1: [12, 13] }, rules: {} };
  const { fetch, card } = openArmory({ files: [G("p1", "icons", "Gold guns")], wearing }, "#hud");
  await settle();
  assert.equal(card("Gold guns").querySelector(".am-badge")._text, "2 icons");
  await card("Gold guns").button("Wear over the icons").click();
  await settle();
  assert.deepEqual(writes(fetch).at(-1), { method: "POST", path: "/api/me/armory/p1/wear", body: undefined });
  assert.equal(card("Gold guns").querySelector(".am-badge")._text, "Wearing over");
  await card("Gold guns").button("Take off").click();
  await settle();
  assert.equal(writes(fetch).at(-1).path, "/api/me/armory/p1/off");
});

test("sets: make one from a card, see it in Sets, wear it after the confirm window, delete it", async () => {
  const files = [G("s1", "ship1", "Gold ship"), G("u1", "bullets", "Coins")];
  const preview = { steps: [{ item: "s1", name: "Gold ship", slot: "ship", ship: 1, replaces: null, same: false }, { item: "u1", name: "Coins", slot: "bullets", ship: 0, replaces: null, same: false }], skipped: [] };
  const { root, fetch, card, sec, dialog } = openArmory({ files, preview });
  await settle();
  // New set… from Coins' Set picker: the name window, then it goes in
  const p = pick(selectIn(card("Coins"), "Set…"), "new");
  await settle();
  assert.equal(dialog().querySelector("h2")._text, "New set");
  dialog().querySelector("#am-namedlg-name").value = "  ";
  await dialog().button("Make set").click();
  assert.equal(dialog().querySelector(".formmsg")._text, "A set needs a name.");
  dialog().querySelector("#am-namedlg-name").value = "Money";
  await dialog().button("Make set").click();
  await p;
  await settle();
  assert.equal(dialog(), null, "the window is gone");
  assert.deepEqual(fetch.calls.filter((c) => c.method !== "GET").map((c) => [c.method, c.path, c.body]), [
    ["POST", "/api/me/armory/sets", { name: "Money" }],
    ["PUT", "/api/me/armory/sets/st1/items", { item: "u1", in: true }],
  ]);
  assert.equal(card("Coins").querySelector(".am-set")._text, "Part of set: Money");
  await pick(selectIn(card("Gold ship"), "Set…"), "in:st1");
  const set = sec("sets").querySelector(".am-set");
  assert.deepEqual(set.querySelectorAll(".am-mname").map((x) => x._text), ["Coins", "Gold ship"]);
  // Wear set: the ship picker, the plan from the service's preview
  await set.button("Wear set").click();
  await settle();
  assert.equal(dialog().querySelector("h2")._text, "Wear set: Money");
  const shipSel = dialog().querySelectorAll("select")[0];
  assert.equal(shipSel.value, "1", "the first ship goes on the Warbird");
  assert.deepEqual(writes(fetch).at(-1).body, { ships: { s1: 1 }, preview: true });
  assert.deepEqual(dialog().querySelector(".am-plan").querySelectorAll("b").map((b) => b._text), ["Warbird", "Bullets"]);
  await pick(shipSel, 4);
  assert.deepEqual(writes(fetch).at(-1).body, { ships: { s1: 4 }, preview: true }, "a new ship asks again");
  await dialog().button("Wear set").click();
  await settle();
  assert.deepEqual(fetch.calls.find((c) => c.path.endsWith("/apply") && !c.body.preview).body, { ships: { s1: 4 }, preview: false });
  assert.equal(dialog(), null);
  assert.equal(root.querySelector("#modes-msg")._text, "You wear Money now.");
  assert.equal(card("Gold ship").querySelector(".am-badge")._text, "As Leviathan");
  // take one out, then delete the set
  await set.button("Take out").click();
  await settle();
  const after = sec("sets").querySelector(".am-set");
  await after.button("Delete set").click();
  await after.button("Delete it").click();
  await settle();
  assert.equal(writes(fetch).at(-1).method, "DELETE");
  assert.equal(sec("sets").querySelector(".am-set"), null);
  assert.equal(card("Coins").querySelector(".am-set"), null, "its files stay, in no set");
});

test("Wear set: two ships on one ship is said in the window, and nothing is asked of the service", async () => {
  const files = [G("s1", "ship1", "Gold ship"), G("s2", "ship2", "Silver ship")];
  const { fetch, sec, dialog } = openArmory({ files, sets: [{ id: "st1", name: "Pair", created_at: 1, items: ["s1", "s2"] }] });
  await settle();
  await sec("sets").querySelector(".am-set").button("Wear set").click();
  await settle();
  const [a, b] = dialog().querySelectorAll("select");
  assert.deepEqual([a.value, b.value], ["1", "2"]);
  const asked = fetch.calls.length;
  await pick(b, 1);
  assert.equal(dialog().querySelector(".formmsg")._text, "Gold ship and Silver ship are both on the Warbird. Pick another ship for one of them.");
  assert.equal(dialog().button("Wear set").disabled, true);
  assert.equal(fetch.calls.length, asked);
  await dialog().button("Cancel").click();
  assert.equal(dialog(), null);
});
