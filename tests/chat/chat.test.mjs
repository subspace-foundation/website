// The live chat panel on Wormhole's page (static/chat.js, website#342): read-only, through the site's
// relay of the zone's webstatus (/arenas, /players, /chat), with Hide and a remembered size.
// Run: node --test tests/chat/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { El, tick } from "../zones/dom.mjs";
import { mount, read, arenaList, teams, clock, clampBox, isoTime, restarted, KEEP_LINES, SIZE_KEY, FOLD_KEY, MIN_W, MIN_H, EDGE } from "../../static/chat.js";

const settle = async (n = 30) => { for (let i = 0; i < n; i++) await tick(); };
const BASE = "/live/wormhole";

/** El with a style and a size, as the resizing needs. */
class Ch extends El {
  constructor(tag, doc) {
    super(tag, doc);
    const st = {};
    this.style = st;
    Object.defineProperty(st, "removeProperty", { value: (k) => { delete st[k]; }, enumerable: false });
    this.rect = { width: 700, height: 420 };
  }
  getBoundingClientRect() { return { ...this.rect }; }
  setPointerCapture() {}
  removeEventListener(ev, f) { this.listeners[ev] = (this.listeners[ev] || []).filter((g) => g !== f); }
}

/** A page with [data-chat], a window with localStorage, and the zone behind the relay. */
function setup({ zone = {}, stored = {}, wide = true } = {}) {
  const doc = { createElement: (t) => new Ch(t, doc) };
  const top = new Ch("body", doc);
  const root = new Ch("div", doc);
  root.dataset.chat = "";
  root.dataset.api = BASE;
  root.dataset.play = "https://wormhole.example.org/";
  root.clientWidth = 900;
  top.append(root);
  doc.querySelector = (s) => top.querySelector(s);
  const ls = new Map(Object.entries(stored));
  const win = {
    localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
    matchMedia: () => ({ matches: wide }),
    innerWidth: 1200, innerHeight: 800,
    addEventListener() {}, clearInterval() {},
  };
  const state = {
    arenas: [{ name: "0", players: 2 }, { name: "duel", players: 1 }, { name: "Base", players: 0 }],
    players: { 0: [{ name: "Nova", ship: 0, freq: 0 }, { name: "Ace", ship: 7, freq: 1 }, { name: "Lurk", ship: 8, freq: 8025 }], duel: [{ name: "Solo", ship: 2, freq: 0 }] },
    lines: { 0: [{ id: 1, kind: "pub", name: "Nova", text: "hello", at: Date.UTC(2026, 11, 17, 14, 5) }, { id: 2, kind: "pub", name: "Ace", text: "<b>gg</b>", at: Date.UTC(2026, 11, 17, 14, 6) }], duel: [{ id: 7, kind: "pub", name: "Solo", text: "anyone?", at: 0 }] },
    down: false,
    ...zone,
  };
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (state.down) throw new TypeError("offline");
    const u = new URL(url, "https://site.example.org");
    const arena = u.searchParams.get("arena");
    let data;
    if (u.pathname === `${BASE}/arenas`) data = state.arenas;
    else if (u.pathname === `${BASE}/players`) data = state.players[arena] || [];
    else if (u.pathname === `${BASE}/chat`) {
      const after = Number(u.searchParams.get("after") || 0), all = state.lines[arena] || [];
      data = { lines: all.filter((l) => l.id > after), next: all.length ? Math.max(...all.map((l) => l.id)) : after };
    } else return { ok: false, status: 404, json: async () => ({}) };
    if (state.gate) await state.gate;
    return { ok: true, status: 200, json: async () => structuredClone(data) };
  };
  const timers = [];
  const api = mount(doc, { fetch, window: win, every: (fn, ms) => { timers.push({ fn, ms }); return timers.length; } });
  const panel = root.children[0];
  return { doc, root, panel, api, state, calls, ls, timers, win };
}
const lineTexts = (panel) => panel.querySelector(".lines").children.map((li) => li.children.map((c) => c._text).join("|"));
const picker = (panel) => panel.querySelector("select");

test("pure parts: arenas, teams, the clock and the box", () => {
  assert.deepEqual(arenaList([{ name: "b2", players: 1 }, { name: "0", players: 3 }, { name: "a10" }, { name: "a9", players: -1 }, null, { name: "" }]).map((a) => [a.name, a.label, a.players]),
    [["0", "public", 3], ["a9", "a9", 0], ["a10", "a10", 0], ["b2", "b2", 1]]);
  assert.deepEqual(arenaList(null), [{ name: "0", label: "public", players: 0 }]);
  assert.deepEqual(teams([{ name: "z", ship: 1, freq: 1 }, { name: "s", ship: 8, freq: 9999 }, { name: "a", ship: 0, freq: 1 }, { name: "b", ship: 3, freq: 0 }, { name: 5, ship: 0, freq: 0 }]),
    [{ title: "Team 0", players: [{ name: "b", ship: "Leviathan" }] }, { title: "Team 1", players: [{ name: "a", ship: "Warbird" }, { name: "z", ship: "Javelin" }] }, { title: "Spectating", players: [{ name: "s", ship: "" }] }]);
  assert.match(clock(Date.UTC(2026, 0, 1, 9, 7)), /^\d\d:\d\d$/);
  assert.equal(clock(NaN), "");
  assert.deepEqual(clampBox({ x: -50, y: 9999, w: 10, h: 10 }, 1000, 700), { x: EDGE, y: 700 - EDGE - MIN_H, w: MIN_W, h: MIN_H });
  assert.deepEqual(clampBox({ x: 0, y: 0, w: 5000, h: 5000 }, 1000, 700), { x: EDGE, y: EDGE, w: 1000 - 2 * EDGE, h: 700 - 2 * EDGE });
});

test("read: GET through the relay, no cookie, and null when nothing answers", async () => {
  const seen = [];
  const ok = await read(async (u, init) => { seen.push([u, init]); return { ok: true, json: async () => [1] }; }, BASE, "/arenas");
  assert.deepEqual(ok, [1]);
  assert.equal(seen[0][0], "/live/wormhole/arenas");
  assert.equal(seen[0][1].credentials, "omit");
  assert.equal(seen[0][1].method, undefined, "GET");
  assert.equal(await read(async () => ({ ok: false, json: async () => ({}) }), BASE, "/chat"), null);
  assert.equal(await read(async () => { throw new Error("x"); }, BASE, "/chat"), null);
  assert.equal(await read(async () => ({ ok: true, json: async () => { throw new Error("not json"); } }), BASE, "/chat"), null);
});

test("the panel: arenas, the public chat and who is there, read-only", async () => {
  const { panel, calls } = setup();
  await settle();
  assert.deepEqual(picker(panel).children.map((o) => [o.value, o._text]), [["0", "public · 2"], ["Base", "Base"], ["duel", "duel · 1"]]);
  assert.equal(lineTexts(panel).length, 2);
  assert.match(lineTexts(panel)[0], /^\d\d:\d\d\|Nova\|hello$/);
  assert.match(lineTexts(panel)[1], /\|Ace\|<b>gg<\/b>$/, "chat is text, never markup");
  assert.match(panel.textContent, /· 3 here/);
  const players = panel.querySelector(".players").textContent;
  assert.match(players, /Team 0NovaWarbird/);
  assert.match(players, /Team 1AceShark/);
  assert.match(players, /SpectatingLurk$/);
  // Read-only: nothing to type in or send, and it says how to talk.
  assert.equal(panel.all().filter((e) => ["INPUT", "TEXTAREA", "FORM"].includes(e.tagName)).length, 0);
  assert.match(panel.textContent, /Read-only here\. To talk, play in your browser\./);
  assert.equal(panel.link("play in your browser").href, "https://wormhole.example.org/");
  // Every call is a GET to the relay, without the site's cookie.
  assert.ok(calls.every((c) => c.url.startsWith(`${BASE}/`) && c.init.credentials === "omit" && !c.init.method));
});

test("polling asks only for lines after the last one, and keeps the last lines", async () => {
  const { panel, api, state, calls, timers } = setup();
  await settle();
  assert.deepEqual(timers.map((t) => t.ms), [2000, 30000]);
  state.lines[0].push({ id: 3, kind: "pub", name: "Nova", text: "again", at: 0 });
  await timers[0].fn();
  await settle();
  assert.ok(calls.some((c) => c.url === `${BASE}/chat?arena=0&after=2`));
  assert.deepEqual(lineTexts(panel).map((t) => t.split("|").slice(1).join("|")), ["Nova|hello", "Ace|<b>gg</b>", "Nova|again"]);
  for (let i = 4; i < 4 + KEEP_LINES + 5; i++) state.lines[0].push({ id: i, kind: "pub", name: "Bot", text: `n${i}`, at: 0 });
  await api.poll();
  assert.equal(lineTexts(panel).length, KEEP_LINES);
  assert.match(lineTexts(panel).at(-1), /n208$/);
});

test("one poll at a time: a poll asked for meanwhile runs once more after, and no line shows twice", async () => {
  const { panel, api, state, calls } = setup();
  await settle();
  let open;
  state.gate = new Promise((r) => { open = r; });
  state.lines[0].push({ id: 3, kind: "pub", name: "Ace", text: "x", at: 0 });
  const first = api.poll();
  api.poll(); api.poll();
  const before = calls.length;
  open();
  state.gate = null;
  await first;
  await settle();
  assert.equal(calls.filter((c, i) => i >= before - 2 && c.url.startsWith(`${BASE}/chat`)).length, 2, "the one running, then one more");
  assert.equal(lineTexts(panel).filter((t) => t.endsWith("|x")).length, 1);
});

test("choosing an arena shows its chat from the start, and a late answer for the old one is dropped", async () => {
  const { panel, api, state, calls } = setup();
  await settle();
  let open;
  state.gate = new Promise((r) => { open = r; });
  const late = api.poll();
  await tick();
  picker(panel).value = "duel";
  state.gate = null;
  await picker(panel).fire("change");
  open();
  await late;
  await settle();
  assert.ok(calls.some((c) => c.url === `${BASE}/chat?arena=duel&after=0`));
  assert.deepEqual(lineTexts(panel).map((t) => t.split("|").slice(1).join("|")), ["Solo|anyone?"]);
  assert.match(panel.textContent, /· 1 here/);
  assert.match(panel.querySelector(".players").textContent, /SoloSpider/);
});

test("a zone that can't be read says so, and the panel picks up again by itself", async () => {
  const { panel, api, state } = setup({ zone: { down: true } });
  await settle();
  assert.match(panel.textContent, /The zone's chat can't be read just now/);
  assert.equal(picker(panel).children.length, 1, "public, until the arenas can be read");
  state.down = false;
  await api.poll();
  assert.match(panel.textContent, /Read-only here/);
  assert.equal(lineTexts(panel).length, 2);
});

test("Hide folds the panel, stops reading, and is remembered", async () => {
  const { panel, api, calls, ls } = setup();
  await settle();
  const hide = panel.button("Hide");
  await hide.click();
  assert.match(panel.className, /\bfolded\b/);
  assert.equal(hide._text, "Show");
  assert.equal(hide.getAttribute("aria-expanded"), "false");
  assert.equal(ls.get(FOLD_KEY), "1");
  const n = calls.length;
  await api.poll();
  assert.equal(calls.length, n, "folded: nothing read");
  await hide.click();
  await settle();
  assert.ok(calls.length > n);
  assert.equal(ls.has(FOLD_KEY), false);
  const again = setup({ stored: { [FOLD_KEY]: "1" } });
  await settle();
  assert.match(again.panel.className, /\bfolded\b/);
});

test("resizing as on Dare: drag the edge or corner, the size is remembered, double-click puts it back", async () => {
  const { panel, ls } = setup();
  await settle();
  const grips = panel.all().filter((e) => /\bgrip\b/.test(e.className));
  assert.deepEqual(grips.map((g) => g.className), ["grip grip-e", "grip grip-s", "grip grip-se"]);
  const se = grips[2];
  await se.fire("pointerdown", { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
  assert.match(panel.className, /resizing/);
  await se.fire("pointermove", { clientX: 150, clientY: 180 });
  assert.equal(panel.style.width, "750px");
  assert.equal(panel.style.height, "500px");
  await se.fire("pointermove", { clientX: -900, clientY: -900 });
  assert.equal(panel.style.width, `${MIN_W}px`, "never smaller than the panel needs");
  assert.equal(panel.style.height, `${MIN_H}px`);
  await se.fire("pointermove", { clientX: 5000, clientY: 150 });
  assert.equal(panel.style.width, "900px", "never wider than the page");
  panel.rect = { width: 900, height: 470 };
  await se.fire("pointerup");
  assert.doesNotMatch(panel.className, /resizing/);
  assert.deepEqual(JSON.parse(ls.get(SIZE_KEY)), { w: 900, h: 470 });
  await grips[0].fire("dblclick");
  assert.equal(ls.has(SIZE_KEY), false);
  assert.equal(panel.style.width, undefined);
  // A remembered size is put back on a wide screen, and not on a narrow one.
  const wide = setup({ stored: { [SIZE_KEY]: JSON.stringify({ w: 600, h: 500 }) } });
  assert.equal(wide.panel.style.width, "600px");
  assert.equal(wide.panel.style.height, "500px");
  const narrow = setup({ stored: { [SIZE_KEY]: JSON.stringify({ w: 600, h: 500 }) }, wide: false });
  assert.equal(narrow.panel.style.width, undefined);
});

test("nothing from the zone is ever set as markup", () => {
  const src = readFileSync(new URL("../../static/chat.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
});

test("a line the zone sends again (a retry, a zone that ignores after) is not shown twice", async () => {
  const { panel, api, calls } = setup();
  await settle();
  const fetch = async (url) => {
    calls.push({ url, init: {} });
    // Every kept line, whatever `after` says.
    if (url.startsWith(`${BASE}/chat`)) return { ok: true, json: async () => ({ lines: [{ id: 1, kind: "pub", name: "Nova", text: "hello", at: 0 }, { id: 2, kind: "pub", name: "Ace", text: "<b>gg</b>", at: 0 }, { id: 3, kind: "pub", name: "Nova", text: "new", at: 0 }], next: 3 }) };
    return { ok: true, json: async () => [] };
  };
  // The same panel, now answered by that zone.
  const again = mount({ querySelector: () => panel.parent, createElement: (t) => new El(t, {}) }, { fetch, window: { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } }, every: () => 0 });
  await settle();
  await again.poll();
  await again.poll();
  const texts = lineTexts(panel.parent.children[0]).map((t) => t.split("|").slice(1).join("|"));
  assert.deepEqual(texts, ["Nova|hello", "Ace|<b>gg</b>", "Nova|new"]);
  void api;
});

test("a time a Date can't hold is shown without one, and the chat goes on", async () => {
  assert.equal(isoTime(1e20), "");
  assert.equal(isoTime(NaN), "");
  assert.equal(isoTime(Date.UTC(2026, 0, 1)), "2026-01-01T00:00:00.000Z");
  const { panel, api, state } = setup();
  await settle();
  state.lines[0].push({ id: 3, kind: "pub", name: "Odd", text: "far future", at: 1e20 }, { id: 4, kind: "pub", name: "Nova", text: "after it", at: 0 });
  await api.poll();
  const shown = panel.querySelector(".lines").children;
  assert.deepEqual(shown.slice(-2).map((li) => li.children.slice(1).map((c) => c._text).join("|")), ["Odd|far future", "Nova|after it"]);
  assert.equal(shown.at(-2).children[0].getAttribute("datetime"), null);
  assert.equal(shown.at(-2).children[0]._text, "");
  state.lines[0].push({ id: 5, kind: "pub", name: "Ace", text: "still going", at: 0 });
  await api.poll();
  assert.match(panel.querySelector(".lines").textContent, /still going$/);
});

test("a zone whose chat ids start again (a restart) has its new lines shown", async () => {
  assert.equal(restarted(8, 2, [1, 2]), true, "next went back");
  assert.equal(restarted(8, 8, [7, 8]), false);
  assert.equal(restarted(8, 9, []), false);
  assert.equal(restarted(8, undefined, [1, 2]), true, "no next, every id below");
  assert.equal(restarted(8, undefined, [3, 8]), false, "a resend reaches the last one shown");
  assert.equal(restarted(8, undefined, []), false);
  assert.equal(restarted(0, 0, [1]), false);
  const { panel, api, state } = setup();
  await settle();
  // The zone restarts: its ids start again from 1, below the 2 already shown.
  state.lines[0] = [{ id: 1, kind: "pub", name: "Nova", text: "back up", at: 0 }];
  await api.poll();
  assert.match(lineTexts(panel).at(-1), /\|Nova\|back up$/);
  state.lines[0].push({ id: 2, kind: "pub", name: "Ace", text: "welcome back", at: 0 });
  await api.poll();
  assert.match(lineTexts(panel).at(-1), /\|Ace\|welcome back$/);
  assert.equal(lineTexts(panel).filter((t) => t.endsWith("|back up")).length, 1, "and still never twice");
});

test("a zone that always answers next below its own ids is not a restart: no loop, each line once", async () => {
  assert.equal(restarted(1, 0, [1]), false, "next below after, but the answer holds a line at or past it");
  assert.equal(restarted(3, 0, [1, 2]), true, "next below after, and nothing it sends reaches it");
  const { panel, calls } = setup();
  await settle();
  let asked = 0;
  const fetch = async (url) => {
    calls.push({ url, init: {} });
    if (!url.startsWith(`${BASE}/chat`)) return { ok: true, json: async () => [] };
    asked++;
    // The same line whatever `after` says, and `next` below its own id. After a few asks it stops
    // answering, so a re-read loop fails here instead of running forever.
    if (asked > 8) return { ok: false, status: 500, json: async () => ({}) };
    return { ok: true, json: async () => ({ lines: [{ id: 1, kind: "pub", name: "Nova", text: "hello", at: 0 }], next: 0 }) };
  };
  // The same panel, now answered by that malformed zone.
  const odd = mount({ querySelector: () => panel.parent, createElement: (t) => new El(t, {}) }, { fetch, window: { localStorage: { getItem: () => null, setItem() {}, removeItem() {} } }, every: () => 0 });
  await settle();
  await odd.poll();
  await odd.poll();
  const texts = lineTexts(panel.parent.children[0]).map((t) => t.split("|").slice(1).join("|"));
  assert.deepEqual(texts, ["Nova|hello"], "each line shows once, however often the panel polls");
  assert.equal(asked, 3, "one read on mount, one per poll: the malformed zone is not re-read");
});
