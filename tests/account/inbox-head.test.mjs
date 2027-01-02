// Unit tests for the header's inbox key (static/inbox-head.js). Run: node --test tests/account/
import { test } from "node:test";
import assert from "node:assert/strict";
import { mount, badgeWords, clip, CHECK_MS, TOAST_MS, FADE_MS, STORE_KEY } from "../../static/inbox-head.js";
import { El } from "../zones/dom.mjs";
import { routes, settle } from "./inbox-dom.mjs";

/** The header's key as build.py writes it, under a body. */
function header() {
  const doc = { createElement: (t) => new El(t, doc), hidden: false, listeners: {} };
  doc.addEventListener = (t, f) => { (doc.listeners[t] ||= []).push(f); };
  const body = new El("body", doc);
  doc.body = body;
  const key = new El("a", doc);
  key.className = "inbox-key";
  key.hidden = true;
  key.setAttribute("aria-label", "Inbox");
  const badge = new El("span", doc);
  badge.className = "inbox-badge";
  badge.hidden = true;
  key.append(new El("span", doc), badge);
  body.append(key);
  doc.querySelector = (s) => body.querySelector(s);
  return { doc, body, key, badge };
}

function memStore(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
}

function win() {
  const events = [];
  return { events, CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o.detail; } }, dispatchEvent(e) { events.push(e); } };
}

const FIRST = "GET /api/me/inbox/count";
/** One answer for the first check (no `after`) and later ones while nothing was there yet. */
const at0 = (answer) => ({ [FIRST]: answer, "GET /api/me/inbox/count?after=0": answer });
const count = (o = {}) => [200, { notes: 0, messages: 0, latest: 0, fresh: [], ...o }];
const fresh = (o) => ({ id: 12, kind: "mention", to: "Nova", actor: "Vega", actor_linked: true, wall: "Lyra", thread: 9, text: "hi @Nova", created_at: 1, read: false, ...o });

async function start(table, { path = "/", store = memStore(), who = "Nova", now } = {}) {
  const h = header();
  const f = routes(table);
  const timers = [], intervals = [];
  const w = win();
  const k = mount(h.doc, {
    fetch: f, location: { pathname: path }, window: w, store, who, now,
    setTimeout: (fn, ms) => timers.push({ fn, ms }), setInterval: (fn, ms) => intervals.push({ fn, ms }),
  });
  await k.first;
  await settle(4);
  const toasts = () => (h.body.querySelector(".toasts") ? Array.from(h.body.querySelector(".toasts").children) : []);
  return { ...h, f, k, timers, intervals, w, store, toasts };
}

test("words", () => {
  assert.equal(badgeWords(0), "");
  assert.equal(badgeWords(7), "7");
  assert.equal(badgeWords(99), "99");
  assert.equal(badgeWords(100), "99+");
  assert.equal(clip("abc", 3), "abc");
  assert.equal(clip("abcd", 3), "ab…");
  assert.equal(clip("😀😀😀😀", 3), "😀😀…", "whole code points");
  assert.equal(clip(undefined), "");
});

test("no key on the page: nothing runs", () => {
  const doc = { querySelector: () => null };
  assert.equal(mount(doc, { fetch: () => { throw new Error("asked"); } }), null);
});

test("shows the key with the unread count, and says it", async () => {
  const s = await start(at0(count({ notes: 2, messages: 3, latest: 12 })));
  assert.equal(s.key.hidden, false);
  assert.equal(s.badge.hidden, false);
  assert.equal(s.badge.textContent, "5");
  assert.equal(s.key.getAttribute("aria-label"), "Inbox, 5 unread");
  assert.deepEqual(s.intervals.map((i) => i.ms), [CHECK_MS]);
});

test("nothing unread: no badge, plain label", async () => {
  const s = await start(at0(count()));
  assert.equal(s.key.hidden, false);
  assert.equal(s.badge.hidden, true);
  assert.equal(s.key.getAttribute("aria-label"), "Inbox");
});

test("signed out: the key stays hidden; a service that can't answer changes nothing", async () => {
  const a = await start(at0([401, {}]));
  assert.equal(a.key.hidden, true);
  assert.equal(a.w.events.length, 0);
  // signed out later (on another tab): the key goes
  let n = 0;
  const later = await start(at0(() => (n++ ? [401, {}] : count({ messages: 1 }))));
  assert.equal(later.key.hidden, false);
  await later.k.check();
  assert.equal(later.key.hidden, true);
  const b = await start(at0([503, {}]));
  assert.equal(b.key.hidden, true);
  assert.equal(b.store.m.size, 0, "nothing kept");
});

test("the first check on a browser pops nothing up; it only learns what's there", async () => {
  const s = await start(at0(count({ notes: 1, messages: 2, latest: 12, fresh: [fresh()] })));
  assert.equal(s.toasts().length, 0);
  assert.deepEqual(JSON.parse(s.store.getItem(STORE_KEY)), { who: "Nova", seen: 12, msgs: 2 });
});

test("later checks pop up what's new, oldest first, and then ask after the newest", async () => {
  let n = 0;
  const s = await start({
    [FIRST]: count({ latest: 10, messages: 1 }),
    "GET /api/me/inbox/count?after=10": () => (n++ ? count() : count({ latest: 12, messages: 2, notes: 2,
      fresh: [fresh({ id: 12, kind: "wall", actor: "Iron Kite", wall: "Nova", text: "x".repeat(200) }), fresh({ id: 11, kind: "reply" })] })),
    "GET /api/me/inbox/count?after=12": count({ latest: 12, messages: 2 }),
  });
  await s.k.check();
  const t = s.toasts();
  const link = (x) => x.children[0];
  assert.deepEqual(t.map((x) => x.tagName), ["DIV", "DIV", "DIV"], "a box, not a link holding a button");
  assert.deepEqual(t.map((x) => link(x).href), ["/pilot/?name=Lyra#post-11", "/pilot/?name=Nova#post-12", "/inbox/#messages"]);
  assert.equal(link(t[0]).children[0].textContent, "Vega replied in your thread");
  assert.equal(link(t[0]).children[0].children[0].tagName, "BDI");
  assert.equal(link(t[1]).children[0].textContent, "Iron Kite wrote on your wall");
  assert.equal([...link(t[1]).children[1].textContent].length, 120);
  assert.equal(link(t[1]).children[1].getAttribute("dir"), "auto");
  assert.equal(link(t[2]).children[0].textContent, "New message");
  assert.equal(link(t[2]).children[1].textContent, "You have 2 unread messages.");
  assert.ok(t.every((x) => link(x).all().every((n) => n.tagName !== "BUTTON")));
  assert.equal(s.body.querySelector(".toasts").getAttribute("aria-live"), "polite");
  // the same again pops nothing more
  await s.k.check();
  assert.equal(s.toasts().length, 3);
  assert.deepEqual(s.f.calls.map((c) => c.key).slice(-1), ["GET /api/me/inbox/count?after=12"]);
});

test("one new message says so in the singular; fewer unread pops nothing", async () => {
  let n = 0;
  const s = await start(at0(() => [count({ messages: 0 }), count({ messages: 1 }), count({ messages: 0 })][n++]));
  await s.k.check();
  assert.equal(s.toasts().at(-1).children[0].children[1].textContent, "You have an unread message.");
  await s.k.check();
  assert.equal(s.toasts().length, 1);
});

test("a pop-up fades, goes, and can be dismissed", async () => {
  let n = 0;
  const s = await start(at0(() => (n++ ? count({ messages: 1 }) : count())));
  await s.k.check();
  const [t] = s.toasts();
  assert.deepEqual(s.timers.map((x) => x.ms), [TOAST_MS]);
  s.timers[0].fn();
  assert.match(t.className, /gone/);
  assert.deepEqual(s.timers.map((x) => x.ms), [TOAST_MS, FADE_MS]);
  s.timers[1].fn();
  assert.equal(s.toasts().length, 0);
});

test("the dismiss button, beside the link, takes the pop-up away", async () => {
  let n = 0;
  const s = await start(at0(() => (n++ ? count({ messages: 1 }) : count())));
  await s.k.check();
  const [t] = s.toasts();
  const x = t.children.find((c) => c.tagName === "BUTTON");
  assert.equal(x.getAttribute("aria-label"), "Dismiss");
  await x.click();
  assert.equal(s.toasts().length, 0);
});

test("on the inbox page nothing pops up, but the page hears of it", async () => {
  let n = 0;
  const s = await start(at0(() => (n++ ? count({ messages: 1, latest: 0 }) : count())), { path: "/inbox/" });
  await s.k.check();
  assert.equal(s.toasts().length, 0);
  assert.equal(s.w.events.length, 2);
  assert.equal(s.w.events[1].type, "foundation:inbox");
  assert.equal(s.w.events[1].detail.messages, 1);
});

test("what was seen is kept across pages, for the same pilot only", async () => {
  const store = memStore({ [STORE_KEY]: JSON.stringify({ who: "Nova", seen: 10, msgs: 1 }) });
  const s = await start({ "GET /api/me/inbox/count?after=10": count({ latest: 11, messages: 1, fresh: [fresh({ id: 11 })] }) }, { store });
  assert.equal(s.f.calls[0].key, "GET /api/me/inbox/count?after=10", "what was seen on another page");
  assert.equal(s.toasts().length, 1, "the note only: the message was seen");
  const other = memStore({ [STORE_KEY]: JSON.stringify({ who: "Star", seen: 10, msgs: 1 }) });
  const o = await start(at0(count({ latest: 11, messages: 1, fresh: [fresh({ id: 11 })] })), { store: other });
  assert.equal(o.toasts().length, 0, "another pilot's: starts again");
  assert.equal(JSON.parse(other.getItem(STORE_KEY)).who, "Nova");
  const broken = memStore({ [STORE_KEY]: "{not json" });
  const b = await start(at0(count()), { store: broken });
  assert.equal(b.key.hidden, false);
});

test("a hidden page doesn't ask; coming back into view does", async () => {
  const s = await start(at0(count()));
  s.doc.hidden = true;
  assert.equal(await s.k.check(), null);
  s.intervals[0].fn();
  await settle(4);
  assert.equal(s.f.calls.length, 1);
  s.doc.hidden = false;
  for (const f of s.doc.listeners.visibilitychange) f();
  await settle(4);
  assert.equal(s.f.calls.length, 2);
});

test("one check at a time", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const h = header();
  const f = routes(at0(() => gate.then(() => count())));
  const k = mount(h.doc, { fetch: f, location: { pathname: "/" }, window: win(), store: memStore(), setInterval() {} });
  const second = k.check();
  release();
  assert.equal(await second, null, "the first was still running");
  await k.first;
  assert.equal(f.calls.length, 1);
});

test("the inbox page can ask for a check", async () => {
  const w = win();
  const h = header();
  mount(h.doc, { fetch: routes(at0(count())), location: { pathname: "/" }, window: w, store: memStore(), setInterval() {} });
  assert.equal(typeof w.foundationCheckInbox, "function");
});

test("the first note an account ever gets pops up", async () => {
  let n = 0;
  const s = await start({
    [FIRST]: count(),
    "GET /api/me/inbox/count?after=0": () => (n++ ? count() : count({ notes: 1, latest: 5, fresh: [fresh({ id: 5, kind: "wall", wall: "Nova" })] })),
  });
  assert.deepEqual(s.f.calls.map((c) => c.key), [FIRST], "the first check only learns where things stand");
  await s.k.check();
  assert.deepEqual(s.f.calls.map((c) => c.key), [FIRST, "GET /api/me/inbox/count?after=0"]);
  assert.equal(s.toasts().length, 1);
  assert.equal(s.toasts()[0].children[0].href, "/pilot/?name=Nova#post-5");
});

test("another tab's pop-ups count as seen here", async () => {
  const store = memStore();
  let calls = 0;
  const table = {
    [FIRST]: count({ latest: 10 }),
    "GET /api/me/inbox/count?after=10": () => { calls++; return count({ latest: 11, messages: 1, fresh: [fresh({ id: 11 })] }); },
    "GET /api/me/inbox/count?after=11": count({ latest: 11, messages: 1 }),
  };
  const a = await start(table, { store });
  // a second tab opens later; by then there is news, and it pops it up
  const b = await start(table, { store });
  assert.equal(b.toasts().length, 2, "the note and the message");
  await a.k.check();
  assert.equal(a.toasts().length, 0, "not again in the first tab");
  assert.equal(a.f.calls.at(-1).key, "GET /api/me/inbox/count?after=11");
  assert.equal(calls, 1);
});

test("a page open while another pilot signs in starts over for them", async () => {
  const store = memStore();
  let pilot = "Nova";
  let n = 0;
  const s = await start({
    [FIRST]: () => (n++ ? count({ latest: 40, messages: 3, fresh: [fresh({ id: 40 })] }) : count({ latest: 10, messages: 1 })),
    "GET /api/me/inbox/count?after=10": count({ latest: 10, messages: 1 }),
    "GET /api/me/inbox/count?after=40": count({ latest: 41, messages: 3, fresh: [fresh({ id: 41 })] }),
  }, { store, who: () => pilot });
  await s.k.check();
  assert.equal(s.f.calls.at(-1).key, "GET /api/me/inbox/count?after=10");
  pilot = "Star";
  await s.k.check();
  assert.equal(s.f.calls.at(-1).key, FIRST, "Nova's seen notes are not Star's");
  assert.equal(s.toasts().length, 0);
  assert.deepEqual(JSON.parse(store.getItem(STORE_KEY)), { who: "Star", seen: 40, msgs: 3 });
  await s.k.check();
  assert.equal(s.toasts().length, 1, "Star's next note");
});

test("a pilot reader that fails keeps the pilot it had", async () => {
  let fail = false;
  const s = await start({ [FIRST]: count({ latest: 10 }), "GET /api/me/inbox/count?after=10": count({ latest: 10 }) },
    { who: () => { if (fail) throw new Error("storage"); return "Nova"; } });
  fail = true;
  await s.k.check();
  assert.equal(s.f.calls.at(-1).key, "GET /api/me/inbox/count?after=10");
  await s.k.check();
  assert.equal(s.f.calls.length, 3, "checks go on");
});

test("a pilot reader that fails at once still mounts the key", async () => {
  const s = await start(at0(count({ messages: 1 })), { who: () => { throw new Error("storage"); } });
  assert.equal(s.key.hidden, false);
  assert.equal(s.badge.textContent, "1");
});

test("the pop-ups' live region is there before the first pop-up", async () => {
  const s = await start(at0(count()));
  const host = s.body.querySelector(".toasts");
  assert.ok(host);
  assert.equal(host.getAttribute("aria-live"), "polite");
  assert.equal(host.getAttribute("role"), "status");
  assert.equal(host.getAttribute("aria-atomic"), "false", "each pop-up announced alone");
  assert.equal(host.children.length, 0);
});

test("a pop-up let go before its time goes TOAST_MS (9 s) after it was let go", async () => {
  assert.equal(TOAST_MS, 9000);
  let n = 0;
  const s = await start(at0(() => (n++ ? count({ messages: 1 }) : count())));
  await s.k.check();
  const [t] = s.toasts();
  await t.fire("pointerenter");
  await t.fire("pointerleave"); // a few seconds in
  assert.deepEqual(s.timers.map((x) => x.ms), [TOAST_MS, TOAST_MS]);
  s.timers[0].fn(); // the time it came with is over: it stays
  assert.doesNotMatch(t.className, /gone/);
  s.timers[1].fn();
  assert.match(t.className, /gone/);
});

test("a pop-up stays while the pointer is on it or it has the focus", async () => {
  let n = 0;
  const s = await start(at0(() => (n++ ? count({ messages: 1 }) : count())));
  await s.k.check();
  const [t] = s.toasts();
  await t.fire("pointerenter");
  await t.fire("focusin");
  s.timers[0].fn();
  assert.doesNotMatch(t.className, /gone/, "held");
  await t.fire("pointerleave");
  assert.equal(s.timers.length, 1, "still focused");
  await t.fire("focusout");
  assert.deepEqual(s.timers.map((x) => x.ms), [TOAST_MS, TOAST_MS], "goes a while after");
  s.timers[1].fn();
  assert.match(t.className, /gone/);
});

for (const status of [401, 404]) {
  test(`a ${status} hides the key and the menu's Inbox, and stops asking until the page comes back into view`, async () => {
    const h = header();
    const link = new El("a", h.doc);
    link.className = "acct-inbox";
    link.hidden = true;
    h.body.append(link);
    let n = 0;
    const f = routes(at0(() => (n++ ? [status, {}] : count())));
    const intervals = [];
    const k = mount(h.doc, { fetch: f, location: { pathname: "/" }, window: win(), store: memStore(), who: "Nova",
      setTimeout() {}, setInterval: (fn) => intervals.push(fn) });
    await k.first;
    assert.equal(h.key.hidden, false);
    assert.equal(link.hidden, false, "shown once the service answers");
    await k.check();
    assert.equal(h.key.hidden, true);
    assert.equal(link.hidden, true);
    intervals[0]();
    await k.check();
    await settle(4);
    assert.equal(f.calls.length, 2, "no more checks");
    h.doc.listeners.visibilitychange[0]();
    await settle(4);
    assert.equal(f.calls.length, 3, "one more, coming back into view");
    intervals[0]();
    await settle(4);
    assert.equal(f.calls.length, 3, "refused again: stopped again");
    n = 0;
    h.doc.listeners.visibilitychange[0]();
    await settle(4);
    assert.equal(h.key.hidden, false, "signed in again elsewhere: back");
    assert.equal(link.hidden, false);
  });
}

test("a 429 waits as long as Retry-After says, or one round without it", async () => {
  let t = 1000;
  let n = 0;
  const answers = [[429, {}, { "Retry-After": "120" }], count({ messages: 1 }), [429, {}], count()];
  const s = await start(at0(() => answers[Math.min(n++, 3)]), { now: () => t });
  await s.k.check();
  assert.equal(s.f.calls.length, 1, "the first check was refused");
  t += 119_000;
  assert.equal(await s.k.check(), null);
  assert.equal(s.f.calls.length, 1, "still waiting");
  t += 1000;
  await s.k.check();
  assert.equal(s.f.calls.length, 2);
  await s.k.check();
  assert.equal(s.f.calls.length, 3, "refused without Retry-After");
  t += CHECK_MS - 1;
  await s.k.check();
  assert.equal(s.f.calls.length, 3);
  t += 1;
  await s.k.check();
  assert.equal(s.f.calls.length, 4);
});

test("a 429 with Retry-After 0 may ask again at once", async () => {
  let n = 0;
  const s = await start(at0(() => (n++ === 1 ? [429, {}, { "Retry-After": "0" }] : count())), { now: () => 5000 });
  await s.k.check();
  await s.k.check();
  assert.equal(s.f.calls.length, 3);
});

test("a pointer leaving a pop-up it never entered changes nothing; a dismissed one stays gone", async () => {
  let n = 0;
  const s = await start(at0(() => (n++ ? count({ messages: 1 }) : count())));
  await s.k.check();
  const [t] = s.toasts();
  await t.fire("pointerleave");
  await t.fire("pointerleave");
  s.timers[0].fn();
  assert.match(t.className, /gone/, "not held by leaves alone");
  let m = 0;
  const d = await start(at0(() => (m++ ? count({ messages: 1 }) : count())));
  await d.k.check();
  const [u] = d.toasts();
  await u.fire("focusin");
  await u.children[1].click();
  await u.fire("focusout");
  for (const x of d.timers) x.fn();
  assert.equal(d.toasts().length, 0);
});
