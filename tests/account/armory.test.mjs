// My Armory (static/armory.js, static/armory-api.js, website#141): list, rename, delete, download
// and import a pilot's game modes, against a stub of the site service's /api/me/armory.
// Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "../zones/dom.mjs";
import { modeProblem, readModeFile, modeFile, armoryMessage, MODE_FORMAT, GRAPHICS_MAX, graphicsProblem } from "../../static/armory-api.js";
import { mount, modeHref, zoneWords, itemWords } from "../../static/armory.js";

const settle = async (n = 30) => { for (let i = 0; i < n; i++) await tick(); };

const MODE = (over = {}) => ({
  format: MODE_FORMAT, name: "Fast duel", made_by: "Nova",
  feature: { id: "foundation.duel", version: "0.2.0" },
  settings: { rounds: 3, sudden_death: true }, ...over,
});
const ACCOUNT = { id: 1, names: [{ name: "Nova", created_at: 1800000000 }, { name: "Kestrel", created_at: 1800000000 }] };
const ZONES = [
  { zone_id: "zbound", owner: false, online: true, bindings: [{ binding: "b2", name: "Nova", bound_at: 1 }] },
  { zone_id: "zmine", owner: true, online: true, bindings: [] },
];

/** The page's skeleton as templates/account/armory.html has it. */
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
  const root = mk("div", { data: { armory: "" } }, [
    mk("p", { id: "armory-state" }),
    mk("div", { id: "armory-home", hidden: true }, [
      mk("p", { id: "modes-msg" }), mk("span", { id: "modes-count" }),
      mk("div", { id: "am-zone", hidden: true }, [mk("select", { id: "am-zone-pick" })]),
      mk("p", { id: "am-nozones", hidden: true }), mk("p", { id: "modes-empty", hidden: true }), mk("ul", { id: "modes-list" }),
      mk("input", { id: "am-file", type: "file", disabled: true }), mk("p", { id: "import-msg" }),
    ]),
  ]);
  const body = mk("body", {}, [root]);
  doc.querySelector = (s) => body.querySelector(s);
  doc.body = body;
  return { doc, root };
}

/** A stub site service: the account, its zones, and an Armory kept in `store`. */
function service({ items = [], zones = ZONES, signedOut = false, full = false, refuse = null, extra = {}, shareRefuse = null } = {}) {
  const store = new Map(items.map((m, i) => [`id${i}`, { id: `id${i}`, kind: "mode", size: 100, created_at: 1800000000, updated_at: 1800000000 + i, mode: m, ...(extra[`id${i}`] || {}) }]));
  let next = items.length;
  const calls = [];
  const view = (x) => ({ id: x.id, kind: "mode", name: x.mode.name, made_by: x.mode.made_by, feature: x.mode.feature, size: x.size, created_at: x.created_at, updated_at: x.updated_at,
    ...(x.kept_from ? { kept_from: x.kept_from } : {}), ...(x.shared ? { shared: x.shared } : {}) });
  const f = async (path, init) => {
    const method = init.method;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const answer = (status, data) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => data });
    if (signedOut) return answer(401, { error: { code: "not_signed_in", message: "" } });
    if (path === "/api/me") return answer(200, ACCOUNT);
    if (path === "/api/me/zones") return answer(200, { zones });
    if (path === "/api/me/armory?kind=mode" || (path === "/api/me/armory" && method === "GET")) {
      return answer(200, { items: [...store.values()].sort((a, b) => b.updated_at - a.updated_at).map(view), limits: { modes: 100, mode_bytes: 16384, name_chars: 48, format: MODE_FORMAT } });
    }
    if (path === "/api/me/armory" && method === "POST") {
      if (full) return answer(409, { error: { code: "armory_full", message: "" } });
      if (refuse) return answer(422, { error: { code: "invalid_item", message: refuse } });
      const id = `id${next++}`;
      const x = { id, size: 100, created_at: 1800001000, updated_at: 1800001000, mode: body };
      store.set(id, x);
      return answer(201, { ...view(x), mode: body });
    }
    const sh = /^\/api\/me\/armory\/([^/?]+)\/share$/.exec(path);
    if (sh) {
      const x = store.get(decodeURIComponent(sh[1]));
      if (!x) return answer(404, { error: { code: "no_such_item", message: "" } });
      if (method === "POST") {
        if (shareRefuse) return answer(shareRefuse[0], { error: { code: shareRefuse[1], message: "" } });
        x.shared = { fid: `F-${x.id}`, state: "shared", reason: null, shared_at: 1800002000, updated_at: 1800002000 + (x.shared ? 1 : 0) };
        return answer(x.shared.updated_at > 1800002000 ? 200 : 201, x.shared);
      }
      if (method === "DELETE") { x.shared = null; return { ok: true, status: 204, headers: { get: () => null }, json: async () => null }; }
    }
    const m = /^\/api\/me\/armory\/([^/?]+)$/.exec(path);
    if (m) {
      const x = store.get(decodeURIComponent(m[1]));
      if (!x) return answer(404, { error: { code: "no_such_item", message: "" } });
      if (method === "GET") return answer(200, { ...view(x), mode: x.mode });
      if (method === "PUT") { x.mode = body; x.updated_at++; return answer(200, { ...view(x), mode: body }); }
      if (method === "DELETE") { store.delete(x.id); return { ok: true, status: 204, headers: { get: () => null }, json: async () => null }; }
    }
    return answer(404, { error: { code: "not_found", message: "" } });
  };
  f.calls = calls;
  f.store = store;
  return f;
}

function open(opts = {}) {
  const { doc, root } = page();
  const fetch = service(opts);
  const went = [];
  const downloads = [];
  mount(doc, { fetch, location: { assign: (u) => went.push(u) }, store: { getItem: () => null, setItem() {}, removeItem() {} },
    download: (f) => downloads.push(f), readFile: async (f) => f.text });
  const cards = () => root.querySelectorAll(".am-card");
  const card = (name) => cards().find((c) => c.querySelector(".am-name")._text === name);
  return { doc, root, fetch, went, downloads, cards, card };
}

/* ---------------------------------------------------------------- pure parts */

test("a mode file is checked by the service's rules", () => {
  assert.equal(modeProblem(MODE()), "");
  assert.equal(modeProblem(MODE({ placed: { map_sha256: "a".repeat(64), settings: { box: [1, 2, 3, 4], path: [[1, 2], [3, 4]] } } })), "");
  assert.match(modeProblem(MODE({ format: "foundation.mode/2" })), /not a game mode file: its format/);
  assert.match(modeProblem(MODE({ extra: 1 })), /"extra", which a game mode may not have/);
  assert.match(modeProblem(MODE({ name: "  " })), /no name/);
  assert.match(modeProblem(MODE({ name: "x".repeat(49) })), /longer than 48 characters/);
  assert.match(modeProblem(MODE({ name: "a\nb" })), /characters a name may not have/);
  assert.match(modeProblem(MODE({ feature: { id: "Foundation.Duel", version: "0.2.0" } })), /not a bundle id/);
  assert.match(modeProblem(MODE({ feature: { id: "foundation.duel", version: "0.2" } })), /not a bundle version/);
  assert.match(modeProblem(MODE({ settings: { "has space": 1 } })), /not a setting name/);
  assert.match(modeProblem(MODE({ settings: { x: { a: 1 } } })), /not a value a mode can keep/);
  assert.match(modeProblem(MODE({ settings: { x: Array(513).fill(1) } })), /513 numbers; at most 512/);
  assert.match(modeProblem(MODE({ settings: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`k${i}`, 1])) })), /201 settings/);
  assert.match(modeProblem(MODE({ placed: { map_sha256: "ABC", settings: {} } })), /lower-case hex/);
  assert.match(modeProblem(MODE(), { text: "x".repeat(16385) }), /larger than 16 KB/);
});

test("a mode's graphics picks: the service's rule, case for case (site-service armory.rs tests)", () => {
  const good = [
    { flag: { from: "mine", id: "AbC-12_x", name: "Gold flag" }, beacon: { from: "stock" }, goal: { from: "foundry", id: "f9" }, ball: { from: "mine", id: "a1", name: "" } },
    {},
    Object.fromEntries(Array.from({ length: GRAPHICS_MAX }, (_, i) => [`s${i}`, { from: "stock" }])),
    { flag: { from: "mine", id: "a1", name: "é".repeat(48) } },
  ];
  for (const g of good) assert.equal(modeProblem(MODE({ graphics: g })), "", JSON.stringify(g));
  const bad = [
    [],
    { flag: "stock" },
    { Flag: { from: "stock" } },
    { ["s".repeat(33)]: { from: "stock" } },
    { flag: { from: "web", id: "a1" } },
    { flag: {} },
    { flag: { from: "stock", id: "a1" } },
    { flag: { from: "mine" } },
    { flag: { from: "mine", id: "" } },
    { flag: { from: "mine", id: 12 } },
    { flag: { from: "foundry", id: "../x" } },
    { flag: { from: "mine", id: "a".repeat(65) } },
    { flag: { from: "mine", id: "a1", name: 3 } },
    { flag: { from: "mine", id: "a1", name: "a\u0007b" } },
    { flag: { from: "mine", id: "a1", name: "x".repeat(49) } },
    { flag: { from: "mine", id: "a1", url: "/x" } },
    Object.fromEntries(Array.from({ length: GRAPHICS_MAX + 1 }, (_, i) => [`s${i}`, { from: "stock" }])),
  ];
  for (const g of bad) assert.notEqual(modeProblem(MODE({ graphics: g })), "", JSON.stringify(g));
  assert.equal(bad.length, 17, "the service's 17 bad cases");
  assert.equal(GRAPHICS_MAX, 8);
  assert.match(graphicsProblem({ flag: { from: "web" } }), /from: stock, mine or foundry/);
});

test("reading a mode file: JSON, the rules, and a mode made by someone else kept as yours", () => {
  assert.match(readModeFile("{nope").problem, /isn't JSON/);
  assert.match(readModeFile(JSON.stringify({ format: "x" })).problem, /not a game mode file/);
  const own = readModeFile(JSON.stringify(MODE({ made_by: "kestrel", name: " Fast duel " })), { names: ["Nova", "Kestrel"] });
  assert.equal(own.mode.made_by, "Kestrel", "kept as the account spells it");
  assert.equal(own.mode.name, "Fast duel", "trimmed");
  assert.equal(own.madeBy, undefined);
  const theirs = readModeFile(JSON.stringify(MODE({ made_by: "Lyra" })), { names: ["Nova", "Kestrel"] });
  assert.equal(theirs.mode.made_by, "Nova");
  assert.equal(theirs.madeBy, "Lyra");
});

test("a mode downloads as its own JSON file, and links open it on My arenas", () => {
  const f = modeFile(MODE({ name: "Fast Duel: 3 rounds!" }));
  assert.equal(f.name, "fast-duel-3-rounds.mode.json");
  assert.deepEqual(JSON.parse(f.text), MODE({ name: "Fast Duel: 3 rounds!" }));
  const item = { id: "AbC-12_xyz", feature: { id: "foundation.duel", version: "0.2.0" } };
  assert.equal(modeHref("zmine", item), "/my-arenas/#zone=zmine&add=foundation.duel&mode=AbC-12_xyz");
  assert.equal(zoneWords(ZONES[0]), "Zone zbound (as Nova)");
  assert.equal(zoneWords({ ...ZONES[1], online: false }), "Your zone zmine, offline");
  assert.match(itemWords({ made_by: "Nova", feature: item.feature, updated_at: 1800000000 }), /^Made by Nova · for foundation\.duel 0\.2\.0 · changed \d+ \w+ \d{4}$/);
});

test("the service's refusals in plain words", () => {
  assert.match(armoryMessage({ error: { code: "armory_full" } }), /full: it keeps 100 game modes/);
  assert.match(armoryMessage({ error: { code: "too_large" } }), /16 KB at most/);
  assert.match(armoryMessage({ error: { code: "no_such_item" } }), /no longer in your Armory/);
  assert.equal(armoryMessage({ error: { code: "invalid_item", message: "settings.x is not a value" } }), "The service refused the game mode: settings.x is not a value");
  assert.match(armoryMessage({ error: { code: "rate_limited" }, retryAfter: 120 }), /Too many tries/);
});

/* ---------------------------------------------------------------- the page */

test("signed out: off to sign in, and back to the Armory after", async () => {
  const { went, root } = open({ signedOut: true });
  await settle();
  assert.deepEqual(went, ["/sign-in/?next=%2Farmory%2F"]);
  assert.equal(root.querySelector("#armory-home").hidden, true);
});

test("the list: a card per mode, newest first, with its maker, bundle and links into the wizard", async () => {
  const { root, cards, card } = open({ items: [MODE({ name: "Old duel" }), MODE({ name: "New CTF", feature: { id: "foundation.ctf", version: "1.0.0" } })] });
  await settle();
  assert.equal(root.querySelector("#armory-home").hidden, false);
  assert.deepEqual(cards().map((c) => c.querySelector(".am-name")._text), ["New CTF", "Old duel"]);
  assert.match(root.querySelector("#modes-count")._text, /^2 of 100$/);
  const c = card("New CTF");
  assert.match(c.textContent, /Made by Nova · for foundation\.ctf 1\.0\.0/);
  // owned zones first in the picker; the links go to the zone picked
  assert.equal(root.querySelector("#am-zone").hidden, false);
  assert.deepEqual(root.querySelector("#am-zone-pick").children.map((o) => o.value), ["zmine", "zbound"]);
  assert.equal(c.link("Add to an arena").href, "/my-arenas/#zone=zmine&add=foundation.ctf&mode=id1");
  assert.equal(c.link("Open in the wizard"), null, "one main action");
  assert.equal(c.link("Add to my zone"), null);
  assert.ok(!c.all().some((e) => e.tagName === "A" && /tab=features/.test(e.href || "")), "never the zone-wide Bundles tab");
  const pick = root.querySelector("#am-zone-pick");
  pick.value = "zbound";
  await pick.fire("change");
  assert.equal(card("New CTF").link("Add to an arena").href, "/my-arenas/#zone=zbound&add=foundation.ctf&mode=id1", "a zone you're bound in too");
});

test("a game mode editor mode's card: made in the editor, and opened there (website#576)", async () => {
  const { card } = open({ items: [MODE({ name: "Dusk flags", feature: { id: "classic.custom", version: "1.0.0" } })] });
  await settle();
  const c = card("Dusk flags");
  assert.match(c.textContent, /Made by Nova · made in the game mode editor · changed/);
  assert.doesNotMatch(c.textContent, /classic\.custom/);
  assert.equal(c.link("Open in the game mode editor").href, "/my-arenas/#zone=zmine&add=classic.custom&mode=id0");
  assert.equal(c.link("Add to an arena"), null);
});

test("no modes, no zones: each says so", async () => {
  const { root } = open({ zones: [] });
  await settle();
  assert.equal(root.querySelector("#modes-empty").hidden, false);
  assert.equal(root.querySelector("#am-nozones").hidden, false);
  assert.equal(root.querySelector("#am-zone").hidden, true);
});

test("rename: a replace with the new name; the id stays", async () => {
  const { fetch, card, root } = open({ items: [MODE()] });
  await settle();
  await card("Fast duel").button("Rename").click();
  const input = card("Fast duel").querySelector("input");
  assert.equal(input.value, "Fast duel");
  input.value = "  Faster duel ";
  await card("Fast duel").querySelector("form").fire("submit");
  await settle();
  const put = fetch.calls.find((c) => c.method === "PUT");
  assert.equal(put.path, "/api/me/armory/id0");
  assert.deepEqual(put.body, MODE({ name: "Faster duel" }));
  assert.ok(card("Faster duel"));
  assert.match(root.querySelector("#modes-msg")._text, /Renamed to Faster duel\./);
});

test("rename refuses an empty or too long name before asking", async () => {
  const { fetch, card } = open({ items: [MODE()] });
  await settle();
  await card("Fast duel").button("Rename").click();
  const c = card("Fast duel");
  c.querySelector("input").value = " ";
  await c.querySelector("form").fire("submit");
  assert.match(c.querySelector(".am-note")._text, /needs a name/);
  c.querySelector("input").value = "x".repeat(49);
  await c.querySelector("form").fire("submit");
  assert.match(c.querySelector(".am-note")._text, /At most 48 characters/);
  assert.equal(fetch.calls.filter((x) => x.method === "PUT").length, 0);
});

test("delete asks first, then removes", async () => {
  const { fetch, card, cards, root } = open({ items: [MODE()] });
  await settle();
  await card("Fast duel").button("Delete").click();
  assert.match(card("Fast duel").textContent, /Delete Fast duel\? It goes from your Armory for good/);
  await card("Fast duel").button("Keep it").click();
  assert.equal(fetch.calls.filter((c) => c.method === "DELETE").length, 0);
  await card("Fast duel").button("Delete").click();
  await card("Fast duel").button("Delete it").click();
  await settle();
  assert.equal(fetch.calls.find((c) => c.method === "DELETE").path, "/api/me/armory/id0");
  assert.equal(cards().length, 0);
  assert.equal(root.querySelector("#modes-empty").hidden, false);
  assert.match(root.querySelector("#modes-msg")._text, /Deleted Fast duel\./);
});

test("download fetches the mode and saves it as a file", async () => {
  const { card, downloads } = open({ items: [MODE()] });
  await settle();
  await card("Fast duel").button("Download").click();
  await settle();
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].name, "fast-duel.mode.json");
  assert.deepEqual(JSON.parse(downloads[0].text), MODE());
});

test("a mode gone from the service says so", async () => {
  const { fetch, card } = open({ items: [MODE()] });
  await settle();
  fetch.store.clear();
  await card("Fast duel").button("Download").click();
  await settle();
  assert.match(card("Fast duel").querySelector(".am-note")._text, /no longer in your Armory/);
});

test("import: a good file is saved; a mode by someone else is kept as yours and says whose it was", async () => {
  const { root, fetch, card } = open();
  await settle();
  const file = root.querySelector("#am-file");
  assert.equal(file.disabled, false);
  file.files = [{ name: "lyra.mode.json", text: JSON.stringify(MODE({ name: "Lyra's duel", made_by: "Lyra" })) }];
  await file.fire("change");
  await settle();
  const post = fetch.calls.find((c) => c.method === "POST");
  assert.equal(post.body.made_by, "Nova");
  assert.ok(card("Lyra's duel"));
  assert.match(root.querySelector("#import-msg")._text, /Imported Lyra's duel\. It was made by Lyra; your Armory keeps it as made by Nova\./);
});

test("import: a bad file is refused with the reason, and never sent", async () => {
  const { root, fetch } = open();
  await settle();
  const file = root.querySelector("#am-file");
  file.files = [{ name: "map.lvl", text: "not json" }];
  await file.fire("change");
  await settle();
  assert.match(root.querySelector("#import-msg")._text, /^map\.lvl: This file isn't JSON/);
  file.files = [{ name: "odd.json", text: JSON.stringify(MODE({ feature: { id: "x", version: "1" } })) }];
  await file.fire("change");
  await settle();
  assert.match(root.querySelector("#import-msg")._text, /^odd\.json: "1" is not a bundle version/);
  assert.equal(fetch.calls.filter((c) => c.method === "POST").length, 0);
});

test("import: the service's refusals (armory_full, invalid_item) in plain words", async () => {
  const full = open({ full: true });
  await settle();
  const f1 = full.root.querySelector("#am-file");
  f1.files = [{ name: "a.json", text: JSON.stringify(MODE()) }];
  await f1.fire("change");
  await settle();
  assert.match(full.root.querySelector("#import-msg")._text, /Your Armory is full/);
  const bad = open({ refuse: "settings.rounds is out of range" });
  await settle();
  const f2 = bad.root.querySelector("#am-file");
  f2.files = [{ name: "a.json", text: JSON.stringify(MODE()) }];
  await f2.fire("change");
  await settle();
  assert.equal(bad.root.querySelector("#import-msg")._text, "The service refused the game mode: settings.rounds is out of range");
});

/* ---------------------------------------------------------------- the Foundry (website#143) */

test("share: a mode of yours goes to the Foundry; then Update, Stop sharing and a link to it", async () => {
  const { fetch, card, root } = open({ items: [MODE()] });
  await settle();
  const c = () => card("Fast duel");
  assert.equal(c().button("Update the shared copy"), null);
  await c().button("Share to the Foundry").click();
  await settle();
  assert.ok(fetch.calls.some((x) => x.method === "POST" && x.path === "/api/me/armory/id0/share"));
  assert.match(root.querySelector("#modes-msg")._text, /Shared Fast duel in the Foundry/);
  assert.match(c().textContent, /Shared/);
  assert.equal(c().link("See it in the Foundry").href, "/foundry/#item=F-id0");
  assert.equal(c().button("Share to the Foundry"), null);
  await c().button("Update the shared copy").click();
  await settle();
  assert.equal(fetch.calls.filter((x) => x.method === "POST" && x.path === "/api/me/armory/id0/share").length, 2);
  assert.match(root.querySelector("#modes-msg")._text, /Updated the shared copy of Fast duel/);
  await c().button("Stop sharing").click();
  await settle();
  assert.ok(fetch.calls.some((x) => x.method === "DELETE" && x.path === "/api/me/armory/id0/share"));
  assert.ok(c().button("Share to the Foundry"));
});

test("share refused: the limits in plain words", async () => {
  const { card } = open({ items: [MODE()], shareRefuse: [429, "share_limit"] });
  await settle();
  await card("Fast duel").button("Share to the Foundry").click();
  await settle();
  assert.match(card("Fast duel").querySelector(".am-note")._text, /shared 20 times in the last day/);
});

test("a shared mode changed since: says so; one under review: hidden until staff look", async () => {
  const shared = (state, updated_at = 1800000000) => ({ fid: "F1", state, reason: null, shared_at: 1799000000, updated_at });
  const { card } = open({ items: [MODE(), MODE({ name: "Reported one" })], extra: { id0: { shared: shared("shared", 1799000000) }, id1: { shared: shared("under_review") } } });
  await settle();
  assert.match(card("Fast duel").textContent, /Changed since you shared it/);
  assert.match(card("Reported one").textContent, /Under review.*hidden from the Foundry until staff look/s);
  assert.equal(card("Reported one").link("See it in the Foundry"), null);
  assert.ok(card("Reported one").button("Stop sharing"));
});

test("taken down: the staff reason, word for word as text, and no Share", async () => {
  const { card } = open({ items: [MODE()], extra: { id0: { shared: { fid: "F1", state: "taken_down", reason: "<b>Copied</b> from another zone.", shared_at: 1, updated_at: 1 } } } });
  await settle();
  const c = card("Fast duel");
  assert.match(c.textContent, /Taken down/);
  assert.match(c.querySelector(".am-taken")._text, /can't be shared again\. Their reason: <b>Copied<\/b> from another zone\.$/);
  assert.equal(c.button("Share to the Foundry"), null);
  assert.equal(c.button("Update the shared copy"), null);
  assert.equal(c.button("Stop sharing"), null);
});

test("a copy kept from someone else can't be shared until it's credited to you", async () => {
  const { card } = open({ items: [MODE({ made_by: "Lyra" }), MODE({ name: "Mine again", made_by: "kestrel" })], extra: { id0: { kept_from: "F9" }, id1: { kept_from: "F8" } } });
  await settle();
  assert.match(card("Fast duel").textContent, /Kept from the Foundry, made by Lyra\. Only what you make yourself can be shared\./);
  assert.equal(card("Fast duel").button("Share to the Foundry"), null);
  assert.ok(card("Mine again").button("Share to the Foundry"), "re-credited to one of your names (any case)");
});
