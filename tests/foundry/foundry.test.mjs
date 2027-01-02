// The Foundry page (static/foundry.js, website#143): browse shared game modes, filter and page,
// see a mode's settings in the wizard's words, keep a copy and report, against a stub of the site
// service's /api/foundry. Run: node --test 'tests/foundry/*.test.mjs'
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "../zones/dom.mjs";
import { mount, itemOf, sharedWords, settingsWords, GRAPHIC_GROUPS, OTHER_GROUP, groupOfSheet, NAME_EFFECTS, NAME_FX_CLIP, NAME_FX_POSTER, NAME_FX_SECONDS, NAME_FX_MARGIN, clipFits, packWords, packHref, keepWords, viewOf, groupPage, SCAN_PAGES, PER_PAGE } from "../../static/foundry.js";
import { SHEETS } from "../../static/sheet-preview.js";
import * as ARMORY from "../../static/gamemode-armory.js";
import * as EDITOR from "../../static/gamemode-editor.js";
import { readFileSync } from "node:fs";

const settle = async (n = 40) => { for (let i = 0; i < n; i++) await tick(); };

const CTF = {
  id: "foundation.ctf", version: "0.2.0", name: "Capture the flag", summary: "Two teams, a flag each.",
  settings: [
    { key: "BaseA", type: "region", label: "Base of the first team", group: "Map" },
    { key: "NameA", type: "text", label: "First team's name", group: "Teams", default: "Red", max: 16 },
    { key: "CapturesToWin", type: "int", label: "Captures to win", group: "Rules", default: 3, min: 1, max: 20 },
  ],
  owner: { settings: { BaseA: {}, NameA: {}, CapturesToWin: { max: 10 } } }, pack_settings: {}, versions: {},
};
const DUEL = {
  id: "foundation.duel", version: "0.1.0", name: "Duel", summary: "One against one.",
  settings: [{ key: "Lives", type: "int", label: "Lives", group: "Rules", default: 3, min: 1, max: 20 }],
  owner: { settings: { Lives: {} } }, pack_settings: {}, versions: {},
};
const HUD = { id: "foundation.round-hud", version: "1.0.0", name: "Round HUD", settings: [], owner: null };

const mode = (name, feature, settings = {}, placed) => ({
  format: "foundation.mode/1", name, made_by: "Lyra", feature, settings, ...(placed ? { placed } : {}),
});
const ITEM = (fid, name, feature, extra = {}) => ({
  fid, kind: "mode", name, made_by: "Lyra", feature, size: 100, shared_at: 1796000000, updated_at: 1796000000, ...extra,
});
const ctf = { id: "foundation.ctf", version: "0.2.0" };
const duel = { id: "foundation.duel", version: "0.1.0" };

/** The page's skeleton as templates/foundry.html has it. */
function page() {
  const doc = { createElement: (t) => new El(t, doc) };
  const mk = (tag, props = {}, kids = []) => {
    const e = new El(tag, doc);
    for (const [k, v] of Object.entries(props)) {
      if (k === "id") e.id = v; else if (k === "data") Object.assign(e.dataset, v); else e[k] = v;
    }
    e.append(...kids);
    return e;
  };
  const root = mk("div", { data: { foundry: "" } }, [
    mk("p", { id: "foundry-state" }),
    mk("div", { id: "foundry-home", hidden: true }, [
      mk("p", { id: "fd-msg" }),
      mk("section", { id: "fd-one", hidden: true }, [mk("ul", { id: "fd-item" })]),
      mk("h2", { id: "fd-modes-h" }), mk("span", { id: "fd-page-words" }),
      mk("select", { id: "fd-kind" }), mk("div", { id: "fd-feature-field" }),
      mk("select", { id: "fd-feature" }, [Object.assign(new El("option", doc), { value: "", _text: "Every game mode" })]),
      mk("p", { id: "fd-empty", hidden: true }), mk("ul", { id: "fd-list" }),
      mk("button", { id: "fd-newer", hidden: true }), mk("button", { id: "fd-older", hidden: true }),
    ]),
  ]);
  const body = mk("body", {}, [root]);
  doc.body = body; // a page has a body: focus a browser drops lands there (website#590)
  doc.querySelector = (s) => body.querySelector(s);
  return { doc, root };
}

/** A stub site: features.json, the account (null: signed out), its zones, and the Foundry. */
function site({ account = ["Nova"], zones = [{ zone_id: "zmine", owner: true, bindings: [] }], pages = null, items = null, modes = {} } = {}) {
  const calls = [];
  const shared = items || [
    ITEM("F1", "Lava vs Ice", ctf),
    ITEM("F2", "Five lives", duel, { kept: "K2" }),
    ITEM("F3", "My own duel", duel, { made_by: "Nova", mine: true }),
  ];
  const f = async (path, init = {}) => {
    const method = init.method || "GET";
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const answer = (status, data) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => data });
    if (path === "/features/features.json") return answer(200, { format: 1, features: [CTF, DUEL, HUD] });
    if (path === "/api/me") return account ? answer(200, { id: 1, names: account.map((name) => ({ name })) }) : answer(401, { error: { code: "not_signed_in", message: "" } });
    if (path === "/api/me/zones") return answer(200, { zones });
    if (path.startsWith("/api/foundry?")) {
      const q = new URLSearchParams(path.split("?")[1]);
      const p = Number(q.get("page") || 1);
      let list = shared.filter((x) => !q.get("feature") || x.feature.id === q.get("feature"));
      if (pages) list = pages[p - 1] || [];
      return answer(200, { items: list, page: p, next: pages && pages[p] ? p + 1 : null, per_page: 24 });
    }
    const m = /^\/api\/foundry\/([^/]+)(\/keep|\/report)?$/.exec(path);
    if (m) {
      const fid = decodeURIComponent(m[1]);
      const it = shared.find((x) => x.fid === fid) || (pages || []).flat().find((x) => x.fid === fid);
      if (!it) return answer(404, { error: { code: "not_shared", message: "" } });
      if (!account && m[2]) return answer(401, { error: { code: "not_signed_in", message: "" } });
      if (m[2] === "/keep") return f.full ? answer(409, { error: { code: "armory_full", message: "" } }) : answer(201, { id: `K-${fid}`, kind: "mode", name: it.name, kept_from: fid });
      if (m[2] === "/report") return answer(202, { status: "reported" });
      return answer(200, { ...it, mode: modes[fid] || mode(it.name, it.feature) });
    }
    return answer(404, { error: { code: "not_found", message: "" } });
  };
  f.calls = calls;
  return f;
}

async function open(opts = {}, hash = "") {
  const { doc, root } = page();
  const fetch = site(opts);
  if (opts.full) fetch.full = true;
  mount(doc, { fetch, location: { hash }, window: {} });
  await settle();
  const cards = (where = "#fd-list") => root.querySelector(where).children;
  const card = (name, where) => cards(where).find((c) => c.querySelector("h3")._text === name);
  return { root, fetch, cards, card };
}

/* ---------------------------------------------------------------- pure parts */

test("an address names one item; anything else names none", () => {
  assert.equal(itemOf("#item=Ab_9-z"), "Ab_9-z");
  assert.equal(itemOf("#item=../x"), "");
  assert.equal(itemOf(""), "");
});

test("a card's line: who made it, the feature by its name, and when it was shared", () => {
  assert.match(sharedWords(ITEM("F1", "x", ctf), CTF), /^Made by Lyra · for Capture the flag 0\.2\.0 · shared \d+ \w+ 2026$/);
  assert.match(sharedWords(ITEM("F1", "x", { id: "zone.own", version: "1.0.0" }), null), /for zone\.own 1\.0\.0/);
});

test("a mode's settings in the wizard's words; unknown ones as they are kept; placing noted", () => {
  const w = settingsWords(mode("x", ctf, { NameA: "Lava", CapturesToWin: 5, Old: true }, { map_sha256: "a".repeat(64), settings: { BaseA: [10, 20, 30, 40] } }), CTF);
  assert.equal(w.lead, "3 settings changed from Capture the flag's own values.");
  const lines = w.parts.flatMap((p) => p.lines);
  assert.ok(lines.includes("First team's name: Lava"));
  assert.ok(lines.includes("Captures to win: 5"));
  assert.ok(lines.some((l) => /^Base of the first team: a rectangle, tiles 10, 20 to 30, 40/.test(l)));
  assert.deepEqual(w.parts.at(-1), { title: "Also", lines: ["Old: yes"] });
  assert.match(w.placed, /placed on its maker's arena map/);
  const raw = settingsWords(mode("x", { id: "zone.own", version: "1.0.0" }, { Speed: 3, Path: [[1, 2], [3, 4]] }), null);
  assert.deepEqual(raw.parts, [{ title: "Settings", lines: ["Speed: 3", "Path: (1, 2), (3, 4)"] }]);
  assert.equal(settingsWords(mode("x", duel), DUEL).lead, "Every setting at Duel's own values.");
});

/* ---------------------------------------------------------------- the page */

test("browse: a card per shared mode with its picture, maker and feature; the filter lists owners' modes", async () => {
  const { root, cards, card } = await open();
  assert.equal(root.querySelector("#foundry-home").hidden, false);
  assert.deepEqual(cards().map((c) => c.querySelector("h3")._text), ["Lava vs Ice", "Five lives", "My own duel"]);
  const c = card("Lava vs Ice");
  assert.equal(c.querySelector("img").getAttribute("src"), "/static/modes/ctf.svg");
  assert.match(c.textContent, /Made by Lyra · for Capture the flag 0\.2\.0/);
  // who made it links to their profile (website#639), the name in a <bdi>
  const by = c.querySelector(".fd-by");
  assert.equal(by.href, "/pilot/?name=Lyra");
  assert.equal(by.children[0].tagName, "BDI");
  assert.equal(by.children[0]._text, "Lyra");
  assert.deepEqual(root.querySelector("#fd-feature").children.map((o) => o.value), ["", "foundation.ctf", "foundation.duel", "classic.custom"], "features owners can add, by name; not the HUD; then the editor's modes");
  assert.match(card("My own duel").textContent, /Yours/);
  assert.equal(card("My own duel").button("Add to my game modes"), null);
  assert.equal(card("My own duel").button("Report"), null);
});

test("filter by game mode, and page through", async () => {
  const pages = [[ITEM("P1", "One", duel)], [ITEM("P2", "Two", duel)]];
  const { root, fetch, cards } = await open({ pages });
  assert.equal(root.querySelector("#fd-newer").hidden, true);
  assert.equal(root.querySelector("#fd-older").hidden, false);
  assert.equal(root.querySelector("#fd-page-words")._text, "Page 1");
  await root.querySelector("#fd-older").click();
  await settle();
  assert.deepEqual(cards().map((c) => c.querySelector("h3")._text), ["Two"]);
  assert.equal(root.querySelector("#fd-older").hidden, true);
  assert.equal(root.querySelector("#fd-newer").hidden, false);
  assert.ok(fetch.calls.some((c) => c.path === "/api/foundry?kind=mode&page=2"));
  const sel = root.querySelector("#fd-feature");
  sel.value = "foundation.duel";
  await sel.fire("change");
  await settle();
  assert.ok(fetch.calls.some((c) => c.path === "/api/foundry?kind=mode&feature=foundation.duel"), "back to page 1, filtered");
});

test("website#658: the game mode filter picks out modes made in the game mode editor", async () => {
  const { root, fetch } = await open();
  const sel = root.querySelector("#fd-feature");
  assert.equal(sel.children.at(-1)._text, "Made in the game mode editor");
  sel.value = "classic.custom";
  await sel.fire("change");
  await settle();
  assert.ok(fetch.calls.some((c) => c.path === "/api/foundry?kind=mode&feature=classic.custom"), "the editor's feature id");
  assert.equal(sel.value, "classic.custom");
});

test("see the settings of a shared mode", async () => {
  const { card } = await open({ modes: { F1: mode("Lava vs Ice", ctf, { NameA: "Lava" }) } });
  await card("Lava vs Ice").button("See the settings").click();
  await settle();
  assert.match(card("Lava vs Ice").textContent, /1 setting changed from Capture the flag's own values\..*First team's name: Lava/s);
  assert.ok(card("Lava vs Ice").button("Hide the settings"));
});

test("keep a copy: it's in your Armory, and Add to an arena goes to the wizard with it", async () => {
  const { fetch, card, root } = await open();
  await card("Lava vs Ice").button("Add to my game modes").click();
  await settle();
  assert.ok(fetch.calls.some((c) => c.method === "POST" && c.path === "/api/foundry/F1/keep"));
  assert.match(card("Lava vs Ice").textContent, /In your Armory/);
  assert.equal(card("Lava vs Ice").link("Add to an arena").href, "/my-arenas/#zone=zmine&add=foundation.ctf&mode=K-F1");
  assert.match(root.querySelector("#fd-msg")._text, /Kept a copy of Lava vs Ice: it's in your Armory now\./);
  // one kept before: the same link, with the id of the copy
  assert.equal(card("Five lives").link("Add to an arena").href, "/my-arenas/#zone=zmine&add=foundation.duel&mode=K2");
});

test("keep refused: a full Armory says so", async () => {
  const { card } = await open({ full: true });
  await card("Lava vs Ice").button("Add to my game modes").click();
  await settle();
  assert.match(card("Lava vs Ice").querySelector(".fd-note")._text, /Your Armory is full/);
});

test("no zones: a kept copy points to My Armory instead", async () => {
  const { card } = await open({ zones: [] });
  assert.equal(card("Five lives").link("See My Armory").href, "/armory/");
});

test("report: a reason, an optional note; refused without a reason", async () => {
  const { fetch, card } = await open();
  await card("Lava vs Ice").button("Report").click();
  const c = card("Lava vs Ice");
  const form = c.querySelector("form");
  const [reason, note] = [form.querySelector("select"), form.querySelector("textarea")];
  assert.deepEqual(reason.children.map((o) => o.value), ["", "spam", "offensive", "not_theirs", "broken", "other"]);
  assert.equal(note.getAttribute("maxlength"), "280");
  await form.fire("submit");
  assert.match(c.querySelector(".fd-note")._text, /Pick a reason/);
  reason.value = "not_theirs";
  note.value = "  Copied from my zone. ";
  await form.fire("submit");
  await settle();
  assert.deepEqual(fetch.calls.find((x) => x.path === "/api/foundry/F1/report").body, { reason: "not_theirs", note: "Copied from my zone." });
  assert.match(c.querySelector(".fd-note")._text, /Reported\. Thank you: staff will look at it\./);
});

test("signed out: browsing works, and keep and report ask you to sign in", async () => {
  const { fetch, card } = await open({ account: null });
  assert.ok(card("Lava vs Ice"));
  assert.ok(!fetch.calls.some((c) => c.path === "/api/me/zones"));
  await card("Lava vs Ice").button("Add to my game modes").click();
  const note = card("Lava vs Ice").querySelector(".fd-note");
  assert.match(note.textContent, /^Keeping a copy needs an account\. Sign in or create one\.$/);
  assert.equal(note.link("Sign in").href, "/sign-in/?next=%2Ffoundry%2F");
  await card("Lava vs Ice").button("Report").click();
  assert.match(note.textContent, /^Reporting needs an account\./);
  assert.ok(!fetch.calls.some((c) => c.method === "POST"), "nothing sent");
});

test("an address with #item= shows that one first; one that's gone says so", async () => {
  const { root, card } = await open({}, "#item=F2");
  assert.equal(root.querySelector("#fd-one").hidden, false);
  assert.ok(card("Five lives", "#fd-item"));
  assert.equal(card("Five lives", "#fd-item").querySelector(".fd-by").href, "/pilot/?name=Lyra", "the opened item links who made it");
  const gone = await open({}, "#item=Nope");
  assert.equal(gone.root.querySelector("#fd-one").hidden, true);
  assert.match(gone.root.querySelector("#fd-msg")._text, /isn't in the Foundry any more/);
});

test("text from the service is only ever text", async () => {
  const { card } = await open({ items: [ITEM("F9", "<img src=x onerror=alert(1)>", duel, { made_by: "<b>x</b>" })] });
  const c = card("<img src=x onerror=alert(1)>");
  assert.ok(c, "the name, as text");
  assert.equal(c.all().filter((e) => e.tagName === "IMG").length, 1, "only the mode picture");
});

// Graphics by what they draw (website#334): Ships, Weapons, Items, Effects, Map art, Screen and HUD.

test("every stock sheet is in exactly one graphic group", () => {
  for (const sh of SHEETS) {
    const in_ = GRAPHIC_GROUPS.filter((g) => g.sheets.includes(sh.name));
    assert.equal(in_.length, 1, `${sh.name} is in ${in_.length} groups`);
  }
  const known = new Set(SHEETS.map((x) => x.name));
  for (const g of GRAPHIC_GROUPS) for (const n of g.sheets) assert.ok(known.has(n), `${g.id} names ${n}, which is no stock sheet`);
  assert.equal(groupOfSheet("ship3").id, "ships");
  assert.equal(groupOfSheet("bombs").id, "weapons");
  assert.equal(groupOfSheet("nope"), OTHER_GROUP, "a sheet no group lists");
  assert.equal(groupOfSheet(undefined), OTHER_GROUP, "no sheet at all");
  assert.equal(OTHER_GROUP.id, "other");
});

test("the kind filter's values: a group of graphics, a kind, or game modes", () => {
  assert.deepEqual(viewOf("graphic:weapons"), { kind: "graphic", group: GRAPHIC_GROUPS[1] });
  assert.deepEqual(viewOf("graphic"), { kind: "graphic", group: null });
  assert.deepEqual(viewOf("map"), { kind: "map", group: null });
  assert.deepEqual(viewOf("graphic:nope"), { kind: "mode", group: null });
  assert.deepEqual(viewOf("<x>"), { kind: "mode", group: null });
});

const GFX = (fid, sheet) => ({ fid, kind: "graphic", name: `G ${fid}`, made_by: "Lyra", sheet, size: 10, shared_at: 1796000000, file: `${fid}.png` });
const ok = (data) => ({ ok: true, status: 200, data });

test("a group's page reads the service's pages until it is full, they run out, or SCAN_PAGES were read", async () => {
  const ships = GRAPHIC_GROUPS[0];
  const pages = { 1: [GFX("a", "bombs"), GFX("b", "ship1")], 2: [GFX("c", "ships")], 3: [GFX("d", "warp")] };
  const read = [];
  const list = async (p) => { read.push(p); return ok({ items: pages[p] || [], next: pages[p + 1] ? p + 1 : null }); };
  let r = await groupPage(list, ships, 1, 24);
  assert.deepEqual(r.items.map((x) => x.fid), ["b", "c"]);
  assert.equal(r.next, null, "the service's pages ran out");
  assert.deepEqual(read, [1, 2, 3]);
  read.length = 0;
  r = await groupPage(list, ships, 1, 1);
  assert.deepEqual(r.items.map((x) => x.fid), ["b"]);
  assert.equal(r.next, 2, "full: the next page starts where it stopped");
  // never more than SCAN_PAGES at a time, however few match
  read.length = 0;
  const endless = async (p) => { read.push(p); return ok({ items: [GFX(`w${p}`, "warp")], next: p + 1 }); };
  r = await groupPage(endless, ships, 1, 24);
  assert.equal(read.length, SCAN_PAGES);
  assert.deepEqual(r.items, []);
  assert.equal(r.next, SCAN_PAGES + 1);
  // a failed read is the answer
  const bad = { ok: false, status: 500, data: null };
  assert.equal(await groupPage(async () => bad, ships, 1, 24), bad);
});

test("browse a group: Ships lists only ship graphics, and Older reads on from where it stopped", async () => {
  const many = Array.from({ length: PER_PAGE + 4 }, (_, i) => GFX(`s${i}`, "ship2"));
  const svc = { 1: [GFX("x", "bombs"), ...many.slice(0, 20)], 2: [...many.slice(20, 25), GFX("y", "explode1")], 3: many.slice(25) };
  const { doc, root } = page();
  const calls = [];
  const fetch = async (path) => {
    calls.push(path);
    const answer = (status, data) => ({ ok: status === 200, status, headers: { get: () => null }, json: async () => data, arrayBuffer: async () => new ArrayBuffer(0) });
    if (path === "/features/features.json") return answer(200, { features: [] });
    if (path === "/api/me") return answer(401, { error: { code: "not_signed_in", message: "" } });
    if (path.startsWith("/api/foundry?")) {
      const q = new URLSearchParams(path.split("?")[1]);
      if (q.get("kind") !== "graphic") return answer(200, { items: [], page: 1, next: null });
      const p = Number(q.get("page") || 1);
      return answer(200, { items: svc[p] || [], page: p, next: svc[p + 1] ? p + 1 : null });
    }
    return answer(404, { error: { code: "not_found", message: "" } });
  };
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const kind = root.querySelector("#fd-kind");
  kind.value = "graphic:ships";
  await kind.fire("change");
  await settle(80);
  assert.equal(root.querySelector("#fd-modes-h")._text, "Ships");
  assert.equal(root.querySelector("#fd-feature-field").hidden, true);
  const names = () => root.querySelector("#fd-list").children.map((c) => c.querySelector("h3")._text);
  assert.equal(names().length, 25, "two service pages, until a page's worth was found");
  assert.ok(names().every((n) => /^G s\d+$/.test(n)), "no bombs, no explosions");
  assert.equal(root.querySelector("#fd-older").hidden, false);
  const first = names().length;
  await root.querySelector("#fd-older").click();
  await settle(80);
  assert.deepEqual(names(), ["G s25", "G s26", "G s27"], "Older reads on from the service's third page");
  assert.equal(calls.filter((c) => c === "/api/foundry?kind=graphic&page=2").length, 1, "not read again");
  assert.equal(root.querySelector("#fd-older").hidden, true);
  assert.equal(root.querySelector("#fd-newer").hidden, false);
  await root.querySelector("#fd-newer").click();
  await settle(80);
  assert.equal(names().length, first, "back to the first page");
  kind.value = "graphic:effects";
  await kind.fire("change");
  await settle(80);
  assert.deepEqual(names(), ["G y"]);
  kind.value = "graphic:mapart";
  await kind.fire("change");
  await settle(80);
  assert.equal(root.querySelector("#fd-empty")._text, "No map art shared yet.");
  kind.value = "graphic";
  await kind.fire("change");
  await settle(80);
  assert.equal(root.querySelector("#fd-modes-h")._text, "All graphics");
  assert.equal(names().length, 21);
});

test("a graphic on an unknown sheet, or with none, is under Other graphics and nowhere else", async () => {
  const items = [GFX("u", "newsheet"), { ...GFX("n", null) }, { ...GFX("m", "ship1"), sheet: undefined }, GFX("s", "ship1")];
  const list = async () => ok({ items, next: null });
  assert.deepEqual((await groupPage(list, OTHER_GROUP, 1, 24)).items.map((x) => x.fid), ["u", "n", "m"]);
  for (const g of GRAPHIC_GROUPS.filter((x) => x !== OTHER_GROUP)) {
    const got = (await groupPage(list, g, 1, 24)).items.map((x) => x.fid);
    assert.deepEqual(got, g.id === "ships" ? ["s"] : [], g.id);
  }
});

/** A Foundry whose graphic pages answer only when the test says: release(page). */
function slowFoundry(svc) {
  const held = [];
  const calls = [];
  const answer = (status, data) => ({ ok: status === 200, status, headers: { get: () => null }, json: async () => data, arrayBuffer: async () => new ArrayBuffer(0) });
  const fetch = async (path) => {
    calls.push(path);
    if (path === "/features/features.json") return answer(200, { features: [] });
    if (path === "/api/me") return answer(401, { error: { code: "not_signed_in", message: "" } });
    if (path.startsWith("/api/foundry?")) {
      const q = new URLSearchParams(path.split("?")[1]);
      if (q.get("kind") === "map" && svc.map) {
        const a = answer(200, { items: svc.map, page: 1, next: null });
        return new Promise((r) => held.push({ p: "map", go: () => r(a) }));
      }
      if (q.get("kind") !== "graphic") return answer(200, { items: [], page: 1, next: null });
      const p = Number(q.get("page") || 1);
      const a = answer(200, { items: svc[p] || [], page: p, next: svc[p + 1] ? p + 1 : null });
      if (p === 1) return a;
      return new Promise((r) => held.push({ p, go: () => r(a) }));
    }
    return answer(404, { error: { code: "not_found", message: "" } });
  };
  const release = async (p) => { const h = held.splice(held.findIndex((x) => x.p === p), 1)[0]; h.go(); await settle(80); };
  return { fetch, calls, release, held };
}

test("two quick Older clicks in a group read the next page once, and show it", async () => {
  const ships = Array.from({ length: 30 }, (_, i) => GFX(`s${i}`, "ship1"));
  const { fetch, calls, release } = slowFoundry({ 1: ships.slice(0, 24), 2: ships.slice(24, 27), 3: ships.slice(27) });
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const kind = root.querySelector("#fd-kind");
  kind.value = "graphic:ships";
  await kind.fire("change");
  await settle(80);
  const names = () => root.querySelector("#fd-list").children.map((c) => c.querySelector("h3")._text);
  assert.equal(names().length, 24);
  root.querySelector("#fd-older").click();
  root.querySelector("#fd-older").click();
  await settle(40);
  assert.deepEqual(calls.filter((c) => c.includes("kind=graphic")), ["/api/foundry?kind=graphic", "/api/foundry?kind=graphic&page=2"], "the second click read nothing");
  await release(2);
  await settle(40);
  await release(3);
  assert.deepEqual(names(), ["G s24", "G s25", "G s26", "G s27", "G s28", "G s29"]);
  assert.equal(root.querySelector("#fd-page-words")._text, "Page 2");
});

test("a group's late answer doesn't replace the view picked since", async () => {
  const { fetch, release } = slowFoundry({ 1: [GFX("a", "bombs")], 2: [GFX("b", "ship1")] });
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const kind = root.querySelector("#fd-kind");
  kind.value = "graphic:ships";
  await kind.fire("change");
  await settle(40); // page 2 of the service is still being read
  kind.value = "map";
  await kind.fire("change");
  await settle(40);
  await release(2);
  assert.equal(root.querySelector("#fd-modes-h")._text, "Maps");
  assert.deepEqual(root.querySelector("#fd-list").children, [], "no ships under Maps");
  assert.equal(root.querySelector("#fd-empty")._text, "No maps shared yet.");
});

test("a late answer for another kind doesn't replace the group picked since", async () => {
  const map = { fid: "M1", kind: "map", name: "Late maze", made_by: "Lyra", size: 9, shared_at: 1796000000, file: "m.lvl" };
  const { fetch, release } = slowFoundry({ 1: [GFX("s", "ship1")], map: [map] });
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const kind = root.querySelector("#fd-kind");
  kind.value = "map";
  await kind.fire("change");
  await settle(40); // the maps are still being read
  kind.value = "graphic:ships";
  await kind.fire("change");
  await settle(80);
  await release("map");
  assert.equal(root.querySelector("#fd-modes-h")._text, "Ships");
  assert.deepEqual(root.querySelector("#fd-list").children.map((c) => c.querySelector("h3")._text), ["G s"]);
});

/** A Foundry whose listing pages fail once each for the pages in `failOnce`. */
function flakyFoundry(svc, failOnce) {
  const calls = [];
  const fails = new Set(failOnce);
  const answer = (status, data) => ({ ok: status === 200, status, headers: { get: () => null }, json: async () => data, arrayBuffer: async () => new ArrayBuffer(0) });
  const fetch = async (path) => {
    calls.push(path);
    if (path === "/features/features.json") return answer(200, { features: [] });
    if (path === "/api/me") return answer(401, { error: { code: "not_signed_in", message: "" } });
    if (path.startsWith("/api/foundry?")) {
      const q = new URLSearchParams(path.split("?")[1]);
      const k = q.get("kind");
      const p = Number(q.get("page") || 1);
      const key = `${k}:${p}`;
      if (fails.delete(key)) return answer(500, { error: { code: "internal", message: "Something went wrong." } });
      const pages = svc[k] || {};
      return answer(200, { items: pages[p] || [], page: p, next: pages[p + 1] ? p + 1 : null });
    }
    return answer(404, { error: { code: "not_found", message: "" } });
  };
  return { fetch, calls };
}

for (const [view, svc, failing] of [
  ["graphic:ships", { graphic: { 1: [GFX("a", "ship1")], 2: [GFX("b", "ship1")] } }, "graphic:2"],
  ["mode", { mode: { 1: [ITEM("M1", "One", duel)], 2: [ITEM("M2", "Two", duel)] } }, "mode:2"],
]) {
  test(`${view}: a failed Older keeps the page shown, and Older again tries again`, async () => {
    // A group fills a page from as many service pages as it takes: give it 24 ships on page 1, so
    // page 2 is Older's.
    if (view.startsWith("graphic")) svc.graphic[1] = Array.from({ length: 24 }, (_, i) => GFX(`a${i}`, "ship1"));
    const { fetch, calls } = flakyFoundry(svc, [failing]);
    const { doc, root } = page();
    mount(doc, { fetch, location: { hash: "" }, window: {} });
    await settle();
    const kind = root.querySelector("#fd-kind");
    if (view !== "mode") { kind.value = view; await kind.fire("change"); await settle(80); }
    const names = () => root.querySelector("#fd-list").children.map((c) => c.querySelector("h3")._text);
    const first = names();
    assert.ok(first.length > 0);
    const older = root.querySelector("#fd-older"), newer = root.querySelector("#fd-newer");
    assert.equal(older.hidden, false);
    await older.click();
    await settle(80);
    assert.deepEqual(names(), first, "still page 1");
    assert.equal(older.hidden, false, "Older still there to try again");
    assert.equal(newer.hidden, true, "and no Newer on page 1");
    assert.equal(root.querySelector("#fd-page-words")._text, "Page 1");
    assert.match(root.querySelector("#foundry-state")._text, /\S/, "the failure is said");
    await older.click();
    await settle(80);
    assert.deepEqual(names(), view === "mode" ? ["Two"] : ["G b"]);
    assert.equal(root.querySelector("#fd-page-words")._text, "Page 2");
    assert.equal(newer.hidden, false);
    assert.equal(older.hidden, true);
    assert.equal(root.querySelector("#foundry-state")._text, "");
    const twos = calls.filter((c) => c.endsWith("page=2")).length;
    assert.equal(twos, 2, "page 2 read twice: the failure, then the retry");
  });
}

// Name effects (website#334): a kind of their own, from the Name Effects pack, not the service.

const NAME_PACK = { pack_id: "foundation.name-fx", name: "Name Effects", version: "1.4.1", authors: ["Open SubSpace contributors"], license: "GPL-2.0-or-later" };

test("name effects: six, in the clip's order, each its own 3 seconds of it", () => {
  assert.deepEqual(NAME_EFFECTS.map((e) => e.id), ["flames", "electric", "frost", "orbit", "sparkles", "smoke"]);
  assert.equal(NAME_FX_SECONDS, 3);
  NAME_EFFECTS.forEach((e, i) => { assert.equal(e.start, 3 * i); assert.equal(e.end, 3 * i + 3); });
  assert.equal(NAME_EFFECTS.at(-1).end, 18, "the clip is 18 s");
  assert.equal(packWords(NAME_PACK), "Name Effects 1.4.1 · by Open SubSpace contributors · GPL-2.0-or-later");
  assert.equal(packWords(null), "From the Name Effects pack");
  assert.equal(packHref("foundation.name-fx"), "/packs/foundation.name-fx/");
});

/** The Foundry with the Name effects kind picked. `packs`: packs.json's answer (null: it fails). */
async function nameEffects({ packs = { packs: [NAME_PACK] }, reduce = false, watchStop = () => {} } = {}) {
  const calls = [];
  const answer = (status, data) => ({ ok: status === 200, status, headers: { get: () => null }, json: async () => data });
  const fetch = async (path) => {
    calls.push(path);
    if (path === "/features/features.json") return answer(200, { features: [] });
    if (path === "/api/me") return answer(401, { error: { code: "not_signed_in", message: "" } });
    if (path === "/packs/packs.json") {
      const d = typeof packs === "function" ? packs() : packs;
      return d ? answer(200, d) : answer(500, null);
    }
    if (path.startsWith("/api/foundry?")) return answer(200, { items: [], page: 1, next: null });
    return answer(404, { error: { code: "not_found", message: "" } });
  };
  const seen = [];
  const watch = (node, fn) => { seen.push({ node, fn }); return watchStop; };
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: "" }, window: {}, watch, reduce });
  await settle();
  const kind = root.querySelector("#fd-kind");
  kind.value = "namefx";
  await kind.fire("change");
  await settle(80);
  const cards = () => root.querySelector("#fd-list").children;
  return { root, calls, seen, cards };
}

test("browse name effects: a card each, with the pack's version and credits, and Add to my zone", async () => {
  const { root, calls, cards } = await nameEffects();
  assert.equal(root.querySelector("#fd-modes-h")._text, "Name effects");
  assert.equal(root.querySelector("#fd-feature-field").hidden, true);
  assert.deepEqual(cards().map((c) => c.querySelector("h3")._text), NAME_EFFECTS.map((e) => e.name));
  const flames = cards()[0];
  const metas = flames.querySelectorAll(".fd-meta");
  assert.equal(metas[0]._text, "Name Effects 1.4.1 · by Open SubSpace contributors · GPL-2.0-or-later");
  assert.equal(metas[1].textContent, 'The flames art: "SubSpace Foundation", made with PixelLab, under CC BY 4.0 (not the pack\'s licence).', "ASSET_POLICY.md's PixelLab credit");
  assert.equal(metas[1].link("CC BY 4.0").href, "https://creativecommons.org/licenses/by/4.0/");
  assert.equal(cards()[1].querySelectorAll(".fd-meta").length, 1, "only flames has art credited apart");
  for (const c of cards()) assert.equal(c.link("Add to my zone").href, "/packs/foundation.name-fx/");
  assert.ok(!calls.some((c) => c.includes("kind=namefx")), "not the service's kind");
  assert.equal(calls.filter((c) => c === "/packs/packs.json").length, 1);
  assert.equal(root.querySelector("#fd-older").hidden, true);
  assert.equal(root.querySelector("#fd-empty").hidden, true);
});

test("a name effect plays its own 3 seconds while on screen, and loads nothing before", async () => {
  const { seen, cards } = await nameEffects();
  assert.equal(seen.length, 6);
  const i = 3; // orbit
  const v = cards()[i].querySelector("video");
  assert.equal(v.getAttribute("src"), null, "nothing loaded off screen");
  assert.equal(v.getAttribute("preload"), "none");
  let plays = 0, pauses = 0;
  v.play = () => { plays++; return Promise.resolve(); };
  v.pause = () => { pauses++; };
  v.currentTime = 0;
  seen[i].fn(true);
  assert.equal(v.getAttribute("src"), NAME_FX_CLIP);
  assert.equal(v.currentTime, 9);
  assert.equal(plays, 1);
  assert.equal(v.getAttribute("poster"), NAME_FX_POSTER);
  v.duration = 18;
  await v.fire("loadedmetadata");
  assert.equal(v.currentTime, 9);
  v.currentTime = 12 - NAME_FX_MARGIN + 0.01;
  await v.fire("timeupdate");
  assert.equal(v.currentTime, 9, "back to its start a little before its end, never into the next effect");
  v.currentTime = 12.1;
  await v.fire("timeupdate");
  assert.equal(v.currentTime, 9);
  v.currentTime = 10.5;
  await v.fire("timeupdate");
  assert.equal(v.currentTime, 10.5, "inside its span it plays on");
  seen[i].fn(false);
  assert.equal(pauses, 1);
});

test("reduced motion: each effect stands still in the middle of its seconds", async () => {
  const { seen, cards } = await nameEffects({ reduce: true });
  const v = cards()[4].querySelector("video");
  let plays = 0;
  v.play = () => { plays++; return Promise.resolve(); };
  seen[4].fn(true);
  v.duration = 18;
  await v.fire("loadedmetadata");
  assert.equal(v.currentTime, 13.5);
  v.currentTime = 15;
  await v.fire("timeupdate");
  assert.equal(v.currentTime, 15);
  assert.equal(plays, 0);
});

test("without packs.json the effects still show, from the pack by name", async () => {
  const { cards } = await nameEffects({ packs: null });
  assert.equal(cards().length, 6);
  assert.equal(cards()[2].querySelector(".fd-meta")._text, "From the Name Effects pack");
});

/** The movie's length from its mvhd box: seconds. */
function mp4Seconds(b) {
  const u32 = (o) => b.readUInt32BE(o);
  const find = (type, from, to) => {
    for (let o = from; o + 8 <= to;) {
      let size = u32(o);
      const t = b.toString("latin1", o + 4, o + 8);
      if (size === 1) size = Number(b.readBigUInt64BE(o + 8)); else if (size === 0) size = to - o;
      if (t === type) return { at: o, end: o + size };
      o += size;
    }
    return null;
  };
  const moov = find("moov", 0, b.length);
  assert.ok(moov, "a moov box");
  const mvhd = find("mvhd", moov.at + 8, moov.end);
  assert.ok(mvhd, "an mvhd box");
  const v1 = b[mvhd.at + 8] === 1;
  const scale = u32(mvhd.at + (v1 ? 28 : 20));
  const dur = v1 ? Number(b.readBigUInt64BE(mvhd.at + 32)) : u32(mvhd.at + 24);
  return dur / scale;
}

test("the clip is as long as the effects' spans: name-fx.mp4 runs to the last one's end", () => {
  const secs = mp4Seconds(readFileSync(new URL("../../static/shots/name-fx.mp4", import.meta.url)));
  assert.ok(clipFits(secs), `the clip is ${secs} s; the spans end at ${NAME_EFFECTS.at(-1).end} s`);
  assert.ok(Math.abs(secs - NAME_EFFECTS.at(-1).end) < 0.05);
  assert.equal(clipFits(15), false);
  assert.equal(clipFits(NaN), false);
});

test("a clip of another length isn't played: the card keeps the still", async () => {
  const { seen, cards } = await nameEffects();
  const c = cards()[1];
  const v = c.querySelector("video");
  let plays = 0, removed = 0;
  v.play = () => { plays++; return Promise.resolve(); };
  v.removeAttribute = (k) => { if (k === "src") { removed++; delete v.attrs.src; } };
  seen[1].fn(true);
  plays = 0;
  v.duration = 24;
  await v.fire("loadedmetadata");
  assert.equal(removed, 1, "the clip is let go, so the poster shows");
  assert.equal(c.dataset.still, "");
  seen[1].fn(false);
  seen[1].fn(true);
  await v.fire("timeupdate");
  assert.equal(plays, 0);
  assert.equal(v.getAttribute("src"), null);
});

test("replacing the list stops the cards' watches and pauses their clips", async () => {
  const stops = [];
  const { root, cards } = await nameEffects({ watchStop: () => stops.push(1) });
  const vids = cards().map((c) => c.querySelector("video"));
  let pauses = 0;
  for (const v of vids) v.pause = () => { pauses++; };
  const kind = root.querySelector("#fd-kind");
  kind.value = "map";
  await kind.fire("change");
  await settle(80);
  assert.equal(stops.length, 6, "each card's watch stopped");
  assert.equal(pauses, 6);
});

test("a failed packs.json read is tried again next time", async () => {
  let fail = true;
  const { root, calls, cards } = await nameEffects({ packs: () => (fail ? null : { packs: [NAME_PACK] }) });
  assert.equal(cards()[0].querySelector(".fd-meta")._text, "From the Name Effects pack");
  fail = false;
  const kind = root.querySelector("#fd-kind");
  kind.value = "map";
  await kind.fire("change");
  await settle(40);
  kind.value = "namefx";
  await kind.fire("change");
  await settle(80);
  assert.equal(calls.filter((c) => c === "/packs/packs.json").length, 2);
  assert.match(cards()[0].querySelector(".fd-meta")._text, /^Name Effects 1\.4\.1/);
  // once read, it is kept
  kind.value = "map"; await kind.fire("change"); await settle(40);
  kind.value = "namefx"; await kind.fire("change"); await settle(80);
  assert.equal(calls.filter((c) => c === "/packs/packs.json").length, 2);
});

test("the keep button says where the copy goes, by kind, as the Dare zone's Foundry does", async () => {
  assert.equal(keepWords("mode"), "Add to my game modes");
  assert.equal(keepWords("map"), "Add to my maps");
  assert.equal(keepWords("tileset"), "Add to my tilesets");
  assert.equal(keepWords("graphic"), "Add to my Armory");
  assert.equal(keepWords("banner"), "Add to my Armory");
  const { doc, root } = page();
  const svc = { 1: [GFX("g", "ship1")] };
  const fetch = async (path) => {
    const answer = (status, data) => ({ ok: status === 200, status, headers: { get: () => null }, json: async () => data, arrayBuffer: async () => new ArrayBuffer(0) });
    if (path === "/features/features.json") return answer(200, { features: [] });
    if (path === "/api/me") return answer(200, { id: 1, names: [{ name: "Nova" }] });
    if (path === "/api/me/zones") return answer(200, { zones: [] });
    if (path.startsWith("/api/foundry?")) return answer(200, { items: path.includes("kind=graphic") ? svc[1] : [], page: 1, next: null });
    return answer(404, { error: { code: "not_found", message: "" } });
  };
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const kind = root.querySelector("#fd-kind");
  kind.value = "graphic:ships";
  await kind.fire("change");
  await settle(80);
  const c = root.querySelector("#fd-list").children[0];
  assert.ok(c.button("Add to my Armory"));
  assert.equal(c.button("Keep a copy"), null);
});

// A view change commits only once its first read succeeds (website#450).

/** A Foundry whose next listing read fails when `f.failNext` is set. */
function viewFoundry() {
  const calls = [];
  const answer = (status, data) => ({ ok: status === 200, status, headers: { get: () => null }, json: async () => data, arrayBuffer: async () => new ArrayBuffer(0) });
  const modes = [ITEM("M1", "One", duel), ITEM("M2", "Flag one", ctf)];
  const maps = [{ fid: "P1", kind: "map", name: "Lyra's maze", made_by: "Lyra", size: 9, shared_at: 1796000000, file: "p.lvl" }];
  const f = async (path) => {
    calls.push(path);
    if (path === "/features/features.json") return answer(200, { features: [CTF, DUEL] });
    if (path === "/api/me") return answer(401, { error: { code: "not_signed_in", message: "" } });
    if (path.startsWith("/api/foundry?")) {
      if (f.failNext) { f.failNext = false; return answer(500, { error: { code: "internal", message: "Something went wrong." } }); }
      const q = new URLSearchParams(path.split("?")[1]);
      const k = q.get("kind");
      const items = k === "map" ? maps : k === "mode" ? modes.filter((x) => !q.get("feature") || x.feature.id === q.get("feature")) : [];
      return answer(200, { items, page: 1, next: k === "mode" && !q.get("feature") ? 2 : null });
    }
    return answer(404, { error: { code: "not_found", message: "" } });
  };
  f.calls = calls;
  return f;
}

test("a kind whose first read fails: the old cards, heading, filter and paging stay, and picking it again works", async () => {
  const fetch = viewFoundry();
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const names = () => root.querySelector("#fd-list").children.map((c) => c.querySelector("h3")._text);
  const head = root.querySelector("#fd-modes-h");
  const kind = root.querySelector("#fd-kind");
  const ff = root.querySelector("#fd-feature-field");
  kind.value = "mode";
  head._text = "Game modes";
  assert.deepEqual(names(), ["One", "Flag one"]);
  assert.equal(root.querySelector("#fd-older").hidden, false);
  fetch.failNext = true;
  kind.value = "map";
  await kind.fire("change");
  await settle(80);
  assert.deepEqual(names(), ["One", "Flag one"], "the game modes stay");
  assert.equal(head._text, "Game modes", "under their own heading");
  assert.equal(kind.value, "mode", "the filter says what is shown");
  assert.equal(ff.hidden, false, "the game mode filter stays");
  assert.equal(root.querySelector("#fd-older").hidden, false, "and so does their paging");
  assert.match(root.querySelector("#foundry-state")._text, /\S/, "the failure is said");
  // Older still pages the game modes
  await root.querySelector("#fd-older").click();
  await settle(80);
  assert.ok(fetch.calls.includes("/api/foundry?kind=mode&page=2"), "Older reads the game modes' next page");
  kind.value = "map";
  await kind.fire("change");
  await settle(80);
  assert.deepEqual(names(), ["Lyra's maze"]);
  assert.equal(head._text, "Maps");
  assert.equal(ff.hidden, true);
  assert.equal(root.querySelector("#foundry-state")._text, "");
});

test("a game mode filter whose first read fails: the old cards and filter stay, and picking it again works", async () => {
  const fetch = viewFoundry();
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const names = () => root.querySelector("#fd-list").children.map((c) => c.querySelector("h3")._text);
  const sel = root.querySelector("#fd-feature");
  fetch.failNext = true;
  sel.value = "foundation.ctf";
  await sel.fire("change");
  await settle(80);
  assert.deepEqual(names(), ["One", "Flag one"]);
  assert.equal(sel.value, "", "the filter says what is shown");
  assert.equal(root.querySelector("#fd-older").hidden, false);
  assert.match(root.querySelector("#foundry-state")._text, /\S/);
  await root.querySelector("#fd-older").click();
  await settle(80);
  assert.ok(fetch.calls.includes("/api/foundry?kind=mode&page=2"), "Older pages every game mode, not the filter that failed");
  sel.value = "foundation.ctf";
  await sel.fire("change");
  await settle(80);
  assert.deepEqual(names(), ["Flag one"]);
  assert.equal(root.querySelector("#fd-older").hidden, true);
});

test("a filter change made while another is read builds on the view asked for, not the one shown (#456)", async () => {
  const inner = viewFoundry();
  const held = [];
  const fetch = async (path, init) => {
    if (path.startsWith("/api/foundry?kind=map") && !held.length) return new Promise((r) => held.push(() => r(inner(path, init))));
    return inner(path, init);
  };
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const kind = root.querySelector("#fd-kind");
  const sel = root.querySelector("#fd-feature");
  kind.value = "map";
  await kind.fire("change");
  await settle(40); // the maps are still being read
  sel.value = "foundation.ctf";
  await sel.fire("change");
  await settle(80);
  const last = inner.calls.filter((c) => c.startsWith("/api/foundry?")).at(-1);
  assert.match(last, /kind=map/, "the second change keeps the kind the first asked for");
  // the first change's answer comes after the second is shown: it is dropped (it would show Maps too,
  // so the heading checks the second change's result, which a read of game modes would not give)
  held[0]();
  await settle(80);
  assert.equal(kind.value, "map");
  assert.equal(root.querySelector("#fd-modes-h")._text, "Maps", "the list is what the kind filter says");
});

test("when the second of two overlapping changes fails, the next change builds on the view shown", async () => {
  const inner = viewFoundry();
  const held = [];
  const fetch = async (path, init) => {
    if (path.startsWith("/api/foundry?kind=map") && !held.length) return new Promise((r) => held.push(() => r(inner(path, init))));
    return inner(path, init);
  };
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const kind = root.querySelector("#fd-kind");
  const sel = root.querySelector("#fd-feature");
  kind.value = "map";
  await kind.fire("change");
  await settle(40); // the maps are still being read
  inner.failNext = true;
  sel.value = "foundation.ctf";
  await sel.fire("change");
  await settle(80);
  assert.equal(kind.value, "mode", "the filters say what is shown");
  assert.equal(sel.value, "");
  assert.equal(root.querySelector("#fd-modes-h")._text, "Game modes");
  sel.value = "foundation.duel";
  await sel.fire("change");
  await settle(80);
  assert.match(inner.calls.filter((c) => c.startsWith("/api/foundry?")).at(-1), /kind=mode&feature=foundation\.duel/, "not the abandoned maps");
});

test("a game mode picked while a kind is read is carried to it, and back to game modes", async () => {
  const inner = viewFoundry();
  const held = [];
  const fetch = async (path, init) => {
    if (path.includes("feature=foundation.ctf") && !held.length) return new Promise((r) => held.push(() => r(inner(path, init))));
    return inner(path, init);
  };
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const kind = root.querySelector("#fd-kind");
  const sel = root.querySelector("#fd-feature");
  sel.value = "foundation.ctf";
  await sel.fire("change");
  await settle(40); // Flag one is still being read
  kind.value = "map";
  await kind.fire("change");
  await settle(80);
  assert.equal(root.querySelector("#fd-modes-h")._text, "Maps");
  kind.value = "mode";
  await kind.fire("change");
  await settle(80);
  assert.equal(sel.value, "foundation.ctf", "the game mode picked meanwhile is kept");
});

test("a page turn that takes over from a kind being read: the kind filter says what is shown", async () => {
  const inner = viewFoundry();
  const held = [];
  const fetch = async (path, init) => {
    if (path.startsWith("/api/foundry?kind=map") && !held.length) return new Promise((r) => held.push(() => r(inner(path, init))));
    return inner(path, init);
  };
  const { doc, root } = page();
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const kind = root.querySelector("#fd-kind");
  kind.value = "map";
  await kind.fire("change");
  await settle(40);
  await root.querySelector("#fd-older").click();
  await settle(80);
  assert.equal(root.querySelector("#fd-modes-h")._text, "Game modes");
  assert.equal(kind.value, "mode", "not Maps over game modes");
});

// Keeping a mode swaps only its keep button, and focus moves to what took its place (website#580).

test("keep a copy: the same card stays, an open See the settings stays open, and focus moves to Add to an arena", async () => {
  const { card, root } = await open({ modes: { F1: mode("Lava vs Ice", ctf, { NameA: "Lava" }) } });
  const li = card("Lava vs Ice");
  assert.equal(li.querySelector(".fd-badges"), null, "no badge row before");
  await li.button("See the settings").click();
  await settle();
  const keep = li.button("Add to my game modes");
  keep.focus();
  await keep.click();
  await settle();
  assert.equal(card("Lava vs Ice"), li, "the same card, not made again");
  assert.equal(li.button("Add to my game modes"), null);
  const add = li.link("Add to an arena");
  assert.equal(add.href, "/my-arenas/#zone=zmine&add=foundation.ctf&mode=K-F1");
  assert.equal(root.doc.activeElement, add, "focus on what replaced the button");
  assert.ok(li.button("Hide the settings"), "the open settings stay open");
  assert.match(li.textContent, /First team's name: Lava/);
  const kids = li.children.map((c) => c.className);
  assert.ok(kids.indexOf("fd-badges") === kids.indexOf("fd-acts") - 1, "the new badge row sits above the buttons");
  assert.match(li.querySelector(".fd-badges").textContent, /In your Armory/);
  assert.deepEqual(li.querySelector(".fd-acts").children.map((c) => c._text), ["Add to an arena", "Hide the settings", "Report"]);
});

test("keep a copy with no zones: focus moves to See My Armory", async () => {
  const { card, root } = await open({ zones: [] });
  const li = card("Lava vs Ice");
  await li.button("Add to my game modes").click();
  await settle();
  assert.equal(root.doc.activeElement, li.link("See My Armory"));
});

test("a refused keep, and a signed-out keep, leave the button and focus where they were", async () => {
  for (const opts of [{ full: true }, { account: null }]) {
    const { card, root } = await open(opts);
    const li = card("Lava vs Ice");
    const keep = li.button("Add to my game modes");
    keep.focus();
    await keep.click();
    await settle();
    assert.equal(li.button("Add to my game modes"), keep, "the button stays");
    assert.equal(root.doc.activeElement, keep, "focus stays");
    assert.equal(li.querySelector(".fd-badges"), null);
  }
});

// A browser may drop focus from a button while it is disabled; a refused or signed-out keep gives it
// back (website#588). `blurs` makes the fake button do what such a browser does.
// `to`: where the dropped focus lands (a browser puts it on the page's body; null is none at all)
const blurs = (btn, to = null) => {
  let off = false;
  Object.defineProperty(btn, "disabled", {
    get: () => off,
    set: (v) => { off = v; if (v && btn.doc.activeElement === btn) btn.doc.activeElement = to; },
  });
};

test("a refused keep, and a keep that finds the account signed out, give focus back to the keep button", async () => {
  for (const how of ["full", "signed out"]) {
    const { doc, root } = page();
    const base = site();
    const fetch = async (path, init = {}) => {
      if (how === "signed out" && /\/keep$/.test(path)) return { ok: false, status: 401, headers: { get: () => null }, json: async () => ({ error: { code: "not_signed_in", message: "" } }) };
      return base(path, init);
    };
    if (how === "full") base.full = true;
    mount(doc, { fetch, location: { hash: "" }, window: {} });
    await settle();
    const li = root.querySelector("#fd-list").children.find((c) => c.querySelector("h3")._text === "Lava vs Ice");
    const keep = li.button("Add to my game modes");
    blurs(keep);
    keep.focus();
    await keep.click();
    await settle();
    assert.equal(li.button("Add to my game modes"), keep, `${how}: the button stays`);
    assert.equal(doc.activeElement, keep, `${how}: focus is back on it`);
  }
});

test("a refused keep doesn't take focus that was elsewhere", async () => {
  const { card, root } = await open({ full: true });
  const li = card("Lava vs Ice");
  const keep = li.button("Add to my game modes");
  const see = li.button("See the settings");
  blurs(keep);
  see.focus();
  await keep.click();
  await settle();
  assert.equal(root.doc.activeElement, see);
});

test("focus the player moves while a keep is pending stays where they put it (website#588 review)", async () => {
  const { doc, root } = page();
  const base = site();
  base.full = true;
  let moveTo = null;
  const fetch = async (path, init = {}) => {
    if (/\/keep$/.test(path) && moveTo) moveTo.focus();
    return base(path, init);
  };
  mount(doc, { fetch, location: { hash: "" }, window: {} });
  await settle();
  const li = root.querySelector("#fd-list").children.find((c) => c.querySelector("h3")._text === "Lava vs Ice");
  const keep = li.button("Add to my game modes");
  blurs(keep);
  moveTo = li.button("Report");
  keep.focus();
  await keep.click();
  await settle();
  assert.equal(doc.activeElement, moveTo, "not pulled back to the keep button");
});

// The card has no badge row before the keep, so the row is added too: nothing the player can have
// focused is moved while the card changes (the fake drops focus from a moved node, as a browser does).
test("a successful keep moves focus on only from where the keep left it (website#590)", async () => {
  for (const how of ["Report", "See the settings", "a report field", "dropped to the page", "kept"]) {
    const { doc, root } = page();
    const base = site();
    let moveTo = null;
    const fetch = async (path, init = {}) => {
      if (/\/keep$/.test(path) && moveTo) moveTo.focus();
      return base(path, init);
    };
    mount(doc, { fetch, location: { hash: "" }, window: {} });
    await settle();
    const li = root.querySelector("#fd-list").children.find((c) => c.querySelector("h3")._text === "Lava vs Ice");
    assert.equal(li.querySelector(".fd-badges"), null, "no badge row before");
    const keep = li.button("Add to my game modes");
    if (how === "Report" || how === "See the settings") moveTo = li.button(how);
    if (how === "a report field") {
      await li.button("Report").click();
      await settle();
      moveTo = li.querySelector("textarea");
      assert.ok(moveTo, "the report form is open");
    }
    if (how === "dropped to the page") blurs(keep, doc.body);
    keep.focus();
    await keep.click();
    await settle();
    assert.equal(li.button("Add to my game modes"), null, `${how}: kept`);
    assert.ok(li.querySelector(".fd-badges"), `${how}: the badge row is added`);
    const want = moveTo || li.link("Add to an arena");
    assert.equal(doc.activeElement, want, how);
  }
});

/* ---------------------------------------------------------------- game mode editor modes (website#576) */

test("a game mode editor mode's card says what it sets in the editor's words; Keep copies it, to open in the editor", async () => {
  const d = EDITOR.newData("ctf", "expert");
  d.ships.tweaks["Warbird:MaximumSpeed"] = "4000";
  const custom = { id: "classic.custom", version: "1.0.0" };
  const item = ITEM("E1", "Dusk flags", custom);
  assert.match(sharedWords(item, null), /^Made by Lyra · made in the game mode editor · shared /);
  const w = settingsWords(ARMORY.toArmory("Dusk flags", d, "Lyra"), null);
  assert.match(w.lead, /^Two teams of up to 8, kept even\. Capture the flag/);
  assert.deepEqual(w.parts, [{ title: "Ships", lines: ["Warbird: 1 setting tuned"] }]);
  assert.equal(w.placed, "");
  const { card, fetch } = await open({ items: [item], modes: { E1: ARMORY.toArmory("Dusk flags", d, "Lyra") } });
  assert.match(card("Dusk flags").textContent, /made in the game mode editor/);
  await card("Dusk flags").button("See the settings").click();
  await settle();
  assert.match(card("Dusk flags").textContent, /Capture the flag: take the enemy flag to your base\..*Ships.*Warbird: 1 setting tuned/s);
  assert.doesNotMatch(card("Dusk flags").textContent, /game\.objective|ships\.tweaks/, "never the kept keys");
  await card("Dusk flags").button("Add to my game modes").click();
  await settle();
  assert.ok(fetch.calls.some((c) => c.method === "POST" && c.path === "/api/foundry/E1/keep"));
  assert.equal(card("Dusk flags").link("Open in the game mode editor").href, "/my-arenas/#zone=zmine&add=classic.custom&mode=K-E1");
});
