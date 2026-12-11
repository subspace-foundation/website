// The live stage's meters, overrun window and browser checks (no DOM, no client).
import { test } from "node:test";
import assert from "node:assert/strict";

import { meterRows, OverrunWindow, healthText, detect, missingText, EVENTS, SCENES } from "../../static/create/stage.js";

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
