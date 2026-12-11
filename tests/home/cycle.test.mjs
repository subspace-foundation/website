// Home's pack showcase (website#163): one example at a time, moving on by itself, never under
// reduced motion. Cycle is tested on its own with pretend timers; mountCycle with a small stand-in
// for the page (only what it uses).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Cycle, INTERVAL, mountCycle, plan, step } from "../../static/home-cycle.js";

function timers() {
  const t = { now: 0, due: [], setTimeout(f, ms) { const id = { f, at: t.now + ms }; t.due.push(id); return id; },
    clearTimeout(id) { t.due = t.due.filter((d) => d !== id); },
    advance(ms) {
      const end = t.now + ms;
      for (;;) {
        const d = t.due.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!d) break;
        t.due = t.due.filter((x) => x !== d);
        t.now = d.at;
        d.f();
      }
      t.now = end;
    } };
  return t;
}

test("step goes round the examples both ways", () => {
  assert.equal(step(2, 1, 3), 0);
  assert.equal(step(0, -1, 3), 2);
  assert.equal(step(1, 0, 3), 1);
});

test("reduced motion: no moving on by itself and no pause key", () => {
  assert.deepEqual(plan(true), { auto: false, pauseKey: false });
  assert.deepEqual(plan(false), { auto: true, pauseKey: true });
  const t = timers(), seen = [];
  const c = new Cycle(3, { reduced: true, timers: t, onShow: (i) => seen.push(i) });
  c.start();
  assert.equal(t.due.length, 0);
  t.advance(INTERVAL * 5);
  assert.deepEqual(seen, [0], "still the first");
  c.next(); c.next(); c.next();
  assert.deepEqual(seen, [0, 1, 2, 0], "the visitor still steps through them");
  assert.equal(t.due.length, 0);
});

test("moves on every interval, in order, round to the first", () => {
  const t = timers(), seen = [];
  const c = new Cycle(3, { timers: t, onShow: (i) => seen.push(i) });
  c.start();
  t.advance(INTERVAL * 3);
  assert.deepEqual(seen, [0, 1, 2, 0]);
});

test("a visitor's step starts the wait afresh", () => {
  const t = timers(), seen = [];
  const c = new Cycle(3, { timers: t, onShow: (i) => seen.push(i) });
  c.start();
  t.advance(INTERVAL - 100);
  c.prev();
  assert.equal(c.index, 2);
  t.advance(INTERVAL - 100);
  assert.deepEqual(seen, [0, 2]);
  t.advance(100);
  assert.deepEqual(seen, [0, 2, 0]);
});

test("pause, hold and off screen each stop it; it goes on when all are clear", () => {
  const t = timers(), seen = [];
  const c = new Cycle(3, { timers: t, onShow: (i) => seen.push(i) });
  c.start();
  c.setPaused(true);
  t.advance(INTERVAL * 2);
  c.setPaused(false);
  c.hold(true);
  t.advance(INTERVAL * 2);
  c.hold(false);
  c.setOnScreen(false);
  t.advance(INTERVAL * 2);
  assert.deepEqual(seen, [0]);
  c.setOnScreen(true);
  t.advance(INTERVAL);
  assert.deepEqual(seen, [0, 1]);
});

test("one example has nothing to cycle", () => {
  const t = timers();
  new Cycle(1, { timers: t }).start();
  assert.equal(t.due.length, 0);
});

// ---- mountCycle on a stand-in page

class Node_ {
  constructor(cls = "", attrs = {}) {
    this.classes = new Set(cls.split(" ").filter(Boolean)); this.attrs = { ...attrs }; this.kids = [];
    this.hidden = "hidden" in attrs; this.listeners = {}; this.dataset = {}; this.inert = false; this.textContent = "";
    this.classList = { add: (c) => this.classes.add(c), contains: (c) => this.classes.has(c),
      toggle: (c, on) => (on ? this.classes.add(c) : this.classes.delete(c)) };
  }
  add(...k) { k.forEach((n) => { n.parent = this; this.kids.push(n); }); return this; }
  all() { return this.kids.flatMap((k) => [k, ...k.all()]); }
  is(sel) {
    return sel.split(".").filter(Boolean).every((c) => (c.startsWith("[") ? `[${Object.keys(this.attrs).join("][")}]`.includes(c) : this.classes.has(c)))
      && (!sel.startsWith("video") || this.tag === "video");
  }
  querySelectorAll(sel) {
    if (sel.startsWith("[")) return this.all().filter((n) => sel.slice(1, -1) in n.attrs);
    return this.all().filter((n) => n.is(sel.replace(/^video/, "")) && (!sel.startsWith("video") || n.tag === "video"));
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  addEventListener(ev, f) { (this.listeners[ev] ||= []).push(f); }
  dispatchEvent(e) { (this.listeners[e.type] || []).forEach((f) => f(e)); this.events = (this.events || 0) + 1; return true; }
  fire(ev, e = {}) { (this.listeners[ev] || []).forEach((f) => f({ type: ev, ...e })); }
  contains(n) { for (let x = n; x; x = x.parent) if (x === this) return true; return false; }
  matches() { return false; }
}

function page(reduced) {
  const doc = { hidden: false, activeElement: null, listeners: {}, addEventListener(ev, f) { (this.listeners[ev] ||= []).push(f); } };
  const t = timers();
  const win = { ...t, setTimeout: t.setTimeout, clearTimeout: t.clearTimeout,
    matchMedia: (q) => ({ matches: reduced && q === "(prefers-reduced-motion: reduce)" }),
    CustomEvent: class { constructor(type, o) { this.type = type; this.detail = o.detail; } } };
  const root = new Node_("hs-cycle", { "data-cycle": "" });
  root.ownerDocument = doc;
  const list = new Node_("hs-list");
  const cards = ["Name Effects", "Voice Menu", "Kill Streak"].map((name) => {
    const c = new Node_("hs"); c.dataset.name = name; return c;
  });
  const video = new Node_("hs-clip"); video.tag = "video"; video.plays = 0; video.pauses = 0;
  video.play = () => { video.plays++; return Promise.resolve(); }; video.pause = () => { video.pauses++; };
  cards[0].add(video);
  list.add(...cards);
  const controls = new Node_("hs-controls", { hidden: "" });
  const prev = new Node_("hs-step hs-prev"), next = new Node_("hs-step hs-next");
  const dots = cards.map(() => new Node_("hs-dot"));
  const pause = new Node_("hs-pause", { "aria-pressed": "false" });
  const status = new Node_("sr-only", { "data-cycle-status": "" });
  controls.add(prev, new Node_("hs-dots").add(...dots), pause, next, status);
  root.add(list, controls);
  return { root, win, t, cards, controls, prev, next, dots, pause, status, video };
}

test("mounted: shows the first, the controls and the pause key, and plays only the shown card's clip", () => {
  const p = page(false);
  const c = mountCycle(p.root, p.win);
  assert.ok(p.root.classes.has("cycling"));
  assert.equal(p.controls.hidden, false);
  assert.equal(p.pause.hidden, false);
  assert.deepEqual(p.cards.map((x) => x.classes.has("hs-off")), [false, true, true]);
  assert.deepEqual(p.cards.map((x) => x.inert), [false, true, true]);
  assert.deepEqual(p.dots.map((d) => d.attrs["aria-current"]), ["true", "false", "false"]);
  assert.equal(p.video.plays, 1);
  p.t.advance(INTERVAL);
  assert.equal(c.index, 1);
  assert.deepEqual(p.cards.map((x) => x.classes.has("hs-off")), [true, false, true]);
  assert.ok(p.video.pauses >= 1, "the flames stop when their card goes");
  assert.equal(p.status.textContent, "", "moving on by itself is not announced");
  p.next.fire("click");
  assert.equal(c.index, 2);
  assert.equal(p.status.textContent, "Example 3 of 3: Kill Streak");
  p.dots[0].fire("click");
  assert.equal(c.index, 0);
  p.pause.fire("click");
  assert.equal(p.pause.attrs["aria-pressed"], "true");
  assert.equal(p.pause.textContent, "Play");
  p.t.advance(INTERVAL * 3);
  assert.equal(c.index, 0, "paused");
});

test("mounted with reduced motion: controls shown, no pause key, never moves on, clip not played", () => {
  const p = page(true);
  const c = mountCycle(p.root, p.win);
  assert.equal(p.controls.hidden, false);
  assert.equal(p.pause.hidden, true);
  assert.equal(p.t.due.length, 0);
  p.t.advance(INTERVAL * 10);
  assert.equal(c.index, 0);
  assert.equal(p.video.plays, 0);
  assert.equal(p.video.controls, true, "the browser's own controls, to play it on purpose");
  p.prev.fire("click");
  assert.equal(c.index, 2);
  assert.deepEqual(p.cards.map((x) => x.classes.has("hs-off")), [true, true, false]);
});

test("pointing at it holds it", () => {
  const p = page(false);
  const c = mountCycle(p.root, p.win);
  p.root.fire("pointerenter");
  p.t.advance(INTERVAL * 2);
  assert.equal(c.index, 0);
  p.root.fire("pointerleave");
  p.t.advance(INTERVAL);
  assert.equal(c.index, 1);
});
