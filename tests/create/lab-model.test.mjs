import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STATUS, JOBS, JOB_MAX, MODEL_MAX, OUTLINE, modelFormat, modelProblem, base64, fromBase64, tweaks, renderJob,
  modelAvailable, STAGES, progress, failedWords, jobView, startWords, startRender, pollJob, shiplab,
  renderCredit, modelCredit, modelFile, keepRender,
} from "../../static/create/lab/mode-model.js";
import { mode } from "../../static/create/lab/modes.js";
import { openingMode, modeOnStatus, fromAddress } from "../../static/create/lab/page.js";

// website#295: the "From a 3D model" mode, against the site's Ship Lab routes (site-service
// docs/api.md, "Ship Lab") and the worker's render job (ship-lab README). The API is stubbed here,
// and the poller runs on fake timers.

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const b64 = (bytes) => Buffer.from(bytes).toString("base64");

/** A fetch that answers from `routes` ({ "GET /path": answer | (init) => answer }), and records calls. */
function stubFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method || "GET";
    calls.push({ url, method, init });
    const key = `${method} ${String(url).split("?")[0]}`;
    let a = routes[key];
    if (typeof a === "function") a = a(init, url);
    if (a === undefined) a = { status: 404, body: { error: { code: "not_found", message: "" } } };
    if (a === "network") throw new TypeError("network");
    const text = a.body === undefined ? "" : typeof a.body === "string" ? a.body : JSON.stringify(a.body);
    return new Response(text || null, { status: a.status ?? 200, headers: a.headers ?? {} });
  };
  return { fetchImpl, calls };
}

/** Timers the test runs by hand: tick() fires what is due, after letting pending answers settle. */
function fakeTimers() {
  let now = 0, next = 1;
  const due = new Map();
  return {
    setTimeout: (fn, ms) => { const id = next++; due.set(id, { at: now + ms, fn }); return id; },
    clearTimeout: (id) => { due.delete(id); },
    get pending() { return due.size; },
    async tick(ms) {
      await settle();
      now += ms;
      for (const [id, t] of [...due].sort((a, b) => a[1].at - b[1].at)) {
        if (t.at <= now && due.has(id)) { due.delete(id); t.fn(); await settle(); }
      }
    },
  };
}
const settle = () => new Promise((r) => setImmediate(r));

/** A job API whose answers come from a list, one per poll; the last repeats. */
function jobAnswers(list) {
  let i = 0;
  const asked = [];
  return { asked, fetchJob: async (id) => { asked.push(id); return list[Math.min(i++, list.length - 1)]; } };
}
const ok = (data) => ({ ok: true, status: 200, data, error: null, retryAfter: null });
const bad = (status, data = null) => ({ ok: false, status, data, error: { code: "x", message: "" }, retryAfter: null });

test("a model file the Ship Lab can render: .glb, .gltf, .obj, small enough to send", () => {
  assert.equal(modelFormat("Draco.GLB"), "glb");
  assert.equal(modelFormat("ship.gltf"), "gltf");
  assert.equal(modelFormat("ship.obj"), "obj");
  assert.equal(modelFormat("ship.stl"), null);
  assert.equal(modelFormat("glb"), null);
  assert.equal(modelProblem({ name: "ship.glb", size: 1024 }), null);
  assert.equal(modelProblem({ name: "ship.obj", size: MODEL_MAX }), null, "the limit itself is allowed");
  assert.match(modelProblem({ name: "ship.stl", size: 10 }), /renders \.glb, \.gltf and \.obj files, not ship\.stl/);
  assert.equal(modelProblem({ name: "ship.glb", size: 0 }), "That file is empty.");
  assert.match(modelProblem({ name: "ship.glb", size: MODEL_MAX + 1 }), /15 MB at most/);
  // The largest model, as base64 in the job with its other fields, fits the site's 20 MiB limit.
  const job = JSON.stringify({ ...renderJob(new Uint8Array(1), "x.glb", { outline: true }), model: "" });
  assert.ok(Math.ceil(MODEL_MAX / 3) * 4 + job.length < JOB_MAX);
});

test("the render job is the worker's: kind, format, the model as base64, the tweaks in range, a roll", () => {
  const bytes = Uint8Array.from({ length: 70000 }, (_, i) => i % 251); // more than one base64 piece
  const job = renderJob(bytes, "Fighter.GLB", { front: "12", tilt: 30, palette: "16", outline: false });
  assert.deepEqual(Object.keys(job).sort(), ["format", "front", "kind", "model", "palette", "roll", "tilt"]);
  assert.equal(job.kind, "render");
  assert.equal(job.format, "glb");
  assert.deepEqual(fromBase64(job.model), bytes);
  assert.equal(base64(bytes), Buffer.from(bytes).toString("base64"));
  assert.deepEqual([job.front, job.tilt, job.palette, job.roll], [12, 30, 16, true]);
  assert.equal(renderJob(bytes, "a.obj", { outline: true }).outline, OUTLINE);
  assert.match(OUTLINE, /^#[0-9a-f]{6}$/);
  assert.deepEqual(tweaks({ front: 55, tilt: -10, palette: 7, outline: 1 }), { front: 39, tilt: 0, palette: 0, outline: true }, "out of range comes back in");
  assert.deepEqual(tweaks({ front: "x", tilt: 90, palette: 64 }), { front: 0, tilt: 45, palette: 64, outline: false });
});

test("the mode shows only when the status says the site renders: a 404, an error or no answer keeps it hidden", async () => {
  assert.equal(modelAvailable(ok({ render: true, prompt: false, tripo: false })), true);
  assert.equal(modelAvailable(ok({ render: false, prompt: true })), false);
  assert.equal(modelAvailable(ok({ render: "true" })), false, "only a true counts");
  assert.equal(modelAvailable(ok(null)), false, "an empty body");
  assert.equal(modelAvailable(bad(404)), false);
  assert.equal(modelAvailable(bad(502)), false);
  assert.equal(modelAvailable(bad(0)), false);
  assert.equal(modelAvailable(undefined), false);
  // Through the client, on the real route.
  const on = stubFetch({ [`GET ${STATUS}`]: { body: { render: true, prompt: false, tripo: false } } });
  assert.equal(modelAvailable(await shiplab(on.fetchImpl).status()), true);
  assert.equal(on.calls[0].url, "/api/shiplab/status");
  for (const answer of [{ status: 404, body: "" }, { status: 502, body: { error: "worker_error" } }, "network", { status: 200, body: "" }, { status: 200, body: "<html>" }]) {
    const f = stubFetch({ [`GET ${STATUS}`]: answer });
    assert.equal(modelAvailable(await shiplab(f.fetchImpl).status()), false, JSON.stringify(answer));
  }
});

test("the Lab opens From a 3D model from the address only once the status says it can", () => {
  assert.equal(mode("model").needs, "render", "the mode waits for the site");
  assert.deepEqual(fromAddress("?mode=model"), { mode: "model" });
  assert.equal(openingMode(fromAddress("?mode=model")), "ship", "it opens on ship until the status answers");
  assert.equal(openingMode(fromAddress("?mode=set")), "set");
  assert.equal(openingMode(null), "ship");
  const asked = { mode: "model" };
  assert.equal(modeOnStatus({ asked, current: "ship", moved: false, available: true }), "model");
  assert.equal(modeOnStatus({ asked, current: "set", moved: true, available: true }), null, "the player picked a mode meanwhile");
  assert.equal(modeOnStatus({ asked, current: "ship", moved: false, available: false }), null, "a 404 keeps the Lab where it is");
  assert.equal(modeOnStatus({ asked: null, current: "ship", moved: false, available: true }), null);
  assert.equal(modeOnStatus({ asked: null, current: "model", moved: true, available: false }), "ship");
});

test("the client posts the job to /api/me/shiplab/jobs and polls /api/me/shiplab/jobs/{id}", async () => {
  const f = stubFetch({
    [`POST ${JOBS}`]: { status: 200, body: { ok: true, id: "j1" } },
    [`GET ${JOBS}/a%2Fb`]: { body: { id: "a/b", kind: "render", state: "running" } },
  });
  const lab = shiplab(f.fetchImpl);
  const r = await lab.start(renderJob(PNG, "s.glb"));
  assert.equal(r.data.id, "j1");
  assert.equal(f.calls[0].method, "POST");
  assert.equal(f.calls[0].init.headers["Content-Type"], "application/json");
  assert.equal(f.calls[0].init.credentials, "same-origin");
  assert.equal(JSON.parse(f.calls[0].init.body).kind, "render");
  assert.equal((await lab.job("a/b")).data.state, "running");
  assert.equal(f.calls[1].url, "/api/me/shiplab/jobs/a%2Fb");
});

test("the page's progress walks queued → rendering → sheet → roll; an unknown state shows nothing done", () => {
  assert.deepEqual(STAGES.map((s) => s.label), ["Queued", "Rendering", "Sheet", "Roll"]);
  const states = (job) => progress(job).map((s) => s.state);
  assert.deepEqual(states({ state: "queued" }), ["now", "todo", "todo", "todo"]);
  assert.deepEqual(states({ state: "running" }), ["done", "now", "todo", "todo"]);
  assert.deepEqual(states({ state: "done", result: { sheet: "x", roll: "y" } }), ["done", "done", "done", "done"]);
  assert.deepEqual(states({ state: "done", result: { sheet: "x" } }), ["done", "done", "done", "todo"], "no roll sheet");
  assert.deepEqual(states({ state: "failed" }), ["done", "failed", "todo", "todo"]);
  assert.deepEqual(states({ state: "paused" }), ["todo", "todo", "todo", "todo"]);
  assert.deepEqual(states(null), ["todo", "todo", "todo", "todo"]);
});

test("each answer to a poll means one thing: wait, done, failed, retry, gone or unknown", () => {
  assert.equal(jobView(ok({ state: "queued" })).kind, "wait");
  assert.equal(jobView(ok({ state: "running" })).kind, "wait");
  const done = jobView(ok({ state: "done", result: { sheet: b64(PNG), roll: b64(PNG) } }));
  assert.equal(done.kind, "done");
  assert.deepEqual(done.sheet, PNG);
  assert.deepEqual(done.roll, PNG);
  assert.equal(jobView(ok({ state: "done", result: { sheet: b64(PNG) } })).roll, null);
  assert.equal(jobView(ok({ state: "done", result: {} })).kind, "failed", "done without a sheet");
  assert.equal(jobView(ok({ state: "done", result: { sheet: "!!" } })).kind, "failed", "a sheet that isn't base64");
  const failed = jobView(ok({ state: "failed", message: "no mesh in the file" }));
  assert.deepEqual([failed.kind, failed.message], ["failed", "The render failed: no mesh in the file"]);
  assert.equal(failedWords({}), "The render failed. Try again, or try a smaller model.");
  for (const r of [bad(0), bad(500), bad(502), bad(429), ok(null), ok(""), ok({ id: "j" })]) assert.equal(jobView(r).kind, "retry", JSON.stringify(r));
  assert.match(jobView(ok(null)).message, /empty/);
  assert.equal(jobView(bad(404)).kind, "gone");
  assert.match(jobView(bad(401)).message, /signed out/);
  const odd = jobView(ok({ state: "paused" }));
  assert.equal(odd.kind, "unknown");
  assert.match(odd.message, /doesn't know/);
});

test("the poller reports progress until the render is done, then stops", async () => {
  const timers = fakeTimers(), seen = [];
  const api = jobAnswers([ok({ state: "queued" }), ok({ state: "running" }), ok({ state: "done", result: { sheet: b64(PNG) } })]);
  const p = pollJob({ id: "j1", fetchJob: api.fetchJob, onUpdate: (v) => seen.push(v.kind), timers, every: 1000 });
  await timers.tick(0);
  assert.deepEqual(seen, ["wait"]);
  await timers.tick(999);
  assert.deepEqual(seen, ["wait"], "not before its time");
  await timers.tick(1);
  await timers.tick(1000);
  assert.deepEqual(seen, ["wait", "wait", "done"]);
  assert.deepEqual(api.asked, ["j1", "j1", "j1"]);
  assert.equal(p.stopped, true);
  assert.equal(timers.pending, 0, "nothing more is asked");
});

test("the poller stops on a failed render, a lost job and a state it doesn't know", async () => {
  for (const [answer, kind] of [[ok({ state: "failed", message: "bad" }), "failed"], [bad(404), "gone"], [ok({ state: "paused" }), "unknown"]]) {
    const timers = fakeTimers(), seen = [];
    const api = jobAnswers([ok({ state: "running" }), answer]);
    const p = pollJob({ id: "j", fetchJob: api.fetchJob, onUpdate: (v) => seen.push(v.kind), timers, every: 10 });
    await timers.tick(10);
    await timers.tick(10);
    assert.deepEqual(seen, ["wait", kind]);
    assert.equal(p.stopped, true);
    assert.equal(timers.pending, 0);
    await timers.tick(1000);
    assert.equal(api.asked.length, 2);
  }
});

test("stop() ends polling: no further request, and an answer already on its way is dropped", async () => {
  const timers = fakeTimers(), seen = [];
  let answer;
  const asked = [];
  const fetchJob = (id) => { asked.push(id); return new Promise((r) => { answer = r; }); };
  const p = pollJob({ id: "j", fetchJob, onUpdate: (v) => seen.push(v.kind), timers, every: 10 });
  assert.equal(asked.length, 1);
  p.stop();
  answer(ok({ state: "done", result: { sheet: b64(PNG) } }));
  await timers.tick(100);
  assert.deepEqual(seen, [], "the late answer is stale");
  assert.equal(asked.length, 1);
  // Stopped between polls: the timer is cleared.
  const t2 = fakeTimers(), api = jobAnswers([ok({ state: "running" })]);
  const q = pollJob({ id: "k", fetchJob: api.fetchJob, onUpdate: () => {}, timers: t2, every: 10 });
  await t2.tick(0);
  assert.equal(t2.pending, 1);
  q.stop();
  assert.equal(t2.pending, 0);
  await t2.tick(100);
  assert.equal(api.asked.length, 1);
});

test("a failed poll is tried again, waiting longer each time, and gives up with a way to check again", async () => {
  const timers = fakeTimers(), seen = [];
  const api = jobAnswers([bad(502), ok(null), ok({ state: "running" }), bad(0), bad(0), bad(0), bad(0)]);
  const p = pollJob({ id: "j", fetchJob: api.fetchJob, onUpdate: (v) => seen.push(v), timers, every: 100, retries: 3 });
  await timers.tick(0);
  assert.deepEqual(seen.map((v) => [v.kind, v.attempt]), [["retrying", 1]]);
  await timers.tick(199);
  assert.equal(api.asked.length, 1, "the first retry waits twice as long");
  await timers.tick(1);
  assert.deepEqual(seen.map((v) => v.kind), ["retrying", "retrying"]);
  await timers.tick(400);
  assert.deepEqual(seen.map((v) => v.kind), ["retrying", "retrying", "wait"], "an answer resets the count");
  await timers.tick(100);
  await timers.tick(200);
  await timers.tick(400);
  await timers.tick(800);
  assert.deepEqual(seen.slice(3).map((v) => v.kind), ["retrying", "retrying", "retrying", "lost"]);
  assert.match(seen.at(-1).message, /Check again/);
  assert.equal(p.stopped, true);
  assert.equal(timers.pending, 0);
});

test("a render's start: signed in first, refusals in words, and a stale answer dropped", async () => {
  const always = () => true;
  const started = await startRender({ token: 1, isCurrent: always, signedIn: Promise.resolve(true), start: async () => ok({ ok: true, id: "j9" }), job: () => ({}) });
  assert.deepEqual(started, { kind: "started", id: "j9" });
  let built = 0;
  const out = await startRender({ token: 1, isCurrent: always, signedIn: Promise.resolve(false), start: async () => assert.fail("not posted"), job: () => built++ });
  assert.equal(out.kind, "signin");
  assert.equal(built, 0, "a signed-out player's model isn't even encoded");
  assert.equal((await startRender({ token: 1, isCurrent: always, signedIn: true, start: async () => ok({}), job: () => ({}) })).kind, "refused", "no id");
  assert.match((await startRender({ token: 1, isCurrent: always, signedIn: true, start: async () => bad(413), job: () => ({}) })).message, /too large/);
  // Two renders: the first answers after the second started, so it is stale.
  let gen = 0, release;
  const slow = startRender({ token: ++gen, isCurrent: (t) => t === gen, signedIn: true, start: () => new Promise((r) => { release = r; }), job: () => ({}) });
  await settle();
  const fast = await startRender({ token: ++gen, isCurrent: (t) => t === gen, signedIn: true, start: async () => ok({ id: "new" }), job: () => ({}) });
  release(ok({ id: "old" }));
  assert.deepEqual(await slow, { kind: "stale" });
  assert.deepEqual(fast, { kind: "started", id: "new" });
  // A newer file while waiting for sign-in.
  let g = 1;
  const signIn = startRender({ token: 1, isCurrent: (t) => t === g, signedIn: new Promise((r) => setTimeout(() => r(true), 5)), start: async () => assert.fail("stale"), job: () => ({}) });
  g = 2;
  assert.deepEqual(await signIn, { kind: "stale" });
});

test("a render that didn't start says why", () => {
  assert.match(startWords(bad(401)), /Sign in/);
  assert.match(startWords(bad(404)), /isn't rendering/);
  assert.match(startWords(bad(413)), /too large/);
  assert.match(startWords({ ...bad(429), retryAfter: 1200 }), /20 minutes/);
  assert.match(startWords(bad(429)), /an hour/);
  assert.match(startWords(bad(0)), /couldn't be reached/);
  assert.equal(startWords({ ...bad(502), error: { code: "worker_error", message: "" } }), "The render didn't start. Try again.");
  assert.equal(startWords({ ...bad(400), error: { code: "bad", message: "No such format." } }), "No such format.");
});

test("keeping the sheet uploads the worker's PNG to the Armory, credited as rendered from your model", async () => {
  const f = stubFetch({ "POST /api/me/armory/files": { status: 201, body: { id: "f1" } } });
  const r = await keepRender({ png: PNG, name: "Rendered from fighter.glb", madeBy: "Pilot", slot: 2, madeAt: 1766500000 }, f.fetchImpl);
  assert.equal(r.ok, true);
  const url = new URL(f.calls[0].url, "https://x");
  assert.equal(url.pathname, "/api/me/armory/files");
  assert.equal(url.searchParams.get("kind"), "graphic");
  assert.equal(url.searchParams.get("sheet"), "ship3");
  assert.equal(url.searchParams.get("made_by"), "Pilot");
  assert.deepEqual(JSON.parse(url.searchParams.get("credit")), { source: "model", provider: "shiplab", made_at: 1766500000 });
  assert.deepEqual(renderCredit(5), { source: "model", provider: "shiplab", made_at: 5 });
  assert.equal(f.calls[0].init.body, PNG, "the PNG as the worker made it");
  assert.equal(f.calls[0].init.headers["Content-Type"], "application/octet-stream");
  const full = stubFetch({ "POST /api/me/armory/files": { status: 409, body: { error: { code: "armory_full", message: "" } } } });
  const no = await keepRender({ png: PNG, name: "n", madeBy: "P", slot: 0 }, full.fetchImpl);
  assert.deepEqual([no.ok, no.status, no.error.code], [false, 409, "armory_full"]);
  const net = stubFetch({ "POST /api/me/armory/files": "network" });
  assert.equal((await keepRender({ png: PNG, name: "n", madeBy: "P", slot: 0 }, net.fetchImpl)).status, 0);
});

test("the credit and the download's name come from the model", () => {
  assert.equal(modelCredit({ file: "fighter.glb", date: "2026-12-23" }), "Rendered from your model (fighter.glb) by the Ship Lab on 2026-12-23.");
  assert.match(modelCredit({ date: "d" }), /the model you loaded/);
  assert.equal(modelFile("My Fighter v2.glb"), "my-fighter-v2-sheet.png");
  assert.equal(modelFile(".glb"), "ship-sheet.png");
});
