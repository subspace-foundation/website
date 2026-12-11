// The reels on Beyond Continuum (website#202): chapter order, jumps, and staying still on request.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextChapter, chapterProgress, chapterOf, mountReel, mountStrip } from "../../static/reel.js";

function el(attrs = {}) {
  const on = {}, style = {}, a = { ...attrs };
  return {
    dataset: attrs.dataset || {}, textContent: attrs.text || "", style: { setProperty: (k, v) => { style[k] = v; } }, _style: style,
    setAttribute: (k, v) => { a[k] = String(v); }, getAttribute: (k) => (k in a ? a[k] : null), removeAttribute: (k) => { delete a[k]; },
    addEventListener: (k, fn) => { (on[k] ||= []).push(fn); }, fire: (k) => (on[k] || []).forEach((fn) => fn()),
  };
}

function reel() {
  const video = el(); video.currentTime = 0; video.plays = 0; video.pauses = 0;
  video.play = () => { video.plays++; return Promise.resolve(); }; video.pause = () => { video.pauses++; }; video.load = () => {};
  const chaps = [["Fireworks", "/a.mp4", 2, 7], ["Name effects", "/b.mp4", 0, 5], ["Round HUD", "/c.mp4", 3, 8]]
    .map(([text, src, start, end]) => el({ text, dataset: { src, start: String(start), end: String(end), poster: src.replace("mp4", "jpg") } }));
  const cap = el();
  const root = { querySelector: (q) => (q === "video" ? video : q === ".reel-cap" ? cap : null), querySelectorAll: () => chaps };
  let seen = null;
  return { root, video, chaps, cap, watch: (_el, fn) => { seen = fn; }, see: (on) => seen(on) };
}

test("chapters follow on in order and loop", () => {
  assert.equal(nextChapter(3, 0), 1);
  assert.equal(nextChapter(3, 2), 0);
  assert.equal(nextChapter(0, 0), 0);
  assert.equal(chapterProgress(4.5, 2, 7), 0.5);
  assert.equal(chapterProgress(9, 2, 7), 1);
  assert.equal(chapterProgress(1, 2, 7), 0);
  assert.deepEqual(chapterOf({ dataset: { src: "/x.mp4", start: "3", end: "1" } }), { src: "/x.mp4", start: 3, end: 8, poster: "" },
    "an end before the start plays five seconds");
});

test("the reel waits until it's on screen, plays each clip to its end, then the next", () => {
  const r = reel();
  const c = mountReel(r.root, { watch: r.watch });
  assert.equal(r.video.plays, 0, "nothing plays before it's seen");
  assert.equal(r.video.poster, "/a.jpg");
  assert.equal(r.chaps[0].getAttribute("aria-current"), "true");
  r.see(true);
  assert.equal(r.video.getAttribute("src"), "/a.mp4");
  assert.equal(r.video.currentTime, 2);
  assert.equal(r.video.plays, 1);
  r.video.currentTime = 4.5; r.video.fire("timeupdate");
  assert.equal(r.chaps[0]._style["--p"], "0.5");
  r.video.currentTime = 7; r.video.fire("timeupdate");
  assert.equal(c.at(), 1);
  assert.equal(r.video.getAttribute("src"), "/b.mp4");
  assert.equal(r.cap.textContent, "Name effects");
  assert.equal(r.chaps[0]._style["--p"], "1", "a played chapter stays full");
  assert.equal(r.chaps[1].getAttribute("aria-current"), "true");
  assert.equal(r.chaps[0].getAttribute("aria-current"), null);
  r.chaps[2].fire("click");
  assert.equal(c.at(), 2);
  assert.equal(r.video.currentTime, 3);
  r.video.currentTime = 8; r.video.fire("timeupdate");
  assert.equal(c.at(), 0, "after the last, the first again");
  r.see(false);
  assert.equal(r.video.pauses, 1, "off screen, it pauses");
});

test("reduced motion: nothing plays; a chapter only changes the picture", () => {
  const r = reel();
  mountReel(r.root, { reduce: true, watch: r.watch });
  r.see(true);
  r.chaps[1].fire("click");
  assert.equal(r.video.plays, 0);
  assert.equal(r.video.getAttribute("src"), null);
  assert.equal(r.video.poster, "/b.jpg");
  assert.equal(r.cap.textContent, "Name effects");
});

test("the mode strip plays a tile's clip while it's on screen, and never with reduced motion", () => {
  const v = el(); v.plays = 0; v.pauses = 0; v.play = () => { v.plays++; return Promise.resolve(); }; v.pause = () => { v.pauses++; };
  const root = { querySelectorAll: () => [v] };
  const fns = [];
  mountStrip(root, { watch: (_el, fn) => fns.push(fn) });
  fns[0](true); fns[0](false);
  assert.deepEqual([v.plays, v.pauses], [1, 1]);
  const still = [];
  mountStrip(root, { reduce: true, watch: (_el, fn) => still.push(fn) });
  assert.equal(still.length, 0);
});
