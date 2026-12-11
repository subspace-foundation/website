// Sound keys on previews (website#229): each key controls only its own preview, one at a time, all
// starting muted.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mountSoundKeys } from "../../static/preview-sound.js";

function events() {
  const on = {};
  return { on: (k, fn) => { (on[k] ||= []).push(fn); }, fire: (k, e) => (on[k] || []).forEach((fn) => fn(e)) };
}

function key(stage, attrs = {}) {
  const a = { "aria-pressed": "false", ...attrs }, ev = events();
  const k = {
    parentElement: stage, hidden: false,
    getAttribute: (n) => (n in a ? a[n] : null), setAttribute: (n, v) => { a[n] = String(v); },
    hasAttribute: (n) => n in a, addEventListener: ev.on, click: () => ev.fire("click"),
  };
  return k;
}

function video() {
  const ev = events();
  const v = { muted: false, volume: 1, paused: true, plays: 0, addEventListener: ev.on, fire: ev.fire };
  v.play = () => { v.plays++; v.paused = false; return Promise.resolve(); };
  return v;
}

function stage(v = null) {
  const s = { querySelector: (q) => (q === "video" ? v : null), kids: [] };
  s.contains = (el) => s.kids.includes(el);
  return s;
}

function page(...stages) {
  const ev = events(), keys = [];
  for (const [s, attrs] of stages) { const k = key(s, attrs); s.kids.push(k); keys.push(k); }
  const doc = { querySelectorAll: (q) => (q === "button.pv-sound" ? keys : []), addEventListener: ev.on, fire: ev.fire };
  return { doc, keys };
}

const on = (k) => k.getAttribute("aria-pressed") === "true";

test("every preview starts muted, and a key turns on only its own", () => {
  const v1 = video(), v2 = video();
  const { doc, keys: [a, b, c] } = page([stage(v1)], [stage(v2)], [stage(), { "data-motion": "" }]);
  mountSoundKeys(doc);
  assert.equal(v1.muted, true);
  assert.equal(v2.muted, true);
  assert.deepEqual([a, b, c].map(on), [false, false, false]);
  a.click();
  assert.deepEqual([a, b, c].map(on), [true, false, false]);
  assert.equal(v1.muted, false, "its own video");
  assert.equal(v2.muted, true, "not the other's");
  assert.equal(v1.plays, 1, "a paused clip starts when its sound goes on");
  a.click();
  assert.equal(on(a), false);
  assert.equal(v1.muted, true);
});

test("turning one on turns any other off", () => {
  const v1 = video();
  const { doc, keys: [a, b, c] } = page([stage(v1)], [stage()], [stage()]);
  mountSoundKeys(doc);
  a.click();
  b.click();
  assert.deepEqual([a, b, c].map(on), [false, true, false]);
  assert.equal(v1.muted, true, "the clip that was on goes quiet");
  c.click();
  assert.deepEqual([a, b, c].map(on), [false, false, true]);
});

test("the browser's own controls unmuting a clip turn its key on and the others off", () => {
  const v1 = video();
  const { doc, keys: [a, b] } = page([stage(v1)], [stage()]);
  mountSoundKeys(doc);
  b.click();
  v1.muted = false; v1.fire("volumechange");
  assert.deepEqual([a, b].map(on), [true, false]);
  v1.muted = true; v1.fire("volumechange");
  assert.equal(on(a), false);
});

test("a Chimes tone, itself a click, quiets every other preview but its own", () => {
  const chimes = stage();
  const { doc, keys: [a, b] } = page([stage()], [chimes]);
  mountSoundKeys(doc);
  a.click();
  doc.fire("preview-sound-solo", { detail: chimes });
  assert.equal(on(a), false);
  b.click();
  doc.fire("preview-sound-solo", { detail: chimes });
  assert.equal(on(b), true, "its own key stays");
});

test("under reduced motion, keys on previews that only play with motion are hidden", () => {
  const v1 = video();
  const { doc, keys: [demo, clip] } = page([stage(), { "data-motion": "" }], [stage(v1)]);
  mountSoundKeys(doc, { reduce: true });
  assert.equal(demo.hidden, true);
  assert.equal(clip.hidden, false, "a clip with the browser's controls keeps its key");
  assert.equal(v1.muted, true);
});
