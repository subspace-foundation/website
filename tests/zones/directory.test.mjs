// Unit tests for the arena directory (/arenas/ with no zone): static/arena-directory.js, run by
// static/arenas.js, against a stubbed GET /api/arenas. Run: node --test tests/zones/
import { test } from "node:test";
import assert from "node:assert/strict";
import { El, tick } from "./dom.mjs";
import { mount } from "../../static/arenas.js";
import {
  agoWords, playersWords, joinHref, zoneWords, searchProblem, directoryPath, readWords, PAGE, Q_MAX,
} from "../../static/arena-directory.js";

const settle = async (n = 30) => { for (let i = 0; i < n; i++) await tick(); };
const NOW = 1800003600;

/** The page's skeleton as templates/account/arenas.html has it. */
function arenasPage() {
  const doc = { createElement: (t) => new El(t, doc) };
  const mk = (tag, id, kids = [], props = {}) => {
    const e = new El(tag, doc);
    if (id) e.id = id;
    Object.assign(e, props);
    e.append(...kids);
    return e;
  };
  const root = mk("div", "", [
    mk("p", "ar-zone"), mk("p", "ar-state"),
    mk("div", "ad-view", [mk("form", "ad-search"), mk("input", "ad-q"), mk("select", "ad-zone"), mk("p", "ad-msg"),
      mk("ul", "ad-list"), mk("button", "ad-more", [], { hidden: true })], { hidden: true }),
    mk("div", "ar-view", [mk("a", "ar-start"), mk("p", "ar-open-msg"), mk("div", "ar-open"), mk("p", "ar-log-msg"),
      mk("ol", "ar-log"), mk("button", "ar-more", [], { hidden: true })], { hidden: true }),
  ]);
  root.dataset.arenas = "";
  const top = mk("body", "", [root]);
  doc.querySelector = (s) => top.querySelector(s);
  return { doc, root, $: (s) => root.querySelector(s) };
}

/** A GET-only fetch answering by path; a function of the query for the directory. */
function stub(answer) {
  const calls = [];
  const f = async (path, init) => {
    calls.push(path);
    assert.equal(init.method, "GET");
    assert.equal(init.body, undefined);
    const u = new URL(path, "https://site.test");
    const [status, body] = u.pathname === "/api/arenas" ? answer(u.searchParams) : [404, { error: { code: "not_found", message: "" } }];
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => body };
  };
  f.calls = calls;
  return f;
}

const entry = (arena, zone, extra = {}) => ({
  zone, arena, owner: "nova", pitch: "One on one.", created_at: NOW - 7200, changed_at: NOW - 300,
  players: null, join: null, ...extra,
});
const VEGA = { id: "z1", name: "Vega Station" };
const ORION = { id: "z2", name: null };

async function open(fetch) {
  const p = arenasPage();
  mount(p.doc, { fetch, location: { search: "" }, window: {}, now: () => NOW });
  await settle();
  return p;
}
const cards = (p) => p.$("#ad-list").children;

/* ------------------------------------------------------------ pure parts */

test("times, players, zones and join links in words", () => {
  assert.equal(agoWords(NOW - 10, NOW), "just now");
  assert.equal(agoWords(NOW - 60, NOW), "1 minute ago");
  assert.equal(agoWords(NOW - 300, NOW), "5 minutes ago");
  assert.equal(agoWords(NOW - 7200, NOW), "2 hours ago");
  assert.equal(agoWords(NOW - 86400, NOW), "1 day ago");
  assert.equal(agoWords(1800000000, 1800000000 + 86400 * 40), "15 January 2027", "older: the date");
  assert.equal(agoWords(NOW + 999, NOW), "just now", "never in the future");
  assert.equal(agoWords(null, NOW), "");
  assert.equal(playersWords(2), "2 playing");
  assert.equal(playersWords(0), "No one playing");
  assert.equal(playersWords(null), "", "not counted lately: nothing said");
  assert.equal(zoneWords(VEGA), "Vega Station");
  assert.equal(zoneWords(ORION), "Zone z2", "no name yet: the id");
  assert.equal(joinHref(null), "");
  assert.equal(joinHref("javascript:alert(1)"), "");
  assert.equal(joinHref("not a url"), "");
  assert.equal(joinHref("https://play.example.org/z1/duel-pit"), "https://play.example.org/z1/duel-pit");
});

test("the search and the address it reads", () => {
  assert.equal(searchProblem("duel"), "");
  assert.equal(searchProblem("x".repeat(Q_MAX)), "");
  assert.match(searchProblem("x".repeat(Q_MAX + 1)), /At most 64 characters; this is 65/);
  assert.match(searchProblem("two\nlines"), /one line/);
  assert.equal(directoryPath({}), `/api/arenas?limit=${PAGE}`);
  assert.equal(directoryPath({ zone: "z1", q: "  duel pit ", after: "abc" }), `/api/arenas?zone=z1&q=duel+pit&after=abc&limit=${PAGE}`);
  assert.match(readWords({ ok: false, status: 400, error: { code: "bad_request" } }), /can't be used/);
  assert.match(readWords({ ok: false, status: 404, error: { code: "link_off" } }), /not available on this site yet/);
  assert.match(readWords({ ok: false, status: 429, error: { code: "rate_limited" }, retryAfter: 30 }), /Too many tries/);
});

/* ------------------------------------------------------------ the page */

test("each card: arena, zone, owner, pitch, players when known, the last change; all as text", async () => {
  const fetch = stub(() => [200, { arenas: [
    entry("duel-pit", VEGA, { players: 2 }),
    entry("race", ORION, { pitch: "<img src=x onerror=alert(1)>", changed_at: NOW - 7200 }),
    entry("ctf", VEGA, { pitch: null, players: 0 }),
    { zone: { id: "<b>" }, arena: "bad", owner: "x" },
    "nonsense",
  ], next: null }]);
  const p = await open(fetch);
  assert.equal(p.$("#ad-view").hidden, false);
  assert.equal(p.$("#ar-view").hidden, true);
  assert.match(p.$("#ar-zone").textContent, /every zone linked to this site/);
  assert.deepEqual(fetch.calls, [`/api/arenas?limit=${PAGE}`]);
  const c = cards(p);
  assert.equal(c.length, 3, "an entry without a usable zone id or name is left out");
  assert.equal(c[0].querySelector(".ad-name").textContent, "duel-pit");
  assert.equal(c[0].querySelector(".ad-zone").textContent, "Vega Station");
  assert.equal(c[0].querySelector(".ad-zone").href, "/arenas/?zone=z1", "the zone's own arena page");
  assert.equal(c[0].querySelector(".ad-owner").textContent, "Owned by nova");
  assert.equal(c[0].querySelector(".ad-pitch").textContent, "One on one.");
  assert.equal(c[0].querySelector(".ad-players").textContent, "2 playing");
  assert.equal(c[0].querySelector(".ad-when").textContent, "Changed 5 minutes ago");
  assert.match(c[0].querySelector(".ad-when").getAttribute("title"), /UTC$/);
  assert.equal(c[1].querySelector(".ad-zone").textContent, "Zone z2");
  assert.equal(c[1].querySelector(".ad-pitch").textContent, "<img src=x onerror=alert(1)>", "a pitch is text");
  assert.equal(c[1].querySelector(".ad-players"), null, "players not counted: nothing said");
  assert.equal(c[2].querySelector(".ad-pitch"), null, "no pitch: no line");
  assert.equal(c[2].querySelector(".ad-players").textContent, "No one playing");
  for (const card of c) assert.equal(card.querySelector(".ad-join"), null, "join is null today: no button");
  assert.equal(p.$("#ad-more").hidden, true, "the last page: no More");
  assert.equal(p.$("#ad-msg").textContent, "");
});

test("a join link is a button only when it is an http or https address", async () => {
  const p = await open(stub(() => [200, { arenas: [
    entry("duel-pit", VEGA, { join: "https://play.example.org/z1/duel-pit" }),
    entry("race", VEGA, { join: "javascript:alert(1)" }),
  ], next: null }]));
  const j = cards(p)[0].querySelector(".ad-join");
  assert.equal(j.textContent, "Join");
  assert.equal(j.href, "https://play.example.org/z1/duel-pit");
  assert.equal(j.getAttribute("aria-label"), "Join duel-pit");
  assert.equal(cards(p)[1].querySelector(".ad-join"), null);
});

test("search, the zone filter and More read the next page with after", async () => {
  const fetch = stub((q) => {
    if (q.get("q") === "duel") return [200, { arenas: [entry("duel-pit", VEGA)], next: null }];
    if (q.get("zone") === "z2") return [200, { arenas: [entry("race", ORION)], next: null }];
    if (q.get("after") === "p2") return [200, { arenas: [entry("ctf", ORION)], next: null }];
    return [200, { arenas: [entry("duel-pit", VEGA), entry("race", VEGA)], next: "p2" }];
  });
  const p = await open(fetch);
  assert.equal(cards(p).length, 2);
  const more = p.$("#ad-more");
  assert.equal(more.hidden, false);
  await more.click();
  await settle();
  assert.equal(fetch.calls.at(-1), `/api/arenas?after=p2&limit=${PAGE}`);
  assert.deepEqual(cards(p).map((c) => c.querySelector(".ad-name").textContent), ["duel-pit", "race", "ctf"], "added below");
  assert.equal(more.hidden, true);

  const zones = p.$("#ad-zone").children.map((o) => [o.value, o.textContent]);
  assert.deepEqual(zones, [["", "All zones"], ["z1", "Vega Station"], ["z2", "Zone z2"]], "every zone seen, by name");

  p.$("#ad-q").value = "duel";
  await p.$("#ad-search").fire("submit");
  await settle();
  assert.equal(fetch.calls.at(-1), `/api/arenas?q=duel&limit=${PAGE}`);
  assert.deepEqual(cards(p).map((c) => c.querySelector(".ad-name").textContent), ["duel-pit"], "a search starts afresh");

  p.$("#ad-q").value = "";
  p.$("#ad-zone").value = "z2";
  await p.$("#ad-zone").fire("change");
  await settle();
  assert.equal(fetch.calls.at(-1), `/api/arenas?zone=z2&limit=${PAGE}`);
  assert.deepEqual(cards(p).map((c) => c.querySelector(".ad-name").textContent), ["race"]);
});

test("a search too long or on two lines is said, not sent", async () => {
  const fetch = stub(() => [200, { arenas: [], next: null }]);
  const p = await open(fetch);
  const n = fetch.calls.length;
  await p.$("#ad-q").type_("x".repeat(Q_MAX + 1));
  assert.match(p.$("#ad-msg").textContent, /At most 64 characters/);
  await p.$("#ad-search").fire("submit");
  await settle();
  assert.equal(fetch.calls.length, n, "nothing read");
  await p.$("#ad-q").type_("duel");
  assert.equal(p.$("#ad-msg").textContent, "", "fixed: the message goes");
});

test("empty: none open at all, or none matching", async () => {
  const p = await open(stub(() => [200, { arenas: [], next: null }]));
  assert.equal(cards(p).length, 0);
  assert.match(p.$("#ad-msg").textContent, /No arenas are open yet/);
  assert.equal(p.$("#ad-msg").dataset.kind, "info");
  p.$("#ad-q").value = "zzz";
  await p.$("#ad-search").fire("submit");
  await settle();
  assert.match(p.$("#ad-msg").textContent, /No open arena matches that search/);
});

test("errors are said plainly; a failed More keeps what is shown", async () => {
  const down = await open(stub(() => [503, { error: { code: "unavailable", message: "" } }]));
  assert.equal(cards(down).length, 0);
  assert.equal(down.$("#ad-msg").dataset.kind, "err");
  assert.notEqual(down.$("#ad-msg").textContent, "");

  const off = await open(stub(() => [404, { error: { code: "link_off", message: "" } }]));
  assert.match(off.$("#ad-msg").textContent, /Zone links are not available/);

  let fail = false;
  const p = await open(stub(() => (fail ? [429, { error: { code: "rate_limited" } }] : [200, { arenas: [entry("duel-pit", VEGA)], next: "p2" }])));
  fail = true;
  await p.$("#ad-more").click();
  await settle();
  assert.equal(cards(p).length, 1, "what was shown stays");
  assert.equal(p.$("#ad-more").hidden, false, "More can be tried again");
  assert.match(p.$("#ad-msg").textContent, /Too many tries/);
});
