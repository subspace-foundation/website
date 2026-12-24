// The live stage's meters, overrun window and browser checks (no DOM, no client).
import { test } from "node:test";
import assert from "node:assert/strict";

import { meterRows, OverrunWindow, healthText, detect, missingText, EVENTS, SCENES, soundRow, SOUND_VOICES,
  TIMED, GAP, clampTimed, timedKills, stepTimes, tryPlan, createLiveStage } from "../../static/create/stage.js";
import { trySteps } from "../../static/create/rules.js";

test("the sound meter counts the last second's sounds, and names the last one where the client says", () => {
  assert.equal(soundRow({ draws: 3 }), null, "a client that doesn't count sounds: no meter");
  assert.deepEqual(soundRow({ sounds: 0 }), { key: "sounds", text: "Sounds 0 in the last second", level: "ok" });
  assert.deepEqual(soundRow({ sounds: 2, music: 1, last_sound: "sounds/chime.wav" }),
    { key: "sounds", text: "Sounds 2 in the last second, music changes 1, last sounds/chime.wav", level: "ok" });
  assert.equal(soundRow({ sounds: SOUND_VOICES - 1 }).level, "ok");
  assert.equal(soundRow({ sounds: SOUND_VOICES }).level, "warn", "16 at once is the most a pack plays");
  assert.equal(soundRow({ sounds: 1, music: 2 }).level, "ok");
  assert.equal(soundRow({ sounds: 1, music: 3 }).level, "over", "music changes at most twice a second");
  assert.equal(soundRow({ sounds: 1, last_sound: null }).text, "Sounds 1 in the last second");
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
  // A chain: 4 kills within 3 s, spread over 80 % of it (0.8 s apart), not a burst.
  const chain = { when: "kill.mine", within: 3, cond: { chain_is: 4 } };
  const p = tryPlan(chain, trySteps(chain), timed);
  assert.deepEqual([p.steps.length, p.every, p.timed], [4, 0.8, false]);
  assert.ok(stepTimes(p).at(-1) < 3000, "all within the chain's seconds");
  assert.equal(tryPlan({ ...chain, within: 20 }, trySteps(chain), timed).every, 1, "at most a second apart");
  const tight = { when: "kill.mine", within: 1, cond: { chain_is: 10 } };
  const q = tryPlan(tight, trySteps(tight), timed);
  assert.ok(stepTimes(q).at(-1) < 1000 && q.every >= 0.05, `10 in a second: ${q.every}`);
  assert.equal(tryPlan({ when: "key.F2" }, trySteps({ when: "key.F2" }), timed), null);
});

test("the stage reloads quietly where the client can, and says how it reloaded", async () => {
  const saved = { document: globalThis.document, HTMLCanvasElement: globalThis.HTMLCanvasElement, MutationObserver: globalThis.MutationObserver };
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
  assert.deepEqual(SCENES.map((s) => s.id), ["solo"]);
});
