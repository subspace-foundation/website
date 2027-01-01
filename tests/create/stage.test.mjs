// The live stage's meters, overrun window and browser checks (no DOM, no client).
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";

import { meterRows, OverrunWindow, healthText, detect, missingText, EVENTS, SCENES, soundRow, SOUND_VOICES,
  musicMax, MUSIC_PER_SECOND,
  TIMED, GAP, clampTimed, timedKills, stepTimes, tryPlan, createLiveStage, createPlanRunner, reloadedText, wireTimed,
  createStageEvents, stageShower, createScenePicker, SCENE_KEY } from "../../static/create/stage.js";
import { page } from "./dom.mjs";
import { trySteps } from "../../static/create/rules.js";

// A live stage's run() sets the client's two report hooks on globalThis; none is left behind.
const HOOKS = ["ossPreviewStats", "ossPreviewLook"].filter((k) => !(k in globalThis));
afterEach(() => { for (const k of HOOKS) delete globalThis[k]; });

test("the sound meter counts the last second's sounds, and names the last one where the client says", () => {
  assert.equal(soundRow({ draws: 3 }), null, "a client that doesn't count sounds: no meter");
  assert.deepEqual(soundRow({ sounds: 0 }), { key: "sounds", text: "Sounds 0 in the last second", level: "ok" });
  assert.deepEqual(soundRow({ sounds: 2, music: 1, last_sound: "sounds/chime.wav" }),
    { key: "sounds", text: "Sounds 2 in the last second, music starts and stops 1, last sounds/chime.wav", level: "ok" });
  assert.equal(soundRow({ sounds: SOUND_VOICES - 1 }).level, "ok");
  assert.equal(soundRow({ sounds: SOUND_VOICES }).level, "warn", "16 at once is the most a pack plays");
  assert.equal(soundRow({ sounds: 1, music: 2 }).level, "ok");
  assert.equal(soundRow({ sounds: 1, last_sound: null }).text, "Sounds 1 in the last second");
});

test("the music meter judges a report by the per-second cap for the seconds it can touch", () => {
  // A report of about a second can take in the end of one of the client's seconds and the start
  // of the next: a pack within 2 a second shows up to 4 there, and isn't over.
  assert.equal(musicMax(1), 3 * MUSIC_PER_SECOND);
  assert.equal(musicMax(1.02), 3 * MUSIC_PER_SECOND, "a report a little over a second");
  assert.equal(musicMax(0.9), 3 * MUSIC_PER_SECOND, "the page's timing a little short of the client's");
  assert.equal(musicMax(2.1), 4 * MUSIC_PER_SECOND, "a late report, after a stall");
  assert.equal(musicMax(undefined), musicMax(1), "unknown: a second");
  assert.equal(musicMax(-3), musicMax(1));
  for (const music of [3, 4]) {
    assert.equal(soundRow({ sounds: 0, music }, 1.01).level, "ok",
      `${music} in a report that straddles two seconds is within 2 a second`);
  }
  // A pack changing music twice every second never reads as over, however the reports fall.
  for (let offset = 0; offset < 1; offset += 0.05) {
    const changes = [0.1, 0.6, 1.1, 1.6, 2.1, 2.6, 3.1, 3.6];
    for (let start = offset; start + 1.01 <= 4; start += 1.01) {
      const n = changes.filter((t) => t >= start && t < start + 1.01).length;
      assert.equal(soundRow({ sounds: 0, music: n }, 1.01).level, "ok", `${n} from ${start.toFixed(2)}`);
    }
  }
  // A burst at the limit: 2 in each of three of the client's seconds, in one 1.01 s report.
  const burst = [0.998, 0.999, 1.1, 1.2, 2.001, 2.002];
  for (const sec of [0, 1, 2]) {
    assert.ok(burst.filter((t) => Math.floor(t) === sec).length <= MUSIC_PER_SECOND, `within 2 in second ${sec}`);
  }
  const inBurst = burst.filter((t) => t >= 0.998 && t < 0.998 + 1.01).length;
  assert.equal(inBurst, 6);
  assert.equal(soundRow({ sounds: 0, music: inBurst }, 1.01).level, "ok", "6 at the limit is not over");
  assert.equal(soundRow({ sounds: 0, music: musicMax(1) + 1 }, 1).level, "over", "more than a capped client reports");
});

test("timed kills: I kill ×N, every T s, held to 2-10 kills and 0.2-5 seconds", () => {
  assert.deepEqual(clampTimed(), { n: TIMED.n.value, every: TIMED.every.value });
  assert.deepEqual(clampTimed({ n: 1, every: 0.1 }), { n: 2, every: 0.2 });
  assert.deepEqual(clampTimed({ n: 11, every: 6 }), { n: 10, every: 5 });
  assert.deepEqual(clampTimed({ n: "4.6", every: "0.34" }), { n: 5, every: 0.3 }, "as typed, rounded");
  assert.deepEqual(clampTimed({ n: "", every: "x" }), { n: 3, every: 1 }, "an empty or bad field is its default");
  const t = timedKills({ n: 4, every: 0.5 });
  assert.deepEqual(t, { steps: Array(4).fill(["kill.mine", ""]), every: 0.5 });
  assert.deepEqual(stepTimes(t), [0, 500, 1000, 1500]);
  assert.deepEqual(stepTimes({ steps: [["death", ""], ["death", ""]] }), [0, GAP * 1000]);
});

test("Try it: a counter rule uses the timed kills; a chain spreads over its seconds", () => {
  const timed = { n: 4, every: 2 };
  // Only while a counter is in range: the moment, N times, T s apart.
  const counter = { when: "kill.mine", cond: { counter: "kills", above: 2 } };
  assert.deepEqual(tryPlan(counter, trySteps(counter), timed), { steps: Array(4).fill(["kill.mine", ""]), every: 2, timed: true });
  const below = { when: "goal", cond: { counter: "left", below: 1 } };
  assert.equal(tryPlan(below, trySteps(below), { n: 30 }).steps.length, 10, "N held to its range");
  // A streak rule's whole streak is the one moment repeated.
  const streak = { when: "streak", cond: { streak_at_least: 2, counter: "c", above: 0 } };
  assert.equal(tryPlan(streak, trySteps(streak), timed).steps.length, 8);
  // A counter that's only running or stopped: one try is enough.
  const running = { when: "kill.mine", cond: { counter: "t", running: true } };
  assert.deepEqual(tryPlan(running, trySteps(running), timed), { steps: [["kill.mine", ""]], every: GAP, timed: false });
  assert.equal(tryPlan({ when: "key.F2" }, trySteps({ when: "key.F2" }), timed), null);
});

// The longest chain a plan makes of `moment`, counted as designer/runtime.lua counts one: the next
// moment continues it only when it comes at most `within` seconds after the last.
function longestChain(plan, within, moment = "kill.mine") {
  const times = stepTimes(plan);
  let best = 0, n = 0, last = null;
  plan.steps.forEach(([kind], i) => {
    if (kind !== moment) return;
    n = last !== null && (times[i] - last) / 1000 <= within ? n + 1 : 1;
    last = times[i];
    best = Math.max(best, n);
  });
  return best;
}

test("Try it: a chain uses the timed kills too, N at least what the chain needs, T no more than the chain holds", () => {
  // T within the chain's seconds: N and T as set.
  const chain = { when: "kill.mine", within: 3, cond: { chain_is: 4 } };
  assert.deepEqual(tryPlan(chain, trySteps(chain), { n: 6, every: 2 }), { steps: Array(6).fill(["kill.mine", ""]), every: 2, timed: true });
  // N below what the chain needs: as many as it needs.
  assert.equal(tryPlan(chain, trySteps(chain), { n: 2, every: 1 }).steps.length, 4);
  // T past the chain's seconds: no more than 80 % of them, so every gap holds the chain.
  for (const [within, every] of [[3, 4], [0.8, 1], [0.25, 5], [0.1, 0.2]]) {
    const r = { when: "kill.mine", within, cond: { chain_at_least: 3 } };
    const p = tryPlan(r, trySteps(r), { n: 3, every });
    assert.ok(p.every <= within * 0.8 + 1e-9 && p.every > 0, `${within} s: ${p.every}`);
    assert.ok(longestChain(p, within) >= 3, `the chain holds within ${within} s`);
  }
  // A death chain after a streak: trySteps' kills first (as many as it asks for), then the
  // deaths, the gaps holding.
  const deaths = { when: "death", within: 2, cond: { streak_at_least: 2, chain_is: 3 } };
  const d = tryPlan(deaths, trySteps(deaths), { n: 2, every: 5 });
  const kills = trySteps(deaths).filter(([k]) => k === "kill.mine").length;
  assert.deepEqual(d.steps.map(([k]) => k), [...Array(kills).fill("kill.mine"), "death", "death", "death"]);
  assert.ok(longestChain(d, 2, "death") >= 3);
});

test("Try it: a rule with a chain and a counter test is fired as a chain (blocker: T past within)", () => {
  // The default T (1 s) with 0.8 s, and T 4 s with 3 s: each would break the chain.
  for (const [within, timed] of [[0.8, {}], [3, { n: 5, every: 4 }]]) {
    const r = { when: "kill.mine", within, cond: { chain_at_least: 3, counter: "kills", above: 1 } };
    const p = tryPlan(r, trySteps(r), timed);
    assert.equal(p.timed, true);
    assert.ok(p.every <= within, `${within} s: every ${p.every}`);
    assert.ok(longestChain(p, within) >= Math.max(3, clampTimed(timed).n), `the whole plan is one chain within ${within} s`);
  }
});

/** setTimeout and clearTimeout on a clock that moves only when told to. */
function clock() {
  let now = 0, id = 0;
  const due = new Map();
  return {
    setTimeout: (fn, ms) => { due.set(++id, { at: now + ms, fn }); return id; },
    clearTimeout: (t) => { due.delete(t); },
    advance(ms) {
      now += ms;
      for (const [t, d] of [...due].sort((a, b) => a[1].at - b[1].at)) if (d.at <= now) { due.delete(t); d.fn(); }
    },
  };
}

test("plans run step by step; a new plan, or stop (opening a pack, going back), drops the rest of the last", () => {
  const c = clock();
  const fired = [];
  const runner = createPlanRunner((kind, arg) => fired.push(`${kind}${arg ? " " + arg : ""}`), c);
  runner.run(timedKills({ n: 4, every: 1 }));
  c.advance(1500);
  assert.deepEqual(fired, ["kill.mine", "kill.mine"]);
  assert.equal(runner.pending, 4);
  runner.run({ steps: [["death", ""], ["goal", "0"]], every: 0.5 });
  c.advance(5000);
  assert.deepEqual(fired, ["kill.mine", "kill.mine", "death", "goal 0"], "the last two kills never came");
  runner.run(timedKills({ n: 3, every: 2 }));
  c.advance(100);
  runner.stop();
  assert.equal(runner.pending, 0);
  c.advance(10000);
  assert.equal(fired.length, 5, "after stop, nothing more");
});

test("the timed controls start at their ranges, pull a typed value back into them, and fire what they say", async () => {
  const { el } = page([]);
  const n = el("input", { type: "number" }), every = el("input", { type: "number" }), go = el("button", {});
  const plans = [];
  const read = wireTimed({ n, every, go }, (p) => plans.push(p));
  assert.deepEqual([n.min, n.max, n.step, n.value], ["2", "10", "1", "3"]);
  assert.deepEqual([every.min, every.max, every.step, every.value], ["0.2", "5", "0.1", "1"]);
  n.value = "40";
  await n.fire("change");
  every.value = "0.01";
  await every.fire("change");
  assert.deepEqual([n.value, every.value], ["10", "0.2"], "held to the range as soon as it's changed");
  every.value = "0.46";
  await every.fire("change");
  assert.equal(every.value, "0.5");
  await go.fire("click");
  assert.deepEqual(plans, [{ steps: Array(10).fill(["kill.mine", ""]), every: 0.5 }]);
  assert.deepEqual(read(), { n: 10, every: 0.5 });
});

/** The editor page's stage events on a plan runner with a fake clock and a reload line. */
function stagePage() {
  const c = clock();
  const fired = [];
  const runner = createPlanRunner((kind) => fired.push(kind), c);
  const { el } = page([]);
  const reloadLine = el("p", {});
  const events = createStageEvents({ runner, reloadLine, now: () => "10:02:03" });
  return { c, fired, runner, reloadLine, events };
}

test("opening a pack stops the last pack's plan and clears its reload line", () => {
  const t = stagePage();
  t.runner.run(timedKills({ n: 5, every: 1 }));
  t.c.advance(1500);
  t.events.reloaded("quiet");
  assert.equal(t.reloadLine.textContent, "Reloaded at 10:02:03.");
  t.events.opened();
  t.c.advance(10000);
  assert.deepEqual(t.fired, ["kill.mine", "kill.mine"], "no kill of the last pack's plan after the open");
  assert.equal(t.runner.pending, 0);
  assert.equal(t.reloadLine.textContent, "", "the last pack's reload is not this one's");
});

test("Back stops a running plan and leaves the reload line", () => {
  const t = stagePage();
  t.events.reloaded("reloaded");
  t.runner.run(timedKills({ n: 3, every: 2 }));
  t.c.advance(100);
  t.events.back();
  t.c.advance(10000);
  assert.deepEqual(t.fired, ["kill.mine"]);
  assert.equal(t.reloadLine.textContent, reloadedText("reloaded", "10:02:03"));
});

test("the reload line shows in Live only, and says when and how the pack reloaded", () => {
  const t = stagePage();
  t.events.mode("sketch");
  assert.equal(t.reloadLine.hidden, true);
  t.events.mode("live");
  assert.equal(t.reloadLine.hidden, false);
  t.events.reloaded("reloaded");
  assert.equal(t.reloadLine.textContent, "Reloaded at 10:02:03. This build of the client also says so in its chat for a few seconds.");
  t.events.mode("sketch");
  assert.equal(t.reloadLine.hidden, true, "hidden in Sketch, text kept for Live");
  assert.match(t.reloadLine.textContent, /^Reloaded at/);
});

test("the line under the stage after a reload says whether the chat says it too", () => {
  assert.equal(reloadedText("quiet", "10:02:03"), "Reloaded at 10:02:03.");
  assert.equal(reloadedText("reloaded", "10:02:03"), "Reloaded at 10:02:03. This build of the client also says so in its chat for a few seconds.");
});

test("the live stage's frame is the client canvas's pixels as a PNG, or none before the client runs", async () => {
  const saved = { document: globalThis.document, HTMLCanvasElement: globalThis.HTMLCanvasElement, MutationObserver: globalThis.MutationObserver };
  const had = new Set(Object.keys(saved).filter((k) => k in globalThis));
  const drawn = [];
  const src = { blank: false };
  const made = (w, h) => ({ width: w, height: h });
  const fake = {
    body: { children: [] },
    createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({
        drawImage: (src, x, y) => drawn.push([src, x, y]),
        // What was drawn: the canvas's own pixels, or a cleared buffer (all zero, alpha too).
        getImageData: () => ({ data: src.blank ? new Uint8ClampedArray(8) : Uint8ClampedArray.from([0, 0, 0, 255, 0, 9, 0, 255]) }),
      }),
      toBlob(cb, type) { cb(type === "image/png" ? { arrayBuffer: async () => new Uint8Array([137, 80, this.width / 10]).buffer } : null); },
    }),
  };
  Object.assign(globalThis, { document: fake, HTMLCanvasElement: class {}, MutationObserver: class { observe() {} disconnect() {} } });
  try {
    let canvas = made(1280, 720);
    const host = { querySelector: (q) => (q === "canvas" ? canvas : null) };
    const s = createLiveStage({ host, game: { start_preview() {}, reload_pack() {} }, info: {} });
    assert.equal(await s.frame(), null, "not started: the canvas may be another run's");
    await s.run("v1");
    assert.deepEqual([...(await s.frame())], [137, 80, 128]);
    assert.deepEqual(drawn, [[canvas, 0, 0]]);
    src.blank = true;
    assert.equal(await s.frame(), null, "a cleared buffer, all black, is no frame");
    // Cleared for two frames, then drawn: the third frame's copy is taken.
    let reads = 0;
    Object.defineProperty(src, "blank", { get: () => ++reads <= 2, configurable: true });
    assert.deepEqual([...(await s.frame())], [137, 80, 128]);
    assert.equal(reads, 3);
    assert.equal(await s.frame({ tries: 0 }), null, "no frames to try");
    Object.defineProperty(src, "blank", { value: false, writable: true, configurable: true });
    canvas = made(0, 0);
    assert.equal(await s.frame(), null, "an empty canvas has no frame");
    canvas = null;
    assert.equal(await s.frame(), null);
  } finally {
    Object.assign(globalThis, saved);
    for (const k of Object.keys(saved)) if (!had.has(k)) delete globalThis[k];
  }
});

test("the client's canvas is moved to the stage, and the page scrolled back to where it was when it started", async () => {
  // The game appends its canvas to the body and focuses it, which scrolls the page to the body's
  // end (issue #608); the page puts the scroll back as it adopts the canvas.
  const keys = ["document", "HTMLCanvasElement", "MutationObserver", "scrollX", "scrollY", "scrollTo"];
  const saved = Object.fromEntries(keys.map((k) => [k, globalThis[k]]));
  const had = new Set(keys.filter((k) => k in globalThis));
  class Canvas { constructor() { this.dataset = {}; this.classList = { add: (c) => { this.cls = c; } }; } setAttribute(k, v) { this[k] = v; } }
  const body = { children: [] };
  const scrolls = [];
  let observer = null;
  Object.assign(globalThis, {
    document: { body, activeElement: null }, HTMLCanvasElement: Canvas, scrollX: 30, scrollY: 120,
    scrollTo: (x, y) => { scrolls.push([x, y]); globalThis.scrollX = x; globalThis.scrollY = y; },
    MutationObserver: class { constructor(cb) { this.cb = cb; observer = this; } observe() {} disconnect() { observer = null; } },
  });
  try {
    const host = { kids: [], append(c) { this.kids.push(c); } };
    const game = {
      start_preview() {
        const c = new Canvas();
        body.children.push(c);
        document.activeElement = c;
        Object.assign(globalThis, { scrollX: 0, scrollY: 2038 }); // its focus() scrolled the page to the end of the body
      },
      reload_pack() {},
    };
    const s = createLiveStage({ host, game, info: {} });
    assert.equal(await s.run("v1"), "started");
    observer.cb([]);
    assert.equal(host.kids.length, 1, "on the stage");
    assert.equal(host.kids[0].cls, "c2-client");
    assert.deepEqual(scrolls, [[30, 120]], "back where the page was");
    assert.equal(globalThis.scrollY, 120);
    assert.equal(observer, null, "and done watching");
    // A canvas taken at once (no scroll since the start) leaves the page alone.
    scrolls.length = 0;
    const quiet = createLiveStage({ host, game: { start_preview() {}, reload_pack() {} }, info: {} });
    const early = new Canvas();
    body.children.push(early);
    document.activeElement = early; // focused, but the page hasn't moved
    await quiet.run("v1");
    assert.equal(host.kids.length, 2);
    assert.deepEqual(scrolls, [], "nothing to put back");
    // A scroll of the author's own while the canvas comes, the focus not on it, stays.
    const mine = createLiveStage({ host, game: { start_preview() { body.children.push(new Canvas()); globalThis.scrollY = 500; }, reload_pack() {} }, info: {} });
    document.activeElement = null;
    await mine.run("v1");
    observer.cb([]);
    assert.equal(host.kids.length, 3, "still moved to the stage");
    assert.deepEqual(scrolls, [], "not the canvas's focus: left as it is");
    // A start that throws after the canvas came and took the focus still puts the page back.
    const broken = createLiveStage({ host, game: {
      start_preview() { const c = new Canvas(); body.children.push(c); document.activeElement = c; globalThis.scrollY = 1900; throw new Error("no GPU"); },
      reload_pack() {} }, info: {} });
    await assert.rejects(broken.run("v1"), /no GPU/);
    observer.cb([]);
    assert.equal(host.kids.length, 4);
    assert.deepEqual(scrolls, [[30, 500]]);
  } finally {
    Object.assign(globalThis, saved);
    for (const k of keys) if (!had.has(k)) delete globalThis[k];
  }
});

test("a frame copy that throws rejects, so whoever waits on it hears, not waits for good", async () => {
  const saved = { document: globalThis.document, HTMLCanvasElement: globalThis.HTMLCanvasElement, MutationObserver: globalThis.MutationObserver };
  const had = new Set(Object.keys(saved).filter((k) => k in globalThis));
  const fake = {
    body: { children: [] },
    createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage() {}, getImageData: () => { throw new RangeError("IndexSizeError"); } }) }),
  };
  Object.assign(globalThis, { document: fake, HTMLCanvasElement: class {}, MutationObserver: class { observe() {} disconnect() {} } });
  try {
    const host = { querySelector: (q) => (q === "canvas" ? { width: 8, height: 8 } : null) };
    const s = createLiveStage({ host, game: { start_preview() {}, reload_pack() {} }, info: {} });
    await s.run("v1");
    await assert.rejects(s.frame(), /IndexSizeError/);
  } finally {
    Object.assign(globalThis, saved);
    for (const k of Object.keys(saved)) if (!had.has(k)) delete globalThis[k];
  }
});

test("the stage is shown over the page while its frame is taken, and put back after, once at a time", async () => {
  // Just enough of the DOM: nodes with a parent and children in order.
  const node = (name) => ({
    name, parentNode: null, kids: [],
    get nextSibling() { const k = this.parentNode?.kids; return k ? k[k.indexOf(this) + 1] ?? null : null; },
    insertBefore(n, ref) { n.parentNode?.kids.splice(n.parentNode.kids.indexOf(n), 1); this.kids.splice(ref ? this.kids.indexOf(ref) : this.kids.length, 0, n); n.parentNode = this; },
    append(n) { this.insertBefore(n, null); },
    prepend(n) { this.insertBefore(n, this.kids[0] ?? null); },
    remove() { this.parentNode?.kids.splice(this.parentNode.kids.indexOf(this), 1); this.parentNode = null; },
  });
  const saved = globalThis.document, had = "document" in globalThis;
  try {
    const body = node("body"), home = node("designer"), host = node("e-live"), after = node("meters");
    globalThis.document = { body };
    body.append(home); home.append(host); home.append(after);
    const made = [];
    const show = stageShower(() => { const o = node(`shot${made.length}`); o.append(node("note")); made.push(o); return o; });
    let release;
    const first = show(host, () => { assert.equal(host.parentNode, made[0], "shown in the overlay"); assert.equal(made[0].kids[0], host, "before the note"); assert.equal(made[0].parentNode, body); return new Promise((r) => { release = r; }); });
    await Promise.resolve();
    const second = show(host, async () => "a second frame");
    assert.equal(second, first, "a call while one runs shares it");
    release("frame");
    assert.equal(await first, "frame");
    assert.equal(made.length, 1);
    assert.deepEqual(home.kids.map((k) => k.name), ["e-live", "meters"], "back where it was");
    assert.deepEqual(body.kids.map((k) => k.name), ["designer"], "the overlay is gone");
    await assert.rejects(show(host, () => { throw new Error("no frame"); }), /no frame/);
    assert.deepEqual(home.kids.map((k) => k.name), ["e-live", "meters"], "put back when taking fails");
    assert.deepEqual(body.kids.map((k) => k.name), ["designer"]);
    assert.equal(await show(host, async () => "again"), "again", "a failed one doesn't block the next");
  } finally {
    globalThis.document = saved;
    if (!had) delete globalThis.document;
  }
});

test("the stage reloads quietly where the client can, and says how it reloaded", async () => {
  const saved = { document: globalThis.document, HTMLCanvasElement: globalThis.HTMLCanvasElement, MutationObserver: globalThis.MutationObserver };
  const had = new Set(Object.keys(saved).filter((k) => k in globalThis));
  Object.assign(globalThis, { document: { body: { children: [] } }, HTMLCanvasElement: class {}, MutationObserver: class { observe() {} disconnect() {} } });
  try {
    const calls = [];
    const old = { start_preview: (b) => calls.push(["start", b]), reload_pack: (b) => calls.push(["reload", b]) };
    const a = createLiveStage({ host: {}, game: old, info: {} });
    assert.equal(await a.run("v1"), "started");
    assert.equal(await a.run("v2"), "reloaded", "a client without quiet reloads");
    const quiet = { ...old, reload_pack_quiet: (b) => calls.push(["quiet", b]) };
    const b = createLiveStage({ host: {}, game: quiet, info: {} });
    await b.run("v1");
    assert.equal(await b.run("v2"), "quiet");
    assert.deepEqual(calls, [["start", "v1"], ["reload", "v2"], ["start", "v1"], ["quiet", "v2"]]);
  } finally {
    Object.assign(globalThis, saved);
    for (const k of Object.keys(saved)) if (!had.has(k)) delete globalThis[k];
  }
});

test("look values go to the running client as JSON, and its report of dropped keys comes back parsed", async () => {
  const saved = { document: globalThis.document, HTMLCanvasElement: globalThis.HTMLCanvasElement, MutationObserver: globalThis.MutationObserver, ossPreviewLook: globalThis.ossPreviewLook };
  const had = new Set(Object.keys(saved).filter((k) => k in globalThis));
  Object.assign(globalThis, { document: { body: { children: [] } }, HTMLCanvasElement: class {}, MutationObserver: class { observe() {} disconnect() {} } });
  try {
    const calls = [];
    const reports = [];
    const game = { start_preview() {}, reload_pack() {}, set_look: (json) => calls.push(json) };
    const s = createLiveStage({ host: {}, game, info: {}, onLook: (r) => reports.push(r) });
    assert.equal(s.setLook({ count: "6" }), null, "not running yet: nothing is sent");
    assert.deepEqual(calls, []);
    await s.run("v1");
    assert.equal(s.setLook({ count: "6", where: "br,-16,8" }), "sent");
    assert.equal(s.setLook({}), "sent");
    assert.deepEqual(calls, ['{"count":"6","where":"br,-16,8"}', "{}"]);
    globalThis.ossPreviewLook('[{"pack_id":"me","dropped":["count"]}]');
    globalThis.ossPreviewLook("not json");
    assert.deepEqual(reports, [[{ pack_id: "me", dropped: ["count"] }]], "a bad report is skipped");
    const old = createLiveStage({ host: {}, game: { start_preview() {}, reload_pack() {} }, info: {} });
    await old.run("v1");
    assert.equal(old.setLook({ count: "6" }), "unsupported", "a build before set_look");
    const throws = createLiveStage({ host: {}, game: { start_preview() {}, reload_pack() {}, set_look() { throw new Error("not an object"); } }, info: {} });
    await throws.run("v1");
    assert.equal(throws.setLook({ count: "6" }), "refused", "a throw is said, not passed on");
    // try_skin, the same way: the JSON the client gets, and what each build says.
    const skins = [];
    const skinGame = { start_preview() {}, reload_pack() {}, try_skin: (json) => skins.push(json) };
    const k = createLiveStage({ host: {}, game: skinGame, info: {} });
    assert.equal(k.has("try_skin"), true);
    assert.equal(k.has("set_look"), false);
    assert.equal(k.trySkin({ me: { ship: 1, sheet: 3 } }), null, "not running yet: nothing is sent");
    await k.run("v1", "pair");
    assert.equal(k.trySkin({ me: { ship: 1, sheet: 3 }, other: { ship: 5, sheet: 7 } }), "sent");
    assert.equal(k.trySkin({}), "sent");
    assert.deepEqual(skins, ['{"me":{"ship":1,"sheet":3},"other":{"ship":5,"sheet":7}}', "{}"]);
    assert.equal(old.has("try_skin"), false);
    assert.equal(old.trySkin({}), "unsupported", "a build before try_skin");
    const badSkin = createLiveStage({ host: {}, game: { start_preview() {}, reload_pack() {}, try_skin() { throw new Error("no ship"); } }, info: {} });
    await badSkin.run("v1");
    assert.equal(badSkin.trySkin({ me: { ship: 9, sheet: 1 } }), "refused", "a throw is said, not passed on");
  } finally {
    Object.assign(globalThis, saved);
    for (const k of Object.keys(saved)) if (!had.has(k)) delete globalThis[k];
  }
});

test("meters warn at 70 % of a cap and go red near it", () => {
  const rows = meterRows({ draws: 212, keyed: 190, particles: 470, area: 0.8 });
  assert.deepEqual(rows.map((r) => r.text), ["Draw calls 212 / 1000", "Keyed 190 / 256", "Particles 470 / 512", "Area 0.80 / 4 × screen"]);
  assert.deepEqual(rows.map((r) => r.level), ["ok", "warn", "over", "ok"]);
  assert.equal(meterRows({}).every((r) => r.level === "ok"), true);
});

test("overruns are counted over the last minute, as the sandbox counts them", () => {
  const w = new OverrunWindow();
  assert.equal(w.add(0, 0), 0);
  assert.equal(w.add(1, 1), 1);
  assert.equal(w.add(3, 30), 3);
  assert.equal(w.add(3, 61.5), 2); // the first is past the minute
  assert.equal(w.add(3, 91), 0);
  assert.equal(w.add(0, 92), 0); // a reload starts the count again
  assert.equal(w.add(1, 93), 1);
});

test("health says in words what's wrong before the client stops the pack", () => {
  assert.deepEqual(healthText({ errors: 0 }, 0), { level: "ok", text: "No script errors" });
  assert.match(healthText({ errors: 2 }, 0).text, /2 script errors so far/);
  const one = healthText({}, 1);
  assert.equal(one.level, "warn");
  assert.match(one.text, /A third within 60 seconds stops the pack/);
  assert.equal(healthText({}, 2).level, "over");
  const stopped = healthText({ disabled: "3 overruns in 60 seconds" }, 3);
  assert.equal(stopped.level, "over");
  assert.match(stopped.text, /stopped this pack: 3 overruns/);
});

test("support: what's missing is said in a sentence", () => {
  assert.equal(missingText({ wasm: true, exceptions: true, gpu: true }), null);
  assert.match(missingText({ wasm: true, exceptions: false, gpu: true }), /exception handling/);
  assert.match(missingText({ wasm: true, exceptions: true, gpu: false }), /WebGPU or WebGL2/);
  assert.match(missingText({ wasm: false, exceptions: false, gpu: false }), /no WebAssembly, and no WebGPU/);
  // node has WebAssembly but no GPU; the exnref probe is a valid module only where exnref is supported
  const here = detect(globalThis);
  assert.equal(here.wasm, true);
  assert.equal(here.gpu, false);
  assert.equal(typeof here.exceptions, "boolean");
  assert.deepEqual(detect({}), { wasm: false, exceptions: false, gpu: false });
  assert.equal(detect({ WebAssembly: { validate: () => true }, navigator: { gpu: {} } }).gpu, true);
});

test("the event keys use only the client's preview events", () => {
  const kinds = new Set(["kill", "kill.mine", "death", "goal", "flag_victory", "arena"]);
  for (const e of EVENTS) for (const [k] of e.fire) assert.ok(kinds.has(k), k);
  assert.deepEqual(EVENTS.find((e) => e.id === "streak").fire.length, 3);
  assert.deepEqual(SCENES.map((s) => s.id), ["pair", "solo"], "the client's scenes, pair first so the stage starts in it");
});

// The Scene select (createScenePicker), on the DOM stand-in, with a stand-in storage.
function memory(initial = {}, { broken = false } = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k) => { if (broken) throw new Error("blocked"); return m.has(k) ? m.get(k) : null; },
    setItem: (k, v) => { if (broken) throw new Error("blocked"); m.set(k, String(v)); },
    map: m,
  };
}

test("the Scene select: Pair first, a choice kept in this browser, and after the client starts a new one waits for a reload", async () => {
  const { $, el } = page(["e-scenes", "e-scene-note"]);
  const storage = memory();
  const s = createScenePicker({ select: $("e-scenes"), note: $("e-scene-note"), el, storage });
  assert.deepEqual($("e-scenes").children.map((o) => o.value), ["pair", "solo"]);
  assert.equal(s.chosen(), "pair", "the first scene by default");
  $("e-scenes").value = "solo";
  await $("e-scenes").fire("change");
  assert.equal(s.chosen(), "solo", "before it starts, the choice is what the client starts in");
  assert.equal(storage.map.get(SCENE_KEY), "solo", "kept in this browser");
  assert.equal($("e-scene-note").textContent, "", "nothing to say before the client starts");
  s.started("solo", true);
  assert.equal(s.running, "solo");
  assert.equal($("e-scenes").disabled, false, "a choice can still be made");
  $("e-scenes").value = "pair";
  await $("e-scenes").fire("change");
  assert.equal($("e-scene-note").textContent, "The client runs Solo: Pair starts when you reload the page.");
  assert.equal(storage.map.get(SCENE_KEY), "pair");
  $("e-scenes").value = "solo";
  await $("e-scenes").fire("change");
  assert.equal($("e-scene-note").textContent, "", "back to what runs: nothing to say");
  // The next visit starts in the kept choice; one it doesn't know is the default.
  const again = page(["e-scenes", "e-scene-note"]);
  assert.equal(createScenePicker({ select: again.$("e-scenes"), note: again.$("e-scene-note"), el: again.el, storage }).chosen(), "solo");
  const odd = page(["e-scenes", "e-scene-note"]);
  assert.equal(createScenePicker({ select: odd.$("e-scenes"), note: odd.$("e-scene-note"), el: odd.el, storage: memory({ [SCENE_KEY]: "arena" }) }).chosen(), "pair");
  const blocked = page(["e-scenes", "e-scene-note"]);
  const b = createScenePicker({ select: blocked.$("e-scenes"), note: blocked.$("e-scene-note"), el: blocked.el, storage: memory({}, { broken: true }) });
  blocked.$("e-scenes").value = "solo";
  await blocked.$("e-scenes").fire("change");
  assert.equal(b.chosen(), "solo", "storage blocked: the choice lasts for the visit");
});

test("the Scene select on a client without try_skin: no Pair to choose, the select off, and the note says why", () => {
  const { $, el } = page(["e-scenes", "e-scene-note"]);
  const storage = memory({ [SCENE_KEY]: "pair" });
  const s = createScenePicker({ select: $("e-scenes"), note: $("e-scene-note"), el, storage });
  const scene = "solo"; // sceneFor("pair", false)
  s.started(scene, false);
  assert.deepEqual($("e-scenes").children.map((o) => o.value), ["solo"], "Pair is gone");
  assert.equal($("e-scenes").value, "solo");
  assert.equal($("e-scenes").disabled, true);
  assert.match($("e-scene-note").textContent, /has no Pair scene \(it has no try_skin\), so the stage runs Solo/);
  assert.equal(storage.map.get(SCENE_KEY), "pair", "the author's choice is kept for a client that has it");
});
