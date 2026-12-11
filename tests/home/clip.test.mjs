// Home's Name Effects clip (website#176): plays while on screen and the page shows, never under
// reduced motion. Tested with a small stand-in for the video, the document and the window.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mountClip } from "../../static/home-clip.js";

function page({ reduced = false, observer = true } = {}) {
  const doc = { hidden: false, listeners: {}, addEventListener(ev, f) { (this.listeners[ev] ||= []).push(f); },
    fire(ev) { (this.listeners[ev] || []).forEach((f) => f()); } };
  const video = { ownerDocument: doc, controls: false, preload: "none", plays: 0, pauses: 0,
    play() { this.plays++; return Promise.resolve(); }, pause() { this.pauses++; } };
  const obs = [];
  const win = { matchMedia: (q) => ({ matches: reduced && q === "(prefers-reduced-motion: reduce)" }) };
  if (observer) {
    win.IntersectionObserver = class { constructor(f) { this.f = f; obs.push(this); } observe(el) { this.el = el; } };
  }
  const seen = (on) => obs.forEach((o) => o.f([{ isIntersecting: on }]));
  return { doc, video, win, seen, obs };
}

test("reduced motion: never plays by itself, and gets the browser's controls", () => {
  const p = page({ reduced: true });
  assert.equal(mountClip(p.video, p.win), null);
  p.seen(true);
  p.doc.fire("visibilitychange");
  assert.equal(p.video.plays, 0);
  assert.equal(p.video.controls, true);
  assert.equal(p.video.preload, "none", "nothing is loaded until asked");
  assert.equal(p.obs.length, 0);
});

test("plays only while on screen", () => {
  const p = page();
  mountClip(p.video, p.win);
  assert.equal(p.video.plays, 0, "not before it is seen");
  p.seen(true);
  assert.equal(p.video.plays, 1);
  assert.equal(p.video.preload, "auto");
  assert.equal(p.video.controls, false);
  p.seen(false);
  assert.equal(p.video.pauses, 2);
});

test("pauses while the page is hidden, and goes on when it shows", () => {
  const p = page();
  mountClip(p.video, p.win);
  p.seen(true);
  p.doc.hidden = true;
  p.doc.fire("visibilitychange");
  const paused = p.video.pauses;
  assert.ok(paused >= 2);
  p.doc.hidden = false;
  p.doc.fire("visibilitychange");
  assert.equal(p.video.plays, 2);
});

test("without IntersectionObserver it simply plays", () => {
  const p = page({ observer: false });
  mountClip(p.video, p.win);
  assert.equal(p.video.plays, 1);
});
